import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { getConfig } from "./config.js";

// Most-common country → currency mapping. Frankfurter supports ~30 currencies;
// for unsupported codes we still display in that currency code by best-effort.
const COUNTRY_CURRENCY: Record<string, string> = {
  US: "USD", GB: "GBP", AU: "AUD", NZ: "NZD", CA: "CAD",
  JP: "JPY", IN: "INR", BR: "BRL", KR: "KRW", CN: "CNY",
  MX: "MXN", CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK",
  SG: "SGD", HK: "HKD", ZA: "ZAR", RU: "RUB", TR: "TRY",
  IL: "ILS", AE: "AED", SA: "SAR", TH: "THB", MY: "MYR",
  ID: "IDR", PH: "PHP", PL: "PLN", CZ: "CZK", HU: "HUF",
  // Eurozone
  AT: "EUR", BE: "EUR", DE: "EUR", EE: "EUR", ES: "EUR", FI: "EUR",
  FR: "EUR", GR: "EUR", IE: "EUR", IT: "EUR", LT: "EUR", LU: "EUR",
  LV: "EUR", MT: "EUR", NL: "EUR", PT: "EUR", SI: "EUR", SK: "EUR",
  CY: "EUR", HR: "EUR",
};

// Detect currency from $LANG / $LC_ALL / Intl resolved locale.
// Order: explicit Unix locale env first (most reliable signal of user intent),
// then Node's Intl which often returns "en-US" by default.
export function detectCurrency(): string {
  const lang = process.env.LC_ALL || process.env.LANG || "";
  const m = lang.match(/_([A-Z]{2})/);
  if (m && m[1] && COUNTRY_CURRENCY[m[1]]) {
    return COUNTRY_CURRENCY[m[1]]!;
  }

  try {
    const locale = Intl.NumberFormat().resolvedOptions().locale;
    const country = locale.split("-")[1]?.toUpperCase();
    if (country && COUNTRY_CURRENCY[country]) {
      return COUNTRY_CURRENCY[country]!;
    }
  } catch {
    // ignore
  }

  return "USD";
}

// Resolve the active currency: config override → auto-detected → USD.
export async function activeCurrency(): Promise<string> {
  const cfg = await getConfig();
  if (cfg.currency) return cfg.currency.toUpperCase();
  return detectCurrency();
}

// ----------------------------------------------------------------------------
// Exchange rates — Frankfurter (ECB), free, no API key, cached 24h
// ----------------------------------------------------------------------------

interface RateCache {
  base: string;
  rates: Record<string, number>;
  fetchedAt: number;
}

const RATES_TTL_MS = 24 * 60 * 60 * 1000;

function ratesPath(): string {
  return join(homedir(), ".rvu", "rates.json");
}

let inMemoryRates: RateCache | null = null;

async function loadCache(): Promise<RateCache | null> {
  if (inMemoryRates) return inMemoryRates;
  try {
    const raw = await readFile(ratesPath(), "utf-8");
    const parsed = JSON.parse(raw) as RateCache;
    if (parsed.base && parsed.rates && Date.now() - parsed.fetchedAt < RATES_TTL_MS) {
      inMemoryRates = parsed;
      return parsed;
    }
  } catch {
    // miss
  }
  return null;
}

async function saveCache(cache: RateCache): Promise<void> {
  inMemoryRates = cache;
  try {
    await mkdir(join(homedir(), ".rvu"), { recursive: true });
    await writeFile(ratesPath(), JSON.stringify(cache), "utf-8");
  } catch {
    // non-fatal
  }
}

async function fetchRates(): Promise<RateCache | null> {
  try {
    const res = await fetch("https://api.frankfurter.app/latest?from=USD");
    if (!res.ok) return null;
    const json = (await res.json()) as { base: string; rates: Record<string, number> };
    if (!json.rates || typeof json.rates !== "object") return null;
    // Include identity rate for USD
    const rates = { ...json.rates, USD: 1 };
    const cache: RateCache = { base: "USD", rates, fetchedAt: Date.now() };
    await saveCache(cache);
    return cache;
  } catch {
    return null;
  }
}

// Get USD→target rate. Returns 1 for USD, fetches/caches otherwise.
// Returns null if conversion isn't possible (offline + no cache, unsupported currency).
export async function getRate(target: string): Promise<number | null> {
  const t = target.toUpperCase();
  if (t === "USD") return 1;

  const cached = await loadCache();
  if (cached?.rates[t] !== undefined) return cached.rates[t];

  const fresh = await fetchRates();
  if (fresh?.rates[t] !== undefined) return fresh.rates[t];

  return null;
}

// Format USD amount into the active currency using Intl.NumberFormat.
// Falls back to USD if rate fetch fails.
export async function formatCostInCurrency(amountUsd: number): Promise<string> {
  const currency = await activeCurrency();
  const rate = await getRate(currency);

  if (rate === null) {
    // Conversion failed — show USD with code suffix
    return formatNumber(amountUsd, "USD");
  }
  return formatNumber(amountUsd * rate, currency);
}

function formatNumber(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      minimumFractionDigits: amount >= 1 ? 2 : 3,
      maximumFractionDigits: amount >= 1 ? 2 : 4,
    }).format(amount);
  } catch {
    // Unknown currency code → plain number + code suffix
    return `${amount.toFixed(amount >= 1 ? 2 : 4)} ${currency}`;
  }
}

// Synchronous formatter used in render paths (must not block on I/O).
// Uses already-loaded cache; if no cache yet, falls back to USD.
export function formatCostSync(amountUsd: number, currency: string, rate: number): string {
  const converted = amountUsd * rate;
  return formatNumber(converted, currency);
}

// Snapshot of the active currency + rate for synchronous use during render.
// Call once at startup; pass to components.
export interface CurrencySnapshot {
  code: string;
  rate: number; // USD → code
  source: "auto" | "config" | "fallback";
}

export async function loadCurrencySnapshot(): Promise<CurrencySnapshot> {
  const cfg = await getConfig();
  let code: string;
  let source: CurrencySnapshot["source"];
  if (cfg.currency) {
    code = cfg.currency.toUpperCase();
    source = "config";
  } else {
    code = detectCurrency();
    source = "auto";
  }
  const rate = await getRate(code);
  if (rate === null) {
    return { code: "USD", rate: 1, source: "fallback" };
  }
  return { code, rate, source };
}
