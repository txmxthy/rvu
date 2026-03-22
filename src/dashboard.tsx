import React, { useState, useEffect, useCallback } from "react";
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
import { enrichSession } from "./enricher.js";
import { parseTimeRange, getFilterLabel } from "./filter.js";
import {
  formatRelativeTime,
  formatDuration,
  formatCost,
  formatTokens,
  truncate,
  gradientColor,
} from "./format.js";
import { CATEGORY_COLORS, CATEGORY_LABELS } from "./classifier.js";
import { resumeSession } from "./resume.js";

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

// Each visible row in the list is one of these
type Row =
  | { kind: "project"; project: Project }
  | { kind: "session"; session: Session; project: Project };

function buildRows(projects: Project[]): Row[] {
  const rows: Row[] = [];
  for (const project of projects) {
    rows.push({ kind: "project", project });
    for (const session of project.sessions) {
      rows.push({ kind: "session", session, project });
    }
  }
  return rows;
}

function getSelectableIndices(rows: Row[]): number[] {
  return rows
    .map((row, i) => (row.kind === "session" ? i : -1))
    .filter((i) => i >= 0);
}

function Header({
  filterLabel,
  sessionCount,
  searchMode,
  searchQuery,
}: {
  filterLabel: string;
  sessionCount: number;
  searchMode: boolean;
  searchQuery: string;
}) {
  return (
    <Box
      flexDirection="row"
      justifyContent="space-between"
      paddingX={1}
      borderStyle="round"
      borderColor="cyan"
    >
      <Box gap={2}>
        <Text bold color="cyan">
          ◉ claude-sessions
        </Text>
        <Text color="white">{filterLabel}</Text>
        <Text dimColor>
          {sessionCount} session{sessionCount !== 1 ? "s" : ""}
        </Text>
      </Box>
      {searchMode && (
        <Box>
          <Text color="yellow">/{searchQuery}</Text>
          <Text dimColor>█</Text>
        </Box>
      )}
    </Box>
  );
}

function formatSessionLine(session: Session, maxWidth: number, selected: boolean): string {
  const icon = session.summary ? "★" : "●";
  const name = session.summary || session.firstPrompt || session.sessionId.slice(0, 8);
  const time = formatRelativeTime(session.modified);
  const msgs = session.messageCount > 0 ? `${session.messageCount} msgs` : "";
  const branch = session.gitBranch ? `[${session.gitBranch}]` : "";
  const active = session.isActive ? " ACTIVE" : "";

  // Build the suffix first to know how much space the name gets
  const suffixParts = [time, msgs, branch, active].filter(Boolean);
  const suffix = suffixParts.join(" · ");
  const nameWidth = Math.max(10, maxWidth - suffix.length - 4); // 4 = icon + spaces

  return `${icon} ${truncate(name, nameWidth)}  ${suffix}`;
}

function SessionList({
  rows,
  selectedIndex,
  height,
  width,
  scrollOffset,
}: {
  rows: Row[];
  selectedIndex: number;
  height: number;
  width: number;
  scrollOffset: number;
}) {
  const visibleRows = rows.slice(scrollOffset, scrollOffset + height);
  const maxWidth = width - 4; // left margin

  return (
    <Box flexDirection="column" width={width} height={height} overflowY="hidden">
      {visibleRows.map((row, i) => {
        const actualIndex = scrollOffset + i;

        if (row.kind === "project") {
          return (
            <Text key={`p-${row.project.originalPath}`}>
              <Text bold color="blue">
                {"  "}▸ {truncate(row.project.name, maxWidth - 8)}/
              </Text>
              <Text dimColor> ({row.project.sessions.length})</Text>
            </Text>
          );
        }

        const selected = actualIndex === selectedIndex;
        const cursor = selected ? " ▸ " : "   ";

        return (
          <Text key={row.session.sessionId} wrap="truncate">
            <Text color="cyan">{cursor}</Text>
            {selected ? (
              <Text bold color="cyan">
                {truncate(formatSessionLine(row.session, maxWidth, selected), maxWidth)}
              </Text>
            ) : (
              <Text>
                <Text color={row.session.summary ? "yellow" : "gray"}>
                  {row.session.summary ? "★" : "●"}
                </Text>
                <Text> </Text>
                <Text color="white">
                  {truncate(
                    row.session.summary || row.session.firstPrompt || row.session.sessionId.slice(0, 8),
                    Math.max(10, maxWidth - 30),
                  )}
                </Text>
                <Text dimColor>
                  {"  "}
                  {formatRelativeTime(row.session.modified)}
                  {row.session.messageCount > 0 ? ` · ${row.session.messageCount} msgs` : ""}
                  {row.session.gitBranch ? ` · ${truncate(row.session.gitBranch, 16)}` : ""}
                  {row.session.isActive ? " · ACTIVE" : ""}
                </Text>
              </Text>
            )}
          </Text>
        );
      })}
    </Box>
  );
}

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
    return <Text color="#333333">{"░".repeat(Math.max(0, width))}</Text>;
  }
  const filled = Math.round((value / max) * width);
  const fillChars: React.ReactNode[] = [];
  for (let i = 0; i < Math.min(filled, width); i++) {
    fillChars.push(
      <Text key={i} color={gradientColor(i / width)}>
        █
      </Text>,
    );
  }
  return (
    <Text>
      <Text>{fillChars}</Text>
      <Text color="#333333">{"░".repeat(Math.max(width - filled, 0))}</Text>
    </Text>
  );
}

function padLeft(s: string, n: number): string {
  return s.length >= n ? s : " ".repeat(n - s.length) + s;
}
function padRight(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

function SectionHeader({
  title,
  color,
  columns,
}: {
  title: string;
  color: string;
  columns?: { label: string; width: number }[];
}) {
  return (
    <>
      <Text bold color={color}>
        {title}
      </Text>
      {columns && (
        <Text dimColor wrap="truncate">
          {columns
            .map((c) => padLeft(c.label, c.width))
            .join("")}
        </Text>
      )}
    </>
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
      <Text bold color="#F5E05B">
        By Activity
      </Text>
      <Text dimColor wrap="truncate">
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
              ? "#5BF58C"
              : "#F5C85B"
            : undefined;
        return (
          <Text key={a.category} wrap="truncate">
            <HBar value={a.cost} max={maxCost} width={barWidth} />
            <Text> </Text>
            <Text color={color}>{padRight(label, nameWidth)}</Text>
            <Text color="#FFD700">{padLeft(formatCost(a.cost), costW)}</Text>
            <Text>{padLeft(String(a.turns), turnsW)}</Text>
            {oneShotColor ? (
              <Text color={oneShotColor}>{padLeft(oneShotStr, oneShotW)}</Text>
            ) : (
              <Text dimColor>{padLeft(oneShotStr, oneShotW)}</Text>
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
      <Text bold color="#F55BE0">
        By Model
      </Text>
      <Text dimColor wrap="truncate">
        {" ".repeat(barWidth + nameWidth + 1)}
        {padLeft("cost", costW)}
        {padLeft("calls", callsW)}
      </Text>
      {models.map((m) => (
        <Text key={m.model} wrap="truncate">
          <HBar value={m.cost} max={maxCost} width={barWidth} />
          <Text> </Text>
          <Text>{padRight(m.model, nameWidth)}</Text>
          <Text color="#FFD700">{padLeft(formatCost(m.cost), costW)}</Text>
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
      <Text bold color={color}>
        {title}
      </Text>
      <Text dimColor wrap="truncate">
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

function PreviewPane({
  session,
  metrics,
  loading,
  width,
  height,
}: {
  session: Session | null;
  metrics: SessionMetrics | null;
  loading: boolean;
  width: number;
  height: number;
}) {
  if (!session) {
    return (
      <Box
        width={width}
        height={height}
        flexDirection="column"
        borderStyle="round"
        borderColor="gray"
        paddingX={1}
      >
        <Text dimColor>No session selected</Text>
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
      borderColor="cyan"
      paddingX={1}
      overflowY="hidden"
    >
      <Text bold color="cyan" wrap="truncate">
        {truncate(session.summary || session.firstPrompt || "Unnamed", maxW)}
      </Text>

      <Box marginTop={1} flexDirection="column">
        <Text wrap="truncate">
          <Text dimColor>Branch:   </Text>
          <Text color="green">{session.gitBranch || "—"}</Text>
        </Text>
        <Text wrap="truncate">
          <Text dimColor>Dir:      </Text>
          <Text>{truncate(session.projectPath, maxW - 10)}</Text>
        </Text>
        <Text wrap="truncate">
          <Text dimColor>Duration: </Text>
          <Text>{formatDuration(session.created, session.modified)}</Text>
          <Text dimColor>   Modified: </Text>
          <Text>{formatRelativeTime(session.modified)}</Text>
        </Text>
        {metrics && (
          <>
            <Text wrap="truncate">
              <Text dimColor>Turns:    </Text>
              <Text>{metrics.turns}</Text>
              <Text dimColor>   Cost: </Text>
              <Text color="#FFD700">{formatCost(metrics.totalCost)}</Text>
              <Text dimColor>   Cache: </Text>
              <Text color="#5BF5E0">{metrics.cacheHitPct.toFixed(0)}%</Text>
            </Text>
            <Text wrap="truncate">
              <Text dimColor>Tokens:   </Text>
              <Text>{formatTokens(metrics.totalInputTokens)} in / </Text>
              <Text>{formatTokens(metrics.totalOutputTokens)} out / </Text>
              <Text dimColor>{formatTokens(metrics.totalCacheReadTokens)} cached</Text>
            </Text>
            {metrics.slug && (
              <Text wrap="truncate" dimColor>
                Slug:     {metrics.slug}
              </Text>
            )}
          </>
        )}
      </Box>

      {loading && !metrics && (
        <Box marginTop={1}>
          <Text dimColor>Computing metrics…</Text>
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
            color="#5BF5E0"
            items={metrics.coreTools}
            barWidth={barWidth}
            nameWidth={nameWidth}
            max={8}
          />
          <CountSection
            title="Shell Commands"
            color="#FF8C42"
            items={metrics.shellCommands}
            barWidth={barWidth}
            nameWidth={nameWidth}
            max={8}
          />
          <CountSection
            title="MCP Servers"
            color="#F55BE0"
            items={metrics.mcpServers}
            barWidth={barWidth}
            nameWidth={nameWidth}
            max={6}
          />
        </>
      )}

      {!metrics && !loading && session.firstPrompt && (
        <>
          <Text> </Text>
          <Text dimColor>First message:</Text>
          <Text wrap="truncate">{truncate(session.firstPrompt, maxW * 2)}</Text>
        </>
      )}

    </Box>
  );
}

function StatusBar() {
  return (
    <Box
      flexDirection="row"
      justifyContent="center"
      gap={2}
      paddingX={1}
      borderStyle="round"
      borderColor="gray"
    >
      <Text dimColor>
        <Text bold>Enter</Text> resume
      </Text>
      <Text dimColor>
        <Text bold>j/k</Text> navigate
      </Text>
      <Text dimColor>
        <Text bold>/</Text> search
      </Text>
      <Text dimColor>
        <Text bold>1</Text> today <Text bold>2</Text> week{" "}
        <Text bold>3</Text> month
      </Text>
      <Text dimColor>
        <Text bold>q</Text> quit
      </Text>
    </Box>
  );
}

function App({
  initialFilter,
  initialSince,
}: {
  initialFilter: FilterOptions;
  initialSince: string;
}) {
  const { exit } = useApp();
  const { width: termWidth, height: rawHeight } = useTerminalSize();
  const termHeight = rawHeight - 4;

  const [projects, setProjects] = useState<Project[]>([]);
  const [filter, setFilter] = useState<FilterOptions>(initialFilter);
  const [sinceLabel, setSinceLabel] = useState(initialSince);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [metrics, setMetrics] = useState<SessionMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [searchMode, setSearchMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const rows = buildRows(projects);
  const selectableIndices = getSelectableIndices(rows);

  const wide = termWidth >= 90;
  const leftWidth = wide ? Math.floor(termWidth * 0.55) : termWidth;
  const rightWidth = wide ? termWidth - leftWidth : 0;
  const listHeight = Math.max(5, termHeight - 2);

  // Load sessions
  useEffect(() => {
    setLoading(true);
    scanAllSessions(filter).then((p) => {
      setProjects(p);
      setSelectedIndex(-1);
      setScrollOffset(0);
      setMetrics(null);
      setLoading(false);
    });
  }, [filter]);

  // Auto-select first session
  useEffect(() => {
    if (selectableIndices.length > 0 && selectedIndex === -1) {
      setSelectedIndex(selectableIndices[0]!);
    }
  }, [projects]);

  // Compute metrics for selected session
  useEffect(() => {
    const row = rows[selectedIndex];
    if (!row || row.kind !== "session") {
      setMetrics(null);
      setMetricsLoading(false);
      return;
    }

    let cancelled = false;
    setMetrics(null);
    setMetricsLoading(true);
    enrichSession(row.session).then((data) => {
      if (!cancelled) {
        setMetrics(data);
        setMetricsLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedIndex, projects]);

  const moveSelection = useCallback(
    (direction: 1 | -1) => {
      if (selectableIndices.length === 0) return;
      const currentPos = selectableIndices.indexOf(selectedIndex);
      let newPos: number;
      if (currentPos === -1) {
        newPos = direction === 1 ? 0 : selectableIndices.length - 1;
      } else {
        newPos = currentPos + direction;
        if (newPos < 0) newPos = 0;
        if (newPos >= selectableIndices.length)
          newPos = selectableIndices.length - 1;
      }
      const newIndex = selectableIndices[newPos]!;
      setSelectedIndex(newIndex);

      // Each row is exactly 1 line now
      if (newIndex < scrollOffset) {
        setScrollOffset(newIndex);
      } else if (newIndex >= scrollOffset + listHeight - 1) {
        setScrollOffset(Math.max(0, newIndex - listHeight + 2));
      }
    },
    [selectableIndices, selectedIndex, scrollOffset, listHeight],
  );

  const switchFilter = useCallback(
    (since: string) => {
      const range = parseTimeRange(since);
      setSinceLabel(since);
      setFilter((f) => ({ ...f, ...range, search: undefined }));
      setSearchQuery("");
      setSearchMode(false);
    },
    [],
  );

  useInput((input, key) => {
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
        setFilter((f) => ({
          ...f,
          search: newQuery || undefined,
        }));
        return;
      }
      if (input && !key.ctrl && !key.meta) {
        const newQuery = searchQuery + input;
        setSearchQuery(newQuery);
        setFilter((f) => ({
          ...f,
          search: newQuery,
        }));
      }
      return;
    }

    if (input === "q") {
      exit();
      return;
    }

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

    if (input === "j" || key.downArrow) {
      moveSelection(1);
      return;
    }
    if (input === "k" || key.upArrow) {
      moveSelection(-1);
      return;
    }

    if (input === "g") {
      if (selectableIndices.length > 0) {
        setSelectedIndex(selectableIndices[0]!);
        setScrollOffset(0);
      }
      return;
    }
    if (input === "G") {
      if (selectableIndices.length > 0) {
        const last = selectableIndices[selectableIndices.length - 1]!;
        setSelectedIndex(last);
        setScrollOffset(Math.max(0, last - listHeight + 2));
      }
      return;
    }

    if (input === "1") { switchFilter("today"); return; }
    if (input === "2") { switchFilter("week"); return; }
    if (input === "3") { switchFilter("month"); return; }

    if (key.return) {
      const row = rows[selectedIndex];
      if (row?.kind === "session") {
        if (row.session.isActive) return;
        exit();
        setTimeout(() => {
          resumeSession(row.session);
          process.exit(0);
        }, 50);
      }
      return;
    }
  });

  const selectedRow = rows[selectedIndex];
  const selectedSession =
    selectedRow?.kind === "session" ? selectedRow.session : null;

  const filterLabel = getFilterLabel(sinceLabel);
  const sessionCount = totalSessionCount(projects);

  return (
    <Box flexDirection="column" width={termWidth}>
      <Header
        filterLabel={filterLabel}
        sessionCount={sessionCount}
        searchMode={searchMode}
        searchQuery={searchQuery}
      />

      {loading ? (
        <Box paddingX={2} paddingY={1}>
          <Text dimColor>Loading sessions…</Text>
        </Box>
      ) : sessionCount === 0 ? (
        <Box paddingX={2} paddingY={1}>
          <Text dimColor>No sessions found for {filterLabel.toLowerCase()}</Text>
        </Box>
      ) : (
        <Box flexDirection="row">
          <SessionList
            rows={rows}
            selectedIndex={selectedIndex}
            height={listHeight}
            width={leftWidth}
            scrollOffset={scrollOffset}
          />
          {wide && (
            <PreviewPane
              session={selectedSession}
              metrics={metrics}
              loading={metricsLoading}
              width={rightWidth}
              height={listHeight}
            />
          )}
        </Box>
      )}

      <StatusBar />
    </Box>
  );
}

export function renderDashboard(filter: FilterOptions, since: string) {
  render(<App initialFilter={filter} initialSince={since} />, {
    alternateScreen: true,
  });
}
