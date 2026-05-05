// Minimal TUI session picker — renders to stderr so stdout stays clean for piping.
// Usage: const session = await runPicker(sessions);

import React, { useState, useMemo } from "react";
import { render, Box, Text, useInput, useApp } from "ink";
import type { Session } from "../types.js";
import { formatRelativeTime, truncate } from "./format.js";
import { ACCENT, HIGHLIGHT, MUTED, c } from "./theme.js";

// ============================================================================
// Picker component
// ============================================================================

function Picker({
  sessions,
  onSelect,
}: {
  sessions: Session[];
  onSelect: (session: Session | null) => void;
}) {
  const { exit } = useApp();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);

  const filtered = useMemo(() => {
    if (!searchQuery) return sessions;
    const q = searchQuery.toLowerCase();
    return sessions.filter((s) => {
      const haystack =
        `${s.title} ${s.projectName} ${s.gitBranch} ${s.firstPrompt}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [sessions, searchQuery]);

  // Clamp selectedIndex when filtered list shrinks
  const clampedIndex = Math.min(selectedIndex, Math.max(0, filtered.length - 1));

  useInput((input, key) => {
    if (searching) {
      if (key.escape) {
        setSearching(false);
        setSearchQuery("");
        return;
      }
      if (key.return) {
        setSearching(false);
        return;
      }
      if (key.backspace || key.delete) {
        setSearchQuery((q) => q.slice(0, -1));
        return;
      }
      if (!key.ctrl && !key.meta && input) {
        setSearchQuery((q) => q + input);
        setSelectedIndex(0);
        return;
      }
      return;
    }

    // Normal navigation
    if (input === "j" || key.downArrow) {
      setSelectedIndex((i) => Math.min(i + 1, filtered.length - 1));
      return;
    }
    if (input === "k" || key.upArrow) {
      setSelectedIndex((i) => Math.max(i - 1, 0));
      return;
    }
    if (input === "/") {
      setSearching(true);
      return;
    }
    if (key.return) {
      const session = filtered[clampedIndex];
      if (session) {
        onSelect(session);
        exit();
      }
      return;
    }
    if (key.escape || input === "q") {
      onSelect(null);
      exit();
      return;
    }
  });

  const termHeight = process.stderr.rows || 24;
  const listHeight = Math.max(3, termHeight - 4); // reserve lines for header + search bar
  const termWidth = process.stderr.columns || 80;

  // Scroll window: keep selected item centred
  const scrollStart = Math.max(
    0,
    Math.min(clampedIndex - Math.floor(listHeight / 2), filtered.length - listHeight),
  );
  const visible = filtered.slice(scrollStart, scrollStart + listHeight);

  return (
    <Box flexDirection="column" width={termWidth}>
      {/* Header */}
      <Box>
        <Text color={c(ACCENT)} bold>
          rvu pick
        </Text>
        <Text color={c(MUTED)}>
          {" "}
          — {filtered.length} session{filtered.length !== 1 ? "s" : ""}
          {"  "}
          <Text dimColor>j/k navigate · / search · Enter select · Esc cancel</Text>
        </Text>
      </Box>

      {/* Search bar */}
      <Box>
        {searching ? (
          <Text>
            <Text color={c(ACCENT)}>/</Text>
            <Text>{searchQuery}</Text>
            <Text color={c(HIGHLIGHT)}>█</Text>
          </Text>
        ) : searchQuery ? (
          <Text color={c(MUTED)}>/{searchQuery}</Text>
        ) : (
          <Text color={c(MUTED)}> </Text>
        )}
      </Box>

      {/* Session list */}
      {filtered.length === 0 ? (
        <Box>
          <Text color={c(MUTED)}>No sessions match "{searchQuery}"</Text>
        </Box>
      ) : (
        visible.map((session, i) => {
          const actualIndex = scrollStart + i;
          const selected = actualIndex === clampedIndex;
          const title = truncate(session.title || session.sessionId.slice(0, 8), 48);
          const branch = session.gitBranch ? truncate(session.gitBranch, 16) : "";
          const time = formatRelativeTime(session.modified);
          const meta = [session.projectName, branch, time]
            .filter(Boolean)
            .join("  ");

          return (
            <Box key={session.sessionId} width={termWidth}>
              <Text
                color={selected ? c(HIGHLIGHT) : undefined}
                bold={selected}
                wrap="truncate-end"
              >
                {selected ? "❯ " : "  "}
                {title}
                {"  "}
                <Text color={c(MUTED)}>{meta}</Text>
              </Text>
            </Box>
          );
        })
      )}
    </Box>
  );
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Render the session picker TUI on stderr and return the selected session,
 * or null if the user cancelled. Stdout is untouched so callers can pipe
 * the result.
 */
export async function runPicker(sessions: Session[]): Promise<Session | null> {
  let result: Session | null = null;

  const instance = render(
    <Picker
      sessions={sessions}
      onSelect={(session) => {
        result = session;
      }}
    />,
    {
      // Render TUI to stderr; stdout stays clean for piping
      stdout: process.stderr,
    },
  );

  await instance.waitUntilExit();
  return result;
}
