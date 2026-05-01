import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";

export const PREDEFINED_TAGS = ["wip", "blocked", "review", "shipped", "starred"] as const;
export type PredefinedTag = (typeof PREDEFINED_TAGS)[number];

export const TAG_COLORS: Record<string, string> = {
  wip:     "#F5D45B", // amber/yellow
  blocked: "#F55B8C", // red/rose
  review:  "#5BE0F5", // cyan
  shipped: "#7BF5A0", // green/mint
  starred: "#D45BF5", // magenta
};

function rvuDir(): string {
  return join(homedir(), ".rvu");
}

function tagsPath(): string {
  return join(rvuDir(), "tags.json");
}

let inMemory: Record<string, string[]> | null = null;

export async function loadTags(): Promise<Record<string, string[]>> {
  if (inMemory) return inMemory;
  try {
    const raw = await readFile(tagsPath(), "utf-8");
    const parsed = JSON.parse(raw) as Record<string, string[]>;
    inMemory = parsed;
    return parsed;
  } catch {
    inMemory = {};
    return inMemory;
  }
}

export async function saveTags(tags: Record<string, string[]>): Promise<void> {
  inMemory = tags;
  try {
    await mkdir(rvuDir(), { recursive: true });
    await writeFile(tagsPath(), JSON.stringify(tags, null, 2), "utf-8");
  } catch {
    // non-fatal
  }
}

export async function toggleTag(sessionId: string, tag: string): Promise<Record<string, string[]>> {
  const tags = await loadTags();
  const current = tags[sessionId] ?? [];
  const idx = current.indexOf(tag);
  const next = idx === -1 ? [...current, tag] : current.filter((t) => t !== tag);
  const updated = { ...tags, [sessionId]: next };
  // Clean up empty entries
  if (next.length === 0) delete updated[sessionId];
  await saveTags(updated);
  return updated;
}

export function getSessionTags(tags: Record<string, string[]>, sessionId: string): string[] {
  return tags[sessionId] ?? [];
}
