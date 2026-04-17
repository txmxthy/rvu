// Per-day aggregates across all sessions — used by the calendar heatmap,
// the status CLI, and the trends view.
// Builds sparse maps indexed by YYYY-MM-DD so consumers can look up a day.

import type { Project, SessionMetrics } from "../types.js";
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
  // Per-category turn counts (keys are ActivityCategory).
  // Used by the trends view's activity-mix chart.
  activityTurns: Record<string, number>;
  // Per-model call counts (keys are short model names).
  modelCalls: Record<string, number>;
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
        activityTurns: {},
        modelCalls: {},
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
          day.activityTurns[a.category] =
            (day.activityTurns[a.category] ?? 0) + a.turns;
        }

        // Per-model calls for trends model-mix chart
        for (const mb of m.models) {
          day.modelCalls[mb.model] = (day.modelCalls[mb.model] ?? 0) + mb.calls;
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

// ============================================================================
// Overview stats — aggregate across the current filter window
// ============================================================================

export interface OverviewStats {
  totalCost: number;
  totalCalls: number;
  totalSessions: number;
  totalInput: number;
  totalOutput: number;
  totalCacheRead: number;
  totalCacheWrite: number;
  cacheHitPct: number;
  coveredSessions: number;
  // Per-day cost series from the period's from-day to to-day (inclusive),
  // filling zero-days. Used by the Overview sparkline and status CLI.
  dailyCostSeries: number[];
}

export function computeOverview(
  projects: Project[],
  metricsMap: Map<string, SessionMetrics>,
  range?: { from: Date; to: Date },
): OverviewStats {
  let totalCost = 0;
  let totalCalls = 0;
  let totalSessions = 0;
  let totalInput = 0;
  let totalOutput = 0;
  let totalCacheRead = 0;
  let totalCacheWrite = 0;
  let coveredSessions = 0;

  for (const p of projects) {
    for (const s of p.sessions) {
      totalSessions++;
      const m = metricsMap.get(s.sessionId);
      if (!m) continue;
      coveredSessions++;
      totalCost += m.totalCost;
      for (const mb of m.models) totalCalls += mb.calls;
      totalInput += m.totalInputTokens;
      totalOutput += m.totalOutputTokens;
      totalCacheRead += m.totalCacheReadTokens;
      totalCacheWrite += m.totalCacheWriteTokens;
    }
  }

  const denom = totalInput + totalCacheRead;
  const cacheHitPct = denom > 0 ? (totalCacheRead / denom) * 100 : 0;

  const dailyCostSeries = buildDailyCostSeries(projects, metricsMap, range);

  return {
    totalCost,
    totalCalls,
    totalSessions,
    totalInput,
    totalOutput,
    totalCacheRead,
    totalCacheWrite,
    cacheHitPct,
    coveredSessions,
    dailyCostSeries,
  };
}

// Inclusive list of YYYY-MM-DD keys from `from` to `to`.
function enumerateDays(from: Date, to: Date): string[] {
  const keys: string[] = [];
  const start = new Date(from);
  start.setHours(0, 0, 0, 0);
  const end = new Date(to);
  end.setHours(0, 0, 0, 0);
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    keys.push(toDateKey(d));
  }
  return keys;
}

function buildDailyCostSeries(
  projects: Project[],
  metricsMap: Map<string, SessionMetrics>,
  range?: { from: Date; to: Date },
): number[] {
  const { byDay, range: autoRange } = aggregateByDay(projects, metricsMap);
  if (byDay.size === 0) return [];
  const from = range?.from ?? autoRange.from;
  const to = range?.to ?? autoRange.to;
  const keys = enumerateDays(from, to);
  return keys.map((k) => byDay.get(k)?.cost ?? 0);
}

// ============================================================================
// Hour-of-day and day-of-week distributions (for trends)
// ============================================================================

export interface HourSlot {
  hour: number; // 0..23
  turns: number;
  cost: number;
  sessions: number;
}

// Distributes session activity across the 24 hours of the day, using the
// session's modified timestamp (local time). We don't have per-turn
// timestamps in the cached metrics, so each session contributes as a single
// burst into its most-recent hour. It's a reasonable proxy for "when do I
// code" until we decide to walk every JSONL for per-message stamps.
export function aggregateByHour(
  projects: Project[],
  metricsMap: Map<string, SessionMetrics>,
): HourSlot[] {
  const slots: HourSlot[] = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    turns: 0,
    cost: 0,
    sessions: 0,
  }));
  for (const p of projects) {
    for (const s of p.sessions) {
      const d = new Date(s.modified);
      const h = d.getHours();
      const slot = slots[h]!;
      slot.sessions++;
      const m = metricsMap.get(s.sessionId);
      if (m) {
        slot.turns += m.turns;
        slot.cost += m.totalCost;
      }
    }
  }
  return slots;
}

export interface DowSlot {
  dow: number; // 0=Sun..6=Sat
  label: string;
  turns: number;
  cost: number;
  sessions: number;
}

const DOW_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function aggregateByDayOfWeek(
  projects: Project[],
  metricsMap: Map<string, SessionMetrics>,
): DowSlot[] {
  const slots: DowSlot[] = Array.from({ length: 7 }, (_, dow) => ({
    dow,
    label: DOW_LABELS[dow]!,
    turns: 0,
    cost: 0,
    sessions: 0,
  }));
  for (const p of projects) {
    for (const s of p.sessions) {
      const d = new Date(s.modified);
      const slot = slots[d.getDay()]!;
      slot.sessions++;
      const m = metricsMap.get(s.sessionId);
      if (m) {
        slot.turns += m.turns;
        slot.cost += m.totalCost;
      }
    }
  }
  return slots;
}

// ============================================================================
// Streaks and cumulative series (for trends)
// ============================================================================

export interface StreakInfo {
  current: number; // consecutive days up to today with ≥1 session
  longest: number; // longest streak anywhere in byDay
}

export function computeStreaks(byDay: Map<string, DayStats>): StreakInfo {
  if (byDay.size === 0) return { current: 0, longest: 0 };

  // Convert active-day keys to a Set for O(1) lookup
  const active = new Set<string>();
  for (const [key, day] of byDay) {
    if (day.sessions > 0) active.add(key);
  }

  // Current streak: walk backwards from today until we hit a non-active day.
  // Today counts even if empty — but starting streak only if today is active.
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let current = 0;
  const cursor = new Date(today);
  while (active.has(toDateKey(cursor))) {
    current++;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Longest: sort keys ascending and scan for the longest run where each
  // subsequent key is the next calendar day.
  const sorted = [...active].sort();
  let longest = 0;
  let run = 0;
  let prevTs: number | null = null;
  for (const key of sorted) {
    const d = new Date(key + "T00:00:00");
    const ts = d.getTime();
    if (prevTs !== null && ts - prevTs === 24 * 60 * 60 * 1000) {
      run++;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
    prevTs = ts;
  }

  return { current, longest };
}

export interface CumulativePoint {
  date: string;
  cost: number; // cumulative sum up to and including this day
}

export function cumulativeSeries(
  byDay: Map<string, DayStats>,
  range?: { from: Date; to: Date },
): CumulativePoint[] {
  if (byDay.size === 0) return [];
  let from = range?.from;
  let to = range?.to;
  if (!from || !to) {
    const sorted = [...byDay.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    from = from ?? new Date(sorted[0]!.date + "T00:00:00");
    to = to ?? new Date(sorted[sorted.length - 1]!.date + "T00:00:00");
  }
  const keys = enumerateDays(from, to);
  const out: CumulativePoint[] = [];
  let running = 0;
  for (const key of keys) {
    running += byDay.get(key)?.cost ?? 0;
    out.push({ date: key, cost: running });
  }
  return out;
}
