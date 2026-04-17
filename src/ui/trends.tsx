// Trends view — unified analysis screen combining the calendar heatmap with
// time-series charts, distributions, and stacked breakdowns.
//
// Layout (paned, adapts to terminal width):
//
// ┌─ title bar ──────────────────────────────────────────────────────────┐
// │ ┌─ Calendar Heatmap ──────────────────────────────────────────────┐ │
// │ └─────────────────────────────────────────────────────────────────┘ │
// │ Streak: 8 days   Longest: 23   Cumulative: $124.50                 │
// │ ┌─ Daily sparklines ────┐ ┌─ Hour of day ──┐ ┌─ Day of week ────┐ │
// │ │ Cost  ▁▂▃▅▆█▅▃▂▁      │ │ 09 ██████  24  │ │ Mon ████████ 142 │ │
// │ │ Sess  █▆▄▆█▇█▅▄▃      │ │ 10 ████████ 28 │ │ Tue ██████   124 │ │
// │ │                        │ │ ...            │ │ ...              │ │
// │ └────────────────────────┘ └────────────────┘ └──────────────────┘ │
// │ ┌─ Activity mix ────────────────┐ ┌─ Model mix ──────────────────┐ │
// │ │ Mon 04-08 ████░░ Code ██ Dbg  │ │ Mon 04-08 ████ Opus ██ Son  │ │
// │ │ ...                            │ │ ...                          │ │
// │ └────────────────────────────────┘ └──────────────────────────────┘ │
// └──────────────────────────────────────────────────────────────────────┘

import React, { useMemo } from "react";
import { Box, Text } from "ink";
import type { Project, SessionMetrics } from "../types.js";
import {
  aggregateByDay,
  aggregateByHour,
  aggregateByDayOfWeek,
  computeStreaks,
  cumulativeSeries,
} from "../data/aggregation.js";
import type { DayStats, HeatmapMetric } from "../data/aggregation.js";
import type { ActivityCategory } from "../data/classifier.js";
import { CATEGORY_LABELS } from "../data/classifier.js";
import { Sparkline, HBarChart, StackedHBar } from "./charts.js";
import { CalendarHeatmap } from "./calendar.js";
import {
  ACCENT,
  ACCENT_SOFT,
  MUTED,
  COST,
  HIGHLIGHT,
  SUCCESS,
  CATEGORY_COLORS,
  c,
} from "./theme.js";
import { formatCost } from "./format.js";

export type TrendsMetric = "cost" | "sessions" | "turns" | "totalTokens";

export const TRENDS_METRICS: TrendsMetric[] = [
  "cost",
  "sessions",
  "turns",
  "totalTokens",
];

const METRIC_LABEL: Record<TrendsMetric, string> = {
  cost: "cost",
  sessions: "sessions",
  turns: "turns",
  totalTokens: "tokens",
};

function metricOf(day: DayStats, m: TrendsMetric): number {
  switch (m) {
    case "cost":        return day.cost;
    case "sessions":    return day.sessions;
    case "turns":       return day.turns;
    case "totalTokens": return day.totalTokens;
  }
}

export function nextTrendsMetric(m: TrendsMetric): TrendsMetric {
  const i = TRENDS_METRICS.indexOf(m);
  return TRENDS_METRICS[(i + 1) % TRENDS_METRICS.length]!;
}

function lastNDays(n: number): string[] {
  const keys: string[] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const y = d.getFullYear();
    const m = (d.getMonth() + 1).toString().padStart(2, "0");
    const day = d.getDate().toString().padStart(2, "0");
    keys.push(`${y}-${m}-${day}`);
  }
  return keys;
}

function shortDateLabel(iso: string): string {
  const d = new Date(iso + "T00:00:00");
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]!;
  const m = (d.getMonth() + 1).toString().padStart(2, "0");
  const day = d.getDate().toString().padStart(2, "0");
  return `${dow} ${m}-${day}`;
}

// ============================================================================
// Pane wrapper — bordered section with title
// ============================================================================

function Pane({
  title,
  width,
  children,
}: {
  title: string;
  width: number;
  children: React.ReactNode;
}) {
  return (
    <Box
      flexDirection="column"
      width={width}
      borderStyle="round"
      borderColor={c(MUTED)}
      paddingX={1}
    >
      <Text bold color={c(ACCENT_SOFT)}>
        {title}
      </Text>
      {children}
    </Box>
  );
}

// ============================================================================
// Component
// ============================================================================

export interface TrendsViewProps {
  projects: Project[];
  metricsMap: Map<string, SessionMetrics>;
  metric: TrendsMetric;
  width: number;
  height: number;
  from?: Date;
  to?: Date;
  calendarByDay?: Map<string, DayStats>;
  calendarMetric?: HeatmapMetric;
  calendarLoading?: boolean;
}

export function TrendsView({
  projects,
  metricsMap,
  metric,
  width,
  height,
  from,
  to,
  calendarByDay,
  calendarMetric = "cost",
  calendarLoading = false,
}: TrendsViewProps) {
  const { byDay } = useMemo(
    () => aggregateByDay(projects, metricsMap),
    [projects, metricsMap],
  );

  const effectiveTo = to ?? new Date();
  const effectiveFrom =
    from ?? new Date(effectiveTo.getTime() - 29 * 24 * 60 * 60 * 1000);

  const days30 = useMemo(() => lastNDays(30), []);
  const series30 = days30.map((k) => byDay.get(k) ?? nullDayStats(k));

  const costSeries = series30.map((d) => d.cost);
  const sessionsSeries = series30.map((d) => d.sessions);

  const streaks = useMemo(() => computeStreaks(byDay), [byDay]);
  const cumulative = useMemo(
    () => cumulativeSeries(byDay, { from: effectiveFrom, to: effectiveTo }),
    [byDay, effectiveFrom.getTime(), effectiveTo.getTime()],
  );
  const cumulativeTotal =
    cumulative.length > 0 ? cumulative[cumulative.length - 1]!.cost : 0;

  const hourSlots = useMemo(
    () => aggregateByHour(projects, metricsMap),
    [projects, metricsMap],
  );
  const dowSlots = useMemo(
    () => aggregateByDayOfWeek(projects, metricsMap),
    [projects, metricsMap],
  );

  const days14 = useMemo(() => lastNDays(14), []);
  const activityRows = days14.map((k) => {
    const d = byDay.get(k);
    const segments = d
      ? activityCategories(d).map((cat) => ({
          label: CATEGORY_LABELS[cat],
          value: d.activityTurns[cat] ?? 0,
          colour: CATEGORY_COLORS[cat],
        }))
      : [];
    return { label: shortDateLabel(k), segments };
  });

  const modelRows = days14.map((k) => {
    const d = byDay.get(k);
    const entries = d ? Object.entries(d.modelCalls) : [];
    const top = entries.sort((a, b) => b[1] - a[1]).slice(0, 4);
    const segments = top.map(([name, v], idx) => ({
      label: name,
      value: v,
      colour: MODEL_PALETTE[idx % MODEL_PALETTE.length]!,
    }));
    return { label: shortDateLabel(k), segments };
  });

  const primaryMetricLabel = METRIC_LABEL[metric];
  const primarySeries = useMemo(
    () => series30.map((d) => metricOf(d, metric)),
    [series30, metric],
  );

  const hourChartRows = hourSlots
    .filter((h) => h.turns > 0 || h.sessions > 0)
    .map((h) => ({
      label: `${h.hour.toString().padStart(2, "0")}:00`,
      value: h.turns || h.sessions,
      format: (v: number) => v.toString(),
    }));

  const dowChartRows = dowSlots.map((d) => ({
    label: d.label,
    value: d.turns || d.sessions,
    format: (v: number) => v.toString(),
  }));

  const contentWidth = Math.max(40, width - 2);
  // Determine how many weeks the calendar can fit
  const calendarWeeks = Math.max(6, Math.min(26, Math.floor((contentWidth - 10) / 2)));
  // Column widths for the 3-pane middle row
  const thirdW = Math.floor(contentWidth / 3);
  // Column widths for the 2-pane bottom row
  const halfW = Math.floor(contentWidth / 2);

  return (
    <Box
      flexDirection="column"
      width={width}
      height={height}
      overflowY="hidden"
    >
      {/* Title bar */}
      <Box paddingX={1}>
        <Text bold color={c(ACCENT)}>
          ◉ Trends
        </Text>
        <Text color={c(MUTED)}> · chart: </Text>
        <Text color={c(HIGHLIGHT)}>{primaryMetricLabel}</Text>
        <Text color={c(MUTED)}> · </Text>
        <Text color={c(MUTED)}>
          <Text bold color={c(ACCENT_SOFT)}>m</Text> chart metric{"  "}
          <Text bold color={c(ACCENT_SOFT)}>M</Text> heatmap metric{"  "}
          <Text bold color={c(ACCENT_SOFT)}>1/3</Text> period{"  "}
          <Text bold color={c(ACCENT_SOFT)}>Esc</Text> back
        </Text>
      </Box>

      {/* Calendar heatmap — full width, in a pane */}
      {calendarLoading ? (
        <Pane title="Calendar" width={contentWidth}>
          <Text color={c(MUTED)}>Loading…</Text>
        </Pane>
      ) : calendarByDay && calendarByDay.size > 0 ? (
        <Box
          flexDirection="column"
          width={contentWidth}
          borderStyle="round"
          borderColor={c(MUTED)}
          paddingX={1}
        >
          <CalendarHeatmap
            byDay={calendarByDay}
            metric={calendarMetric}
            weeks={calendarWeeks}
            width={contentWidth - 4}
            height={12}
            compact={true}
          />
        </Box>
      ) : null}

      {/* Stats line: streak + cumulative */}
      <Box paddingX={1}>
        <Text>
          <Text color={c(MUTED)}>Streak </Text>
          <Text bold color={c(SUCCESS)}>
            {streaks.current}d
          </Text>
          <Text color={c(MUTED)}>   Longest </Text>
          <Text bold>{streaks.longest}d</Text>
          <Text color={c(MUTED)}>   Cumulative </Text>
          <Text bold color={c(COST)}>
            {formatCost(cumulativeTotal)}
          </Text>
        </Text>
      </Box>

      {/* Row 1: Sparklines | Hour of day | Day of week */}
      <Box flexDirection="row">
        <Pane title={`Daily ${primaryMetricLabel} (30d)`} width={thirdW}>
          <Text color={c(MUTED)}>
            total:{" "}
            <Text color={c(COST)}>
              {metric === "cost"
                ? formatCost(primarySeries.reduce((a, b) => a + b, 0))
                : primarySeries.reduce((a, b) => a + b, 0).toLocaleString()}
            </Text>
          </Text>
          <Sparkline values={primarySeries} width={Math.max(8, thirdW - 4)} />
          {metric !== "sessions" && (
            <>
              <Text color={c(MUTED)}>
                sessions:{" "}
                <Text color={c(HIGHLIGHT)}>
                  {sessionsSeries.reduce((a, b) => a + b, 0)}
                </Text>
              </Text>
              <Sparkline
                values={sessionsSeries}
                width={Math.max(8, thirdW - 4)}
                colour="mono"
                colourValue={HIGHLIGHT}
              />
            </>
          )}
          {metric !== "cost" && (
            <>
              <Text color={c(MUTED)}>
                cost:{" "}
                <Text color={c(COST)}>
                  {formatCost(costSeries.reduce((a, b) => a + b, 0))}
                </Text>
              </Text>
              <Sparkline
                values={costSeries}
                width={Math.max(8, thirdW - 4)}
                colour="mono"
                colourValue={COST}
              />
            </>
          )}
        </Pane>

        <Pane title="Hour of day" width={thirdW}>
          {hourChartRows.length > 0 ? (
            <HBarChart
              rows={hourChartRows}
              width={Math.max(20, thirdW - 4)}
              labelWidth={5}
              valueWidth={4}
            />
          ) : (
            <Text color={c(MUTED)}>—</Text>
          )}
        </Pane>

        <Pane title="Day of week" width={thirdW}>
          <HBarChart
            rows={dowChartRows}
            width={Math.max(20, thirdW - 4)}
            labelWidth={4}
            valueWidth={4}
          />
        </Pane>
      </Box>

      {/* Row 2: Activity mix | Model mix */}
      <Box flexDirection="row">
        <Pane title="Activity mix" width={halfW}>
          <StackedHBar
            rows={activityRows}
            barWidth={Math.max(10, halfW - 16)}
            labelWidth={10}
            mode="per-row"
            showLegend={true}
          />
        </Pane>

        {modelRows.some((r) => r.segments.length > 0) ? (
          <Pane title="Model mix" width={halfW}>
            <StackedHBar
              rows={modelRows}
              barWidth={Math.max(10, halfW - 16)}
              labelWidth={10}
              mode="per-row"
              showLegend={true}
            />
          </Pane>
        ) : (
          <Pane title="Model mix" width={halfW}>
            <Text color={c(MUTED)}>—</Text>
          </Pane>
        )}
      </Box>
    </Box>
  );
}

// ============================================================================
// Helpers
// ============================================================================

function nullDayStats(date: string): DayStats {
  return {
    date,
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
}

const CATEGORY_ORDER: ActivityCategory[] = [
  "code", "debug", "feat", "refactor", "test", "explore",
  "plan", "agents", "vcs", "build", "deploy", "chat", "misc",
];

function activityCategories(d: DayStats): ActivityCategory[] {
  return CATEGORY_ORDER.filter((cat) => (d.activityTurns[cat] ?? 0) > 0);
}

const MODEL_PALETTE: string[] = [
  "#8B5BF5", "#5BE0F5", "#F5945B", "#7BF5C2", "#F5D45B",
];

void ACCENT;
