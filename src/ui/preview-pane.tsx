import React from "react";
import { Box, Text } from "ink";
import type {
  Session,
  Project,
  SessionMetrics,
  ActivityBreakdown,
  ModelBreakdown,
  ToolCount,
} from "../types.js";
import type { ChainNode } from "../data/chains.js";
import { CATEGORY_LABELS } from "../data/classifier.js";
import {
  formatRelativeTime,
  formatDuration,
  formatCost,
  formatTokens,
  truncate,
} from "./format.js";
import {
  ACCENT,
  ACCENT_SOFT,
  HIGHLIGHT,
  COST,
  GOLD,
  DIM_BAR,
  MUTED,
  SUCCESS,
  SECTION_COLORS,
  CATEGORY_COLORS,
  gradientColor,
  c,
} from "./theme.js";

// ============================================================================
// Helpers
// ============================================================================

function padLeft(s: string, n: number): string {
  return s.length >= n ? s : " ".repeat(n - s.length) + s;
}
function padRight(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

// ============================================================================
// Bar chart sub-components
// ============================================================================

function HBar({ value, max, width }: { value: number; max: number; width: number }) {
  if (max <= 0 || width <= 0) {
    return <Text color={c(DIM_BAR)}>{"░".repeat(Math.max(0, width))}</Text>;
  }
  const filled = Math.round((value / max) * width);
  const fillChars: React.ReactNode[] = [];
  for (let i = 0; i < Math.min(filled, width); i++) {
    fillChars.push(
      <Text key={i} color={c(gradientColor(i / Math.max(1, width - 1)))}>█</Text>,
    );
  }
  return (
    <Text>
      <Text>{fillChars}</Text>
      <Text color={c(DIM_BAR)}>{"░".repeat(Math.max(width - filled, 0))}</Text>
    </Text>
  );
}

function ActivitySection({ activities, barWidth, nameWidth }: {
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
      <Text bold color={c(SECTION_COLORS.activity)}>By Activity</Text>
      <Text color={c(MUTED)} wrap="truncate">
        {" ".repeat(barWidth + nameWidth + 1)}
        {padLeft("cost", costW)}{padLeft("turns", turnsW)}{padLeft("1-shot", oneShotW)}
      </Text>
      {activities.map((a) => {
        const label = CATEGORY_LABELS[a.category];
        const color = CATEGORY_COLORS[a.category];
        const oneShotStr = a.editTurns > 0
          ? `${Math.round((a.oneShotTurns / a.editTurns) * 100)}%`
          : "-";
        const oneShotColor = a.editTurns > 0
          ? a.oneShotTurns === a.editTurns ? SUCCESS : GOLD
          : undefined;
        return (
          <Text key={a.category} wrap="truncate">
            <HBar value={a.cost} max={maxCost} width={barWidth} />
            <Text> </Text>
            <Text color={c(color)}>{padRight(label, nameWidth)}</Text>
            <Text color={c(GOLD)}>{padLeft(formatCost(a.cost), costW)}</Text>
            <Text>{padLeft(String(a.turns), turnsW)}</Text>
            {oneShotColor ? (
              <Text color={c(oneShotColor)}>{padLeft(oneShotStr, oneShotW)}</Text>
            ) : (
              <Text color={c(MUTED)}>{padLeft(oneShotStr, oneShotW)}</Text>
            )}
          </Text>
        );
      })}
    </Box>
  );
}

function ModelSection({ models, barWidth, nameWidth }: {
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
      <Text bold color={c(SECTION_COLORS.model)}>By Model</Text>
      <Text color={c(MUTED)} wrap="truncate">
        {" ".repeat(barWidth + nameWidth + 1)}
        {padLeft("cost", costW)}{padLeft("calls", callsW)}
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

function CountSection({ title, color, items, barWidth, nameWidth, max }: {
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
      <Text bold color={c(color)}>{title}</Text>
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

export type PreviewTarget =
  | { kind: "session"; session: Session }
  | { kind: "project"; project: Project };

export function PreviewPane({
  target,
  metrics,
  loading,
  spinner,
  width,
  height,
  prInfo,
  chainNode,
}: {
  target: PreviewTarget | null;
  metrics: SessionMetrics | null;
  loading: boolean;
  spinner: string;
  width: number;
  height: number;
  prInfo?: { number: number; title: string; state: string; url: string } | null;
  chainNode?: ChainNode;
}) {
  if (!target) {
    return (
      <Box width={width} height={height} flexDirection="column" borderStyle="round" borderColor={c(MUTED)} paddingX={1}>
        <Text color={c(MUTED)}>No selection</Text>
      </Box>
    );
  }

  const maxW = Math.max(10, width - 4);
  const inner = width - 4;
  const barWidth = Math.max(6, Math.min(10, inner - 28));
  const nameWidth = Math.max(8, inner - barWidth - 22);

  return (
    <Box width={width} height={height} flexDirection="column" borderStyle="round" borderColor={c(ACCENT)} paddingX={1} overflowY="hidden">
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
            {prInfo && (
              <Box>
                <Text color={c(MUTED)}>PR:       </Text>
                <Text color={c(SUCCESS)}>#{prInfo.number}</Text>
                <Text color={c(MUTED)}> ({prInfo.state}) — {truncate(prInfo.title, maxW - 20)}</Text>
              </Box>
            )}
            <Box>
              <Text color={c(MUTED)}>Duration: </Text>
              <Text>{formatDuration(target.session.created, target.session.modified)}</Text>
              <Text color={c(MUTED)}>   Modified: </Text>
              <Text>{formatRelativeTime(target.session.modified)}</Text>
            </Box>
          </Box>
        </>
      ) : (
        <>
          <Box>
            <Text bold color={c(ACCENT_SOFT)} wrap="truncate">{target.project.name}/</Text>
          </Box>
          <Box marginTop={1} flexDirection="column">
            <Box>
              <Text color={c(MUTED)}>Path:     </Text>
              <Text>{truncate(target.project.originalPath, maxW - 10)}</Text>
            </Box>
            <Box>
              <Text color={c(MUTED)}>Sessions: </Text>
              <Text color={c(HIGHLIGHT)}>{String(target.project.sessions.length)}</Text>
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
            <Text color={c(SECTION_COLORS.coreTools)}>{metrics.cacheHitPct.toFixed(0)}%</Text>
          </Box>
          <Box>
            <Text color={c(MUTED)}>Tokens:   </Text>
            <Text>{formatTokens(metrics.totalInputTokens)} in / </Text>
            <Text>{formatTokens(metrics.totalOutputTokens)} out / </Text>
            <Text color={c(MUTED)}>{formatTokens(metrics.totalCacheReadTokens)} cached</Text>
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
          <ActivitySection activities={metrics.activities} barWidth={barWidth} nameWidth={nameWidth} />
          <ModelSection models={metrics.models} barWidth={barWidth} nameWidth={nameWidth} />
          <CountSection title="Core Tools" color={SECTION_COLORS.coreTools} items={metrics.coreTools} barWidth={barWidth} nameWidth={nameWidth} max={8} />
          <CountSection title="Shell Commands" color={SECTION_COLORS.shellCommands} items={metrics.shellCommands} barWidth={barWidth} nameWidth={nameWidth} max={8} />
          <CountSection title="MCP Servers" color={SECTION_COLORS.mcpServers} items={metrics.mcpServers} barWidth={barWidth} nameWidth={nameWidth} max={6} />
        </>
      )}

      {chainNode && (chainNode.parent || chainNode.children.length > 0) && (
        <Box flexDirection="column" marginTop={1}>
          <Text bold color={c(SECTION_COLORS.activity)}>Chain</Text>
          {chainNode.parent && (
            <Text color={c(MUTED)}>  parent: <Text color={c(ACCENT_SOFT)}>{chainNode.parent.slice(0, 8)}</Text></Text>
          )}
          {chainNode.children.length > 0 && (
            <Text color={c(MUTED)}>  children: <Text color={c(ACCENT_SOFT)}>{chainNode.children.map(ch => ch.slice(0, 8)).join(", ")}</Text></Text>
          )}
        </Box>
      )}
    </Box>
  );
}
