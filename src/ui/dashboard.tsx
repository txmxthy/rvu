// App shell — state management, key handling, view routing.
// Sub-components extracted to: overview.tsx, header.tsx, session-list.tsx,
// preview-pane.tsx, status-bar.tsx, help.tsx

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { render, Box, Text, useInput, useApp } from "ink";
import type {
  Session,
  Project,
  FilterOptions,
  SessionMetrics,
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
  filterByScope,
} from "../data/filter.js";
import { shortProjectName } from "./format.js";
import { sortProjects, nextSortMode } from "../data/sort.js";
import type { SortMode } from "../data/sort.js";
import { loadPins, togglePin } from "../data/pins.js";
import { launchSession } from "../launcher/launcher.js";
import type { LauncherKind, ScopeMode, Config } from "../config/config.js";
import { getConfig, saveConfig, LAUNCHER_DISPLAY, nextScopeMode } from "../config/config.js";
import { summarizeBatch, setSummary } from "../data/summaries.js";
import { sanitizeProjects } from "../data/demo.js";
import { TrendsView, nextTrendsMetric } from "./trends.js";
import type { TrendsMetric } from "./trends.js";
import { WorktreeView } from "./worktree-view.js";
import { scanWorktrees } from "../data/worktree-scanner.js";
import type { WorktreeInfo } from "../data/worktree-scanner.js";
import { TranscriptPreview } from "./preview.js";
import {
  aggregateByDay,
  computeOverview,
  nextMetric,
  prevMetric,
} from "../data/aggregation.js";
import type { HeatmapMetric } from "../data/aggregation.js";
import { ACCENT, ACCENT_SOFT, MUTED, DANGER, c } from "./theme.js";
import { useMouse } from "./use-mouse.js";
import { findPRForBranchAsync } from "../data/pr-links.js";
import type { PRInfo } from "../data/pr-links.js";
import { buildChains, getChainForSession } from "../data/chains.js";
import type { ChainNode } from "../data/chains.js";

// Extracted components
import { Overview } from "./overview.js";
import { Header } from "./header.js";
import { SessionList, buildRows } from "./session-list.js";
import type { Row } from "./session-list.js";
import { PreviewPane } from "./preview-pane.js";
import type { PreviewTarget } from "./preview-pane.js";
import { StatusBar } from "./status-bar.js";
import { HelpOverlay } from "./help.js";
import { Breadcrumb } from "./breadcrumb.js";
import { TagPicker } from "./tag-picker.js";
import { loadTags, toggleTag } from "../data/tags.js";
import { FuzzyFinder } from "./fuzzy.js";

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
// App
// ============================================================================

function App({
  initialFilter,
  initialSince,
  initialSort,
  initialLauncher,
  herePath,
  demo,
  initialScope,
  personalPatterns,
}: {
  initialFilter: FilterOptions;
  initialSince: string;
  initialSort: SortMode;
  initialLauncher?: LauncherKind | null;
  herePath?: string;
  demo?: boolean;
  initialScope?: ScopeMode;
  personalPatterns?: string[];
}) {
  const { exit } = useApp();
  const { width: termWidth, height: rawHeight } = useTerminalSize();
  const termHeight = rawHeight - 4;

  const [rawProjects, setRawProjects] = useState<Project[]>([]);
  const [filter, setFilter] = useState<FilterOptions>(initialFilter);
  const [sinceLabel, setSinceLabel] = useState(initialSince);
  const [periodIndex, setPeriodIndex] = useState(() => {
    const i = PERIOD_CYCLE.indexOf(initialSince.toLowerCase().trim());
    return i >= 0 ? i : defaultPeriodIndex();
  });
  const [sortMode, setSortMode] = useState<SortMode>(initialSort);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [metrics, setMetrics] = useState<SessionMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsVersion, setMetricsVersion] = useState(0);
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
  const [worktreeMode, setWorktreeMode] = useState(false);
  const [worktrees, setWorktrees] = useState<WorktreeInfo[]>([]);
  const [previewSession, setPreviewSession] = useState<Session | null>(null);
  const [searchMode, setSearchMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [renameMode, setRenameMode] = useState(false);
  const [renameText, setRenameText] = useState("");
  const [loading, setLoading] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const [fuzzyMode, setFuzzyMode] = useState(false);
  const [pendingG, setPendingG] = useState(false);
  const [pendingZ, setPendingZ] = useState(false);
  const [launcherKind, setLauncherKind] = useState<LauncherKind>("inline");
  const [sandboxEnabled, setSandboxEnabled] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [pendingLaunch, setPendingLaunch] = useState<{ session: Session; branch: string } | null>(null);
  const [prInfo, setPrInfo] = useState<PRInfo | null>(null);
  const [budget, setBudget] = useState<Config["budget"]>(undefined);
  const [scopeMode, setScopeMode] = useState<ScopeMode>(initialScope ?? "work");
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [chainNode, setChainNode] = useState<ChainNode | null>(null);
  const patterns = personalPatterns ?? ["personal"];
  const [tagsMap, setTagsMap] = useState<Record<string, string[]>>({});
  const [tagPickerSession, setTagPickerSession] = useState<Session | null>(null);

  // Resolve launcher + sandbox + budget from config
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cfg = await getConfig();
      if (cancelled) return;
      setLauncherKind(initialLauncher ?? cfg.launcher ?? "inline");
      setSandboxEnabled(cfg.sandbox ?? false);
      setBudget(cfg.budget ?? undefined);
    })();
    return () => { cancelled = true; };
  }, []);

  // Load pins on mount
  useEffect(() => {
    loadPins().then((pins) => setPinnedIds(pins));
  }, []);

  // Load tags on mount
  useEffect(() => {
    loadTags().then(setTagsMap);
  }, []);

  // Auto-dismiss flash
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(id);
  }, [flash]);

  // Launch dispatch
  const performLaunch = useCallback(
    (session: Session) => {
      const kind = launcherKind;
      const fork = session.isActive;
      const sandbox = sandboxEnabled && kind === "workmux";
      const label = sandbox ? "workmux sandbox" : kind;
      setFlash(fork ? `live — forking (${label})…` : `launching (${label})…`);
      if (kind === "inline") {
        exit();
        setTimeout(() => { launchSession(session, "inline", { fork }); process.exit(0); }, 50);
        return;
      }
      const result = launchSession(session, kind, { fork, sandbox });
      if (result.mode === "confirm") {
        setPendingLaunch({ session, branch: result.confirmBranch! });
        setFlash(`Create worktree for \`${result.confirmBranch}\`? [Enter=yes / Esc=cancel / o=tmux only]`);
        return;
      }
      setFlash(result.error ? `error: ${result.error}` : result.message ?? `launched (${label})`);
    },
    [launcherKind, sandboxEnabled, exit],
  );

  const metricsMap = useMemo(() => {
    void metricsVersion;
    return getSessionMetricsCache();
  }, [metricsVersion]);

  const projects = useMemo(() => {
    void summaryRefresh;
    const filtered = rawProjects
      .map((p) => ({
        ...p,
        sessions: p.sessions.filter((s) => {
          if (showTrivial) return true;
          if (s.titleKind === "empty" && s.fileSize < 2000 && (s.messageCount ?? 0) === 0) return false;
          return true;
        }),
      }))
      .filter((p) => p.sessions.length > 0);
    return sortProjects(filtered, sortMode, getSessionMetricsCache(), pinnedIds);
  }, [rawProjects, sortMode, summaryRefresh, showTrivial, metricsVersion, pinnedIds]);

  const rows = useMemo(() => buildRows(projects, collapsed), [projects, collapsed]);

  const overviewStats = useMemo(
    () => computeOverview(projects, metricsMap, { from: filter.since, to: filter.until }),
    [projects, metricsMap, metricsVersion, filter.since, filter.until],
  );

  const wide = termWidth >= 90;
  const leftWidth = wide ? Math.floor(termWidth * 0.55) : termWidth;
  const rightWidth = wide ? termWidth - leftWidth : 0;
  const overviewLines = !trendsMode ? 3 : 0;
  const listHeight = Math.max(5, termHeight - 3);
  const spinner = useSpinner(metricsLoading);

  // Load sessions
  useEffect(() => {
    setLoading(true);
    const tagsGetterRef = (sessionId: string) => tagsMap[sessionId] ?? [];
    scanAllSessions(filter, filter.search ? tagsGetterRef : undefined).then((scanned) => {
      let p = herePath ? filterByHere(scanned, herePath) : scanned;
      p = filterByScope(p, scopeMode, patterns);
      if (demo) p = sanitizeProjects(p);
      setRawProjects(p);
      setCollapsed(new Set(p.map((proj) => proj.originalPath)));
      setSelectedIndex(-1);
      setScrollOffset(0);
      setMetrics(null);
      setLoading(false);
      void warmMetricsInBackground(p);
      const allSessions = p.flatMap((proj) => proj.sessions);
      void buildChains(allSessions);
    });
  }, [filter, scopeMode]);

  const warmMetricsInBackground = useCallback(async (projects: Project[]) => {
    const allSessions = projects.flatMap((p) => p.sessions);
    if (allSessions.length === 0) return;
    setIsWarming(true);
    const queue = [...allSessions];
    let processed = 0;
    async function worker() {
      while (queue.length > 0) {
        const s = queue.shift();
        if (!s) break;
        try { await enrichSession(s); } catch { /* skip */ }
        processed++;
        if (processed % 5 === 0) setMetricsVersion((v) => v + 1);
      }
    }
    await Promise.all(Array.from({ length: Math.min(2, queue.length) }, () => worker()));
    setMetricsVersion((v) => v + 1);
    setIsWarming(false);
  }, []);

  // Auto-select first row
  useEffect(() => {
    if (rows.length > 0 && selectedIndex === -1) setSelectedIndex(0);
    if (selectedIndex >= rows.length && rows.length > 0) setSelectedIndex(rows.length - 1);
  }, [rows.length]);

  const selectedRow = rows[selectedIndex];

  // Compute metrics for selected row
  useEffect(() => {
    if (!selectedRow) { setMetrics(null); setMetricsLoading(false); setPrInfo(null); setChainNode(null); return; }
    if (selectedRow.kind === "session") {
      setChainNode(getChainForSession(selectedRow.session.sessionId) ?? null);
    } else {
      setChainNode(null);
    }
    let cancelled = false;
    setMetrics(null);
    setMetricsLoading(true);
    const promise = selectedRow.kind === "session"
      ? enrichSession(selectedRow.session)
      : enrichProject(selectedRow.project);
    promise.then((data) => {
      if (!cancelled) { setMetrics(data); setMetricsLoading(false); setMetricsVersion((v) => v + 1); }
    });
    if (selectedRow.kind === "session" && selectedRow.session.gitBranch) {
      findPRForBranchAsync(selectedRow.session.gitBranch, selectedRow.session.projectPath)
        .then((pr) => { if (!cancelled) setPrInfo(pr); });
    } else {
      setPrInfo(null);
    }
    return () => { cancelled = true; };
  }, [selectedRow ? (selectedRow.kind === "session" ? `s:${selectedRow.session.sessionId}` : `p:${selectedRow.project.originalPath}`) : null]);

  const calendarByDay = useMemo(
    () => aggregateByDay(calendarProjects, metricsMap).byDay,
    [calendarProjects, metricsMap, metricsVersion],
  );

  const loadCalendarData = useCallback(async () => {
    if (calendarProjects.length > 0) return;
    setCalendarLoading(true);
    const p = await scanAllSessions({ since: new Date(0), until: new Date() });
    setCalendarProjects(p);
    setCalendarLoading(false);
  }, [calendarProjects.length]);

  const batchSummarize = useCallback(async () => {
    const visibleSessions = rows
      .filter((r): r is Extract<Row, { kind: "session" }> => r.kind === "session")
      .slice(0, 20)
      .map((r) => ({ sessionId: r.session.sessionId, fullPath: r.session.fullPath }));
    setSummaryProgress({ done: 0, total: visibleSessions.length });
    await summarizeBatch(visibleSessions, {
      concurrency: 3,
      onProgress: (done, total, sessionId, result) => {
        setSummaryProgress({ done, total });
        if (typeof result === "string" && result) {
          const s = rawProjects.flatMap((p) => p.sessions).find((x) => x.sessionId === sessionId);
          if (s) { s.title = result; s.titleKind = "user"; s.titleSubtitle = undefined; }
          setSummaryRefresh((v) => v + 1);
        }
      },
    });
    setSummaryProgress(null);
  }, [rows, rawProjects]);

  const batchCompute = useCallback(async () => {
    setBatchLoading(true);
    const visibleSessions = rows
      .filter((r): r is Extract<Row, { kind: "session" }> => r.kind === "session")
      .slice(0, 50);
    const batchSize = 4;
    for (let i = 0; i < visibleSessions.length; i += batchSize) {
      await Promise.all(visibleSessions.slice(i, i + batchSize).map((r) => enrichSession(r.session)));
    }
    setMetricsVersion((v) => v + 1);
    setBatchLoading(false);
  }, [rows]);

  const moveSelection = useCallback((direction: 1 | -1) => {
    if (rows.length === 0) return;
    let next = selectedIndex + direction;
    if (next < 0) next = 0;
    if (next >= rows.length) next = rows.length - 1;
    while (next >= 0 && next < rows.length && rows[next]?.kind === "divider") next += direction;
    if (next < 0) next = 0;
    if (next >= rows.length) next = rows.length - 1;
    setSelectedIndex(next);
    if (next < scrollOffset) setScrollOffset(next);
    else if (next >= scrollOffset + listHeight - 1) setScrollOffset(Math.max(0, next - listHeight + 2));
  }, [rows.length, selectedIndex, scrollOffset, listHeight]);

  const mouseEvent = useMouse();

  useEffect(() => {
    if (!mouseEvent) return;
    if (mouseEvent.type === "wheel-up") { moveSelection(-1); return; }
    if (mouseEvent.type === "wheel-down") { moveSelection(1); return; }
    if (mouseEvent.type === "press") {
      // Header takes ~1 line, overview ~3 lines = offset 4
      const listOffset = 4;
      const rowIdx = scrollOffset + (mouseEvent.y - listOffset);
      if (rowIdx >= 0 && rowIdx < rows.length) setSelectedIndex(rowIdx);
    }
  }, [mouseEvent]);

  const toggleCollapsed = useCallback((project: Project) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(project.originalPath)) next.delete(project.originalPath);
      else next.add(project.originalPath);
      return next;
    });
  }, []);

  const switchFilter = useCallback((since: string) => {
    const range = parseTimeRange(since);
    setSinceLabel(since);
    setFilter((f) => ({ ...f, ...range, search: undefined }));
    setSearchQuery("");
    setSearchMode(false);
  }, []);

  // ========================================================================
  // Key handling
  // ========================================================================

  useInput((input, key) => {
    if (tagPickerSession) return;
    if (fuzzyMode) return;
    if (previewSession) return;

    if (pendingLaunch) {
      if (key.return) {
        const { session, branch } = pendingLaunch;
        setPendingLaunch(null);
        const sandbox = sandboxEnabled && launcherKind === "workmux";
        const fork = session.isActive;
        const result = launchSession(session, "workmux", { fork, sandbox, forceCreate: true });
        setFlash(result.error ? `error: ${result.error}` : result.message ?? `created worktree for ${branch}`);
        return;
      }
      if (input === "o") {
        const { session } = pendingLaunch;
        setPendingLaunch(null);
        const fork = session.isActive;
        const result = launchSession(session, "tmux", { fork });
        setFlash(result.error ? `error: ${result.error}` : result.message ?? "launched (tmux)");
        return;
      }
      if (key.escape) {
        setPendingLaunch(null);
        setFlash("cancelled");
        return;
      }
      return;
    }

    if (trendsMode) {
      if (input === "t" || key.escape || input === "q") { setTrendsMode(false); return; }
      if (input === "m") { setTrendsMetric((m) => nextTrendsMetric(m)); return; }
      if (input === "M") { setCalendarMetric((m) => nextMetric(m)); return; }
      if (input === "1") { const n = nextPeriod(periodIndex, -1); if (n !== periodIndex) { setPeriodIndex(n); switchFilter(PERIOD_CYCLE[n]!); } return; }
      if (input === "3") { const n = nextPeriod(periodIndex, 1); if (n !== periodIndex) { setPeriodIndex(n); switchFilter(PERIOD_CYCLE[n]!); } return; }
      return;
    }

    if (worktreeMode) return;

    if (showHelp) { setShowHelp(false); return; }

    if (searchMode) {
      if (key.escape) { setSearchMode(false); setSearchQuery(""); setFilter((f) => ({ ...f, search: undefined })); return; }
      if (key.return) { setSearchMode(false); return; }
      if (key.backspace || key.delete) { const q = searchQuery.slice(0, -1); setSearchQuery(q); setFilter((f) => ({ ...f, search: q || undefined })); return; }
      if (input && !key.ctrl && !key.meta) { const q = searchQuery + input; setSearchQuery(q); setFilter((f) => ({ ...f, search: q })); }
      return;
    }

    if (renameMode) {
      if (key.escape) { setRenameMode(false); setRenameText(""); return; }
      if (key.return) {
        const row = rows[selectedIndex];
        if (row?.kind === "session" && renameText.trim()) {
          const s = row.session;
          void setSummary(s.sessionId, renameText.trim());
          s.title = renameText.trim();
          s.titleKind = "user";
          setSummaryRefresh((v) => v + 1);
          setFlash(`renamed → ${renameText.trim()}`);
        }
        setRenameMode(false);
        setRenameText("");
        return;
      }
      if (key.backspace || key.delete) { setRenameText((t) => t.slice(0, -1)); return; }
      if (input && !key.ctrl && !key.meta) { setRenameText((t) => t + input); }
      return;
    }

    if (pendingZ) {
      setPendingZ(false);
      if (input === "c") setCollapsed(new Set(projects.map((p) => p.originalPath)));
      else if (input === "o") setCollapsed(new Set());
      else if (input === "a") { const row = rows[selectedIndex]; if (row) toggleCollapsed(row.project); }
      return;
    }
    if (pendingG) {
      setPendingG(false);
      if (input === "g") { setSelectedIndex(0); setScrollOffset(0); }
      return;
    }

    if (input === "r") {
      const row = rows[selectedIndex];
      if (row?.kind === "session") { setRenameMode(true); setRenameText(row.session.title || ""); }
      return;
    }
    if (input === "f") { setFuzzyMode(true); return; }
    if (input === "q") { exit(); return; }
    if (input === "?") { setShowHelp(true); return; }
    if (input === "/") { setSearchMode(true); setSearchQuery(""); return; }
    if (key.escape) { setSearchQuery(""); setFilter((f) => ({ ...f, search: undefined })); return; }
    if (input === "j" || key.downArrow) { moveSelection(1); return; }
    if (input === "k" || key.upArrow) { moveSelection(-1); return; }
    if (input === "g") { setPendingG(true); return; }
    if (input === "G") { if (rows.length > 0) { setSelectedIndex(rows.length - 1); setScrollOffset(Math.max(0, rows.length - listHeight + 2)); } return; }
    if (input === "z") { setPendingZ(true); return; }

    if (input === "h" || key.leftArrow) {
      const row = rows[selectedIndex];
      if (row?.kind === "project") setCollapsed((prev) => new Set(prev).add(row.project.originalPath));
      else if (row?.kind === "session") {
        const idx = rows.findIndex((r, i) => i <= selectedIndex && r.kind === "project" && r.project.originalPath === row.project.originalPath);
        if (idx >= 0) setSelectedIndex(idx);
      }
      return;
    }
    if (input === "l" || key.rightArrow) {
      const row = rows[selectedIndex];
      if (row?.kind === "project" && row.collapsed) setCollapsed((prev) => { const n = new Set(prev); n.delete(row.project.originalPath); return n; });
      return;
    }
    if (input === " ") { const row = rows[selectedIndex]; if (row?.kind === "project") toggleCollapsed(row.project); return; }
    if (input === "s") { setSortMode((m) => nextSortMode(m)); return; }
    if (input === "P") {
      const row = rows[selectedIndex];
      if (row?.kind === "session") {
        togglePin(row.session.sessionId).then((pins) => {
          setPinnedIds(new Set(pins));
          const isPinned = pins.has(row.session.sessionId);
          setFlash(isPinned ? "pinned 📌" : "unpinned");
        });
      }
      return;
    }
    if (input === "M") { batchCompute(); return; }
    if (input === "S") { batchSummarize(); return; }
    if (input === "T") { setShowTrivial((v) => !v); return; }
    if (input === "t") { setTrendsMode(true); void loadCalendarData(); return; }
    if (input === "w") { setWorktreeMode(true); setWorktrees(scanWorktrees(rawProjects)); return; }
    if (input === "v") { const row = rows[selectedIndex]; if (row?.kind === "session") setPreviewSession(row.session); return; }
    if (input === "#") { const row = rows[selectedIndex]; if (row?.kind === "session") setTagPickerSession(row.session); return; }
    if (input === "W") {
      const next = nextScopeMode(scopeMode);
      setScopeMode(next);
      setFlash(`scope: ${next}`);
      return;
    }
    if (input === "L") {
      const idx = LAUNCHER_DISPLAY.findIndex((d) => d.launcher === launcherKind && d.sandbox === sandboxEnabled);
      const next = LAUNCHER_DISPLAY[(idx + 1) % LAUNCHER_DISPLAY.length]!;
      setLauncherKind(next.launcher); setSandboxEnabled(next.sandbox);
      void saveConfig({ launcher: next.launcher, sandbox: next.sandbox });
      setFlash(`launcher: ${next.label}`); return;
    }
    if (input === "B") {
      if (!budget) { setFlash("no budget set — use: rvu budget --daily N"); return; }
      const parts: string[] = [];
      const lower = sinceLabel.toLowerCase();
      if (budget.daily != null) {
        const pct = budget.daily > 0 ? (overviewStats.totalCost / budget.daily) * 100 : 0;
        const marker = lower.includes("today") ? " ◀" : "";
        parts.push(`daily $${overviewStats.totalCost.toFixed(2)}/$${budget.daily} (${pct.toFixed(0)}%)${marker}`);
      }
      if (budget.weekly != null) {
        const pct = budget.weekly > 0 ? (overviewStats.totalCost / budget.weekly) * 100 : 0;
        const marker = (lower.includes("week") || lower === "7 days") ? " ◀" : "";
        parts.push(`weekly $${overviewStats.totalCost.toFixed(2)}/$${budget.weekly} (${pct.toFixed(0)}%)${marker}`);
      }
      if (budget.monthly != null) {
        const pct = budget.monthly > 0 ? (overviewStats.totalCost / budget.monthly) * 100 : 0;
        const marker = lower.includes("month") ? " ◀" : "";
        parts.push(`monthly $${overviewStats.totalCost.toFixed(2)}/$${budget.monthly} (${pct.toFixed(0)}%)${marker}`);
      }
      setFlash(parts.join("  |  "));
      return;
    }
    if (input === "1") { const n = nextPeriod(periodIndex, -1); if (n !== periodIndex) { setPeriodIndex(n); switchFilter(PERIOD_CYCLE[n]!); } return; }
    if (input === "2") { const d = defaultPeriodIndex(); setPeriodIndex(d); switchFilter(PERIOD_CYCLE[d]!); return; }
    if (input === "3") { const n = nextPeriod(periodIndex, 1); if (n !== periodIndex) { setPeriodIndex(n); switchFilter(PERIOD_CYCLE[n]!); } return; }
    if (key.return) {
      const row = rows[selectedIndex];
      if (!row) return;
      if (row.kind === "session") performLaunch(row.session);
      else toggleCollapsed(row.project);
      return;
    }
  });

  // ========================================================================
  // Render
  // ========================================================================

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
        renameMode={renameMode}
        renameText={renameText}
        batchLoading={batchLoading}
        summaryProgress={summaryProgress}
        spinner={spinner}
        scopeLabel={herePath ? shortProjectName(herePath) : undefined}
        scopeMode={scopeMode}
      />

      <Breadcrumb selectedRow={selectedRow ?? null} />

      {previewSession ? (
        <TranscriptPreview
          session={previewSession}
          width={termWidth}
          height={listHeight}
          onResume={() => { const s = previewSession; setPreviewSession(null); performLaunch(s); }}
          onClose={() => setPreviewSession(null)}
          onFork={() => {
            const s = previewSession;
            if (!s) return;
            setPreviewSession(null);
            setFlash("Forking session…");
            const kind = launcherKind;
            const sandbox = sandboxEnabled && kind === "workmux";
            if (kind === "inline") {
              exit();
              setTimeout(() => { launchSession(s, "inline", { fork: true }); process.exit(0); }, 50);
              return;
            }
            const result = launchSession(s, kind, { fork: true, sandbox });
            setFlash(result.error ? `error: ${result.error}` : result.message ?? "forked");
          }}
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
      ) : worktreeMode ? (
        <WorktreeView
          worktrees={worktrees}
          width={termWidth}
          height={listHeight}
          onClose={() => setWorktreeMode(false)}
        />
      ) : loading ? (
        <Box paddingX={2} paddingY={1}>
          <Text color={c(ACCENT)}>{spinner}</Text>
          <Text color={c(MUTED)}> Scanning sessions…</Text>
        </Box>
      ) : sessionCount === 0 ? (
        <Box flexDirection="column" paddingX={2} paddingY={1}>
          <Text color={c(MUTED)}>○ no sessions for {filterLabel.toLowerCase()}</Text>
          <Text color={c(MUTED)}>
            try: <Text bold color={c(ACCENT_SOFT)}>2</Text> week{"  "}
            <Text bold color={c(ACCENT_SOFT)}>3</Text> month
          </Text>
        </Box>
      ) : showHelp ? (
        <Box paddingX={2} paddingY={1}>
          <HelpOverlay width={termWidth} height={listHeight} />
        </Box>
      ) : tagPickerSession ? (
        <Box paddingX={2} paddingY={1}>
          <TagPicker
            session={tagPickerSession}
            currentTags={tagsMap[tagPickerSession.sessionId] ?? []}
            onToggle={(tag) => {
              const sessionId = tagPickerSession.sessionId;
              toggleTag(sessionId, tag).then((updated) => setTagsMap(updated));
            }}
            onClose={() => setTagPickerSession(null)}
          />
        </Box>
      ) : fuzzyMode ? (
        <FuzzyFinder
          sessions={rawProjects.flatMap(p => p.sessions)}
          width={termWidth}
          height={listHeight}
          onSelect={(session) => {
            setFuzzyMode(false);
            const idx = rows.findIndex(r => r.kind === "session" && r.session.sessionId === session.sessionId);
            if (idx >= 0) {
              const row = rows[idx];
              if (row) setSelectedIndex(idx);
            }
          }}
          onClose={() => setFuzzyMode(false)}
        />
      ) : (
        <Box flexDirection="row">
          <Box flexDirection="column" width={leftWidth}>
            <Overview stats={overviewStats} budget={budget} periodLabel={sinceLabel} />
            <SessionList
              rows={rows}
              selectedIndex={selectedIndex}
              height={listHeight - overviewLines}
              width={leftWidth}
              scrollOffset={scrollOffset}
              searchQuery={searchQuery}
              metricsMap={metricsMap}
              pinnedIds={pinnedIds}
              tagsMap={tagsMap}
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
              prInfo={prInfo}
              chainNode={chainNode ?? undefined}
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

void DANGER;

export function renderDashboard(
  filter: FilterOptions,
  since: string,
  sort: SortMode = "recent",
  launcher: LauncherKind | null = null,
  herePath?: string,
  demo?: boolean,
  scope?: ScopeMode,
  personalPatterns?: string[],
) {
  render(
    <App
      initialFilter={filter}
      initialSince={since}
      initialSort={sort}
      initialLauncher={launcher}
      demo={demo}
      herePath={herePath}
      initialScope={scope}
      personalPatterns={personalPatterns}
    />,
    { alternateScreen: true },
  );
}
