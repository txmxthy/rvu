import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
import type { WorktreeInfo } from "../data/worktree-scanner.js";
import { formatRelativeTime, truncate } from "./format.js";
import { ACCENT, ACCENT_SOFT, HIGHLIGHT, MUTED, SUCCESS, c } from "./theme.js";

void SUCCESS;

interface WorktreeViewProps {
  worktrees: WorktreeInfo[];
  width: number;
  height: number;
  onClose: () => void;
}

export function WorktreeView({ worktrees, width, height, onClose }: WorktreeViewProps) {
  const [selected, setSelected] = useState(0);

  useInput((input, key) => {
    if (key.escape || input === "w" || input === "q") { onClose(); return; }
    if (input === "j" || key.downArrow) { setSelected(s => Math.min(worktrees.length - 1, s + 1)); return; }
    if (input === "k" || key.upArrow) { setSelected(s => Math.max(0, s - 1)); return; }
  });

  if (worktrees.length === 0) {
    return (
      <Box flexDirection="column" paddingX={2} paddingY={1}>
        <Text color={c(MUTED)}>No worktrees found. Press Esc to go back.</Text>
      </Box>
    );
  }

  const visible = worktrees.slice(0, height - 3);

  return (
    <Box flexDirection="column" width={width} paddingX={1}>
      <Text bold color={c(ACCENT_SOFT)}>Worktrees ({worktrees.length})</Text>
      <Box flexDirection="column" marginTop={1}>
        {visible.map((wt, i) => (
          <Text key={wt.path} wrap="truncate-end">
            <Text color={c(ACCENT)}>{i === selected ? "❯ " : "  "}</Text>
            <Text bold={i === selected} color={i === selected ? c(HIGHLIGHT) : undefined}>
              {truncate(wt.branch, 30)}
            </Text>
            <Text color={c(MUTED)}>  {wt.project}  {formatRelativeTime(wt.lastModified.toISOString())}</Text>
          </Text>
        ))}
      </Box>
      <Box marginTop={1}>
        <Text color={c(MUTED)}>j/k navigate  w/Esc close</Text>
      </Box>
    </Box>
  );
}
