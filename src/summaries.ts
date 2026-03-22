import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createReadStream, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { homedir } from "node:os";

interface SummaryRecord {
  text: string;
  generatedAt: number;
}

interface SummaryCache {
  version: 1;
  records: Record<string, SummaryRecord>;
}

function rvuDir(): string {
  return join(homedir(), ".rvu");
}

function cachePath(): string {
  return join(rvuDir(), "summaries.json");
}

let inMemory: SummaryCache | null = null;

async function loadCache(): Promise<SummaryCache> {
  if (inMemory) return inMemory;
  try {
    const raw = await readFile(cachePath(), "utf-8");
    const parsed = JSON.parse(raw) as SummaryCache;
    if (parsed.version === 1 && parsed.records) {
      inMemory = parsed;
      return parsed;
    }
  } catch {
    // fresh cache
  }
  inMemory = { version: 1, records: {} };
  return inMemory;
}

async function saveCache(): Promise<void> {
  if (!inMemory) return;
  try {
    await mkdir(rvuDir(), { recursive: true });
    await writeFile(cachePath(), JSON.stringify(inMemory, null, 2), "utf-8");
  } catch {
    // non-fatal
  }
}

export async function getSummary(sessionId: string): Promise<string | null> {
  const cache = await loadCache();
  return cache.records[sessionId]?.text ?? null;
}

export async function setSummary(
  sessionId: string,
  text: string,
): Promise<void> {
  const cache = await loadCache();
  cache.records[sessionId] = { text, generatedAt: Date.now() };
  await saveCache();
}

// Preload all cached summaries into memory (call once at startup)
export async function loadAllSummaries(): Promise<Map<string, string>> {
  const cache = await loadCache();
  const map = new Map<string, string>();
  for (const [id, rec] of Object.entries(cache.records)) {
    map.set(id, rec.text);
  }
  return map;
}

// Extract a condensed plain-text transcript for summarizer prompt input.
// Caps at maxChars so we don't blow up the context window.
export async function extractTranscriptText(
  jsonlPath: string,
  maxChars = 10000,
): Promise<string> {
  if (!existsSync(jsonlPath)) return "";

  const pieces: string[] = [];
  let used = 0;

  const stream = createReadStream(jsonlPath, { encoding: "utf-8" });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });

  for await (const line of rl) {
    if (used >= maxChars) break;
    if (!line.trim()) continue;

    try {
      const entry = JSON.parse(line);
      if (entry.type !== "user" && entry.type !== "assistant") continue;

      const content = entry.message?.content;
      let text = "";
      if (typeof content === "string") {
        text = content;
      } else if (Array.isArray(content)) {
        text = content
          .filter((b: { type: string }) => b.type === "text")
          .map((b: { text: string }) => b.text || "")
          .join(" ");
      }
      if (!text.trim()) continue;

      // Trim each message to keep the summary context-efficient
      const trimmed = text.replace(/\s+/g, " ").trim().slice(0, 400);
      const role = entry.type === "user" ? "User" : "Assistant";
      const piece = `${role}: ${trimmed}\n`;
      pieces.push(piece);
      used += piece.length;
    } catch {
      // skip
    }
  }

  rl.close();
  stream.destroy();
  return pieces.join("").slice(0, maxChars);
}

// Exported so the scanner can detect & hide sessions created by rvu summarize
export const RVU_SUMMARY_MARKER = "[rvu-summarize]";

const SUMMARY_PROMPT =
  `${RVU_SUMMARY_MARKER} Summarise this session in 6-10 words. Only output the phrase itself, no quotes, no lead-in, no period.`;

// Spawn `claude -p` to generate a summary. Returns the text or throws.
export function summarizeWithClaude(transcriptText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const prompt = `${SUMMARY_PROMPT}\n\n---\n\n${transcriptText}`;
    const child = spawn("claude", ["-p", prompt], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d.toString()));
    child.stderr.on("data", (d) => (err += d.toString()));
    child.on("error", (e) => reject(e));
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`claude exited ${code}: ${err.trim()}`));
        return;
      }
      // Take first non-empty line, strip surrounding quotes/periods
      const firstLine = out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean);
      if (!firstLine) {
        reject(new Error("claude returned empty output"));
        return;
      }
      const clean = firstLine
        .replace(/^["']+|["']+$/g, "")
        .replace(/\.+$/, "")
        .trim();
      resolve(clean);
    });
  });
}

// Batch summariser with concurrency cap.
// onProgress gets called after each session completes.
export async function summarizeBatch(
  sessions: Array<{ sessionId: string; fullPath: string }>,
  opts: {
    concurrency?: number;
    force?: boolean;
    onProgress?: (done: number, total: number, sessionId: string, text: string | Error) => void;
  } = {},
): Promise<void> {
  const concurrency = opts.concurrency ?? 4;
  const force = opts.force ?? false;
  const cache = await loadCache();

  const todo = sessions.filter((s) => force || !cache.records[s.sessionId]);
  let done = 0;
  const total = todo.length;

  async function worker(queue: typeof todo) {
    while (queue.length > 0) {
      const session = queue.shift();
      if (!session) break;
      try {
        const transcript = await extractTranscriptText(session.fullPath);
        if (!transcript) {
          done++;
          opts.onProgress?.(done, total, session.sessionId, "");
          continue;
        }
        const summary = await summarizeWithClaude(transcript);
        if (summary) {
          await setSummary(session.sessionId, summary);
        }
        done++;
        opts.onProgress?.(done, total, session.sessionId, summary);
      } catch (e) {
        done++;
        opts.onProgress?.(done, total, session.sessionId, e as Error);
      }
    }
  }

  const queue = [...todo];
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, () =>
    worker(queue),
  );
  await Promise.all(workers);
}

export async function getSummaryCachePath(): Promise<string> {
  return cachePath();
}
