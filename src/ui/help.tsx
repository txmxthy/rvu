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

function KeyColumn({ title, binds, width }: {
  title: string;
  binds: [string, string][];
  width: number;
}) {
  return (
    <Box
      width={width}
      flexDirection="column"
      borderStyle="round"
      borderColor={c(ACCENT)}
      paddingX={2}
      paddingY={1}
    >
      <Text color={c(ACCENT_SOFT)}>{title}</Text>
      <Text> </Text>
      {binds.map(([key, desc]) => (
        <Text key={key} wrap="truncate-end">
          <Text bold color={c(HIGHLIGHT)}>{pad(key, 14)}</Text>
          <Text color={c(MUTED)}>{desc}</Text>
        </Text>
      ))}
    </Box>
  );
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

  const totalW = Math.min(80, width - 2);
  const colW = Math.floor(totalW / 2);

  return (
    <Box flexDirection="column">
      <Box flexDirection="row">
        <KeyColumn title="Navigation" binds={nav} width={colW} />
        <KeyColumn title="Features" binds={feat} width={colW} />
      </Box>
      <Text color={c(MUTED)}>
        {"  "}* llm  + local  ^ pinned  <Text color={c(SUCCESS)}>LIVE</Text> active  |  any key to dismiss
      </Text>
    </Box>
  );
}
