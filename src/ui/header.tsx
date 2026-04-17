import React from "react";
import { Box, Text } from "ink";
import type { SortMode } from "../data/sort.js";
import { SORT_LABELS } from "../data/sort.js";
import { ACCENT, ACCENT_SOFT, HIGHLIGHT, MUTED, SUCCESS, c } from "./theme.js";

export function Header({
  filterLabel,
  sortMode,
  sessionCount,
  matchCount,
  searchMode,
  searchQuery,
  batchLoading,
  summaryProgress,
  spinner,
  scopeLabel,
}: {
  filterLabel: string;
  sortMode: SortMode;
  sessionCount: number;
  matchCount: number | null;
  searchMode: boolean;
  searchQuery: string;
  batchLoading: boolean;
  summaryProgress: { done: number; total: number } | null;
  spinner: string;
  scopeLabel?: string;
}) {
  return (
    <Box
      flexDirection="row"
      justifyContent="space-between"
      paddingX={1}
      borderStyle="round"
      borderColor={c(ACCENT)}
    >
      <Box>
        <Text bold color={c(ACCENT)}>
          ◉ rvu
        </Text>
        {scopeLabel && (
          <>
            <Text color={c(MUTED)}> · </Text>
            <Text color={c(SUCCESS)}>{scopeLabel}</Text>
          </>
        )}
        <Text color={c(MUTED)}> · </Text>
        <Text color={c(ACCENT_SOFT)}>{filterLabel}</Text>
        <Text color={c(MUTED)}> · sort: </Text>
        <Text color={c(HIGHLIGHT)}>{SORT_LABELS[sortMode]}</Text>
        <Text color={c(MUTED)}>
          {"  "}
          {matchCount !== null
            ? `${matchCount} of ${sessionCount}`
            : `${sessionCount} sessions`}
        </Text>
      </Box>
      <Box>
        {batchLoading && (
          <Text color={c(ACCENT)}>{spinner} metrics </Text>
        )}
        {summaryProgress && (
          <Text color={c(ACCENT)}>
            {spinner} summarising {summaryProgress.done}/{summaryProgress.total}{" "}
          </Text>
        )}
        {searchMode && (
          <>
            <Text color={c(HIGHLIGHT)}>/{searchQuery}</Text>
            <Text color={c(MUTED)}>█</Text>
          </>
        )}
      </Box>
    </Box>
  );
}
