import React, { useState, useMemo } from "react";
import { Box, Text, useInput } from "ink";
import type { Session } from "../types.js";
import { formatRelativeTime, truncate } from "./format.js";
import { ACCENT, ACCENT_SOFT, HIGHLIGHT, MUTED, c } from "./theme.js";

interface FuzzyProps {
  sessions: Session[];
  width: number;
  height: number;
  onSelect: (session: Session) => void;
  onClose: () => void;
}

function fuzzyScore(query: string, candidate: string): number {
  const q = query.toLowerCase();
  const cand = candidate.toLowerCase();
  let qi = 0;
  let score = 0;
  let lastIdx = -1;
  for (let ci = 0; ci < cand.length && qi < q.length; ci++) {
    if (cand[ci] === q[qi]) {
      score += 1;
      // Bonus for consecutive matches
      if (lastIdx === ci - 1) score += 2;
      // Bonus for start of word
      if (ci === 0 || cand[ci-1] === ' ' || cand[ci-1] === '/' || cand[ci-1] === '-') score += 3;
      lastIdx = ci;
      qi++;
    }
  }
  return qi === q.length ? score : -1; // -1 means no match
}

export function FuzzyFinder({ sessions, width, height, onSelect, onClose }: FuzzyProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  const results = useMemo(() => {
    if (!query) return sessions.slice(0, height - 4);
    const scored = sessions
      .map(s => {
        const text = `${s.title} ${s.projectName} ${s.gitBranch}`;
        const score = fuzzyScore(query, text);
        return { session: s, score };
      })
      .filter(r => r.score > 0)
      .sort((a, b) => b.score - a.score);
    return scored.slice(0, height - 4).map(r => r.session);
  }, [query, sessions, height]);

  useInput((input, key) => {
    if (key.escape) { onClose(); return; }
    if (key.return) {
      if (results[selected]) onSelect(results[selected]!);
      return;
    }
    if (key.downArrow || (key.ctrl && input === "n")) {
      setSelected(s => Math.min(results.length - 1, s + 1));
      return;
    }
    if (key.upArrow || (key.ctrl && input === "p")) {
      setSelected(s => Math.max(0, s - 1));
      return;
    }
    if (key.backspace || key.delete) {
      setQuery(q => q.slice(0, -1));
      setSelected(0);
      return;
    }
    if (input && !key.ctrl && !key.meta) {
      setQuery(q => q + input);
      setSelected(0);
    }
  });

  const maxResults = Math.max(1, height - 4);
  const visible = results.slice(0, maxResults);

  return (
    <Box flexDirection="column" width={width} height={height} borderStyle="round" borderColor={c(ACCENT)} paddingX={1}>
      <Box>
        <Text color={c(ACCENT)}>❯ </Text>
        <Text>{query}</Text>
        <Text color={c(MUTED)}>│</Text>
        <Text color={c(MUTED)}> {results.length} results</Text>
      </Box>
      <Box flexDirection="column" marginTop={1}>
        {visible.map((s, i) => (
          <Text key={s.sessionId} wrap="truncate-end">
            <Text color={i === selected ? c(HIGHLIGHT) : undefined} bold={i === selected}>
              {i === selected ? "❯ " : "  "}
              {truncate(s.title || s.sessionId.slice(0, 8), width - 40)}
            </Text>
            <Text color={c(MUTED)}>  {s.projectName}  {s.gitBranch || ""}  {formatRelativeTime(s.modified)}</Text>
          </Text>
        ))}
      </Box>
      <Box marginTop={1}>
        <Text color={c(MUTED)}>↑↓ navigate  Enter select  Esc close</Text>
      </Box>
    </Box>
  );
}
