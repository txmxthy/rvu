import React, { useState, useEffect, useCallback, useMemo } from "react";
import { render, Box, Text, useInput, useApp } from "ink";
import type {
  Session,
  Project,
  FilterOptions,
  SessionMetrics,
  ActivityBreakdown,
  ModelBreakdown,
  ToolCount,
} from "../types.js";
import { scanAllSessions, totalSessionCount } from "../data/scanner.js";
import {
  enrichSession,
  enrichProject,
  getSessionMetricsCache,
} from "../data/enricher.js";
import {
  parseTimeRange,
  getFilterLabel,
  PERIOD_CYCLE,
  defaultPeriodIndex,
  nextPeriod,
  filterByHere,
} from "../data/filter.js";
import {
  formatRelativeTime,
  formatDuration,
  formatCost,
  formatTokens,
  formatBytes,
  formatCount,
  truncate,
  getCurrencyCode,
  shortProjectName,
} from "./format.js";
import type { TitleKind } from "../data/title.js";
import { CATEGORY_LABELS } from "../data/classifier.js";
import type { ActivityCategory } from "../data/classifier.js";
import {
  ACCENT,
  ACCENT_SOFT,
  HIGHLIGHT,
  COST,
  GOLD,
  DIM_BAR,
  MUTED,
  SUCCESS,
  DANGER,
  SECTION_COLORS,
  CATEGORY_COLORS,
  gradientColor,
  c,
} from "./theme.js";
import { sortProjects, nextSortMode, SORT_LABELS } from "../data/sort.js";
import type { SortMode } from "../data/sort.js";
import { launchSession } from "../launcher/launcher.js";
import type { LauncherKind } from "../config/config.js";
import { getConfig, saveConfig, LAUNCHER_DISPLAY } from "../config/config.js";
import { summarizeBatch } from "../data/summaries.js";
import { Sparkline } from "./charts.js";
import { sanitizeProjects } from "../data/demo.js";
import { TrendsView, nextTrendsMetric } from "./trends.js";
import type { TrendsMetric } from "./trends.js";
import { TranscriptPreview } from "./preview.js";
import {
  aggregateByDay,
  computeOverview,
  nextMetric,
  prevMetric,
} from "../data/aggregation.js";
import type { HeatmapMetric, OverviewStats } from "../data/aggregation.js";

// ============================================================================
// Hooks
// ============================================================================

function useTerminalSize() {
  const [size, setSize] = useState({
    width: process.stdout.columns || 100,
    height: process.stdout.rows || 30,
  });

  useEffect(() => {
    const onResize = () => {
      setSize({
        width: process.stdout.columns || 100,
        height: process.stdout.rows || 30,
      });
    };
    process.stdout.on("resize", onResize);
    return () => {
      process.stdout.off("resize", onResize);
    };
  }, []);

  return size;
}

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
// Quadrant blocks rotating clockwise — the "spinning square" effect
const SQUARE_FRAMES = ["▖", "▘", "▝", "▗"];

function useSpinner(active: boolean) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(
      () => setFrame((f) => (f + 1) % SPINNER_FRAMES.length),
      80,
    );
    return () => clearInterval(id);
  }, [active]);
  return SPINNER_FRAMES[frame]!;
}

function useSquareSpinner(active: boolean) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(
      () => setFrame((f) => (f + 1) % SQUARE_FRAMES.length),
      140,
    );
    return () => clearInterval(id);
  }, [active]);
  return SQUARE_FRAMES[frame]!;
}

// ============================================================================
// Row model
// ============================================================================

type Row =
  | {
      kind: "project";
      project: Project;
      collapsed: boolean;
      gapTop: boolean;
      gapBottom: boolean;
    }
  | { kind: "session"; session: Session; project: Project }
  | { kind: "divider"; label: string; project: Project };

function buildRows(projects: Project[], collapsed: Set<string>): Row[] {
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
      // Insert a divider between main-repo and worktree sessions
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
// Small helpers
// ============================================================================

function padLeft(s: string, n: number): string {
  return s.length >= n ? s : " ".repeat(n - s.length) + s;
}
function padRight(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

// Split text into parts with matches highlighted
function highlightMatches(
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

// ============================================================================
// Overview banner — aggregate stats across the visible filter window
// (computeOverview + OverviewStats live in aggregation.ts so the CLI
// status command can share them without pulling React)
// ============================================================================

function Overview({ stats }: { stats: OverviewStats }) {
  // Hide the sparkline when we don't have a meaningful cost series
  const sparkSeries = stats.dailyCostSeries.filter((v) => v > 0).length > 0
    ? stats.dailyCostSeries
    : null;
  return (
    <Box flexDirection="column" paddingX={1} marginBottom={1}>
      <Box flexDirection="row" justifyContent="space-between">
        <Box>
          <Text bold color={c(COST)}>
            {formatCost(stats.totalCost)}
            <Text color={c(MUTED)}> {getCurrencyCode()}</Text>
          </Text>
          <Text color={c(MUTED)}> cost  </Text>
          <Text bold>{formatCount(stats.totalCalls)}</Text>
          <Text color={c(MUTED)}> calls  </Text>
          <Text bold>{formatCount(stats.totalSessions)}</Text>
          <Text color={c(MUTED)}> sessions  </Text>
          <Text bold color={c(HIGHLIGHT)}>
            {stats.cacheHitPct.toFixed(0)}%
          </Text>
          <Text color={c(MUTED)}> cache hit</Text>
        </Box>
        {sparkSeries && (
          <Box flexShrink={0}>
            <Sparkline values={sparkSeries} width={24} />
          </Box>
        )}
      </Box>
      <Box>
        <Text color={c(MUTED)}>
          {formatTokens(stats.totalInput)} in   {formatTokens(stats.totalOutput)} out   {formatTokens(stats.totalCacheRead)} cached   {formatTokens(stats.totalCacheWrite)} written
        </Text>
      </Box>
    </Box>
  );
}

// ============================================================================
// Header
// ============================================================================

function Header({
  filterLabel,
  sortMode,
  sessionCount,
  matchCount,
  searchMode,
  searchQuery,
  batchLoading,
  summaryProgress,
  spinner,
  scopeLabel,
}: {
  filterLabel: string;
  sortMode: SortMode;
  sessionCount: number;
  matchCount: number | null;
  searchMode: boolean;
  searchQuery: string;
  batchLoading: boolean;
  summaryProgress: { done: number; total: number } | null;
  spinner: string;
  scopeLabel?: string;
}) {
  return (
    <Box
      flexDirection="row"
      justifyContent="space-between"
      paddingX={1}
      borderStyle="round"
      borderColor={c(ACCENT)}
    >
      <Box>
        <Text bold color={c(ACCENT)}>
          ◉ rvu
        </Text>
        {scopeLabel && (
          <>
            <Text color={c(MUTED)}> · </Text>
            <Text color={c(SUCCESS)}>{scopeLabel}</Text>
          </>
        )}
        <Text color={c(MUTED)}> · </Text>
        <Text color={c(ACCENT_SOFT)}>{filterLabel}</Text>
        <Text color={c(MUTED)}> · sort: </Text>
        <Text color={c(HIGHLIGHT)}>{SORT_LABELS[sortMode]}</Text>
        <Text color={c(MUTED)}>
          {"  "}
          {matchCount !== null
            ? `${matchCount} of ${sessionCount}`
            : `${sessionCount} sessions`}
        </Text>
      </Box>
      <Box>
        {batchLoading && (
          <Text color={c(ACCENT)}>{spinner} metrics </Text>
        )}
        {summaryProgress && (
          <Text color={c(ACCENT)}>
            {spinner} summarising {summaryProgress.done}/{summaryProgress.total}{" "}
          </Text>
        )}
        {searchMode && (
          <>
            <Text color={c(HIGHLIGHT)}>/{searchQuery}</Text>
            <Text color={c(MUTED)}>█</Text>
          </>
        )}
      </Box>
    </Box>
  );
}

// ============================================================================
// Session list
// ============================================================================

// Tiny glyph + colour per title kind, shown in place of the generic ●/★ icon.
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

function SessionList({
  rows,
  selectedIndex,
  height,
  width,
  scrollOffset,
  searchQuery,
  metricsMap,
  isWarming,
  squareSpinner,
}: {
  rows: Row[];
  selectedIndex: number;
  height: number;
  width: number;
  scrollOffset: number;
  searchQuery: string;
  metricsMap: Map<string, SessionMetrics>;
  isWarming: boolean;
  squareSpinner: string;
}) {
  const visibleRows = rows.slice(scrollOffset, scrollOffset + height);
  const maxWidth = width - 4;

  return (
    <Box flexDirection="column" width={width} height={height} overflowY="hidden">
      {visibleRows.map((row, i) => {
        const actualIndex = scrollOffset + i;
        const selected = actualIndex === selectedIndex;

        if (row.kind === "project") {
          const glyph = row.collapsed ? "▸" : "▾";
          const cursor = selected ? "❯ " : "  ";
          const parts = highlightMatches(row.project.name, searchQuery);

          // Sum cost across cached session metrics for this project.
          // Show progressively as metrics land — no spinner.
          let projectCost = 0;
          for (const s of row.project.sessions) {
            const m = metricsMap.get(s.sessionId);
            if (m) projectCost += m.totalCost;
          }
          const showCost = projectCost > 0;
          const costText = showCost ? formatCost(projectCost) : "";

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
                        <Text key={idx} color={c(HIGHLIGHT)} inverse>
                          {p.segment}
                        </Text>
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

        // Session row — fixed-width meta column on the right; title shrinks to fit
        const { glyph, color: iconColor } = iconForKind(row.session.titleKind);
        const cursor = selected ? "  ❯ " : "    ";
        const titleText = row.session.title || row.session.sessionId.slice(0, 8);
        const metrics = metricsMap.get(row.session.sessionId);
        const nameParts = highlightMatches(titleText, searchQuery);

        // Build right-side meta: time · branch (≡ prefix for worktree sessions)
        const branch = row.session.gitBranch
          ? (row.session.isWorktree ? "≡" : "") + truncate(row.session.gitBranch, 12)
          : "";
        const time = formatRelativeTime(row.session.modified);
        const metaText = branch ? `${time} · ${branch}` : time;

        return (
          <Box key={row.session.sessionId} width={width}>
            {/* Title side — flex grow + shrink, truncates with ellipsis */}
            <Box flexGrow={1} flexShrink={1} minWidth={0}>
              <Text wrap="truncate-end">
                <Text color={c(ACCENT)}>{cursor}</Text>
                <Text color={c(iconColor)}>{glyph}</Text>
                <Text> </Text>
                <Text bold={selected} color={selected ? c(HIGHLIGHT) : undefined}>
                  {nameParts.map((p, idx) =>
                    p.match ? (
                      <Text key={idx} color={c(HIGHLIGHT)} inverse>
                        {p.segment}
                      </Text>
                    ) : (
                      <Text key={idx}>{p.segment}</Text>
                    ),
                  )}
                </Text>
              </Text>
            </Box>

            {/* Right meta column — fixed, never shrinks */}
            <Box flexShrink={0} marginRight={1}>
              <Text color={c(MUTED)}>
                {"  "}
                {metaText}
              </Text>
              {metrics && metrics.activities.length > 0 && (
                <>
                  <Text>{" "}</Text>
                  {metrics.activities.slice(0, 3).map((a, idx) => (
                    <Text key={idx} color={c(CATEGORY_COLORS[a.category])}>
                      ●
                    </Text>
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

// ============================================================================
// Preview pane components
// ============================================================================

function HBar({
  value,
  max,
  width,
}: {
  value: number;
  max: number;
  width: number;
}) {
  if (max <= 0 || width <= 0) {
    return <Text color={c(DIM_BAR)}>{"░".repeat(Math.max(0, width))}</Text>;
  }
  const filled = Math.round((value / max) * width);
  const fillChars: React.ReactNode[] = [];
  for (let i = 0; i < Math.min(filled, width); i++) {
    fillChars.push(
      <Text key={i} color={c(gradientColor(i / Math.max(1, width - 1)))}>
        █
      </Text>,
    );
  }
  return (
    <Text>
      <Text>{fillChars}</Text>
      <Text color={c(DIM_BAR)}>{"░".repeat(Math.max(width - filled, 0))}</Text>
    </Text>
  );
}

function ActivitySection({
  activities,
  barWidth,
  nameWidth,
}: {
  activities: ActivityBreakdown[];
  barWidth: number;
  nameWidth: number;
}) {
  if (activities.length === 0) return null;
  const maxCost = Math.max(...activities.map((a) => a.cost));
  const costW = 8;
  const turnsW = 6;
  const oneShotW = 7;

  return (
    <Box flexDirection="column" marginTop={1}>
      <Text bold color={c(SECTION_COLORS.activity)}>
        By Activity
      </Text>
      <Text color={c(MUTED)} wrap="truncate">
        {" ".repeat(barWidth + nameWidth + 1)}
        {padLeft("cost", costW)}
        {padLeft("turns", turnsW)}
        {padLeft("1-shot", oneShotW)}
      </Text>
      {activities.map((a) => {
        const label = CATEGORY_LABELS[a.category];
        const color = CATEGORY_COLORS[a.category];
        const oneShotStr =
          a.editTurns > 0
            ? `${Math.round((a.oneShotTurns / a.editTurns) * 100)}%`
            : "-";
        const oneShotColor =
          a.editTurns > 0
            ? a.oneShotTurns === a.editTurns
              ? SUCCESS
              : GOLD
            : undefined;
        return (
          <Text key={a.category} wrap="truncate">
            <HBar value={a.cost} max={maxCost} width={barWidth} />
            <Text> </Text>
            <Text color={c(color)}>{padRight(label, nameWidth)}</Text>
            <Text color={c(GOLD)}>{padLeft(formatCost(a.cost), costW)}</Text>
            <Text>{padLeft(String(a.turns), turnsW)}</Text>
            {oneShotColor ? (
              <Text color={c(oneShotColor)}>
                {padLeft(oneShotStr, oneShotW)}
              </Text>
            ) : (
              <Text color={c(MUTED)}>{padLeft(oneShotStr, oneShotW)}</Text>
            )}
          </Text>
        );
      })}
    </Box>
  );
}

function ModelSection({
  models,
  barWidth,
  nameWidth,
}: {
  models: ModelBreakdown[];
  barWidth: number;
  nameWidth: number;
}) {
  if (models.length === 0) return null;
  const maxCost = Math.max(...models.map((m) => m.cost));
  const costW = 8;
  const callsW = 6;
  return (
    <Box flexDirection="column" marginTop={1}>
      <Text bold color={c(SECTION_COLORS.model)}>
        By Model
      </Text>
      <Text color={c(MUTED)} wrap="truncate">
        {" ".repeat(barWidth + nameWidth + 1)}
        {padLeft("cost", costW)}
        {padLeft("calls", callsW)}
      </Text>
      {models.map((m) => (
        <Text key={m.model} wrap="truncate">
          <HBar value={m.cost} max={maxCost} width={barWidth} />
          <Text> </Text>
          <Text>{padRight(m.model, nameWidth)}</Text>
          <Text color={c(GOLD)}>{padLeft(formatCost(m.cost), costW)}</Text>
          <Text>{padLeft(String(m.calls), callsW)}</Text>
        </Text>
      ))}
    </Box>
  );
}

function CountSection({
  title,
  color,
  items,
  barWidth,
  nameWidth,
  max,
}: {
  title: string;
  color: string;
  items: ToolCount[];
  barWidth: number;
  nameWidth: number;
  max?: number;
}) {
  if (items.length === 0) return null;
  const shown = items.slice(0, max ?? 10);
  const maxCalls = Math.max(...shown.map((t) => t.calls));
  const callsW = 6;
  return (
    <Box flexDirection="column" marginTop={1}>
      <Text bold color={c(color)}>
        {title}
      </Text>
      <Text color={c(MUTED)} wrap="truncate">
        {" ".repeat(barWidth + nameWidth + 1)}
        {padLeft("calls", callsW)}
      </Text>
      {shown.map((t) => (
        <Text key={t.name} wrap="truncate">
          <HBar value={t.calls} max={maxCalls} width={barWidth} />
          <Text> </Text>
          <Text>{padRight(t.name, nameWidth)}</Text>
          <Text>{padLeft(String(t.calls), callsW)}</Text>
        </Text>
      ))}
    </Box>
  );
}

// ============================================================================
// Preview pane
// ============================================================================

type PreviewTarget =
  | { kind: "session"; session: Session }
  | { kind: "project"; project: Project };

function PreviewPane({
  target,
  metrics,
  loading,
  spinner,
  width,
  height,
}: {
  target: PreviewTarget | null;
  metrics: SessionMetrics | null;
  loading: boolean;
  spinner: string;
  width: number;
  height: number;
}) {
  if (!target) {
    return (
      <Box
        width={width}
        height={height}
        flexDirection="column"
        borderStyle="round"
        borderColor={c(MUTED)}
        paddingX={1}
      >
        <Text color={c(MUTED)}>No selection</Text>
      </Box>
    );
  }

  const maxW = Math.max(10, width - 4);
  const inner = width - 4;
  const barWidth = Math.max(6, Math.min(10, inner - 28));
  const nameWidth = Math.max(8, inner - barWidth - 22);

  return (
    <Box
      width={width}
      height={height}
      flexDirection="column"
      borderStyle="round"
      borderColor={c(ACCENT)}
      paddingX={1}
      overflowY="hidden"
    >
      {target.kind === "session" ? (
        <>
          <Box>
            <Text bold color={c(ACCENT_SOFT)} wrap="truncate">
              {truncate(target.session.title || "Unnamed", maxW)}
            </Text>
          </Box>
          <Box marginTop={1} flexDirection="column">
            <Box>
              <Text color={c(MUTED)}>Branch:   </Text>
              <Text color={c(SUCCESS)}>{target.session.gitBranch || "—"}</Text>
            </Box>
            <Box>
              <Text color={c(MUTED)}>Dir:      </Text>
              <Text>{truncate(target.session.projectPath, maxW - 10)}</Text>
            </Box>
            <Box>
              <Text color={c(MUTED)}>Duration: </Text>
              <Text>
                {formatDuration(target.session.created, target.session.modified)}
              </Text>
              <Text color={c(MUTED)}>   Modified: </Text>
              <Text>{formatRelativeTime(target.session.modified)}</Text>
            </Box>
          </Box>
        </>
      ) : (
        <>
          <Box>
            <Text bold color={c(ACCENT_SOFT)} wrap="truncate">
              {target.project.name}/
            </Text>
          </Box>
          <Box marginTop={1} flexDirection="column">
            <Box>
              <Text color={c(MUTED)}>Path:     </Text>
              <Text>{truncate(target.project.originalPath, maxW - 10)}</Text>
            </Box>
            <Box>
              <Text color={c(MUTED)}>Sessions: </Text>
              <Text color={c(HIGHLIGHT)}>
                {String(target.project.sessions.length)}
              </Text>
            </Box>
          </Box>
        </>
      )}

      {metrics && (
        <Box flexDirection="column">
          <Box>
            <Text color={c(MUTED)}>Turns:    </Text>
            <Text>{String(metrics.turns)}</Text>
            <Text color={c(MUTED)}>   Cost: </Text>
            <Text color={c(GOLD)}>{formatCost(metrics.totalCost)}</Text>
            <Text color={c(MUTED)}>   Cache: </Text>
            <Text color={c(SECTION_COLORS.coreTools)}>
              {metrics.cacheHitPct.toFixed(0)}%
            </Text>
          </Box>
          <Box>
            <Text color={c(MUTED)}>Tokens:   </Text>
            <Text>{formatTokens(metrics.totalInputTokens)} in / </Text>
            <Text>{formatTokens(metrics.totalOutputTokens)} out / </Text>
            <Text color={c(MUTED)}>
              {formatTokens(metrics.totalCacheReadTokens)} cached
            </Text>
          </Box>
          {metrics.slug && (
            <Box>
              <Text color={c(MUTED)}>Slug:     </Text>
              <Text color={c(MUTED)}>{metrics.slug}</Text>
            </Box>
          )}
        </Box>
      )}

      {loading && !metrics && (
        <Box marginTop={1}>
          <Text color={c(ACCENT)}>{spinner}</Text>
          <Text color={c(MUTED)}>
            {" "}
            {target.kind === "project"
              ? `Aggregating ${target.project.sessions.length} sessions…`
              : "Computing metrics…"}
          </Text>
        </Box>
      )}

      {metrics && (
        <>
          <ActivitySection
            activities={metrics.activities}
            barWidth={barWidth}
            nameWidth={nameWidth}
          />
          <ModelSection
            models={metrics.models}
            barWidth={barWidth}
            nameWidth={nameWidth}
          />
          <CountSection
            title="Core Tools"
            color={SECTION_COLORS.coreTools}
            items={metrics.coreTools}
            barWidth={barWidth}
            nameWidth={nameWidth}
            max={8}
          />
          <CountSection
            title="Shell Commands"
            color={SECTION_COLORS.shellCommands}
            items={metrics.shellCommands}
            barWidth={barWidth}
            nameWidth={nameWidth}
            max={8}
          />
          <CountSection
            title="MCP Servers"
            color={SECTION_COLORS.mcpServers}
            items={metrics.mcpServers}
            barWidth={barWidth}
            nameWidth={nameWidth}
            max={6}
          />
        </>
      )}
    </Box>
  );
}

// ============================================================================
// Help overlay
// ============================================================================

function HelpOverlay({ width, height }: { width: number; height: number }) {
  const keybinds: [string, string][] = [
    ["j / ↓", "move down"],
    ["k / ↑", "move up"],
    ["gg / G", "top / bottom"],
    ["Enter", "resume session / toggle project"],
    ["Space / h / l", "collapse / expand project"],
    ["zc / zo / za", "collapse all / expand all / toggle"],
    ["/", "search (esc to clear)"],
    ["s", "cycle sort: recent → count → cost → a–z"],
    ["t", "trends & calendar (m: chart metric, M: heatmap metric)"],
    ["v", "preview session transcript (Enter to resume)"],
    ["T", "toggle show empty/ghost sessions"],
    ["M", "load metrics for visible sessions"],
    ["L", "cycle launcher (inline → tmux → workmux → workmux sandbox)"],
    ["S", "generate summaries (spawns claude -p)"],
    ["1 / 3", "step period shorter / longer (today → 7d → 30d → 3m → 6m → 1y → all)"],
    ["2", "reset period to 7 days"],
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

// ============================================================================
// Status bar
// ============================================================================

function StatusBar({
  totalCost,
  visibleCount,
  totalCount,
  flash,
}: {
  totalCost: number | null;
  visibleCount: number;
  totalCount: number;
  flash: string | null;
}) {
  return (
    <Box
      flexDirection="row"
      justifyContent="space-between"
      paddingX={1}
      borderStyle="round"
      borderColor={c(MUTED)}
    >
      <Box>
        {flash ? (
          <Text color={c(HIGHLIGHT)}>{flash}</Text>
        ) : (
          <Text color={c(MUTED)}>
            <Text bold color={c(ACCENT_SOFT)}>?</Text> help{"  "}
            <Text bold color={c(ACCENT_SOFT)}>j/k</Text> nav{"  "}
            <Text bold color={c(ACCENT_SOFT)}>Enter</Text> open{"  "}
            <Text bold color={c(ACCENT_SOFT)}>/</Text> search{"  "}
            <Text bold color={c(ACCENT_SOFT)}>s</Text> sort{"  "}
            <Text bold color={c(ACCENT_SOFT)}>1</Text>/<Text bold color={c(ACCENT_SOFT)}>3</Text> period{"  "}
            <Text bold color={c(ACCENT_SOFT)}>t</Text> trends{"  "}
            <Text bold color={c(ACCENT_SOFT)}>v</Text> preview{"  "}
            <Text bold color={c(ACCENT_SOFT)}>L</Text> launcher{"  "}
            <Text bold color={c(ACCENT_SOFT)}>q</Text> quit
          </Text>
        )}
      </Box>
      <Box>
        <Text color={c(MUTED)}>
          {visibleCount !== totalCount
            ? `${visibleCount} / ${totalCount} sessions`
            : `${totalCount} sessions`}
          {totalCost !== null && (
            <>
              {"  "}
              <Text color={c(GOLD)}>{formatCost(totalCost)}</Text>
            </>
          )}
        </Text>
      </Box>
    </Box>
  );
}

// ============================================================================
// App
// ============================================================================

function App({
  initialFilter,
  initialSince,
  initialSort,
  initialLauncher,
  herePath,
  demo,
}: {
  initialFilter: FilterOptions;
  initialSince: string;
  initialSort: SortMode;
  initialLauncher?: LauncherKind | null;
  herePath?: string;
  demo?: boolean;
}) {
  const { exit } = useApp();
  const { width: termWidth, height: rawHeight } = useTerminalSize();
  const termHeight = rawHeight - 4;

  const [rawProjects, setRawProjects] = useState<Project[]>([]);
  const [filter, setFilter] = useState<FilterOptions>(initialFilter);
  const [sinceLabel, setSinceLabel] = useState(initialSince);
  const [periodIndex, setPeriodIndex] = useState(() => {
    // Best-effort: snap to the cycle entry that matches initialSince
    const i = PERIOD_CYCLE.indexOf(initialSince.toLowerCase().trim());
    return i >= 0 ? i : defaultPeriodIndex();
  });
  const [sortMode, setSortMode] = useState<SortMode>(initialSort);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [metrics, setMetrics] = useState<SessionMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsVersion, setMetricsVersion] = useState(0); // bumps on cache update
  const [batchLoading, setBatchLoading] = useState(false);
  const [isWarming, setIsWarming] = useState(false);
  const [summaryProgress, setSummaryProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [summaryRefresh, setSummaryRefresh] = useState(0);
  const [showTrivial, setShowTrivial] = useState(false);
  const [calendarMetric, setCalendarMetric] = useState<HeatmapMetric>("cost");
  const [calendarProjects, setCalendarProjects] = useState<Project[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [trendsMode, setTrendsMode] = useState(false);
  const [trendsMetric, setTrendsMetric] = useState<TrendsMetric>("cost");
  const [previewSession, setPreviewSession] = useState<Session | null>(null);
  const [searchMode, setSearchMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [pendingG, setPendingG] = useState(false);
  const [pendingZ, setPendingZ] = useState(false);
  const [launcherKind, setLauncherKind] = useState<LauncherKind>("inline");
  const [sandboxEnabled, setSandboxEnabled] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  // Resolve the active launcher + sandbox (CLI override → config → defaults)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cfg = await getConfig();
      if (cancelled) return;
      setLauncherKind(initialLauncher ?? cfg.launcher ?? "inline");
      setSandboxEnabled(cfg.sandbox ?? false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-dismiss flash messages after 2.5s
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(id);
  }, [flash]);

  // Dispatch resume via the configured launcher. inline exits Ink so claude
  // takes the TTY; tmux/workmux spawn detached and we stay alive.
  // Display label for the current launcher+sandbox combo
  const launcherLabel = launcherKind === "workmux" && sandboxEnabled
    ? "workmux sandbox"
    : launcherKind;

  const performLaunch = useCallback(
    (session: Session) => {
      const kind = launcherKind;
      const fork = session.isActive;
      const sandbox = sandboxEnabled && kind === "workmux";
      const label = sandbox ? "workmux sandbox" : kind;
      setFlash(
        fork
          ? `session is live — forking (${label})…`
          : `launching (${label})…`,
      );
      if (kind === "inline") {
        exit();
        setTimeout(() => {
          launchSession(session, "inline", { fork });
          process.exit(0);
        }, 50);
        return;
      }
      const result = launchSession(session, kind, { fork, sandbox });
      setFlash(
        result.error
          ? `error: ${result.error}`
          : result.message ?? `launched (${label})`,
      );
    },
    [launcherKind, sandboxEnabled, exit],
  );

  const metricsMap = useMemo(() => {
    void metricsVersion; // re-run on version bump
    return getSessionMetricsCache();
  }, [metricsVersion]);

  const projects = useMemo(() => {
    void summaryRefresh; // re-derive rows on summary updates

    // Hide trivial (empty/ghost) sessions unless user toggles
    const filtered = rawProjects
      .map((p) => ({
        ...p,
        sessions: p.sessions.filter((s) => {
          if (showTrivial) return true;
          if (
            s.titleKind === "empty" &&
            s.fileSize < 2000 &&
            (s.messageCount ?? 0) === 0
          ) {
            return false;
          }
          return true;
        }),
      }))
      .filter((p) => p.sessions.length > 0);

    // Pass metricsMap so 'cost' sort actually sees per-session totals.
    return sortProjects(filtered, sortMode, getSessionMetricsCache());
  }, [rawProjects, sortMode, summaryRefresh, showTrivial, metricsVersion]);
  const rows = useMemo(() => buildRows(projects, collapsed), [projects, collapsed]);

  const overviewStats = useMemo(
    () =>
      computeOverview(projects, metricsMap, {
        from: filter.since,
        to: filter.until,
      }),
    [projects, metricsMap, metricsVersion, filter.since, filter.until],
  );

  const wide = termWidth >= 90;
  const leftWidth = wide ? Math.floor(termWidth * 0.55) : termWidth;
  const rightWidth = wide ? termWidth - leftWidth : 0;
  // Overview now lives inside the left column above the session list.
  // The right pane gets the full listHeight; the session list inside the
  // left column gets listHeight - overviewLines.
  // overviewLines = 2 content lines + 1 trailing blank gap.
  const overviewLines = !trendsMode ? 3 : 0;
  const listHeight = Math.max(5, termHeight - 2);

  const spinner = useSpinner(metricsLoading);
  const squareSpinner = useSquareSpinner(isWarming);

  // Load sessions
  useEffect(() => {
    setLoading(true);
    scanAllSessions(filter).then((scanned) => {
      let p = herePath ? filterByHere(scanned, herePath) : scanned;
      if (demo) p = sanitizeProjects(p);
      setRawProjects(p);

      // Start with every project collapsed — scan the tree, expand what you want
      setCollapsed(new Set(p.map((proj) => proj.originalPath)));

      setSelectedIndex(-1);
      setScrollOffset(0);
      setMetrics(null);
      setLoading(false);

      // Auto-warm metrics in the background so project cost totals + activity
      // pips appear without the user pressing M. Concurrency-capped, fire-and-forget.
      void warmMetricsInBackground(p);
    });
  }, [filter]);

  // Background metrics warmer — caps both per-project and global concurrency.
  // Bumps metricsVersion in batches so the UI refreshes progressively without
  // re-rendering on every single completion.
  const warmMetricsInBackground = useCallback(
    async (projects: Project[]) => {
      const allSessions = projects.flatMap((p) => p.sessions);
      if (allSessions.length === 0) return;

      setIsWarming(true);
      const queue = [...allSessions];
      const CONCURRENCY = 2;
      let processed = 0;

      async function worker() {
        while (queue.length > 0) {
          const s = queue.shift();
          if (!s) break;
          try {
            await enrichSession(s);
          } catch {
            // skip
          }
          processed++;
          // Bump version every 5 sessions so the UI updates progressively
          if (processed % 5 === 0) setMetricsVersion((v) => v + 1);
        }
      }

      const workers = Array.from(
        { length: Math.min(CONCURRENCY, queue.length) },
        () => worker(),
      );
      await Promise.all(workers);
      setMetricsVersion((v) => v + 1);
      setIsWarming(false);
    },
    [],
  );

  // Auto-select first row
  useEffect(() => {
    if (rows.length > 0 && selectedIndex === -1) {
      setSelectedIndex(0);
    }
    if (selectedIndex >= rows.length && rows.length > 0) {
      setSelectedIndex(rows.length - 1);
    }
  }, [rows.length]);

  // Stable identity key for the selected target — prevents re-fetch when `rows`
  // changes for other reasons (sort, metric version bump, collapse toggles).
  const selectedRow = rows[selectedIndex];
  const selectedKey = selectedRow
    ? selectedRow.kind === "session"
      ? `s:${selectedRow.session.sessionId}`
      : `p:${selectedRow.project.originalPath}`
    : null;

  // Compute metrics for selected row
  useEffect(() => {
    if (!selectedRow) {
      setMetrics(null);
      setMetricsLoading(false);
      return;
    }

    let cancelled = false;
    setMetrics(null);
    setMetricsLoading(true);

    const promise =
      selectedRow.kind === "session"
        ? enrichSession(selectedRow.session)
        : enrichProject(selectedRow.project);

    promise.then((data) => {
      if (!cancelled) {
        setMetrics(data);
        setMetricsLoading(false);
        setMetricsVersion((v) => v + 1);
      }
    });
    return () => {
      cancelled = true;
    };
    // Re-fetch only when the selected target identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  // Memoize calendar day-aggregation — recompute only when inputs actually change.
  // Without this, every frame would re-walk thousands of sessions and allocate
  // fresh Maps, feeding V8 heap pressure.
  const calendarByDay = useMemo(
    () => aggregateByDay(calendarProjects, metricsMap).byDay,
    [calendarProjects, metricsMap, metricsVersion],
  );

  // Scan all sessions (bypasses current --since) for calendar view
  // Load all-time session data for the calendar heatmap (shared by calendar
  // view and the compact heatmap inside the trends view).
  const loadCalendarData = useCallback(async () => {
    if (calendarProjects.length > 0) return; // already loaded
    setCalendarLoading(true);
    const allTime = {
      since: new Date(0),
      until: new Date(),
    };
    const p = await scanAllSessions(allTime);
    setCalendarProjects(p);
    setCalendarLoading(false);
  }, [calendarProjects.length]);


  // Batch summarize: spawn claude -p to generate summaries for visible sessions.
  // Progress counter updates the header; titles refresh once each summary lands.
  const batchSummarize = useCallback(async () => {
    const visibleSessions = rows
      .filter((r): r is Extract<Row, { kind: "session" }> => r.kind === "session")
      .slice(0, 20) // small cap — real usage via `rvu summarize` CLI
      .map((r) => ({
        sessionId: r.session.sessionId,
        fullPath: r.session.fullPath,
      }));

    setSummaryProgress({ done: 0, total: visibleSessions.length });

    await summarizeBatch(visibleSessions, {
      concurrency: 3,
      onProgress: (done, total, sessionId, result) => {
        setSummaryProgress({ done, total });
        if (typeof result === "string" && result) {
          // Mutate in-place; dashboard rows read from rawProjects, bump version
          const s = rawProjects
            .flatMap((p) => p.sessions)
            .find((x) => x.sessionId === sessionId);
          if (s) {
            s.title = result;
            s.titleKind = "user";
            s.titleSubtitle = undefined;
          }
          setSummaryRefresh((v) => v + 1);
        }
      },
    });

    setSummaryProgress(null);
  }, [rows, rawProjects]);

  // Batch compute: run through visible sessions and enrich them (respects cache).
  // Bumps metricsVersion only at the end to avoid re-render storms.
  const batchCompute = useCallback(async () => {
    setBatchLoading(true);
    const visibleSessions = rows
      .filter((r): r is Extract<Row, { kind: "session" }> => r.kind === "session")
      .slice(0, 50);

    const batchSize = 4;
    for (let i = 0; i < visibleSessions.length; i += batchSize) {
      const batch = visibleSessions.slice(i, i + batchSize);
      await Promise.all(batch.map((r) => enrichSession(r.session)));
    }
    setMetricsVersion((v) => v + 1);
    setBatchLoading(false);
  }, [rows]);

  const moveSelection = useCallback(
    (direction: 1 | -1) => {
      if (rows.length === 0) return;
      let next = selectedIndex + direction;
      if (next < 0) next = 0;
      if (next >= rows.length) next = rows.length - 1;
      // Skip divider rows
      while (next >= 0 && next < rows.length && rows[next]?.kind === "divider") {
        next += direction;
      }
      if (next < 0) next = 0;
      if (next >= rows.length) next = rows.length - 1;
      setSelectedIndex(next);

      if (next < scrollOffset) {
        setScrollOffset(next);
      } else if (next >= scrollOffset + listHeight - 1) {
        setScrollOffset(Math.max(0, next - listHeight + 2));
      }
    },
    [rows.length, selectedIndex, scrollOffset, listHeight],
  );

  const toggleCollapsed = useCallback(
    (project: Project) => {
      setCollapsed((prev) => {
        const next = new Set(prev);
        if (next.has(project.originalPath)) next.delete(project.originalPath);
        else next.add(project.originalPath);
        return next;
      });
    },
    [],
  );

  const switchFilter = useCallback((since: string) => {
    const range = parseTimeRange(since);
    setSinceLabel(since);
    setFilter((f) => ({ ...f, ...range, search: undefined }));
    setSearchQuery("");
    setSearchMode(false);
  }, []);

  useInput((input, key) => {
    // Preview pager has its own keymap (TranscriptPreview useInput). Skip
    // ours so we don't double-handle keys like Enter or Esc.
    if (previewSession) {
      return;
    }

    // Trends/analysis mode has its own keymap (calendar is embedded within)
    if (trendsMode) {
      if (input === "t" || key.escape || input === "q") {
        setTrendsMode(false);
        return;
      }
      if (input === "m") {
        setTrendsMetric((m) => nextTrendsMetric(m));
        return;
      }
      if (input === "M") {
        setCalendarMetric((m) => nextMetric(m));
        return;
      }
      // Period cycling
      if (input === "1") {
        const next = nextPeriod(periodIndex, -1);
        if (next !== periodIndex) {
          setPeriodIndex(next);
          switchFilter(PERIOD_CYCLE[next]!);
        }
        return;
      }
      if (input === "3") {
        const next = nextPeriod(periodIndex, 1);
        if (next !== periodIndex) {
          setPeriodIndex(next);
          switchFilter(PERIOD_CYCLE[next]!);
        }
        return;
      }
      return;
    }

    // Help overlay: any key dismisses
    if (showHelp) {
      setShowHelp(false);
      return;
    }

    // Search mode input
    if (searchMode) {
      if (key.escape) {
        setSearchMode(false);
        setSearchQuery("");
        setFilter((f) => ({ ...f, search: undefined }));
        return;
      }
      if (key.return) {
        setSearchMode(false);
        return;
      }
      if (key.backspace || key.delete) {
        const newQuery = searchQuery.slice(0, -1);
        setSearchQuery(newQuery);
        setFilter((f) => ({ ...f, search: newQuery || undefined }));
        return;
      }
      if (input && !key.ctrl && !key.meta) {
        const newQuery = searchQuery + input;
        setSearchQuery(newQuery);
        setFilter((f) => ({ ...f, search: newQuery }));
      }
      return;
    }

    // pending z prefix (zc, zo, za)
    if (pendingZ) {
      setPendingZ(false);
      if (input === "c") {
        setCollapsed(new Set(projects.map((p) => p.originalPath)));
      } else if (input === "o") {
        setCollapsed(new Set());
      } else if (input === "a") {
        // Toggle current row's project
        const row = rows[selectedIndex];
        if (row) toggleCollapsed(row.project);
      }
      return;
    }

    // pending g prefix (gg)
    if (pendingG) {
      setPendingG(false);
      if (input === "g") {
        setSelectedIndex(0);
        setScrollOffset(0);
      }
      return;
    }

    if (input === "q") { exit(); return; }
    if (input === "?") { setShowHelp(true); return; }

    if (input === "/") {
      setSearchMode(true);
      setSearchQuery("");
      return;
    }

    if (key.escape) {
      setSearchQuery("");
      setFilter((f) => ({ ...f, search: undefined }));
      return;
    }

    if (input === "j" || key.downArrow) { moveSelection(1); return; }
    if (input === "k" || key.upArrow) { moveSelection(-1); return; }

    if (input === "g") { setPendingG(true); return; }
    if (input === "G") {
      if (rows.length > 0) {
        setSelectedIndex(rows.length - 1);
        setScrollOffset(Math.max(0, rows.length - listHeight + 2));
      }
      return;
    }

    if (input === "z") { setPendingZ(true); return; }

    // Collapse/expand on project rows
    if (input === "h" || key.leftArrow) {
      const row = rows[selectedIndex];
      if (row?.kind === "project") {
        setCollapsed((prev) => new Set(prev).add(row.project.originalPath));
      } else if (row?.kind === "session") {
        // Jump to parent project row
        const projectIdx = rows.findIndex(
          (r, i) =>
            i <= selectedIndex &&
            r.kind === "project" &&
            r.project.originalPath === row.project.originalPath,
        );
        if (projectIdx >= 0) setSelectedIndex(projectIdx);
      }
      return;
    }
    if (input === "l" || key.rightArrow) {
      const row = rows[selectedIndex];
      if (row?.kind === "project" && row.collapsed) {
        setCollapsed((prev) => {
          const next = new Set(prev);
          next.delete(row.project.originalPath);
          return next;
        });
      }
      return;
    }

    if (input === " ") {
      const row = rows[selectedIndex];
      if (row?.kind === "project") toggleCollapsed(row.project);
      return;
    }

    if (input === "s") {
      setSortMode((m) => nextSortMode(m));
      return;
    }

    if (input === "M") {
      batchCompute();
      return;
    }

    if (input === "S") {
      batchSummarize();
      return;
    }

    if (input === "T") {
      setShowTrivial((v) => !v);
      return;
    }

    if (input === "t") {
      setTrendsMode(true);
      void loadCalendarData();
      return;
    }

    if (input === "v") {
      const row = rows[selectedIndex];
      if (row?.kind === "session") {
        setPreviewSession(row.session);
      }
      return;
    }

    if (input === "L") {
      // Cycle: inline → tmux → workmux → workmux sandbox → inline
      const currentIdx = LAUNCHER_DISPLAY.findIndex(
        (d) => d.launcher === launcherKind && d.sandbox === sandboxEnabled,
      );
      const nextIdx = (currentIdx + 1) % LAUNCHER_DISPLAY.length;
      const next = LAUNCHER_DISPLAY[nextIdx]!;
      setLauncherKind(next.launcher);
      setSandboxEnabled(next.sandbox);
      void saveConfig({ launcher: next.launcher, sandbox: next.sandbox });
      setFlash(`launcher: ${next.label}`);
      return;
    }

    // 1 = step shorter range, 3 = step longer, 2 = reset to default (7 days)
    if (input === "1") {
      const next = nextPeriod(periodIndex, -1);
      if (next !== periodIndex) {
        setPeriodIndex(next);
        switchFilter(PERIOD_CYCLE[next]!);
      }
      return;
    }
    if (input === "2") {
      const def = defaultPeriodIndex();
      setPeriodIndex(def);
      switchFilter(PERIOD_CYCLE[def]!);
      return;
    }
    if (input === "3") {
      const next = nextPeriod(periodIndex, 1);
      if (next !== periodIndex) {
        setPeriodIndex(next);
        switchFilter(PERIOD_CYCLE[next]!);
      }
      return;
    }

    if (key.return) {
      const row = rows[selectedIndex];
      if (!row) return;
      if (row.kind === "session") {
        performLaunch(row.session);
      } else {
        // Enter on project: toggle collapse
        toggleCollapsed(row.project);
      }
      return;
    }
  });

  // Derive preview target (selectedRow already computed above)
  const previewTarget: PreviewTarget | null = selectedRow
    ? selectedRow.kind === "session"
      ? { kind: "session", session: selectedRow.session }
      : { kind: "project", project: selectedRow.project }
    : null;

  const filterLabel = getFilterLabel(sinceLabel);
  const sessionCount = totalSessionCount(rawProjects);
  const matchCount = searchQuery ? totalSessionCount(projects) : null;

  const totalVisibleCost = metrics?.totalCost ?? null;
  const visibleCount = totalSessionCount(projects);

  return (
    <Box flexDirection="column" width={termWidth}>
      <Header
        filterLabel={filterLabel}
        sortMode={sortMode}
        sessionCount={sessionCount}
        matchCount={matchCount}
        searchMode={searchMode}
        searchQuery={searchQuery}
        batchLoading={batchLoading}
        summaryProgress={summaryProgress}
        spinner={spinner}
        scopeLabel={herePath ? shortProjectName(herePath) : undefined}
      />

      {previewSession ? (
        <TranscriptPreview
          session={previewSession}
          width={termWidth}
          height={listHeight}
          onResume={() => {
            // Resume via the active launcher — inline exits Ink, tmux/workmux
            // spawn and stay alive. performLaunch handles both.
            const toResume = previewSession;
            setPreviewSession(null);
            performLaunch(toResume);
          }}
          onClose={() => setPreviewSession(null)}
        />
      ) : trendsMode ? (
        <TrendsView
          projects={projects}
          metricsMap={metricsMap}
          metric={trendsMetric}
          width={termWidth}
          height={listHeight}
          from={filter.since}
          to={filter.until}
          calendarByDay={calendarByDay}
          calendarMetric={calendarMetric}
          calendarLoading={calendarLoading}
        />
      ) : loading ? (
        <Box paddingX={2} paddingY={1}>
          <Text color={c(ACCENT)}>{spinner}</Text>
          <Text color={c(MUTED)}> Scanning sessions…</Text>
        </Box>
      ) : sessionCount === 0 ? (
        <Box flexDirection="column" paddingX={2} paddingY={1}>
          <Text color={c(MUTED)}>
            ○ no sessions for {filterLabel.toLowerCase()}
          </Text>
          <Text color={c(MUTED)}>
            try: <Text bold color={c(ACCENT_SOFT)}>2</Text> week{"  "}
            <Text bold color={c(ACCENT_SOFT)}>3</Text> month
          </Text>
        </Box>
      ) : showHelp ? (
        <Box paddingX={2} paddingY={1}>
          <HelpOverlay width={termWidth} height={listHeight} />
        </Box>
      ) : (
        <Box flexDirection="row">
          {/* Left column — overview banner sits above the session list,
              so the right preview pane runs full height alongside */}
          <Box flexDirection="column" width={leftWidth}>
            <Overview stats={overviewStats} />
            <SessionList
              rows={rows}
              selectedIndex={selectedIndex}
              height={listHeight - overviewLines}
              width={leftWidth}
              scrollOffset={scrollOffset}
              searchQuery={searchQuery}
              metricsMap={metricsMap}
              isWarming={isWarming}
              squareSpinner={squareSpinner}
            />
          </Box>
          {wide && (
            <PreviewPane
              target={previewTarget}
              metrics={metrics}
              loading={metricsLoading}
              spinner={spinner}
              width={rightWidth}
              height={listHeight}
            />
          )}
        </Box>
      )}

      <StatusBar
        totalCost={totalVisibleCost}
        visibleCount={visibleCount}
        totalCount={sessionCount}
        flash={flash}
      />
    </Box>
  );
}

// Suppress the unused-warning via usage. DANGER exported just in case future features use it.
void DANGER;

export function renderDashboard(
  filter: FilterOptions,
  since: string,
  sort: SortMode = "recent",
  launcher: LauncherKind | null = null,
  herePath?: string,
  demo?: boolean,
) {
  render(
    <App
      initialFilter={filter}
      initialSince={since}
      initialSort={sort}
      initialLauncher={launcher}
      demo={demo}
      herePath={herePath}
    />,
    { alternateScreen: true },
  );
}
