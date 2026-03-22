// Ported from CodeBurn v0.5.2 classifier.ts
// https://github.com/AgentSeal/codeburn

export type ActivityCategory =
  | "coding"
  | "debugging"
  | "feature"
  | "refactoring"
  | "testing"
  | "exploration"
  | "planning"
  | "delegation"
  | "git"
  | "build/deploy"
  | "conversation"
  | "brainstorming"
  | "general";

export const CATEGORY_LABELS: Record<ActivityCategory, string> = {
  coding: "Coding",
  debugging: "Debugging",
  feature: "Feature Dev",
  refactoring: "Refactoring",
  testing: "Testing",
  exploration: "Exploration",
  planning: "Planning",
  delegation: "Delegation",
  git: "Git Ops",
  "build/deploy": "Build/Deploy",
  conversation: "Conversation",
  brainstorming: "Brainstorming",
  general: "General",
};

export const CATEGORY_COLORS: Record<ActivityCategory, string> = {
  coding: "#5B9EF5",
  debugging: "#F55B5B",
  feature: "#5BF58C",
  refactoring: "#F5E05B",
  testing: "#E05BF5",
  exploration: "#5BF5E0",
  planning: "#7B9EF5",
  delegation: "#F5C85B",
  git: "#CCCCCC",
  "build/deploy": "#5BF5A0",
  conversation: "#888888",
  brainstorming: "#F55BE0",
  general: "#666666",
};

const TEST_PATTERNS = /\b(test|pytest|vitest|jest|mocha|spec|coverage|npm\s+test|npx\s+vitest|npx\s+jest)\b/i;
const GIT_PATTERNS = /\bgit\s+(push|pull|commit|merge|rebase|checkout|branch|stash|log|diff|status|add|reset|cherry-pick|tag)\b/i;
const INSTALL_PATTERNS = /\b(npm\s+install|pip\s+install|brew\s+install|apt\s+install|cargo\s+add)\b/i;
const DEBUG_KEYWORDS = /\b(fix|bug|error|broken|failing|crash|issue|debug|traceback|exception|stack\s*trace|not\s+working|wrong|unexpected|status\s+code|404|500|401|403)\b/i;
const FEATURE_KEYWORDS = /\b(add|create|implement|new|build|feature|introduce|set\s*up|scaffold|generate|make\s+(?:a|me|the)|write\s+(?:a|me|the))\b/i;
const REFACTOR_KEYWORDS = /\b(refactor|clean\s*up|rename|reorganize|simplify|extract|restructure|move|migrate|split)\b/i;
const BRAINSTORM_KEYWORDS = /\b(brainstorm|idea|what\s+if|explore|think\s+about|approach|strategy|design|consider|how\s+should|what\s+would|opinion|suggest|recommend)\b/i;
const RESEARCH_KEYWORDS = /\b(research|investigate|look\s+into|find\s+out|check|search|analyze|review|understand|explain|how\s+does|what\s+is|show\s+me|list|compare)\b/i;

export const EDIT_TOOLS = new Set([
  "Edit", "Write", "FileEditTool", "FileWriteTool", "NotebookEdit", "cursor:edit",
]);
export const READ_TOOLS = new Set([
  "Read", "Grep", "Glob", "FileReadTool", "GrepTool", "GlobTool",
]);
export const BASH_TOOLS = new Set(["Bash", "BashTool", "PowerShellTool"]);
export const TASK_TOOLS = new Set([
  "TaskCreate", "TaskUpdate", "TaskGet", "TaskList", "TaskOutput", "TaskStop", "TodoWrite",
]);

function hasEditTools(tools: string[]): boolean {
  return tools.some((t) => EDIT_TOOLS.has(t));
}
function hasReadTools(tools: string[]): boolean {
  return tools.some((t) => READ_TOOLS.has(t));
}
function hasBashTool(tools: string[]): boolean {
  return tools.some((t) => BASH_TOOLS.has(t));
}
function hasTaskTools(tools: string[]): boolean {
  return tools.some((t) => TASK_TOOLS.has(t));
}
function hasSearchTools(tools: string[]): boolean {
  return tools.some((t) => t === "WebSearch" || t === "WebFetch" || t === "ToolSearch");
}
function hasMcpTools(tools: string[]): boolean {
  return tools.some((t) => t.startsWith("mcp__"));
}
function hasSkillTool(tools: string[]): boolean {
  return tools.some((t) => t === "Skill");
}

export interface TurnInput {
  userMessage: string;
  tools: string[];
  hasPlanMode: boolean;
  hasAgentSpawn: boolean;
}

function classifyByTools(turn: TurnInput): ActivityCategory | null {
  const { tools, userMessage } = turn;

  if (turn.hasPlanMode) return "planning";
  if (turn.hasAgentSpawn) return "delegation";

  const hasEdits = hasEditTools(tools);
  const hasReads = hasReadTools(tools);
  const hasBash = hasBashTool(tools);
  const hasTasks = hasTaskTools(tools);
  const hasSearch = hasSearchTools(tools);
  const hasMcp = hasMcpTools(tools);
  const hasSkill = hasSkillTool(tools);

  if (hasBash && !hasEdits) {
    if (TEST_PATTERNS.test(userMessage)) return "testing";
    if (GIT_PATTERNS.test(userMessage)) return "git";
    if (INSTALL_PATTERNS.test(userMessage)) return "build/deploy";
  }

  if (hasEdits) return "coding";
  if (hasBash && hasReads) return "exploration";
  if (hasBash) return "coding";
  if (hasSearch || hasMcp) return "exploration";
  if (hasReads && !hasEdits) return "exploration";
  if (hasTasks && !hasEdits) return "planning";
  if (hasSkill) return "general";

  return null;
}

function refineByKeywords(
  category: ActivityCategory,
  userMessage: string,
): ActivityCategory {
  if (category === "coding") {
    if (DEBUG_KEYWORDS.test(userMessage)) return "debugging";
    if (REFACTOR_KEYWORDS.test(userMessage)) return "refactoring";
    if (FEATURE_KEYWORDS.test(userMessage)) return "feature";
  }
  if (category === "exploration") {
    if (RESEARCH_KEYWORDS.test(userMessage)) return "exploration";
    if (DEBUG_KEYWORDS.test(userMessage)) return "debugging";
  }
  return category;
}

function classifyNoTools(userMessage: string): ActivityCategory {
  if (BRAINSTORM_KEYWORDS.test(userMessage)) return "brainstorming";
  if (RESEARCH_KEYWORDS.test(userMessage)) return "exploration";
  if (DEBUG_KEYWORDS.test(userMessage)) return "debugging";
  if (FEATURE_KEYWORDS.test(userMessage)) return "feature";
  return "conversation";
}

export function classifyTurn(turn: TurnInput): ActivityCategory {
  const toolBased = classifyByTools(turn);
  if (toolBased) return refineByKeywords(toolBased, turn.userMessage);
  return classifyNoTools(turn.userMessage);
}
