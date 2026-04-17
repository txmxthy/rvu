// Active currency snapshot — set once at startup via setCurrencySnapshot.
// formatCost is sync because it's used in render paths; conversion stays
// fixed for the lifetime of the process.
let currencyCode = "USD";
let usdRate = 1;

export function setCurrencySnapshot(code: string, rate: number): void {
  currencyCode = code;
  usdRate = rate;
}

export function getCurrencyCode(): string {
  return currencyCode;
}

export function formatCost(cost: number | null): string {
  if (cost === null) return "—";
  const amount = cost * usdRate;
  // Pick decimal places based on magnitude (in the converted currency)
  const minFrac = amount >= 1 ? 2 : 3;
  const maxFrac = amount >= 1 ? 2 : 4;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currencyCode,
      minimumFractionDigits: minFrac,
      maximumFractionDigits: maxFrac,
    }).format(amount);
  } catch {
    return `${amount.toFixed(maxFrac)} ${currencyCode}`;
  }
}

export function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return `${tokens}`;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)}MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(0)}KB`;
  return `${bytes}B`;
}

// Format integer with thousands grouping (e.g. 12345 -> "12,345")
export function formatCount(n: number): string {
  return new Intl.NumberFormat(undefined).format(n);
}

export function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr);
  const now = Date.now();
  const diffMs = now - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);

  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHr < 24) return `${diffHr}h ago`;
  if (diffDay === 1) return "yesterday";
  if (diffDay < 7) return `${diffDay}d ago`;
  if (diffDay < 30)
    return `${Math.floor(diffDay / 7)}w ago`;

  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function formatDuration(startStr: string, endStr: string): string {
  const start = new Date(startStr).getTime();
  const end = new Date(endStr).getTime();
  const diffMin = Math.floor((end - start) / 60000);
  if (diffMin < 1) return "<1m";
  if (diffMin < 60) return `${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function truncate(text: string, maxLen: number): string {
  const clean = text.replace(/\n/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen - 1) + "…";
}

export function shortProjectName(fullPath: string): string {
  const home = process.env.HOME || process.env.USERPROFILE || "";
  if (fullPath === home) return "~";
  const parts = fullPath.replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts.length <= 2) return parts.join("/");
  return parts.slice(-2).join("/");
}

// gradientColor moved to theme.ts
