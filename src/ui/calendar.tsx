import React from "react";
import { Box, Text } from "ink";
import type { DayStats, HeatmapMetric } from "../data/aggregation.js";
import { metricValue, METRIC_LABELS } from "../data/aggregation.js";
import type { ActivityCategory } from "../data/classifier.js";
import {
  ACCENT,
  ACCENT_SOFT,
  MUTED,
  GOLD,
  DIM_BAR,
  CATEGORY_COLORS,
  gradientColor,
  c,
} from "./theme.js";
import { formatCost, formatTokens } from "./format.js";

// Map a weekday (0=Sun) to label
const WEEKDAY_LABELS = ["", "Mon", "", "Wed", "", "Fri", ""];
const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

// Generate an array of Sundays (week-start dates) spanning `weeks` back from today
function buildWeeks(weeks: number): Date[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Find the most recent Sunday (or today if today is Sunday)
  const lastSunday = new Date(today);
  lastSunday.setDate(today.getDate() - today.getDay());

  const result: Date[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const d = new Date(lastSunday);
    d.setDate(lastSunday.getDate() - i * 7);
    result.push(d);
  }
  return result;
}

function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = (d.getMonth() + 1).toString().padStart(2, "0");
  const day = d.getDate().toString().padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Value → gradient-colour step. For non-activity metrics only.
// Log-ish scaling so rare big days don't wash everything out.
function cellColor(
  value: number,
  max: number,
  metric: HeatmapMetric,
  primaryActivity: ActivityCategory | null,
): string {
  if (metric === "primaryActivity") {
    if (!primaryActivity) return DIM_BAR;
    return CATEGORY_COLORS[primaryActivity];
  }
  if (value <= 0 || max <= 0) return DIM_BAR;
  // Log scaling: emphasises moderate values, prevents outliers from
  // making everything else look empty
  const scaled = Math.log1p(value) / Math.log1p(max);
  return gradientColor(Math.min(1, Math.max(0.08, scaled)));
}

function formatMetricValue(v: number, metric: HeatmapMetric): string {
  switch (metric) {
    case "cost":
      return formatCost(v);
    case "turns":
    case "sessions":
    case "projects":
      return v.toString();
    case "cacheHitPct":
      return `${v.toFixed(0)}%`;
    case "inputTokens":
    case "outputTokens":
    case "cacheReadTokens":
    case "totalTokens":
      return formatTokens(v);
    case "primaryActivity":
      return v > 0 ? "—" : "—";
  }
}

export function CalendarHeatmap({
  byDay,
  metric,
  weeks,
  width,
  height,
  compact = false,
}: {
  byDay: Map<string, DayStats>;
  metric: HeatmapMetric;
  weeks: number;
  width: number;
  height: number;
  // When true, suppress the legend and hint rows (used when embedded in trends)
  compact?: boolean;
}) {
  // Fit weeks into width: 2 chars per cell (cell + space), plus ~6 for weekday labels
  const charsPerWeek = 2;
  const labelWidth = 5;
  const maxWeeks = Math.max(6, Math.floor((width - labelWidth - 4) / charsPerWeek));
  const visibleWeeks = Math.min(weeks, maxWeeks);

  const weekStarts = buildWeeks(visibleWeeks);

  // Find max value for colour scaling
  let maxValue = 0;
  let totalValue = 0;
  let daysWithActivity = 0;
  for (const week of weekStarts) {
    for (let dow = 0; dow < 7; dow++) {
      const d = new Date(week);
      d.setDate(week.getDate() + dow);
      if (d > new Date()) continue;
      const stats = byDay.get(dateKey(d));
      if (!stats) continue;
      const v = metricValue(stats, metric);
      if (v > maxValue) maxValue = v;
      if (v > 0) daysWithActivity++;
      totalValue += v;
    }
  }

  // Build month-label row (one label per week where the month starts)
  const monthRow: { col: number; label: string }[] = [];
  let lastMonth = -1;
  for (let i = 0; i < weekStarts.length; i++) {
    const w = weekStarts[i]!;
    if (w.getMonth() !== lastMonth) {
      lastMonth = w.getMonth();
      monthRow.push({ col: i, label: MONTH_LABELS[lastMonth]! });
    }
  }

  const today = new Date();
  today.setHours(23, 59, 59, 999);

  return (
    <Box flexDirection="column" width={width} height={height}>
      {/* Header metric line */}
      <Box paddingX={2} paddingY={0}>
        <Text bold color={c(ACCENT_SOFT)}>
          Calendar · {METRIC_LABELS[metric]}
        </Text>
        <Text color={c(MUTED)}>  · {visibleWeeks} weeks</Text>
        <Text color={c(MUTED)}>  · active days: </Text>
        <Text color={c(GOLD)}>{daysWithActivity}</Text>
        <Text color={c(MUTED)}>  · total: </Text>
        <Text color={c(GOLD)}>{formatMetricValue(totalValue, metric)}</Text>
      </Box>

      {/* Month labels row */}
      <Box paddingLeft={labelWidth}>
        <Text color={c(MUTED)}>
          {(() => {
            let s = "";
            let cursor = 0;
            for (const { col, label } of monthRow) {
              const target = col * charsPerWeek;
              if (target > cursor) s += " ".repeat(target - cursor);
              s += label;
              cursor = target + label.length;
            }
            return s;
          })()}
        </Text>
      </Box>

      {/* Seven day rows */}
      {[0, 1, 2, 3, 4, 5, 6].map((dow) => (
        <Box key={dow}>
          <Text color={c(MUTED)}>{(WEEKDAY_LABELS[dow]! + "    ").slice(0, 4)} </Text>
          <Text>
            {weekStarts.map((week, i) => {
              const d = new Date(week);
              d.setDate(week.getDate() + dow);
              const inFuture = d > today;
              if (inFuture) {
                return (
                  <Text key={i} color={c(DIM_BAR)}>
                    {" "}
                    {" "}
                  </Text>
                );
              }
              const stats = byDay.get(dateKey(d));
              const v = stats ? metricValue(stats, metric) : 0;
              const colour = cellColor(
                v,
                maxValue,
                metric,
                stats?.primaryActivity ?? null,
              );
              return (
                <Text key={i}>
                  <Text color={c(colour)}>█</Text>
                  <Text> </Text>
                </Text>
              );
            })}
          </Text>
        </Box>
      ))}

      {/* Legend + hint — hidden in compact mode (embedded in trends) */}
      {!compact && (
        <>
          <Box paddingLeft={labelWidth} marginTop={1}>
            {metric === "primaryActivity" ? (
              <Text color={c(MUTED)}>
                Categories:{" "}
                {(
                  [
                    "code",
                    "debug",
                    "feat",
                    "refactor",
                    "test",
                    "explore",
                    "plan",
                    "agents",
                    "vcs",
                    "build",
                    "deploy",
                    "chat",
                  ] as ActivityCategory[]
                ).map((cat, i, arr) => (
                  <Text key={cat}>
                    <Text color={c(CATEGORY_COLORS[cat])}>█</Text>
                    <Text>{cat}</Text>
                    {i < arr.length - 1 ? <Text>  </Text> : null}
                  </Text>
                ))}
              </Text>
            ) : (
              <Text color={c(MUTED)}>
                less{" "}
                {[0.1, 0.3, 0.5, 0.7, 0.9].map((p, i) => (
                  <Text key={i} color={c(gradientColor(p))}>
                    █{" "}
                  </Text>
                ))}
                more
              </Text>
            )}
          </Box>

          <Box paddingLeft={labelWidth} marginTop={1}>
            <Text color={c(MUTED)}>
              <Text bold color={c(ACCENT_SOFT)}>m</Text> next metric{"  "}
              <Text bold color={c(ACCENT_SOFT)}>M</Text> prev metric{"  "}
              <Text bold color={c(ACCENT_SOFT)}>1/2/3</Text> 3/6/12 months{"  "}
              <Text bold color={c(ACCENT_SOFT)}>c / Esc</Text> back
            </Text>
          </Box>
        </>
      )}
    </Box>
  );
}

// Sanity usage to satisfy tsc's unused-import check (ACCENT imported for future)
void ACCENT;
