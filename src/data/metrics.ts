import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { existsSync } from "node:fs";
import type {
  Session,
  SessionMetrics,
  ActivityBreakdown,
  ModelBreakdown,
  ToolCount,
  Project,
} from "../types.js";
import type { ActivityCategory } from "./classifier.js";
import {
  classifyTurn,
  EDIT_TOOLS,
  BASH_TOOLS,
} from "./classifier.js";
import { calculateCost, getShortModelName } from "../config/models.js";
import { extractBashCommands } from "./bash-utils.js";

interface ContentBlock {
  type: string;
  name?: string;
  text?: string;
  input?: { command?: string };
}

interface RawEntry {
  type?: string;
  slug?: string;
  timestamp?: string;
  message?: {
    role?: string;
    id?: string;
    model?: string;
    content?: string | ContentBlock[];
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      cache_creation_input_tokens?: number;
      cache_read_input_tokens?: number;
    };
  };
}

interface ApiCall {
  model: string;
  costUSD: number;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  tools: string[];
  mcpTools: string[];
  bashCommands: string[];
  hasAgentSpawn: boolean;
  hasPlanMode: boolean;
  dedupeKey: string;
}

interface Turn {
  userMessage: string;
  assistantCalls: ApiCall[];
}

function extractUserText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((b: ContentBlock) => b.type === "text")
      .map((b: ContentBlock) => b.text || "")
      .join(" ");
  }
  return "";
}

function parseApiCall(entry: RawEntry): ApiCall | null {
  if (entry.type !== "assistant" || !entry.message) return null;
  const msg = entry.message;
  if (!msg.usage || !msg.model) return null;

  const content = Array.isArray(msg.content) ? msg.content : [];
  const tools = content.filter((b) => b.type === "tool_use").map((b) => b.name || "");
  const mcpTools = tools.filter((t) => t.startsWith("mcp__"));

  const bashCommands: string[] = [];
  for (const b of content) {
    if (b.type === "tool_use" && b.name && BASH_TOOLS.has(b.name)) {
      const cmd = b.input?.command;
      if (typeof cmd === "string") {
        bashCommands.push(...extractBashCommands(cmd));
      }
    }
  }

  const inputTokens = msg.usage.input_tokens ?? 0;
  const outputTokens = msg.usage.output_tokens ?? 0;
  const cacheCreationTokens = msg.usage.cache_creation_input_tokens ?? 0;
  const cacheReadTokens = msg.usage.cache_read_input_tokens ?? 0;

  const costUSD = calculateCost(msg.model, {
    inputTokens,
    outputTokens,
    cacheCreationTokens,
    cacheReadTokens,
  });

  return {
    model: msg.model,
    costUSD,
    inputTokens,
    outputTokens,
    cacheCreationTokens,
    cacheReadTokens,
    tools,
    mcpTools,
    bashCommands,
    hasAgentSpawn: tools.includes("Agent"),
    hasPlanMode: tools.includes("EnterPlanMode"),
    dedupeKey: msg.id ?? `t:${entry.timestamp ?? ""}`,
  };
}

// Count Edit→Bash→Edit cycles within a turn.
// Each time we see an edit after a bash-after-edit, retries++.
function countRetries(turn: Turn): number {
  let sawEditBeforeBash = false;
  let sawBashAfterEdit = false;
  let retries = 0;
  for (const call of turn.assistantCalls) {
    const hasEdit = call.tools.some((t) => EDIT_TOOLS.has(t));
    const hasBash = call.tools.some((t) => BASH_TOOLS.has(t));
    if (hasEdit) {
      if (sawBashAfterEdit) retries++;
      sawEditBeforeBash = true;
      sawBashAfterEdit = false;
    } else if (hasBash && sawEditBeforeBash) {
      sawBashAfterEdit = true;
    }
  }
  return retries;
}

function turnHasEdits(turn: Turn): boolean {
  return turn.assistantCalls.some((c) =>
    c.tools.some((t) => EDIT_TOOLS.has(t)),
  );
}

async function* readLines(filePath: string): AsyncGenerator<string> {
  const stream = createReadStream(filePath, { encoding: "utf-8" });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) {
    yield line;
  }
}

export async function computeSessionMetrics(
  session: Session,
): Promise<SessionMetrics> {
  const empty: SessionMetrics = {
    turns: 0,
    totalCost: 0,
    cacheHitPct: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalCacheReadTokens: 0,
    totalCacheWriteTokens: 0,
    activities: [],
    models: [],
    coreTools: [],
    shellCommands: [],
    mcpServers: [],
    firstMessage: null,
    lastMessage: null,
    slug: null,
  };

  if (!existsSync(session.fullPath)) return empty;

  const turns: Turn[] = [];
  let currentUser = "";
  let currentCalls: ApiCall[] = [];
  const seenIds = new Set<string>();

  let firstMessage: string | null = null;
  let lastMessage: string | null = null;
  let slug: string | null = null;

  try {
    for await (const line of readLines(session.fullPath)) {
      if (!line.trim()) continue;

      let entry: RawEntry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }

      if (entry.slug && !slug) slug = entry.slug;

      if (entry.type === "user" && entry.message?.role === "user") {
        const text = extractUserText(entry.message.content);
        // User boundary: push any accumulated calls as a turn
        if (currentCalls.length > 0) {
          turns.push({ userMessage: currentUser, assistantCalls: currentCalls });
          currentCalls = [];
        }
        currentUser = text;
        if (text) {
          if (!firstMessage) firstMessage = text;
          lastMessage = text;
        }
      } else if (entry.type === "assistant") {
        const call = parseApiCall(entry);
        if (call && !seenIds.has(call.dedupeKey)) {
          seenIds.add(call.dedupeKey);
          currentCalls.push(call);
        }
      }
    }

    // Push final turn
    if (currentCalls.length > 0) {
      turns.push({ userMessage: currentUser, assistantCalls: currentCalls });
    }
  } catch {
    // Fall through with whatever we have
  }

  // Aggregate
  let totalCost = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCacheReadTokens = 0;
  let totalCacheWriteTokens = 0;

  const activityMap = new Map<ActivityCategory, ActivityBreakdown>();
  const modelMap = new Map<string, ModelBreakdown>();
  const coreToolMap = new Map<string, number>();
  const shellMap = new Map<string, number>();
  const mcpMap = new Map<string, number>();

  for (const turn of turns) {
    const allTools = turn.assistantCalls.flatMap((c) => c.tools);
    const category = classifyTurn({
      userMessage: turn.userMessage,
      tools: allTools,
      hasPlanMode: turn.assistantCalls.some((c) => c.hasPlanMode),
      hasAgentSpawn: turn.assistantCalls.some((c) => c.hasAgentSpawn),
    });

    const turnCost = turn.assistantCalls.reduce((s, c) => s + c.costUSD, 0);
    const retries = countRetries(turn);
    const hasEdits = turnHasEdits(turn);

    let activity = activityMap.get(category);
    if (!activity) {
      activity = {
        category,
        cost: 0,
        turns: 0,
        editTurns: 0,
        oneShotTurns: 0,
      };
      activityMap.set(category, activity);
    }
    activity.turns++;
    activity.cost += turnCost;
    if (hasEdits) {
      activity.editTurns++;
      if (retries === 0) activity.oneShotTurns++;
    }

    // Aggregate per-call
    for (const call of turn.assistantCalls) {
      totalCost += call.costUSD;
      totalInputTokens += call.inputTokens;
      totalOutputTokens += call.outputTokens;
      totalCacheReadTokens += call.cacheReadTokens;
      totalCacheWriteTokens += call.cacheCreationTokens;

      const shortModel = getShortModelName(call.model);
      let m = modelMap.get(shortModel);
      if (!m) {
        m = {
          model: shortModel,
          cost: 0,
          calls: 0,
          inputTokens: 0,
          outputTokens: 0,
        };
        modelMap.set(shortModel, m);
      }
      m.cost += call.costUSD;
      m.calls++;
      m.inputTokens += call.inputTokens;
      m.outputTokens += call.outputTokens;

      for (const tool of call.tools) {
        if (tool.startsWith("mcp__")) {
          const server = tool.split("__")[1] ?? tool;
          mcpMap.set(server, (mcpMap.get(server) ?? 0) + 1);
        } else {
          coreToolMap.set(tool, (coreToolMap.get(tool) ?? 0) + 1);
        }
      }

      for (const cmd of call.bashCommands) {
        shellMap.set(cmd, (shellMap.get(cmd) ?? 0) + 1);
      }
    }
  }

  const toCounts = (map: Map<string, number>): ToolCount[] =>
    [...map.entries()]
      .map(([name, calls]) => ({ name, calls }))
      .sort((a, b) => b.calls - a.calls);

  const cacheHitPct =
    totalInputTokens + totalCacheReadTokens > 0
      ? (totalCacheReadTokens / (totalInputTokens + totalCacheReadTokens)) * 100
      : 0;

  return {
    turns: turns.length,
    totalCost,
    cacheHitPct,
    totalInputTokens,
    totalOutputTokens,
    totalCacheReadTokens,
    totalCacheWriteTokens,
    activities: [...activityMap.values()].sort((a, b) => b.cost - a.cost),
    models: [...modelMap.values()].sort((a, b) => b.cost - a.cost),
    coreTools: toCounts(coreToolMap),
    shellCommands: toCounts(shellMap),
    mcpServers: toCounts(mcpMap),
    firstMessage,
    lastMessage,
    slug,
  };
}

// Aggregate per-session metrics into project-level summary.
// Used when the cursor is on a project row and we want overview stats.
//
// IMPORTANT: processes sessions with a small concurrency cap. Parsing many
// large JSONL files in parallel on a heavy project (9+ sessions, some 50MB+)
// caused V8 OOM crashes.
export async function computeProjectMetrics(
  project: Project,
  perSessionCache?: Map<string, SessionMetrics>,
): Promise<SessionMetrics> {
  const CONCURRENCY = 3;
  const allMetrics: SessionMetrics[] = new Array(project.sessions.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (true) {
      const i = cursor++;
      if (i >= project.sessions.length) return;
      const s = project.sessions[i]!;
      const cached = perSessionCache?.get(s.sessionId);
      if (cached) {
        allMetrics[i] = cached;
        continue;
      }
      const m = await computeSessionMetrics(s);
      perSessionCache?.set(s.sessionId, m);
      allMetrics[i] = m;
    }
  }

  const workers = Array.from(
    { length: Math.min(CONCURRENCY, project.sessions.length) },
    () => worker(),
  );
  await Promise.all(workers);

  // Sum scalar fields
  let turns = 0;
  let totalCost = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCacheReadTokens = 0;
  let totalCacheWriteTokens = 0;
  for (const m of allMetrics) {
    turns += m.turns;
    totalCost += m.totalCost;
    totalInputTokens += m.totalInputTokens;
    totalOutputTokens += m.totalOutputTokens;
    totalCacheReadTokens += m.totalCacheReadTokens;
    totalCacheWriteTokens += m.totalCacheWriteTokens;
  }

  // Merge breakdowns
  const activityMap = new Map<string, ActivityBreakdown>();
  const modelMap = new Map<string, ModelBreakdown>();
  const coreToolMap = new Map<string, number>();
  const shellMap = new Map<string, number>();
  const mcpMap = new Map<string, number>();

  for (const m of allMetrics) {
    for (const a of m.activities) {
      let agg = activityMap.get(a.category);
      if (!agg) {
        agg = {
          category: a.category,
          cost: 0,
          turns: 0,
          editTurns: 0,
          oneShotTurns: 0,
        };
        activityMap.set(a.category, agg);
      }
      agg.cost += a.cost;
      agg.turns += a.turns;
      agg.editTurns += a.editTurns;
      agg.oneShotTurns += a.oneShotTurns;
    }
    for (const mb of m.models) {
      let agg = modelMap.get(mb.model);
      if (!agg) {
        agg = {
          model: mb.model,
          cost: 0,
          calls: 0,
          inputTokens: 0,
          outputTokens: 0,
        };
        modelMap.set(mb.model, agg);
      }
      agg.cost += mb.cost;
      agg.calls += mb.calls;
      agg.inputTokens += mb.inputTokens;
      agg.outputTokens += mb.outputTokens;
    }
    for (const t of m.coreTools) coreToolMap.set(t.name, (coreToolMap.get(t.name) ?? 0) + t.calls);
    for (const t of m.shellCommands) shellMap.set(t.name, (shellMap.get(t.name) ?? 0) + t.calls);
    for (const t of m.mcpServers) mcpMap.set(t.name, (mcpMap.get(t.name) ?? 0) + t.calls);
  }

  const toCounts = (map: Map<string, number>): ToolCount[] =>
    [...map.entries()]
      .map(([name, calls]) => ({ name, calls }))
      .sort((a, b) => b.calls - a.calls);

  const cacheHitPct =
    totalInputTokens + totalCacheReadTokens > 0
      ? (totalCacheReadTokens / (totalInputTokens + totalCacheReadTokens)) * 100
      : 0;

  // Use the most-recent session's last message as the "last message" for the project
  const mostRecent = [...project.sessions].sort(
    (a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime(),
  )[0];
  const mostRecentMetrics = mostRecent
    ? allMetrics[project.sessions.indexOf(mostRecent)]
    : undefined;

  return {
    turns,
    totalCost,
    cacheHitPct,
    totalInputTokens,
    totalOutputTokens,
    totalCacheReadTokens,
    totalCacheWriteTokens,
    activities: [...activityMap.values()].sort((a, b) => b.cost - a.cost),
    models: [...modelMap.values()].sort((a, b) => b.cost - a.cost),
    coreTools: toCounts(coreToolMap),
    shellCommands: toCounts(shellMap),
    mcpServers: toCounts(mcpMap),
    firstMessage: mostRecentMetrics?.firstMessage ?? null,
    lastMessage: mostRecentMetrics?.lastMessage ?? null,
    slug: null,
  };
}
