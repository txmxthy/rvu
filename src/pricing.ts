// Live pricing from LiteLLM's model_prices_and_context_window.json, cached at
// ~/.rvu/pricing.json for 24h. Falls back to the hardcoded FALLBACK_PRICING
// in models.ts when the fetch fails or we're offline.
//
// We expose two shapes:
//   getLivePricing()    — async; fetches if the cache is stale, always tries
//                         to return something (stale cache still fine here).
//   loadPricingSync()   — sync; reads in-memory cache populated at startup.
//                         Returns {} if no cache has been populated yet.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

export interface ModelCosts {
  inputCostPerToken: number;
  outputCostPerToken: number;
  cacheWriteCostPerToken: number;
  cacheReadCostPerToken: number;
}

const PRICING_URL =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";

const TTL_MS = 24 * 60 * 60 * 1000;

interface PricingCache {
  fetchedAt: number;
  data: Record<string, ModelCosts>;
}

function rvuDir(): string {
  return join(homedir(), ".rvu");
}

function pricingPath(): string {
  return join(rvuDir(), "pricing.json");
}

let inMemory: Record<string, ModelCosts> | null = null;
let inMemoryFetchedAt = 0;

// Raw LiteLLM entries use snake_case and may be missing cache-related fields.
interface LiteLlmEntry {
  input_cost_per_token?: number;
  output_cost_per_token?: number;
  cache_creation_input_token_cost?: number;
  cache_read_input_token_cost?: number;
  litellm_provider?: string;
  mode?: string;
}

// Strip @provider and date suffixes; same rules as canonicalModelName in
// models.ts but duplicated here to keep pricing self-contained.
function canonicalKey(raw: string): string {
  let name = raw.replace(/-\d{8}$/, "");
  name = name.replace(/@.*$/, "");
  return name;
}

function normalise(
  raw: Record<string, LiteLlmEntry>,
): Record<string, ModelCosts> {
  const out: Record<string, ModelCosts> = {};
  for (const [rawKey, entry] of Object.entries(raw)) {
    if (
      typeof entry !== "object" ||
      entry === null ||
      typeof entry.input_cost_per_token !== "number"
    ) {
      continue;
    }

    // Only keep chat/completion rows; the LiteLLM file also includes embeddings,
    // audio, image-gen, etc. which we don't bill against here.
    const mode = entry.mode;
    if (mode && mode !== "chat" && mode !== "completion") continue;

    const key = canonicalKey(rawKey);
    out[key] = {
      inputCostPerToken: entry.input_cost_per_token,
      outputCostPerToken: entry.output_cost_per_token ?? 0,
      cacheWriteCostPerToken:
        entry.cache_creation_input_token_cost ??
        entry.input_cost_per_token,
      cacheReadCostPerToken:
        entry.cache_read_input_token_cost ??
        entry.input_cost_per_token * 0.1,
    };
  }
  return out;
}

async function readCache(): Promise<PricingCache | null> {
  try {
    const raw = await readFile(pricingPath(), "utf-8");
    const parsed = JSON.parse(raw) as PricingCache;
    if (
      typeof parsed.fetchedAt === "number" &&
      parsed.data &&
      typeof parsed.data === "object"
    ) {
      return parsed;
    }
  } catch {
    // miss
  }
  return null;
}

async function writeCache(cache: PricingCache): Promise<void> {
  try {
    await mkdir(rvuDir(), { recursive: true });
    await writeFile(pricingPath(), JSON.stringify(cache), "utf-8");
  } catch {
    // non-fatal
  }
}

async function fetchFresh(): Promise<PricingCache | null> {
  try {
    const res = await fetch(PRICING_URL);
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, LiteLlmEntry>;
    const data = normalise(json);
    if (Object.keys(data).length === 0) return null;
    const cache: PricingCache = { fetchedAt: Date.now(), data };
    await writeCache(cache);
    return cache;
  } catch {
    return null;
  }
}

// Load-or-fetch. Called from the CLI preAction hook. Returns fresh pricing
// when possible; on success, also populates the in-memory sync cache.
export async function getLivePricing(): Promise<Record<string, ModelCosts>> {
  const cached = await readCache();
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) {
    inMemory = cached.data;
    inMemoryFetchedAt = cached.fetchedAt;
    return cached.data;
  }

  // Stale or missing — try fresh. Keep returning stale data if fetch fails.
  const fresh = await fetchFresh();
  if (fresh) {
    inMemory = fresh.data;
    inMemoryFetchedAt = fresh.fetchedAt;
    return fresh.data;
  }

  if (cached) {
    inMemory = cached.data;
    inMemoryFetchedAt = cached.fetchedAt;
    return cached.data;
  }

  return {};
}

// Sync accessor used from the pricing lookup hot-path. Attempts to lazily
// read from disk once, too, so modules loaded before the async preAction
// still get cached pricing when available.
export function loadPricingSync(): Record<string, ModelCosts> {
  if (inMemory) return inMemory;
  try {
    const raw = readFileSync(pricingPath(), "utf-8");
    const parsed = JSON.parse(raw) as PricingCache;
    if (parsed.data && typeof parsed.data === "object") {
      inMemory = parsed.data;
      inMemoryFetchedAt = parsed.fetchedAt ?? 0;
      return inMemory;
    }
  } catch {
    // first run / corrupt
  }
  inMemory = {};
  return inMemory;
}

// Exposed so callers (CLI `status`) can print a hint on first fetch.
export function pricingFetchedAt(): number {
  return inMemoryFetchedAt;
}
