import type { TokenUsage } from "../types.js";
import { loadPricingSync } from "./pricing.js";
import type { ModelCosts } from "./pricing.js";

const FALLBACK_PRICING: Record<string, ModelCosts> = {
  "claude-opus-4-6": {
    inputCostPerToken: 15 / 1_000_000,
    outputCostPerToken: 75 / 1_000_000,
    cacheWriteCostPerToken: 18.75 / 1_000_000,
    cacheReadCostPerToken: 1.5 / 1_000_000,
  },
  "claude-opus-4-5": {
    inputCostPerToken: 15 / 1_000_000,
    outputCostPerToken: 75 / 1_000_000,
    cacheWriteCostPerToken: 18.75 / 1_000_000,
    cacheReadCostPerToken: 1.5 / 1_000_000,
  },
  "claude-opus-4-1": {
    inputCostPerToken: 15 / 1_000_000,
    outputCostPerToken: 75 / 1_000_000,
    cacheWriteCostPerToken: 18.75 / 1_000_000,
    cacheReadCostPerToken: 1.5 / 1_000_000,
  },
  "claude-sonnet-4-6": {
    inputCostPerToken: 3 / 1_000_000,
    outputCostPerToken: 15 / 1_000_000,
    cacheWriteCostPerToken: 3.75 / 1_000_000,
    cacheReadCostPerToken: 0.3 / 1_000_000,
  },
  "claude-sonnet-4-5": {
    inputCostPerToken: 3 / 1_000_000,
    outputCostPerToken: 15 / 1_000_000,
    cacheWriteCostPerToken: 3.75 / 1_000_000,
    cacheReadCostPerToken: 0.3 / 1_000_000,
  },
  "claude-sonnet-4": {
    inputCostPerToken: 3 / 1_000_000,
    outputCostPerToken: 15 / 1_000_000,
    cacheWriteCostPerToken: 3.75 / 1_000_000,
    cacheReadCostPerToken: 0.3 / 1_000_000,
  },
  "claude-3-5-sonnet": {
    inputCostPerToken: 3 / 1_000_000,
    outputCostPerToken: 15 / 1_000_000,
    cacheWriteCostPerToken: 3.75 / 1_000_000,
    cacheReadCostPerToken: 0.3 / 1_000_000,
  },
  "claude-haiku-4-5": {
    inputCostPerToken: 0.8 / 1_000_000,
    outputCostPerToken: 4 / 1_000_000,
    cacheWriteCostPerToken: 1 / 1_000_000,
    cacheReadCostPerToken: 0.08 / 1_000_000,
  },
  "claude-3-5-haiku": {
    inputCostPerToken: 0.8 / 1_000_000,
    outputCostPerToken: 4 / 1_000_000,
    cacheWriteCostPerToken: 1 / 1_000_000,
    cacheReadCostPerToken: 0.08 / 1_000_000,
  },
};

function canonicalModelName(model: string): string {
  // Strip date suffixes like -20251101
  let name = model.replace(/-\d{8}$/, "");
  // Strip @provider suffixes
  name = name.replace(/@.*$/, "");
  return name;
}

function lookupIn(
  table: Record<string, ModelCosts>,
  canonical: string,
): ModelCosts | null {
  if (table[canonical]) return table[canonical]!;
  for (const [key, costs] of Object.entries(table)) {
    if (canonical.startsWith(key) || key.startsWith(canonical)) return costs;
  }
  return null;
}

function findModelCosts(model: string): ModelCosts | null {
  const canonical = canonicalModelName(model);

  // Live pricing first — LiteLLM cache, populated at startup.
  const live = loadPricingSync();
  const livehit = lookupIn(live, canonical);
  if (livehit) return livehit;

  // Fallback to the baked-in table.
  return lookupIn(FALLBACK_PRICING, canonical);
}

export function calculateCost(model: string, usage: TokenUsage): number {
  const costs = findModelCosts(model);
  if (!costs) return 0;

  return (
    usage.inputTokens * costs.inputCostPerToken +
    usage.outputTokens * costs.outputCostPerToken +
    usage.cacheCreationTokens * costs.cacheWriteCostPerToken +
    usage.cacheReadTokens * costs.cacheReadCostPerToken
  );
}

export function getShortModelName(model: string): string {
  const canonical = canonicalModelName(model);

  const SHORT_NAMES: Record<string, string> = {
    "claude-opus-4-6": "Opus 4.6",
    "claude-opus-4-5": "Opus 4.5",
    "claude-opus-4-1": "Opus 4.1",
    "claude-sonnet-4-6": "Sonnet 4.6",
    "claude-sonnet-4-5": "Sonnet 4.5",
    "claude-sonnet-4": "Sonnet 4",
    "claude-3-5-sonnet": "Sonnet 3.5",
    "claude-haiku-4-5": "Haiku 4.5",
    "claude-3-5-haiku": "Haiku 3.5",
  };

  for (const [key, name] of Object.entries(SHORT_NAMES)) {
    if (canonical.startsWith(key)) return name;
  }

  return canonical;
}
