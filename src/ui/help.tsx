import React from "react";
import { Box, Text } from "ink";
import {
  ACCENT,
  ACCENT_SOFT,
  HIGHLIGHT,
  MUTED,
  SUCCESS,
  SECTION_COLORS,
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

  const icons: [string, string, string][] = [
    ["★", HIGHLIGHT, "LLM summary"],
    ["✎", HIGHLIGHT, "Local summary"],
    ["📌", ACCENT_SOFT, "Pinned"],
    ["LIVE", SUCCESS, "Active session"],
    ["▸ / ▾", ACCENT, "Collapsed / expanded"],
  ];

  const colW = Math.min(38, Math.floor((width - 12) / 2));
  const totalW = colW * 2 + 6;
  const w = Math.min(totalW, width - 4);
  const h = Math.min(Math.max(navBinds.length, featureBinds.length) + icons.length + 10, height - 2);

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
          {navBinds.map(([key, desc]) => (
            <Text key={key}>
              <Text bold color={c(HIGHLIGHT)}>{padRight(key, 14)}</Text>
              <Text color={c(MUTED)}>{desc}</Text>
            </Text>
          ))}
        </Box>
        <Box flexDirection="column" width={colW} marginLeft={2}>
          <Text bold color={c(MUTED)}>Features</Text>
          {featureBinds.map(([key, desc]) => (
            <Text key={key}>
              <Text bold color={c(HIGHLIGHT)}>{padRight(key, 14)}</Text>
              <Text color={c(MUTED)}>{desc}</Text>
            </Text>
          ))}
        </Box>
      </Box>
      <Text> </Text>
      <Box flexDirection="row">
        {icons.map(([glyph, colour, desc]) => (
          <Text key={`${glyph}-${desc}`}>
            <Text color={c(colour)}>{glyph}</Text>
            <Text color={c(MUTED)}> {desc}  </Text>
          </Text>
        ))}
      </Box>
      <Text> </Text>
      <Text color={c(MUTED)}>any key to dismiss</Text>
    </Box>
  );
}
