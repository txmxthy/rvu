// Reusable compact chart primitives for the terminal.
// Drawn with Unicode block characters and the aurora gradient from theme.ts.
//
// Design goals:
//   - Inline-friendly — fit into the existing Overview banner
//   - No external deps, pure Ink <Text/>
//   - Gracefully handle empty / all-zero / single-value data

import React from "react";
import { Box, Text } from "ink";
import { c, DIM_BAR, MUTED, gradientColor } from "./theme.js";

// Eighth-block characters form a 0..8 bar scale; the empty cell gets a dim
// character so the series still has a visible baseline.
const SPARK_CHARS = [" ", "▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];

export interface SparklineProps {
  values: number[];
  // Optional fixed width — renders at most `width` points (takes the tail).
  width?: number;
  // If true, uses 0 as the baseline; otherwise uses min(values).
  // Default true, matches the "last-N-days cost" use case.
  baselineZero?: boolean;
  // Colour mode: "gradient" paints each cell along the aurora gradient
  // (great for trends); "mono" uses a single colour (less noisy inline).
  colour?: "gradient" | "mono";
  // Mono colour override.
  colourValue?: string;
}

// Renders as a single <Text> — multiple coloured spans when in gradient mode.
export function Sparkline({
  values,
  width,
  baselineZero = true,
  colour = "gradient",
  colourValue,
}: SparklineProps) {
  if (!values.length) return <Text> </Text>;

  // Trim from the left to honour width
  const series = width && values.length > width
    ? values.slice(values.length - width)
    : values;

  const max = Math.max(...series);
  const min = baselineZero ? 0 : Math.min(...series);

  // If all values are the same, render a flat mid-line so the user still
  // sees the series (instead of all blank cells).
  if (max === min) {
    return (
      <Text>
        {series.map((_, i) => (
          <Text key={i} color={c(colourValue ?? MUTED)}>
            ▂
          </Text>
        ))}
      </Text>
    );
  }

  return (
    <Text>
      {series.map((v, i) => {
        const t = Math.max(0, Math.min(1, (v - min) / (max - min)));
        const step = Math.round(t * (SPARK_CHARS.length - 1));
        const ch = SPARK_CHARS[step]!;
        const col =
          colour === "gradient"
            ? gradientColor(t)
            : colourValue ?? MUTED;
        // Zero cells still rendered dim so the baseline stays visible.
        if (step === 0) {
          return (
            <Text key={i} color={c(DIM_BAR)}>
              ▁
            </Text>
          );
        }
        return (
          <Text key={i} color={c(col)}>
            {ch}
          </Text>
        );
      })}
    </Text>
  );
}

// ============================================================================
// Horizontal bar chart — labelled, with right-aligned value
// ============================================================================

export interface HBarRow {
  label: string;
  value: number;
  // Optional formatter for the numeric value (default: integer string)
  format?: (v: number) => string;
  // Optional override colour — otherwise gradient by position
  colour?: string;
}

export interface HBarChartProps {
  rows: HBarRow[];
  // Full char width of the chart (label + bar + value)
  width?: number;
  // Max char width of the bar region. Default: width - labelW - valueW - 2
  barWidth?: number;
  // Max char width of the label column (truncates). Default: computed.
  labelWidth?: number;
  // Max char width of the value column. Default: 6.
  valueWidth?: number;
  // Explicit max — useful when stacking multiple charts that should share a
  // scale. Defaults to max of `rows[].value`.
  maxValue?: number;
}

function padLeft(s: string, n: number): string {
  return s.length >= n ? s : " ".repeat(n - s.length) + s;
}
function padRight(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

export function HBarChart({
  rows,
  width = 60,
  barWidth,
  labelWidth,
  valueWidth = 6,
  maxValue,
}: HBarChartProps) {
  if (!rows.length) {
    return (
      <Box>
        <Text color={c(MUTED)}>— no data</Text>
      </Box>
    );
  }

  const max = maxValue ?? Math.max(...rows.map((r) => r.value));
  const autoLabelW =
    labelWidth ??
    Math.min(
      14,
      Math.max(3, Math.max(...rows.map((r) => r.label.length))),
    );
  const autoBarW =
    barWidth ?? Math.max(4, width - autoLabelW - valueWidth - 2);

  return (
    <Box flexDirection="column">
      {rows.map((r, idx) => {
        const t = max > 0 ? Math.max(0, Math.min(1, r.value / max)) : 0;
        const filled = Math.round(t * autoBarW);
        const cells: React.ReactNode[] = [];
        for (let i = 0; i < filled; i++) {
          const cellT = autoBarW > 1 ? i / (autoBarW - 1) : 0;
          cells.push(
            <Text key={i} color={c(r.colour ?? gradientColor(cellT))}>
              █
            </Text>,
          );
        }
        const empty = "░".repeat(Math.max(0, autoBarW - filled));
        const valText = r.format ? r.format(r.value) : r.value.toString();

        return (
          <Text key={`${r.label}-${idx}`} wrap="truncate">
            <Text color={c(MUTED)}>{padRight(r.label, autoLabelW)} </Text>
            <Text>{cells}</Text>
            <Text color={c(DIM_BAR)}>{empty}</Text>
            <Text> {padLeft(valText, valueWidth)}</Text>
          </Text>
        );
      })}
    </Box>
  );
}

// ============================================================================
// Stacked horizontal bar — multi-segment with category colours
// ============================================================================

export interface StackedSegment {
  label: string;
  value: number;
  colour: string;
}

export interface StackedRow {
  label: string;
  segments: StackedSegment[];
}

export interface StackedHBarProps {
  rows: StackedRow[];
  // Total bar width (excluding label)
  barWidth?: number;
  labelWidth?: number;
  // Normalise each row to its own total (so each row fills the bar),
  // or use the max total across rows (so you can compare volumes).
  // Default: per-row.
  mode?: "per-row" | "shared";
  // Show a trailing legend row (one line per segment label, colour-swatched)
  showLegend?: boolean;
}

export function StackedHBar({
  rows,
  barWidth = 40,
  labelWidth = 12,
  mode = "per-row",
  showLegend = false,
}: StackedHBarProps) {
  if (!rows.length) {
    return (
      <Box>
        <Text color={c(MUTED)}>— no data</Text>
      </Box>
    );
  }

  const totals = rows.map((r) =>
    r.segments.reduce((s, seg) => s + Math.max(0, seg.value), 0),
  );
  const sharedMax = Math.max(...totals, 1);

  // Collect distinct labels from all rows for the legend
  const legendMap = new Map<string, string>();
  if (showLegend) {
    for (const r of rows) {
      for (const seg of r.segments) {
        if (!legendMap.has(seg.label)) legendMap.set(seg.label, seg.colour);
      }
    }
  }

  return (
    <Box flexDirection="column">
      {rows.map((r, rowIdx) => {
        const rowTotal = totals[rowIdx] ?? 0;
        const scale =
          mode === "shared" ? sharedMax : Math.max(1, rowTotal);
        // Allocate whole cells per segment, then correct for rounding drift
        // so the bar always equals barWidth chars.
        const cells: Array<{ colour: string }> = [];
        let allocated = 0;
        const allocations = r.segments.map((seg) => {
          const cellCount = Math.round(
            (Math.max(0, seg.value) / scale) * barWidth,
          );
          return Math.max(0, cellCount);
        });
        const sum = allocations.reduce((s, n) => s + n, 0);
        if (sum > barWidth) {
          // shave the largest segment
          let excess = sum - barWidth;
          while (excess > 0) {
            let maxIdx = 0;
            for (let i = 1; i < allocations.length; i++) {
              if ((allocations[i] ?? 0) > (allocations[maxIdx] ?? 0)) maxIdx = i;
            }
            allocations[maxIdx] = Math.max(0, (allocations[maxIdx] ?? 0) - 1);
            excess--;
          }
        }
        for (let i = 0; i < r.segments.length; i++) {
          const seg = r.segments[i]!;
          const n = allocations[i] ?? 0;
          for (let j = 0; j < n; j++) cells.push({ colour: seg.colour });
          allocated += n;
        }
        // Fill remaining with dim cells
        const padding = Math.max(0, barWidth - allocated);

        return (
          <Text key={`${r.label}-${rowIdx}`} wrap="truncate">
            <Text color={c(MUTED)}>{padRight(r.label, labelWidth)} </Text>
            {cells.map((cell, i) => (
              <Text key={i} color={c(cell.colour)}>
                █
              </Text>
            ))}
            <Text color={c(DIM_BAR)}>{"░".repeat(padding)}</Text>
          </Text>
        );
      })}
      {showLegend && legendMap.size > 0 && (
        <Box marginTop={1}>
          <Text color={c(MUTED)}>
            {[...legendMap.entries()].map(([label, colour], i, arr) => (
              <Text key={label}>
                <Text color={c(colour)}>█ </Text>
                <Text>{label}</Text>
                {i < arr.length - 1 ? <Text>   </Text> : null}
              </Text>
            ))}
          </Text>
        </Box>
      )}
    </Box>
  );
}
