import React from "react";
import { Box, Text } from "ink";
import type { Session, Project, SessionMetrics } from "../types.js";
import type { TitleKind } from "../data/title.js";
import { CATEGORY_LABELS } from "../data/classifier.js";
import { formatRelativeTime, formatCost, truncate } from "./format.js";
import {
  ACCENT,
  ACCENT_SOFT,
  HIGHLIGHT,
  COST,
  MUTED,
  SUCCESS,
  SECTION_COLORS,
  CATEGORY_COLORS,
  c,
} from "./theme.js";
import { TAG_COLORS } from "../data/tags.js";

// ============================================================================
// Row model
// ============================================================================

export type Row =
  | {
      kind: "project";
      project: Project;
      collapsed: boolean;
      gapTop: boolean;
      gapBottom: boolean;
    }
  | { kind: "session"; session: Session; project: Project }
  | { kind: "divider"; label: string; project: Project };

export function buildRows(projects: Project[], collapsed: Set<string>): Row[] {
  const rows: Row[] = [];
  let prevExpanded = false;
  let isFirst = true;
  for (const project of projects) {
    const isCollapsed = collapsed.has(project.originalPath);
    const gapTop = !isFirst && prevExpanded;
    rows.push({
      kind: "project",
      project,
      collapsed: isCollapsed,
      gapTop,
      gapBottom: !isCollapsed,
    });
    if (!isCollapsed) {
      const hasWorktree = project.sessions.some((s) => s.isWorktree);
      const hasNonWorktree = project.sessions.some((s) => !s.isWorktree);
      let insertedDivider = false;

      for (const session of project.sessions) {
        if (hasWorktree && hasNonWorktree && session.isWorktree && !insertedDivider) {
          rows.push({ kind: "divider", label: "worktrees", project });
          insertedDivider = true;
        }
        rows.push({ kind: "session", session, project });
      }
    }
    prevExpanded = !isCollapsed;
    isFirst = false;
  }
  return rows;
}

// ============================================================================
// Helpers
// ============================================================================

export function highlightMatches(
  text: string,
  query: string,
): { segment: string; match: boolean }[] {
  if (!query) return [{ segment: text, match: false }];
  const lower = text.toLowerCase();
  const needle = query.toLowerCase();
  const parts: { segment: string; match: boolean }[] = [];
  let i = 0;
  while (i < text.length) {
    const idx = lower.indexOf(needle, i);
    if (idx === -1) {
      parts.push({ segment: text.slice(i), match: false });
      break;
    }
    if (idx > i) parts.push({ segment: text.slice(i, idx), match: false });
    parts.push({ segment: text.slice(idx, idx + needle.length), match: true });
    i = idx + needle.length;
  }
  return parts;
}

function iconForKind(kind: TitleKind): { glyph: string; color: string } {
  switch (kind) {
    case "summary":       return { glyph: "★", color: HIGHLIGHT };
    case "user":          return { glyph: "✎", color: HIGHLIGHT };
    case "slash-command": return { glyph: "❯", color: ACCENT_SOFT };
    case "doc":           return { glyph: "¶", color: SECTION_COLORS.coreTools };
    case "commit":        return { glyph: "◆", color: SECTION_COLORS.shellCommands };
    case "paste":         return { glyph: "{", color: SECTION_COLORS.mcpServers };
    case "prose":         return { glyph: "●", color: MUTED };
    case "empty":         return { glyph: "○", color: MUTED };
  }
}

// ============================================================================
// Component
// ============================================================================

export function SessionList({
  rows,
  selectedIndex,
  height,
  width,
  scrollOffset,
  searchQuery,
  metricsMap,
  pinnedIds,
  tagsMap,
}: {
  rows: Row[];
  selectedIndex: number;
  height: number;
  width: number;
  scrollOffset: number;
  searchQuery: string;
  metricsMap: Map<string, SessionMetrics>;
  pinnedIds?: Set<string>;
  tagsMap?: Record<string, string[]>;
}) {
  const visibleRows = rows.slice(scrollOffset, scrollOffset + height);

  return (
    <Box flexDirection="column" width={width} height={height} overflowY="hidden">
      {visibleRows.map((row, i) => {
        const actualIndex = scrollOffset + i;
        const selected = actualIndex === selectedIndex;

        if (row.kind === "project") {
          const glyph = row.collapsed ? "▸" : "▾";
          const cursor = selected ? "❯ " : "  ";
          const parts = highlightMatches(row.project.name, searchQuery);

          let projectCost = 0;
          for (const s of row.project.sessions) {
            const m = metricsMap.get(s.sessionId);
            if (m) projectCost += m.totalCost;
          }
          const costText = projectCost > 0 ? formatCost(projectCost) : "";

          return (
            <Box
              key={`p-${row.project.originalPath}`}
              width={width}
              marginTop={row.gapTop ? 1 : 0}
              marginBottom={row.gapBottom ? 1 : 0}
            >
              <Box flexGrow={1} flexShrink={1} minWidth={0}>
                <Text wrap="truncate-end">
                  <Text color={c(ACCENT)}>{cursor}</Text>
                  <Text bold color={c(ACCENT)}>
                    {glyph}{" "}
                  </Text>
                  <Text bold color={selected ? c(HIGHLIGHT) : c(ACCENT_SOFT)}>
                    {parts.map((p, idx) =>
                      p.match ? (
                        <Text key={idx} color={c(HIGHLIGHT)} inverse>{p.segment}</Text>
                      ) : (
                        <Text key={idx}>{p.segment}</Text>
                      ),
                    )}
                  </Text>
                  <Text color={c(MUTED)}> ({row.project.sessions.length})</Text>
                </Text>
              </Box>
              {costText && (
                <Box flexShrink={0} marginRight={1}>
                  <Text color={c(COST)}>{costText}</Text>
                </Box>
              )}
            </Box>
          );
        }

        if (row.kind === "divider") {
          return (
            <Box key={`div-${row.label}-${i}`} width={width} paddingLeft={4}>
              <Text color={c(MUTED)}>
                ── {row.label} ──────────────────────────────────
              </Text>
            </Box>
          );
        }

        const { glyph, color: iconColor } = iconForKind(row.session.titleKind);
        const cursor = selected ? "  ❯ " : "    ";
        const isPinned = pinnedIds?.has(row.session.sessionId) ?? false;
        const titleText = (isPinned ? "⊛ " : "") + (row.session.title || row.session.sessionId.slice(0, 8));
        const metrics = metricsMap.get(row.session.sessionId);
        const nameParts = highlightMatches(titleText, searchQuery);
        const sessionTags = tagsMap?.[row.session.sessionId] ?? [];

        const branch = row.session.gitBranch
          ? (row.session.isWorktree ? "≡" : "") + truncate(row.session.gitBranch, 12)
          : "";
        const time = formatRelativeTime(row.session.modified);
        const metaText = branch ? `${time} · ${branch}` : time;

        return (
          <Box key={row.session.sessionId} width={width}>
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Text wrap="truncate-end">
                <Text color={c(ACCENT)}>{cursor}</Text>
                <Text color={c(iconColor)}>{glyph}</Text>
                <Text> </Text>
                <Text bold={selected} color={selected ? c(HIGHLIGHT) : undefined}>
                  {nameParts.map((p, idx) =>
                    p.match ? (
                      <Text key={idx} color={c(HIGHLIGHT)} inverse>{p.segment}</Text>
                    ) : (
                      <Text key={idx}>{p.segment}</Text>
                    ),
                  )}
                </Text>
                {sessionTags.map((tag) => (
                  <Text key={tag} color={c(TAG_COLORS[tag] ?? HIGHLIGHT)}>{` [${tag.toUpperCase()}]`}</Text>
                ))}
              </Text>
            </Box>
            <Box flexShrink={0} marginRight={1}>
              <Text color={c(MUTED)}>
                {"  "}
                {metaText}
              </Text>
              {metrics && metrics.activities.length > 0 && (
                <>
                  <Text>{" "}</Text>
                  {metrics.activities.slice(0, 3).map((a, idx) => (
                    <Text key={idx} color={c(CATEGORY_COLORS[a.category])}>●</Text>
                  ))}
                </>
              )}
              {row.session.isActive && (
                <Text color={c(SUCCESS)}> LIVE</Text>
              )}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}

// Suppress unused import warnings
void CATEGORY_LABELS;
