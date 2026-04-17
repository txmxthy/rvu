import React from "react";
import { Box, Text } from "ink";
import type { OverviewStats } from "../data/aggregation.js";
import { formatCost, formatTokens, formatCount, getCurrencyCode } from "./format.js";
import { COST, HIGHLIGHT, MUTED, c } from "./theme.js";
import { Sparkline } from "./charts.js";

export function Overview({ stats }: { stats: OverviewStats }) {
  const sparkSeries = stats.dailyCostSeries.filter((v) => v > 0).length > 0
    ? stats.dailyCostSeries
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
    </Box>
  );
}
