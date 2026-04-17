// Multi-section CSV / JSON export.
//
// Format: a single file with blocks separated by
// `# <section>` header rows. The idea is you paste the whole thing into a
// spreadsheet and each section lands as its own contiguous block of cells.

import { writeFile } from "node:fs/promises";
import type {
  Project,
  SessionMetrics,
  ActivityBreakdown,
  ModelBreakdown,
  ToolCount,
} from "../types.js";
import {
  aggregateByDay,
  computeOverview,
} from "./aggregation.js";
import { CATEGORY_LABELS } from "./classifier.js";

// ----------------------------------------------------------------------------
// Shared aggregators — produce the rows both CSV and JSON formatters share
// ----------------------------------------------------------------------------

interface ExportBundle {
  overview: {
    cost: number;
    calls: number;
    sessions: number;
    cacheHitPct: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
  daily: Array<{
    date: string;
    cost: number;
    sessions: number;
    turns: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
  }>;
  activity: Array<{
    category: string;
    cost: number;
    turns: number;
    oneShotPct: number | null;
  }>;
  models: Array<{
    model: string;
    cost: number;
    calls: number;
    inputTokens: number;
    outputTokens: number;
  }>;
  tools: ToolCount[];
  shellCommands: ToolCount[];
  mcpServers: ToolCount[];
  projects: Array<{
    project: string;
    cost: number;
    sessions: number;
    turns: number;
  }>;
}

function mergeBreakdowns(
  metricsMap: Map<string, SessionMetrics>,
  projects: Project[],
): {
  activities: ActivityBreakdown[];
  models: ModelBreakdown[];
  tools: ToolCount[];
  shellCommands: ToolCount[];
  mcpServers: ToolCount[];
} {
  const actMap = new Map<string, ActivityBreakdown>();
  const modelMap = new Map<string, ModelBreakdown>();
  const toolMap = new Map<string, number>();
  const shellMap = new Map<string, number>();
  const mcpMap = new Map<string, number>();

  for (const p of projects) {
    for (const s of p.sessions) {
      const m = metricsMap.get(s.sessionId);
      if (!m) continue;

      for (const a of m.activities) {
        let agg = actMap.get(a.category);
        if (!agg) {
          agg = {
            category: a.category,
            cost: 0,
            turns: 0,
            editTurns: 0,
            oneShotTurns: 0,
          };
          actMap.set(a.category, agg);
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

      for (const t of m.coreTools) {
        toolMap.set(t.name, (toolMap.get(t.name) ?? 0) + t.calls);
      }
      for (const t of m.shellCommands) {
        shellMap.set(t.name, (shellMap.get(t.name) ?? 0) + t.calls);
      }
      for (const t of m.mcpServers) {
        mcpMap.set(t.name, (mcpMap.get(t.name) ?? 0) + t.calls);
      }
    }
  }

  const toCounts = (map: Map<string, number>): ToolCount[] =>
    [...map.entries()]
      .map(([name, calls]) => ({ name, calls }))
      .sort((a, b) => b.calls - a.calls);

  return {
    activities: [...actMap.values()].sort((a, b) => b.cost - a.cost),
    models: [...modelMap.values()].sort((a, b) => b.cost - a.cost),
    tools: toCounts(toolMap),
    shellCommands: toCounts(shellMap),
    mcpServers: toCounts(mcpMap),
  };
}

function perProjectRollup(
  projects: Project[],
  metricsMap: Map<string, SessionMetrics>,
): Array<{ project: string; cost: number; sessions: number; turns: number }> {
  const rows = projects.map((p) => {
    let cost = 0;
    let turns = 0;
    for (const s of p.sessions) {
      const m = metricsMap.get(s.sessionId);
      if (!m) continue;
      cost += m.totalCost;
      turns += m.turns;
    }
    return { project: p.name, cost, sessions: p.sessions.length, turns };
  });
  rows.sort((a, b) => b.cost - a.cost);
  return rows;
}

export function buildExport(
  projects: Project[],
  metricsMap: Map<string, SessionMetrics>,
  range?: { from: Date; to: Date },
): ExportBundle {
  const overview = computeOverview(projects, metricsMap, range);
  const { byDay } = aggregateByDay(projects, metricsMap);

  const daily = [...byDay.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({
      date: d.date,
      cost: d.cost,
      sessions: d.sessions,
      turns: d.turns,
      inputTokens: d.inputTokens,
      outputTokens: d.outputTokens,
      cacheReadTokens: d.cacheReadTokens,
    }));

  const { activities, models, tools, shellCommands, mcpServers } =
    mergeBreakdowns(metricsMap, projects);

  const activity = activities.map((a) => ({
    category: CATEGORY_LABELS[a.category],
    cost: a.cost,
    turns: a.turns,
    oneShotPct:
      a.editTurns > 0 ? (a.oneShotTurns / a.editTurns) * 100 : null,
  }));

  return {
    overview: {
      cost: overview.totalCost,
      calls: overview.totalCalls,
      sessions: overview.totalSessions,
      cacheHitPct: overview.cacheHitPct,
      inputTokens: overview.totalInput,
      outputTokens: overview.totalOutput,
      cacheReadTokens: overview.totalCacheRead,
      cacheWriteTokens: overview.totalCacheWrite,
    },
    daily,
    activity,
    models: models.map((m) => ({
      model: m.model,
      cost: m.cost,
      calls: m.calls,
      inputTokens: m.inputTokens,
      outputTokens: m.outputTokens,
    })),
    tools,
    shellCommands,
    mcpServers,
    projects: perProjectRollup(projects, metricsMap),
  };
}

// ----------------------------------------------------------------------------
// JSON
// ----------------------------------------------------------------------------

export function exportJson(
  projects: Project[],
  metricsMap: Map<string, SessionMetrics>,
  range?: { from: Date; to: Date },
): string {
  return JSON.stringify(buildExport(projects, metricsMap, range), null, 2);
}

// ----------------------------------------------------------------------------
// CSV
// ----------------------------------------------------------------------------

// RFC 4180-ish escaping: wrap in quotes if the field has a comma, quote, or
// newline; double any interior quotes.
function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s =
    typeof value === "number" ? formatNumber(value) : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function formatNumber(n: number): string {
  if (Number.isFinite(n)) {
    // Keep a sensible precision; ints render cleanly, floats to 6 places.
    if (Number.isInteger(n)) return n.toString();
    return n.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  }
  return "";
}

function row(values: unknown[]): string {
  return values.map(csvEscape).join(",");
}

export function exportCsv(
  projects: Project[],
  metricsMap: Map<string, SessionMetrics>,
  range?: { from: Date; to: Date },
): string {
  const bundle = buildExport(projects, metricsMap, range);
  const lines: string[] = [];

  lines.push("# Overview");
  lines.push(
    row([
      "cost",
      "calls",
      "sessions",
      "cache_hit_pct",
      "input_tokens",
      "output_tokens",
      "cache_read_tokens",
      "cache_write_tokens",
    ]),
  );
  lines.push(
    row([
      bundle.overview.cost,
      bundle.overview.calls,
      bundle.overview.sessions,
      bundle.overview.cacheHitPct,
      bundle.overview.inputTokens,
      bundle.overview.outputTokens,
      bundle.overview.cacheReadTokens,
      bundle.overview.cacheWriteTokens,
    ]),
  );
  lines.push("");

  lines.push("# Daily");
  lines.push(
    row([
      "date",
      "cost",
      "sessions",
      "turns",
      "input_tokens",
      "output_tokens",
      "cache_read_tokens",
    ]),
  );
  for (const d of bundle.daily) {
    lines.push(
      row([
        d.date,
        d.cost,
        d.sessions,
        d.turns,
        d.inputTokens,
        d.outputTokens,
        d.cacheReadTokens,
      ]),
    );
  }
  lines.push("");

  lines.push("# Activity");
  lines.push(row(["category", "cost", "turns", "one_shot_pct"]));
  for (const a of bundle.activity) {
    lines.push(
      row([a.category, a.cost, a.turns, a.oneShotPct ?? ""]),
    );
  }
  lines.push("");

  lines.push("# Models");
  lines.push(
    row(["model", "cost", "calls", "input_tokens", "output_tokens"]),
  );
  for (const m of bundle.models) {
    lines.push(
      row([m.model, m.cost, m.calls, m.inputTokens, m.outputTokens]),
    );
  }
  lines.push("");

  lines.push("# Tools");
  lines.push(row(["tool", "calls"]));
  for (const t of bundle.tools) lines.push(row([t.name, t.calls]));
  lines.push("");

  lines.push("# Shell Commands");
  lines.push(row(["command", "calls"]));
  for (const t of bundle.shellCommands) lines.push(row([t.name, t.calls]));
  lines.push("");

  lines.push("# MCP Servers");
  lines.push(row(["server", "calls"]));
  for (const t of bundle.mcpServers) lines.push(row([t.name, t.calls]));
  lines.push("");

  lines.push("# Projects");
  lines.push(row(["project", "cost", "sessions", "turns"]));
  for (const p of bundle.projects) {
    lines.push(row([p.project, p.cost, p.sessions, p.turns]));
  }

  return lines.join("\n") + "\n";
}

// ----------------------------------------------------------------------------
// Writer helper — routes to stdout or file
// ----------------------------------------------------------------------------

export async function writeExport(
  content: string,
  outputPath: string | undefined,
): Promise<void> {
  if (outputPath) {
    await writeFile(outputPath, content, "utf-8");
    return;
  }
  process.stdout.write(content);
}
