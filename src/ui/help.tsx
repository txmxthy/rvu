import React from "react";
import { Box, Text } from "ink";
import {
  ACCENT,
  ACCENT_SOFT,
  HIGHLIGHT,
  MUTED,
  SUCCESS,
  c,
} from "./theme.js";

function pad(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

export function HelpOverlay({ width, height }: { width: number; height: number }) {
  const nav: [string, string][] = [
    ["j / k", "move down / up"],
    ["gg / G", "top / bottom"],
    ["Enter", "resume / toggle"],
    ["Space/h/l", "collapse / expand"],
    ["zc/zo/za", "collapse/expand all"],
    ["/", "search (esc clear)"],
    ["s", "cycle sort"],
    ["1 / 3", "period +/-"],
    ["2", "reset to 7 days"],
    ["mouse", "click, scroll"],
    ["?", "this help"],
    ["q", "quit"],
  ];

  const feat: [string, string][] = [
    ["r", "rename session"],
    ["f", "fuzzy finder"],
    ["v", "preview transcript"],
    ["F (in v)", "fork session"],
    ["t", "trends & calendar"],
    ["w", "worktree health"],
    ["P", "pin/unpin session"],
    ["#", "tag session"],
    ["B", "budget status"],
    ["L", "cycle launcher"],
    ["S", "gen summaries"],
    ["M", "load all metrics"],
    ["T", "show empty"],
    ["W", "cycle scope"],
  ];

  const w = Math.min(78, Math.max(60, width - 4));
  const colW = Math.floor((w - 10) / 2);
  const maxRows = Math.max(nav.length, feat.length);
  const h = Math.min(maxRows + 8, height - 2);

  return (
    <Box
      width={w}
      height={h}
      flexDirection="column"
      borderStyle="round"
      borderColor={c(ACCENT)}
      paddingX={2}
      paddingY={1}
    >
      <Text bold color={c(ACCENT_SOFT)}>rvu - keybindings</Text>
      <Text> </Text>
      <Box flexDirection="row">
        <Box flexDirection="column" width={colW}>
          <Text bold color={c(MUTED)}>Navigation</Text>
          <Text> </Text>
          {nav.map(([key, desc]) => (
            <Text key={key} wrap="truncate-end">
              <Text bold color={c(HIGHLIGHT)}>{pad(key, 14)}</Text>
              <Text color={c(MUTED)}>{desc}</Text>
            </Text>
          ))}
        </Box>
        <Box flexDirection="column" width={colW} marginLeft={4}>
          <Text bold color={c(MUTED)}>Features</Text>
          <Text> </Text>
          {feat.map(([key, desc]) => (
            <Text key={key} wrap="truncate-end">
              <Text bold color={c(HIGHLIGHT)}>{pad(key, 14)}</Text>
              <Text color={c(MUTED)}>{desc}</Text>
            </Text>
          ))}
        </Box>
      </Box>
      <Text> </Text>
      <Text color={c(MUTED)}>* llm  + local  ^ pinned  <Text color={c(SUCCESS)}>LIVE</Text> active</Text>
      <Text> </Text>
      <Text color={c(MUTED)}>any key to dismiss</Text>
    </Box>
  );
}
