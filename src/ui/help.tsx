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

function KeyLine({ k, desc }: { k: string; desc: string }) {
  return (
    <Text>
      {"  "}
      <Text bold color={c(HIGHLIGHT)}>{pad(k, 14)}</Text>
      <Text color={c(MUTED)}>{desc}</Text>
    </Text>
  );
}

export function HelpOverlay({ width, height }: { width: number; height: number }) {
  // Left column: navigation, right column: features
  // Rendered as pre-formatted lines to avoid Ink width bugs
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

  return (
    <Box flexDirection="column" paddingX={1}>
      <Text> </Text>
      <Text color={c(ACCENT_SOFT)}> {"  "}rvu - keybindings</Text>
      <Text> </Text>
      <Box flexDirection="row">
        <Box flexDirection="column" marginRight={4}>
          <Text color={c(MUTED)}>  {"  "}Navigation</Text>
          {nav.map(([k, d]) => <KeyLine key={k} k={k} desc={d} />)}
        </Box>
        <Box flexDirection="column">
          <Text color={c(MUTED)}>  {"  "}Features</Text>
          {feat.map(([k, d]) => <KeyLine key={k} k={k} desc={d} />)}
        </Box>
      </Box>
      <Text> </Text>
      <Text color={c(MUTED)}>  {"  "}* llm  + local  ^ pinned  <Text color={c(SUCCESS)}>LIVE</Text> active</Text>
      <Text> </Text>
      <Text color={c(MUTED)}>  {"  "}any key to dismiss</Text>
    </Box>
  );
}
