import { resolve } from "node:path";
import type { FilterOptions, Session, Project } from "../types.js";

export function parseTimeRange(input: string): { since: Date; until: Date } {
  const now = new Date();
  const until = now;

  const lower = input.toLowerCase().trim();

  if (lower === "today" || lower === "1d") {
    const since = new Date(now);
    since.setHours(0, 0, 0, 0);
    return { since, until };
  }

  if (lower === "week" || lower === "7d" || lower === "7 days") {
    const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return { since, until };
  }

  if (lower === "month" || lower === "30d" || lower === "30 days") {
    const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    return { since, until };
  }

  if (lower === "year" || lower === "1y" || lower === "365d") {
    const since = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
    return { since, until };
  }

  if (lower === "all" || lower === "*" || lower === "forever") {
    return { since: new Date(0), until };
  }

  // "3 days", "2 weeks", "1 month", "6 months", "1 year"
  const relMatch = lower.match(/^(\d+)\s*(days?|weeks?|months?|hours?|years?)$/);
  if (relMatch) {
    const num = parseInt(relMatch[1]!, 10);
    const unit = relMatch[2]!;
    let ms = 0;
    if (unit.startsWith("hour")) ms = num * 60 * 60 * 1000;
    else if (unit.startsWith("day")) ms = num * 24 * 60 * 60 * 1000;
    else if (unit.startsWith("week")) ms = num * 7 * 24 * 60 * 60 * 1000;
    else if (unit.startsWith("month")) ms = num * 30 * 24 * 60 * 60 * 1000;
    else if (unit.startsWith("year")) ms = num * 365 * 24 * 60 * 60 * 1000;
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
  tagsGetter?: (sessionId: string) => string[],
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
      if (haystack.includes(q)) return true;
      // Also match against session tags if a getter is provided
      if (tagsGetter) {
        const tags = tagsGetter(s.sessionId);
        if (tags.some((tag) => tag.toLowerCase().includes(q))) return true;
      }
      return false;
    }

    return true;
  });
}

export function getFilterLabel(since: string): string {
  const lower = since.toLowerCase().trim();
  if (lower === "today" || lower === "1d") return "Today";
  if (lower === "week" || lower === "7d" || lower === "7 days")
    return "Last 7 Days";
  if (lower === "month" || lower === "30d" || lower === "30 days")
    return "Last 30 Days";
  if (lower === "3 months" || lower === "90 days") return "Last 3 Months";
  if (lower === "6 months" || lower === "180 days") return "Last 6 Months";
  if (lower === "year" || lower === "1y" || lower === "365 days")
    return "Last Year";
  if (lower === "all" || lower === "*" || lower === "forever") return "All Time";
  return `Since ${since}`;
}

// Cyclable preset list for the 1/3 step keys in the dashboard
export const PERIOD_CYCLE: string[] = [
  "today",
  "7 days",
  "30 days",
  "3 months",
  "6 months",
  "1 year",
  "all",
];

export function defaultPeriodIndex(): number {
  return 1; // 7 days
}

export function nextPeriod(currentIndex: number, dir: 1 | -1): number {
  const next = currentIndex + dir;
  if (next < 0) return 0;
  if (next >= PERIOD_CYCLE.length) return PERIOD_CYCLE.length - 1;
  return next;
}

// Filter projects to only those matching the given cwd.
// Used by --here to scope rvu to the current working directory's project.
//
// Strategy: find all projects where cwd is the project path or is inside
// it, then keep only the most specific match (longest originalPath). This
// prevents `~` from matching everything.
export function filterByHere(projects: Project[], cwd: string): Project[] {
  const resolved = resolve(cwd);

  // First, check for an exact match — most common case.
  const exact = projects.filter(
    (p) => resolve(p.originalPath) === resolved,
  );
  if (exact.length > 0) return exact;

  // No exact match — cwd is a subdirectory of one or more projects.
  // Keep only the deepest (most specific) parent project.
  const parents = projects
    .filter((p) => resolved.startsWith(resolve(p.originalPath) + "/"))
    .sort((a, b) => b.originalPath.length - a.originalPath.length);

  if (parents.length === 0) return [];

  // All projects at the same depth as the deepest match.
  const deepest = parents[0]!.originalPath.length;
  return parents.filter((p) => p.originalPath.length === deepest);
}

// Filter projects by scope mode (work/personal/all).
// A project is "personal" if its originalPath contains any of the patterns
// (case-insensitive substring match).
export function filterByScope(
  projects: Project[],
  mode: "work" | "all" | "personal",
  patterns: string[],
): Project[] {
  if (mode === "all") return projects;
  const isPersonal = (p: Project) =>
    patterns.some((pat) =>
      p.originalPath.toLowerCase().includes(pat.toLowerCase()),
    );
  return mode === "personal"
    ? projects.filter(isPersonal)
    : projects.filter((p) => !isPersonal(p));
}
