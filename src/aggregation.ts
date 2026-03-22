// Per-day aggregates across all sessions — used by the calendar heatmap.
// Builds sparse maps indexed by YYYY-MM-DD so consumers can look up a day.

import type {
  Session,
  Project,
  SessionMetrics,
} from "./types.js";
import type { ActivityCategory } from "./classifier.js";

export interface DayStats {
  date: string;            // YYYY-MM-DD
  sessions: number;        // distinct sessions modified that day
  turns: number;           // sum of turn counts (requires metrics)
  cost: number;            // sum of costs (requires metrics)
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  cacheHitPct: number;     // weighted mean
  projects: number;        // distinct project paths
  primaryActivity: ActivityCategory | null;
}

function toDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = (d.getMonth() + 1).toString().padStart(2, "0");
  const day = d.getDate().toString().padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function dayKeyOf(iso: string): string {
  return toDateKey(new Date(iso));
}

export interface AggregationOutput {
  byDay: Map<string, DayStats>;
  range: { from: Date; to: Date };
}

export function aggregateByDay(
  projects: Project[],
  metricsMap: Map<string, SessionMetrics>,
): AggregationOutput {
  const byDay = new Map<string, DayStats>();
  const projectSets = new Map<string, Set<string>>();
  const activityTotals = new Map<string, Map<ActivityCategory, number>>();

  let minDate: Date | null = null;
  let maxDate: Date | null = null;

  const touchDay = (key: string, date: Date): DayStats => {
    let existing = byDay.get(key);
    if (!existing) {
      existing = {
        date: key,
        sessions: 0,
        turns: 0,
        cost: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        totalTokens: 0,
        cacheHitPct: 0,
        projects: 0,
        primaryActivity: null,
      };
      byDay.set(key, existing);
      projectSets.set(key, new Set());
      activityTotals.set(key, new Map());
    }
    if (!minDate || date < minDate) minDate = date;
    if (!maxDate || date > maxDate) maxDate = date;
    return existing;
  };

  for (const project of projects) {
    for (const session of project.sessions) {
      const date = new Date(session.modified);
      const key = toDateKey(date);
      const day = touchDay(key, date);

      day.sessions++;
      projectSets.get(key)!.add(project.originalPath);

      const m = metricsMap.get(session.sessionId);
      if (m) {
        day.turns += m.turns;
        day.cost += m.totalCost;
        day.inputTokens += m.totalInputTokens;
        day.outputTokens += m.totalOutputTokens;
        day.cacheReadTokens += m.totalCacheReadTokens;
        day.totalTokens +=
          m.totalInputTokens + m.totalOutputTokens + m.totalCacheReadTokens;

        // Activity totals for primary activity resolution
        const actMap = activityTotals.get(key)!;
        for (const a of m.activities) {
          actMap.set(a.category, (actMap.get(a.category) ?? 0) + a.turns);
        }
      }
    }
  }

  // Derive projects count and primary activity
  for (const [key, day] of byDay) {
    day.projects = projectSets.get(key)?.size ?? 0;
    const actMap = activityTotals.get(key);
    if (actMap && actMap.size > 0) {
      let best: [ActivityCategory, number] | null = null;
      for (const [cat, count] of actMap) {
        if (!best || count > best[1]) best = [cat, count];
      }
      day.primaryActivity = best?.[0] ?? null;
    }
    // Weighted cache hit: cacheRead / (input + cacheRead)
    const denom = day.inputTokens + day.cacheReadTokens;
    day.cacheHitPct = denom > 0 ? (day.cacheReadTokens / denom) * 100 : 0;
  }

  return {
    byDay,
    range: {
      from: minDate ?? new Date(),
      to: maxDate ?? new Date(),
    },
  };
}

export type HeatmapMetric =
  | "cost"
  | "turns"
  | "sessions"
  | "inputTokens"
  | "outputTokens"
  | "cacheReadTokens"
  | "totalTokens"
  | "projects"
  | "cacheHitPct"
  | "primaryActivity";

export const HEATMAP_METRICS: HeatmapMetric[] = [
  "cost",
  "turns",
  "sessions",
  "totalTokens",
  "inputTokens",
  "outputTokens",
  "cacheReadTokens",
  "projects",
  "cacheHitPct",
  "primaryActivity",
];

export const METRIC_LABELS: Record<HeatmapMetric, string> = {
  cost: "cost",
  turns: "turns",
  sessions: "sessions",
  inputTokens: "input tokens",
  outputTokens: "output tokens",
  cacheReadTokens: "cache-read tokens",
  totalTokens: "total tokens",
  projects: "distinct projects",
  cacheHitPct: "cache-hit %",
  primaryActivity: "primary activity",
};

export function metricValue(day: DayStats, metric: HeatmapMetric): number {
  switch (metric) {
    case "cost":            return day.cost;
    case "turns":           return day.turns;
    case "sessions":        return day.sessions;
    case "inputTokens":     return day.inputTokens;
    case "outputTokens":    return day.outputTokens;
    case "cacheReadTokens": return day.cacheReadTokens;
    case "totalTokens":     return day.totalTokens;
    case "projects":        return day.projects;
    case "cacheHitPct":     return day.cacheHitPct;
    case "primaryActivity": return day.primaryActivity ? 1 : 0;
  }
}

export function nextMetric(m: HeatmapMetric): HeatmapMetric {
  const idx = HEATMAP_METRICS.indexOf(m);
  return HEATMAP_METRICS[(idx + 1) % HEATMAP_METRICS.length]!;
}

export function prevMetric(m: HeatmapMetric): HeatmapMetric {
  const idx = HEATMAP_METRICS.indexOf(m);
  return HEATMAP_METRICS[
    (idx - 1 + HEATMAP_METRICS.length) % HEATMAP_METRICS.length
  ]!;
}
