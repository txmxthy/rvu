import type { Project, Session, SessionMetrics } from "../types.js";

export type SortMode = "recent" | "count" | "cost" | "alpha";

export const SORT_MODES: SortMode[] = ["recent", "count", "cost", "alpha"];

export const SORT_LABELS: Record<SortMode, string> = {
  recent: "recent",
  count: "count",
  cost: "cost",
  alpha: "a–z",
};

export function nextSortMode(current: SortMode): SortMode {
  const idx = SORT_MODES.indexOf(current);
  return SORT_MODES[(idx + 1) % SORT_MODES.length]!;
}

export function sortProjects(
  projects: Project[],
  mode: SortMode,
  metricsMap?: Map<string, SessionMetrics>,
  pinnedIds?: Set<string>,
): Project[] {
  // Sort sessions within each project first
  const sorted = projects.map((p) => ({
    ...p,
    sessions: sortSessions(p.sessions, mode, metricsMap, pinnedIds),
  }));

  // Then sort projects
  return [...sorted].sort((a, b) => {
    switch (mode) {
      case "recent": {
        const aT = new Date(a.sessions[0]?.modified ?? 0).getTime();
        const bT = new Date(b.sessions[0]?.modified ?? 0).getTime();
        return bT - aT;
      }
      case "count":
        return b.sessions.length - a.sessions.length;
      case "cost": {
        const aCost = projectCost(a, metricsMap);
        const bCost = projectCost(b, metricsMap);
        return bCost - aCost;
      }
      case "alpha":
        return a.name.localeCompare(b.name);
    }
  });
}

function sortSessions(
  sessions: Session[],
  mode: SortMode,
  metricsMap?: Map<string, SessionMetrics>,
  pinnedIds?: Set<string>,
): Session[] {
  const list = [...sessions];
  switch (mode) {
    case "recent":
    case "count":
      list.sort(
        (a, b) =>
          new Date(b.modified).getTime() - new Date(a.modified).getTime(),
      );
      break;
    case "cost":
      list.sort(
        (a, b) =>
          (metricsMap?.get(b.sessionId)?.totalCost ?? 0) -
          (metricsMap?.get(a.sessionId)?.totalCost ?? 0),
      );
      break;
    case "alpha":
      list.sort((a, b) => {
        const an = (a.summary || a.firstPrompt || a.sessionId).toLowerCase();
        const bn = (b.summary || b.firstPrompt || b.sessionId).toLowerCase();
        return an.localeCompare(bn);
      });
      break;
  }
  if (pinnedIds && pinnedIds.size > 0) {
    const pinned = list.filter((s) => pinnedIds.has(s.sessionId));
    const rest = list.filter((s) => !pinnedIds.has(s.sessionId));
    return [...pinned, ...rest];
  }
  return list;
}

function projectCost(
  project: Project,
  metricsMap?: Map<string, SessionMetrics>,
): number {
  if (!metricsMap) return 0;
  let sum = 0;
  for (const s of project.sessions) {
    sum += metricsMap.get(s.sessionId)?.totalCost ?? 0;
  }
  return sum;
}
