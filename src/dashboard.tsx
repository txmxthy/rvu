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
} from "./types.js";
import { scanAllSessions, totalSessionCount } from "./scanner.js";
import { enrichSession, enrichProject } from "./enricher.js";
import { parseTimeRange, getFilterLabel } from "./filter.js";
import {
  formatRelativeTime,
  formatDuration,
  formatCost,
  formatTokens,
  truncate,
} from "./format.js";
import { CATEGORY_LABELS } from "./classifier.js";
import {
  ACCENT,
  ACCENT_SOFT,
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
import { sortProjects, nextSortMode, SORT_LABELS } from "./sort.js";
import type { SortMode } from "./sort.js";
import { resumeSession } from "./resume.js";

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

// ============================================================================
// Row model
// ============================================================================

type Row =
  | { kind: "project"; project: Project; collapsed: boolean }
  | { kind: "session"; session: Session; project: Project };

function buildRows(projects: Project[], collapsed: Set<string>): Row[] {
  const rows: Row[] = [];
  for (const project of projects) {
    const isCollapsed = collapsed.has(project.originalPath);
    rows.push({ kind: "project", project, collapsed: isCollapsed });
    if (!isCollapsed) {
      for (const session of project.sessions) {
        rows.push({ kind: "session", session, project });
      }
    }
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
// Header
// ============================================================================

function Header({
  filterLabel,
  sortMode,
  sessionCount,
  matchCount,
  searchMode,
  searchQuery,
}: {
  filterLabel: string;
  sortMode: SortMode;
  sessionCount: number;
  matchCount: number | null;
  searchMode: boolean;
  searchQuery: string;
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
        <Text color={c(MUTED)}> · </Text>
        <Text color={c(ACCENT_SOFT)}>{filterLabel}</Text>
        <Text color={c(MUTED)}> · sort: </Text>
        <Text color={c(GOLD)}>{SORT_LABELS[sortMode]}</Text>
        <Text color={c(MUTED)}>
          {"  "}
          {matchCount !== null
            ? `${matchCount} of ${sessionCount}`
            : `${sessionCount} sessions`}
        </Text>
      </Box>
      {searchMode && (
        <Box>
          <Text color={c(GOLD)}>/{searchQuery}</Text>
          <Text color={c(MUTED)}>█</Text>
        </Box>
      )}
    </Box>
  );
}

// ============================================================================
// Session list
// ============================================================================

function SessionList({
  rows,
  selectedIndex,
  height,
  width,
  scrollOffset,
  searchQuery,
}: {
  rows: Row[];
  selectedIndex: number;
  height: number;
  width: number;
  scrollOffset: number;
  searchQuery: string;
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
          const cursorColor = c(ACCENT);
          const parts = highlightMatches(row.project.name, searchQuery);
          return (
            <Text key={`p-${row.project.originalPath}`} wrap="truncate">
              <Text color={cursorColor}>{cursor}</Text>
              <Text bold color={c(ACCENT)}>
                {glyph}{" "}
              </Text>
              <Text bold color={selected ? c(GOLD) : c(ACCENT_SOFT)}>
                {parts.map((p, idx) =>
                  p.match ? (
                    <Text key={idx} color={c(GOLD)} inverse>
                      {p.segment}
                    </Text>
                  ) : (
                    <Text key={idx}>{p.segment}</Text>
                  ),
                )}
              </Text>
              <Text color={c(MUTED)}> ({row.project.sessions.length})</Text>
            </Text>
          );
        }

        // Session row
        const displayText =
          row.session.summary ||
          row.session.firstPrompt ||
          row.session.sessionId.slice(0, 8);
        const icon = row.session.summary ? "★" : "●";
        const iconColor = row.session.summary ? c(GOLD) : c(MUTED);
        const cursor = selected ? "  ❯ " : "    ";
        const nameParts = highlightMatches(
          truncate(displayText, Math.max(10, maxWidth - 32)),
          searchQuery,
        );

        return (
          <Text key={row.session.sessionId} wrap="truncate">
            <Text color={c(ACCENT)}>{cursor}</Text>
            <Text color={iconColor}>{icon}</Text>
            <Text> </Text>
            <Text bold={selected} color={selected ? c(GOLD) : undefined}>
              {nameParts.map((p, idx) =>
                p.match ? (
                  <Text key={idx} color={c(GOLD)} inverse>
                    {p.segment}
                  </Text>
                ) : (
                  <Text key={idx}>{p.segment}</Text>
                ),
              )}
            </Text>
            <Text color={c(MUTED)}>
              {"  "}
              {formatRelativeTime(row.session.modified)}
              {row.session.messageCount > 0
                ? ` · ${row.session.messageCount}m`
                : ""}
              {row.session.gitBranch
                ? ` · ${truncate(row.session.gitBranch, 14)}`
                : ""}
            </Text>
            {row.session.isActive && (
              <Text color={c(SUCCESS)}> · LIVE</Text>
            )}
          </Text>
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
          <Text bold color={c(ACCENT_SOFT)} wrap="truncate">
            {truncate(
              target.session.summary ||
                target.session.firstPrompt ||
                "Unnamed",
              maxW,
            )}
          </Text>
          <Box marginTop={1} flexDirection="column">
            <Text wrap="truncate">
              <Text color={c(MUTED)}>Branch:   </Text>
              <Text color={c(SUCCESS)}>{target.session.gitBranch || "—"}</Text>
            </Text>
            <Text wrap="truncate">
              <Text color={c(MUTED)}>Dir:      </Text>
              <Text>{truncate(target.session.projectPath, maxW - 10)}</Text>
            </Text>
            <Text wrap="truncate">
              <Text color={c(MUTED)}>Duration: </Text>
              <Text>
                {formatDuration(target.session.created, target.session.modified)}
              </Text>
              <Text color={c(MUTED)}>   Modified: </Text>
              <Text>{formatRelativeTime(target.session.modified)}</Text>
            </Text>
          </Box>
        </>
      ) : (
        <>
          <Text bold color={c(ACCENT_SOFT)} wrap="truncate">
            {target.project.name}/
          </Text>
          <Box marginTop={1} flexDirection="column">
            <Text wrap="truncate">
              <Text color={c(MUTED)}>Path:     </Text>
              <Text>{truncate(target.project.originalPath, maxW - 10)}</Text>
            </Text>
            <Text wrap="truncate">
              <Text color={c(MUTED)}>Sessions: </Text>
              <Text color={c(GOLD)}>{target.project.sessions.length}</Text>
            </Text>
          </Box>
        </>
      )}

      {metrics && (
        <Box flexDirection="column">
          <Text wrap="truncate">
            <Text color={c(MUTED)}>Turns:    </Text>
            <Text>{metrics.turns}</Text>
            <Text color={c(MUTED)}>   Cost: </Text>
            <Text color={c(GOLD)}>{formatCost(metrics.totalCost)}</Text>
            <Text color={c(MUTED)}>   Cache: </Text>
            <Text color={c(SECTION_COLORS.coreTools)}>
              {metrics.cacheHitPct.toFixed(0)}%
            </Text>
          </Text>
          <Text wrap="truncate">
            <Text color={c(MUTED)}>Tokens:   </Text>
            <Text>{formatTokens(metrics.totalInputTokens)} in / </Text>
            <Text>{formatTokens(metrics.totalOutputTokens)} out / </Text>
            <Text color={c(MUTED)}>
              {formatTokens(metrics.totalCacheReadTokens)} cached
            </Text>
          </Text>
          {metrics.slug && (
            <Text wrap="truncate" color={c(MUTED)}>
              Slug:     {metrics.slug}
            </Text>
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
  const rows: [string, string][] = [
    ["j / ↓", "move down"],
    ["k / ↑", "move up"],
    ["g / G", "top / bottom"],
    ["Enter", "resume session / toggle project"],
    ["Space / h / l", "collapse / expand project"],
    ["zc / zo", "collapse all / expand all"],
    ["/", "search (esc to clear)"],
    ["s", "cycle sort: recent → count → cost → a–z"],
    ["1 / 2 / 3", "today / week / month"],
    ["?", "toggle this help"],
    ["q / Ctrl-C", "quit"],
  ];
  const w = Math.min(60, Math.max(40, width - 10));
  const h = Math.min(rows.length + 6, height - 4);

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
      {rows.map(([key, desc]) => (
        <Text key={key}>
          <Text bold color={c(GOLD)}>
            {padRight(key, 18)}
          </Text>
          <Text color={c(MUTED)}>{desc}</Text>
        </Text>
      ))}
      <Text> </Text>
      <Text color={c(MUTED)}>any key to dismiss</Text>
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
  hasHelp,
}: {
  totalCost: number | null;
  visibleCount: number;
  totalCount: number;
  hasHelp: boolean;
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
        <Text color={c(MUTED)}>
          <Text bold color={c(ACCENT_SOFT)}>?</Text> help{"  "}
          <Text bold color={c(ACCENT_SOFT)}>j/k</Text> nav{"  "}
          <Text bold color={c(ACCENT_SOFT)}>Enter</Text> open{"  "}
          <Text bold color={c(ACCENT_SOFT)}>/</Text> search{"  "}
          <Text bold color={c(ACCENT_SOFT)}>s</Text> sort{"  "}
          <Text bold color={c(ACCENT_SOFT)}>q</Text> quit
        </Text>
      </Box>
      <Box>
        <Text color={c(MUTED)}>
          {visibleCount !== totalCount
            ? `${visibleCount} / ${totalCount}`
            : `${totalCount}`}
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
}: {
  initialFilter: FilterOptions;
  initialSince: string;
  initialSort: SortMode;
}) {
  const { exit } = useApp();
  const { width: termWidth, height: rawHeight } = useTerminalSize();
  const termHeight = rawHeight - 4;

  const [rawProjects, setRawProjects] = useState<Project[]>([]);
  const [filter, setFilter] = useState<FilterOptions>(initialFilter);
  const [sinceLabel, setSinceLabel] = useState(initialSince);
  const [sortMode, setSortMode] = useState<SortMode>(initialSort);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [metrics, setMetrics] = useState<SessionMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [searchMode, setSearchMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [pendingG, setPendingG] = useState(false);
  const [pendingZ, setPendingZ] = useState(false);

  const projects = useMemo(
    () => sortProjects(rawProjects, sortMode),
    [rawProjects, sortMode],
  );
  const rows = useMemo(() => buildRows(projects, collapsed), [projects, collapsed]);

  const wide = termWidth >= 90;
  const leftWidth = wide ? Math.floor(termWidth * 0.55) : termWidth;
  const rightWidth = wide ? termWidth - leftWidth : 0;
  const listHeight = Math.max(5, termHeight - 2);

  const spinner = useSpinner(metricsLoading);

  // Load sessions
  useEffect(() => {
    setLoading(true);
    scanAllSessions(filter).then((p) => {
      setRawProjects(p);

      // Auto-collapse if too many projects to show at once
      if (p.length > 8) {
        const sorted = sortProjects(p, sortMode);
        const keepOpen = new Set(
          sorted.slice(0, 5).map((proj) => proj.originalPath),
        );
        const initialCollapsed = new Set<string>();
        for (const proj of p) {
          if (!keepOpen.has(proj.originalPath)) {
            initialCollapsed.add(proj.originalPath);
          }
        }
        setCollapsed(initialCollapsed);
      } else {
        setCollapsed(new Set());
      }

      setSelectedIndex(-1);
      setScrollOffset(0);
      setMetrics(null);
      setLoading(false);
    });
  }, [filter]);

  // Auto-select first row
  useEffect(() => {
    if (rows.length > 0 && selectedIndex === -1) {
      setSelectedIndex(0);
    }
    if (selectedIndex >= rows.length && rows.length > 0) {
      setSelectedIndex(rows.length - 1);
    }
  }, [rows.length]);

  // Compute metrics for selected row
  useEffect(() => {
    const row = rows[selectedIndex];
    if (!row) {
      setMetrics(null);
      setMetricsLoading(false);
      return;
    }

    let cancelled = false;
    setMetrics(null);
    setMetricsLoading(true);

    const promise =
      row.kind === "session"
        ? enrichSession(row.session)
        : enrichProject(row.project);

    promise.then((data) => {
      if (!cancelled) {
        setMetrics(data);
        setMetricsLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedIndex, rows]);

  const moveSelection = useCallback(
    (direction: 1 | -1) => {
      if (rows.length === 0) return;
      let next = selectedIndex + direction;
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

    if (input === "1") { switchFilter("today"); return; }
    if (input === "2") { switchFilter("week"); return; }
    if (input === "3") { switchFilter("month"); return; }

    if (key.return) {
      const row = rows[selectedIndex];
      if (!row) return;
      if (row.kind === "session") {
        if (row.session.isActive) return;
        exit();
        setTimeout(() => {
          resumeSession(row.session);
          process.exit(0);
        }, 50);
      } else {
        // Enter on project: toggle collapse
        toggleCollapsed(row.project);
      }
      return;
    }
  });

  // Derive preview target
  const selectedRow = rows[selectedIndex];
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
      />

      {loading ? (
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
          <SessionList
            rows={rows}
            selectedIndex={selectedIndex}
            height={listHeight}
            width={leftWidth}
            scrollOffset={scrollOffset}
            searchQuery={searchQuery}
          />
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
        hasHelp={showHelp}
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
) {
  render(
    <App initialFilter={filter} initialSince={since} initialSort={sort} />,
    { alternateScreen: true },
  );
}
