import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";

function pinsPath(): string {
  return join(homedir(), ".rvu", "pins.json");
}

function rvuDir(): string {
  return join(homedir(), ".rvu");
}

export async function loadPins(): Promise<Set<string>> {
  try {
    const raw = await readFile(pinsPath(), "utf-8");
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === "string"));
    }
  } catch {
    // first run or missing file
  }
  return new Set();
}

export async function savePins(pins: Set<string>): Promise<void> {
  try {
    await mkdir(rvuDir(), { recursive: true });
    await writeFile(pinsPath(), JSON.stringify([...pins], null, 2), "utf-8");
  } catch {
    // non-fatal
  }
}

export async function togglePin(sessionId: string): Promise<Set<string>> {
  const pins = await loadPins();
  if (pins.has(sessionId)) {
    pins.delete(sessionId);
  } else {
    pins.add(sessionId);
  }
  await savePins(pins);
  return pins;
}

export async function isPinned(sessionId: string): Promise<boolean> {
  const pins = await loadPins();
  return pins.has(sessionId);
}
