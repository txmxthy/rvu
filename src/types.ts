import type { ActivityCategory } from "./data/classifier.js";
import type { TitleKind } from "./data/title.js";

export interface SessionIndexEntry {
  sessionId: string;
  fullPath: string;
  fileMtime: number;
  firstPrompt: string;
  summary: string;
  messageCount: number;
  created: string;
  modified: string;
  gitBranch: string;
  projectPath: string;
  isSidechain: boolean;
}

export interface SessionsIndex {
  version: number;
  entries: SessionIndexEntry[];
  originalPath: string;
}

export interface Session {
  sessionId: string;
  fullPath: string;
  fileMtime: number;
  fileSize: number;
  firstPrompt: string;
  summary: string;
  messageCount: number;
  created: string;
  modified: string;
  gitBranch: string;
  projectPath: string;
  isSidechain: boolean;
  projectName: string;
  isActive: boolean;
  // Derived display title (computed by scanner via extractTitle())
  title: string;
  titleKind: TitleKind;
  titleSubtitle?: string;
  // True when this session originated from a workmux __worktrees directory
  isWorktree: boolean;
  // True when the session has only one real user prompt (likely claude -p)
  isHeadless: boolean;
}

export interface Project {
  originalPath: string;
  name: string;
  sessions: Session[];
}

export interface FilterOptions {
  since: Date;
  until: Date;
  branch?: string;
  project?: string;
  search?: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
}

export interface ActivityBreakdown {
  category: ActivityCategory;
  cost: number;
  turns: number;
  editTurns: number;
  oneShotTurns: number;
}

export interface ModelBreakdown {
  model: string;
  cost: number;
  calls: number;
  inputTokens: number;
  outputTokens: number;
}

export interface ToolCount {
  name: string;
  calls: number;
}

export interface SessionMetrics {
  turns: number;
  totalCost: number;
  cacheHitPct: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheWriteTokens: number;
  activities: ActivityBreakdown[];
  models: ModelBreakdown[];
  coreTools: ToolCount[];
  shellCommands: ToolCount[];
  mcpServers: ToolCount[];
  firstMessage: string | null;
  lastMessage: string | null;
  slug: string | null;
}
