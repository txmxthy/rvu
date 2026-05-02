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

function padRight(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

export function HelpOverlay({ width, height }: { width: number; height: number }) {
  const navBinds: [string, string][] = [
    ["j / ↓", "move down"],
    ["k / ↑", "move up"],
    ["gg / G", "top / bottom"],
    ["Enter", "resume / toggle"],
    ["Space / h / l", "collapse / expand"],
    ["zc / zo / za", "collapse/expand all"],
    ["/", "search (esc clear)"],
    ["s", "cycle sort"],
    ["1 / 3", "period shorter/longer"],
    ["2", "reset to 7 days"],
    ["mouse", "click, scroll"],
    ["?", "this help"],
    ["q", "quit"],
  ];

  const featureBinds: [string, string][] = [
    ["r", "rename session"],
    ["f", "fuzzy finder"],
    ["v", "preview transcript"],
    ["F (preview)", "fork session"],
    ["t", "trends & calendar"],
    ["w", "worktree health"],
    ["P", "pin/unpin session"],
    ["#", "tag session"],
    ["B", "budget status"],
    ["L", "cycle launcher"],
    ["S", "generate summaries"],
    ["M", "load all metrics"],
    ["T", "show empty sessions"],
    ["W", "cycle scope"],
  ];

  const colW = Math.min(36, Math.floor((width - 12) / 2));
  const totalW = colW * 2 + 8;
  const w = Math.min(totalW, width - 4);
  const maxRows = Math.max(navBinds.length, featureBinds.length);
  const h = Math.min(maxRows + 6, height - 2);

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
      <Text bold color={c(ACCENT_SOFT)}>
        ◉ rvu · keybindings
      </Text>
      <Text> </Text>
      <Box flexDirection="row">
        <Box flexDirection="column" width={colW}>
          <Text bold color={c(MUTED)}>Navigation</Text>
          <Text> </Text>
          {navBinds.map(([key, desc]) => (
            <Text key={key} wrap="truncate-end">
              <Text bold color={c(HIGHLIGHT)}>{padRight(key, 14)}</Text>
              <Text color={c(MUTED)}>{desc}</Text>
            </Text>
          ))}
        </Box>
        <Box flexDirection="column" width={colW} marginLeft={4}>
          <Text bold color={c(MUTED)}>Features</Text>
          <Text> </Text>
          {featureBinds.map(([key, desc]) => (
            <Text key={key} wrap="truncate-end">
              <Text bold color={c(HIGHLIGHT)}>{padRight(key, 14)}</Text>
              <Text color={c(MUTED)}>{desc}</Text>
            </Text>
          ))}
        </Box>
      </Box>
      <Text> </Text>
      <Text color={c(MUTED)}>
        <Text color={c(HIGHLIGHT)}>★</Text> llm summary{"  "}
        <Text color={c(HIGHLIGHT)}>✎</Text> local summary{"  "}
        <Text color={c(ACCENT_SOFT)}>⊛</Text> pinned{"  "}
        <Text color={c(SUCCESS)}>LIVE</Text> active{"  "}
        <Text color={c(ACCENT)}>▸▾</Text> collapsed/expanded
      </Text>
      <Text> </Text>
      <Text color={c(MUTED)}>any key to dismiss</Text>
    </Box>
  );
}
