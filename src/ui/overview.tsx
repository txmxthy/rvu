import React from "react";
import { Box, Text } from "ink";
import type { OverviewStats } from "../data/aggregation.js";
import { formatCost, formatTokens, formatCount, getCurrencyCode } from "./format.js";
import { COST, HIGHLIGHT, MUTED, SUCCESS, WARN, DANGER, c } from "./theme.js";
import { Sparkline } from "./charts.js";

function getBudgetLine(
  totalCost: number,
  budget: { daily?: number; weekly?: number; monthly?: number },
  periodLabel: string,
): { label: string; current: number; limit: number } | null {
  const lower = periodLabel.toLowerCase();
  if (lower.includes("today") && budget.daily != null) {
    return { label: "daily", current: totalCost, limit: budget.daily };
  }
  if ((lower.includes("week") || lower === "7 days") && budget.weekly != null) {
    return { label: "weekly", current: totalCost, limit: budget.weekly };
  }
  if (lower.includes("month") && budget.monthly != null) {
    return { label: "monthly", current: totalCost, limit: budget.monthly };
  }
  // Fallback: pick the most relevant budget that is set
  if (budget.daily != null) return { label: "daily", current: totalCost, limit: budget.daily };
  if (budget.weekly != null) return { label: "weekly", current: totalCost, limit: budget.weekly };
  if (budget.monthly != null) return { label: "monthly", current: totalCost, limit: budget.monthly };
  return null;
}

export function Overview({
  stats,
  budget,
  periodLabel,
}: {
  stats: OverviewStats;
  budget?: { daily?: number; weekly?: number; monthly?: number } | null;
  periodLabel?: string;
}) {
  const sparkSeries = stats.dailyCostSeries.filter((v) => v > 0).length > 0
    ? stats.dailyCostSeries
    : null;

  const budgetLine = budget && periodLabel
    ? getBudgetLine(stats.totalCost, budget, periodLabel)
    : null;

  return (
    <Box flexDirection="column" paddingX={1} marginBottom={1}>
      <Box flexDirection="row" justifyContent="space-between">
        <Box>
          <Text bold color={c(COST)}>
            {formatCost(stats.totalCost)}
            <Text color={c(MUTED)}> {getCurrencyCode()}</Text>
          </Text>
          <Text color={c(MUTED)}> cost  </Text>
          <Text bold>{formatCount(stats.totalCalls)}</Text>
          <Text color={c(MUTED)}> calls  </Text>
          <Text bold>{formatCount(stats.totalSessions)}</Text>
          <Text color={c(MUTED)}> sessions  </Text>
          <Text bold color={c(HIGHLIGHT)}>
            {stats.cacheHitPct.toFixed(0)}%
          </Text>
          <Text color={c(MUTED)}> cache hit</Text>
        </Box>
        {sparkSeries && (
          <Box flexShrink={0}>
            <Sparkline values={sparkSeries} width={24} />
          </Box>
        )}
      </Box>
      <Box>
        <Text color={c(MUTED)}>
          {formatTokens(stats.totalInput)} in   {formatTokens(stats.totalOutput)} out   {formatTokens(stats.totalCacheRead)} cached   {formatTokens(stats.totalCacheWrite)} written
        </Text>
      </Box>
      {budgetLine && (() => {
        const pct = budgetLine.limit > 0 ? (budgetLine.current / budgetLine.limit) * 100 : 0;
        const color = pct >= 90 ? c(DANGER) : pct >= 70 ? c(WARN) : c(SUCCESS);
        return (
          <Box>
            <Text color={color}>
              {formatCost(budgetLine.current)} / {formatCost(budgetLine.limit)} {budgetLine.label} ({pct.toFixed(0)}%)
            </Text>
          </Box>
        );
      })()}
    </Box>
  );
}
