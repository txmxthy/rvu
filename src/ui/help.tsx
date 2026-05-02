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
  const keybinds: [string, string][] = [
    ["j / ↓", "move down"],
    ["k / ↑", "move up"],
    ["gg / G", "top / bottom"],
    ["Enter", "resume session / toggle project"],
    ["Space / h / l", "collapse / expand project"],
    ["zc / zo / za", "collapse all / expand all / toggle"],
    ["/", "search (esc to clear)"],
    ["f", "fuzzy finder (search all sessions)"],
    ["s", "cycle sort: recent → count → cost → a–z"],
    ["P", "toggle pin (pinned sessions float to top)"],
    ["t", "trends & calendar (m: chart metric, M: heatmap metric)"],
    ["w", "worktree health view"],
    ["v", "preview session transcript (Enter to resume)"],
    ["F (in preview)", "fork the current session"],
    ["#", "tag session (wip / blocked / review / shipped / starred)"],
    ["T", "toggle show empty/ghost sessions"],
    ["M", "load metrics for visible sessions"],
    ["B", "show budget status"],
    ["L", "cycle launcher (inline → tmux → workmux → workmux sandbox)"],
    ["Enter/o/Esc", "confirm prompt: create worktree / tmux only / cancel"],
    ["S", "generate summaries (spawns claude -p)"],
    ["1 / 3", "step period shorter / longer (today → 7d → 30d → 3m → 6m → 1y → all)"],
    ["2", "reset period to 7 days"],
    ["mouse", "click to select, scroll wheel to navigate"],
    ["?", "toggle this help"],
    ["q / Ctrl-C", "quit"],
  ];

  const icons: [string, string, string][] = [
    ["★", HIGHLIGHT, "Claude-generated or LLM summary available"],
    ["✎", HIGHLIGHT, "Local summary (rvu summarize)"],
    ["❯", ACCENT_SOFT, "Slash-command session"],
    ["¶", SECTION_COLORS.coreTools, "Document paste (markdown heading)"],
    ["◆", SECTION_COLORS.shellCommands, "Commit-hash paste"],
    ["{", SECTION_COLORS.mcpServers, "Code-block paste"],
    ["●", MUTED, "Plain-prose first message"],
    ["○", MUTED, "Empty session (no usable prompt)"],
    ["▸ / ▾", ACCENT, "Project collapsed / expanded"],
    ["LIVE", SUCCESS, "Session active — Enter forks the conversation"],
  ];

  const w = Math.min(72, Math.max(50, width - 8));
  const h = Math.min(keybinds.length + icons.length + 10, height - 2);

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
      {keybinds.map(([key, desc]) => (
        <Text key={key}>
          <Text bold color={c(HIGHLIGHT)}>
            {padRight(key, 16)}
          </Text>
          <Text color={c(MUTED)}>{desc}</Text>
        </Text>
      ))}
      <Text> </Text>
      <Text bold color={c(ACCENT_SOFT)}>
        icons
      </Text>
      <Text> </Text>
      {icons.map(([glyph, colour, desc]) => (
        <Text key={`${glyph}-${desc}`}>
          <Text color={c(colour)}>{padRight(glyph, 8)}</Text>
          <Text color={c(MUTED)}>{desc}</Text>
        </Text>
      ))}
      <Text> </Text>
      <Text color={c(MUTED)}>any key to dismiss</Text>
      <Text> </Text>
      <Text color={c(MUTED)}>by <Text color={c(ACCENT_SOFT)}>@txmxthy</Text> · github.com/txmxthy/rvu</Text>
    </Box>
  );
}
