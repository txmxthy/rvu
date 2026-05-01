// Full-width transcript pager.
//
// Shows the session transcript as formatted User / Assistant turns the user
// can scroll through (j/k, g/G). Enter resumes the session; Esc/v/q exits.
// Loads asynchronously via extractTurns() so we don't block the UI on
// large files.

import React, { useState, useEffect, useMemo } from "react";
import { Box, Text, useInput } from "ink";
import type { Session } from "../types.js";
import { extractTurns } from "../data/transcript.js";
import type { TranscriptTurn } from "../data/transcript.js";
import {
  ACCENT,
  ACCENT_SOFT,
  HIGHLIGHT,
  MUTED,
  SUCCESS,
  c,
} from "./theme.js";
import { truncate, formatRelativeTime } from "./format.js";

export interface TranscriptPreviewProps {
  session: Session;
  width: number;
  height: number;
  onResume: () => void;
  onClose: () => void;
  onFork: () => void;
}

// Rendered as lines; each turn can expand into many lines after wrapping.
interface Line {
  kind: "header" | "text" | "gap";
  colour?: string;
  bold?: boolean;
  content: string;
}

function formatTurnLines(
  turn: TranscriptTurn,
  turnIndex: number,
  wrapWidth: number,
): Line[] {
  const lines: Line[] = [];

  const roleLabel = turn.role === "user" ? "You" : "Claude";
  const roleColour = turn.role === "user" ? HIGHLIGHT : ACCENT_SOFT;
  const ts = turn.timestamp
    ? formatRelativeTime(turn.timestamp)
    : "";
  const headerText = ts
    ? `${roleLabel}  ·  ${ts}`
    : roleLabel;

  if (turnIndex > 0) {
    lines.push({ kind: "gap", content: "" });
  }
  lines.push({
    kind: "header",
    colour: roleColour,
    bold: true,
    content: `▌ ${headerText}`,
  });

  const raw = turn.text.split("\n");
  for (const line of raw) {
    if (line.length === 0) {
      lines.push({ kind: "text", content: "" });
      continue;
    }
    // Simple character-based wrapping; Ink handles truncation for long runs
    for (let i = 0; i < line.length; i += wrapWidth) {
      lines.push({
        kind: "text",
        content: line.slice(i, i + wrapWidth),
      });
    }
  }
  return lines;
}

export function TranscriptPreview({
  session,
  width,
  height,
  onResume,
  onClose,
  onFork,
}: TranscriptPreviewProps) {
  const [turns, setTurns] = useState<TranscriptTurn[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scroll, setScroll] = useState(0);

  useEffect(() => {
    let cancelled = false;
    extractTurns(session.fullPath).then(
      (ts) => {
        if (!cancelled) setTurns(ts);
      },
      (e: unknown) => {
        if (!cancelled)
          setError(e instanceof Error ? e.message : "failed to read transcript");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [session.fullPath]);

  // Compute wrapped lines
  const wrapWidth = Math.max(20, width - 6);
  const lines = useMemo(() => {
    if (!turns) return [];
    const all: Line[] = [];
    for (let i = 0; i < turns.length; i++) {
      all.push(...formatTurnLines(turns[i]!, i, wrapWidth));
    }
    return all;
  }, [turns, wrapWidth]);

  // Content height = container height minus title (2) and help footer (1)
  const contentHeight = Math.max(3, height - 4);
  const maxScroll = Math.max(0, lines.length - contentHeight);
  const clampedScroll = Math.min(scroll, maxScroll);

  useInput((input, key) => {
    if (input === "q" || input === "v" || key.escape) {
      onClose();
      return;
    }
    if (key.return) {
      if (!session.isActive) onResume();
      return;
    }
    if (input === "j" || key.downArrow) {
      setScroll((s) => Math.min(maxScroll, s + 1));
      return;
    }
    if (input === "k" || key.upArrow) {
      setScroll((s) => Math.max(0, s - 1));
      return;
    }
    if (key.pageDown || input === " ") {
      setScroll((s) => Math.min(maxScroll, s + Math.max(1, contentHeight - 2)));
      return;
    }
    if (key.pageUp) {
      setScroll((s) => Math.max(0, s - Math.max(1, contentHeight - 2)));
      return;
    }
    if (input === "g") {
      setScroll(0);
      return;
    }
    if (input === "G") {
      setScroll(maxScroll);
      return;
    }
    if (input === "F") {
      onFork();
      return;
    }
  });

  const visibleLines = lines.slice(clampedScroll, clampedScroll + contentHeight);
  const maxLineW = Math.max(20, width - 4);

  const title = session.title || session.sessionId.slice(0, 8);

  return (
    <Box
      flexDirection="column"
      width={width}
      height={height}
      borderStyle="round"
      borderColor={c(ACCENT)}
      paddingX={1}
      overflowY="hidden"
    >
      {/* Title */}
      <Box flexDirection="row" justifyContent="space-between">
        <Text bold color={c(ACCENT_SOFT)} wrap="truncate-end">
          {truncate(title, maxLineW - 20)}
        </Text>
        <Text color={c(MUTED)}>
          {turns
            ? `${turns.length} turn${turns.length === 1 ? "" : "s"}`
            : "loading…"}
          {lines.length > contentHeight &&
            `  ${clampedScroll + 1}-${Math.min(
              clampedScroll + contentHeight,
              lines.length,
            )}/${lines.length}`}
        </Text>
      </Box>

      {/* Body */}
      <Box flexDirection="column" marginTop={1}>
        {error ? (
          <Text color={c(MUTED)}>— error: {error}</Text>
        ) : !turns ? (
          <Text color={c(MUTED)}>Loading transcript…</Text>
        ) : turns.length === 0 ? (
          <Text color={c(MUTED)}>— no transcript available</Text>
        ) : (
          visibleLines.map((line, idx) => {
            if (line.kind === "gap") return <Text key={idx}> </Text>;
            if (line.kind === "header") {
              return (
                <Text key={idx} color={c(line.colour ?? ACCENT_SOFT)} bold>
                  {line.content}
                </Text>
              );
            }
            return (
              <Text key={idx} wrap="truncate-end">
                {line.content || " "}
              </Text>
            );
          })
        )}
      </Box>

      {/* Footer */}
      <Box flexDirection="row" justifyContent="space-between" marginTop={1}>
        <Text color={c(MUTED)}>
          <Text bold color={c(ACCENT_SOFT)}>j/k</Text> scroll{"  "}
          <Text bold color={c(ACCENT_SOFT)}>g/G</Text> top/bottom{"  "}
          <Text bold color={c(ACCENT_SOFT)}>Enter</Text> resume{"  "}
          <Text bold color={c(ACCENT_SOFT)}>F</Text> fork{"  "}
          <Text bold color={c(ACCENT_SOFT)}>Esc</Text> back
        </Text>
        {session.isActive && <Text color={c(SUCCESS)}>LIVE</Text>}
      </Box>
    </Box>
  );
}
