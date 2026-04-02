import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";

export type LauncherKind = "inline" | "tmux" | "sandbox";

export const LAUNCHER_KINDS: LauncherKind[] = ["inline", "tmux", "sandbox"];

export interface Config {
  version: 1;
  currency?: string; // ISO 4217 code; undefined = auto-detect
  // How resume opens the session.
  // - inline: exec claude --resume in-place (rvu exits)
  // - tmux:   open a new tmux window; rvu stays alive
  // - sandbox: resume in a sandboxed container via workmux
  launcher?: LauncherKind;
}

function rvuDir(): string {
  return join(homedir(), ".rvu");
}

export function configPath(): string {
  return join(rvuDir(), "config.json");
}

let inMemory: Config | null = null;

async function loadConfig(): Promise<Config> {
  if (inMemory) return inMemory;
  try {
    const raw = await readFile(configPath(), "utf-8");
    const parsed = JSON.parse(raw) as Config;
    if (parsed.version === 1) {
      inMemory = parsed;
      return parsed;
    }
  } catch {
    // first run
  }
  inMemory = { version: 1 };
  return inMemory;
}

export async function getConfig(): Promise<Config> {
  return loadConfig();
}

// Pass `null` to clear a field; pass a value to set it.
export async function saveConfig(
  updates: { [K in keyof Omit<Config, "version">]?: Config[K] | null },
): Promise<Config> {
  const current = await loadConfig();
  const next = { ...current, version: 1 } as Record<string, unknown>;
  for (const [k, v] of Object.entries(updates)) {
    if (v === null || v === undefined) {
      delete next[k];
    } else {
      next[k] = v;
    }
  }
  const result = next as unknown as Config;
  inMemory = result;
  try {
    await mkdir(rvuDir(), { recursive: true });
    await writeFile(configPath(), JSON.stringify(result, null, 2), "utf-8");
  } catch {
    // non-fatal
  }
  return result;
}
