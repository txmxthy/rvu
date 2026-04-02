// Lightweight transcript walker that yields one entry per user/assistant
// message with a role, timestamp, and normalised text. Used by the session
// preview pager so we can render with richer formatting than the summary
// extractor (which produces a single flat string for LLM input).

import { createReadStream, existsSync } from "node:fs";
import { createInterface } from "node:readline";

export interface TranscriptTurn {
  role: "user" | "assistant";
  text: string;
  timestamp: string | null;
}

interface RawMessage {
  type?: string;
  timestamp?: string;
  message?: {
    role?: string;
    content?:
      | string
      | Array<{ type?: string; text?: string }>;
  };
}

// Walk the JSONL, yielding text-only turns. Skips tool_use, tool_result,
// and any empty bodies. Caller can cap with `max` if they want only the
// first N turns — we stop reading once we have that many.
export async function extractTurns(
  jsonlPath: string,
  max: number = Infinity,
): Promise<TranscriptTurn[]> {
  if (!existsSync(jsonlPath)) return [];

  const turns: TranscriptTurn[] = [];
  const stream = createReadStream(jsonlPath, { encoding: "utf-8" });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });

  try {
    for await (const line of rl) {
      if (turns.length >= max) break;
      if (!line.trim()) continue;

      let entry: RawMessage;
      try {
        entry = JSON.parse(line) as RawMessage;
      } catch {
        continue;
      }

      if (entry.type !== "user" && entry.type !== "assistant") continue;
      const role = entry.type;

      const content = entry.message?.content;
      let text = "";
      if (typeof content === "string") {
        text = content;
      } else if (Array.isArray(content)) {
        text = content
          .filter((b) => b.type === "text" && typeof b.text === "string")
          .map((b) => b.text as string)
          .join("\n\n");
      }

      text = text.trim();
      if (!text) continue;

      // Claude Code's slash-command "preamble" blobs are wrapped in
      // <command-name> / <command-args>. Strip those wrappers so preview
      // stays readable; keep the command itself.
      text = stripCommandWrappers(text);
      if (!text) continue;

      turns.push({
        role,
        text,
        timestamp: entry.timestamp ?? null,
      });
    }
  } finally {
    rl.close();
    stream.destroy();
  }

  return turns;
}

function stripCommandWrappers(text: string): string {
  // Replace <command-name>foo</command-name> with just `foo`, same for args.
  const replaced = text
    .replace(/<command-name>([^<]*)<\/command-name>/g, "$1")
    .replace(/<command-args>([^<]*)<\/command-args>/g, " $1")
    .replace(/<command-message>([^<]*)<\/command-message>/g, "")
    .replace(/<local-command-stdout>[\s\S]*?<\/local-command-stdout>/g, "")
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
    .trim();
  return replaced;
}

// Summarise the line count of a turn (useful for pager layout)
export function turnLineCount(turn: TranscriptTurn, wrapWidth: number): number {
  const lines = turn.text.split("\n");
  let total = 0;
  for (const line of lines) {
    total += Math.max(1, Math.ceil(line.length / Math.max(1, wrapWidth)));
  }
  return total;
}
