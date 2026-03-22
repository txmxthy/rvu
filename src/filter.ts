import type { FilterOptions, Session } from "./types.js";

export function parseTimeRange(input: string): { since: Date; until: Date } {
  const now = new Date();
  const until = now;

  const lower = input.toLowerCase().trim();

  if (lower === "today") {
    const since = new Date(now);
    since.setHours(0, 0, 0, 0);
    return { since, until };
  }

  if (lower === "week" || lower === "7d") {
    const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return { since, until };
  }

  if (lower === "month" || lower === "30d") {
    const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    return { since, until };
  }

  // "3 days", "2 weeks", "1 month"
  const relMatch = lower.match(/^(\d+)\s*(days?|weeks?|months?|hours?)$/);
  if (relMatch) {
    const num = parseInt(relMatch[1]!, 10);
    const unit = relMatch[2]!;
    let ms = 0;
    if (unit.startsWith("hour")) ms = num * 60 * 60 * 1000;
    else if (unit.startsWith("day")) ms = num * 24 * 60 * 60 * 1000;
    else if (unit.startsWith("week")) ms = num * 7 * 24 * 60 * 60 * 1000;
    else if (unit.startsWith("month")) ms = num * 30 * 24 * 60 * 60 * 1000;
    return { since: new Date(now.getTime() - ms), until };
  }

  // ISO date string
  const parsed = new Date(input);
  if (!isNaN(parsed.getTime())) {
    return { since: parsed, until };
  }

  // Default: 7 days
  return { since: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000), until };
}

export function applyFilters(
  sessions: Session[],
  filter: FilterOptions,
): Session[] {
  return sessions.filter((s) => {
    const modified = new Date(s.modified);
    if (modified < filter.since || modified > filter.until) return false;

    if (filter.branch) {
      const branchLower = filter.branch.toLowerCase();
      if (branchLower.includes("*")) {
        const pattern = branchLower.replace(/\*/g, ".*");
        if (!new RegExp(`^${pattern}$`).test(s.gitBranch.toLowerCase()))
          return false;
      } else {
        if (!s.gitBranch.toLowerCase().includes(branchLower)) return false;
      }
    }

    if (filter.project) {
      const projLower = filter.project.toLowerCase();
      if (!s.projectName.toLowerCase().includes(projLower)) return false;
    }

    if (filter.search) {
      const q = filter.search.toLowerCase();
      const haystack =
        `${s.firstPrompt} ${s.summary} ${s.gitBranch} ${s.projectName}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

export function getFilterLabel(since: string): string {
  const lower = since.toLowerCase().trim();
  if (lower === "today") return "Today";
  if (lower === "week" || lower === "7d" || lower === "7 days")
    return "Last 7 Days";
  if (lower === "month" || lower === "30d" || lower === "30 days")
    return "Last 30 Days";
  return `Since ${since}`;
}
