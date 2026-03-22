// Activity classifier — derives a category per turn from tool usage + user message.
// Activity classifier — derives a category per turn from tool usage + user message keywords.

export type ActivityCategory =
  | "code"
  | "debug"
  | "feat"
  | "refactor"
  | "test"
  | "explore"
  | "plan"
  | "agents"
  | "vcs"
  | "build"
  | "deploy"
  | "chat"
  | "misc";

export const CATEGORY_LABELS: Record<ActivityCategory, string> = {
  code: "Code",
  debug: "Debug",
  feat: "Feat",
  refactor: "Refactor",
  test: "Test",
  explore: "Explore",
  plan: "Plan",
  agents: "Agents",
  vcs: "Version Ctrl",
  build: "Build",
  deploy: "Deploy",
  chat: "Chatting",
  misc: "Misc",
};

// -------------------- trigger patterns --------------------

const TEST_PATTERNS =
  /\b(test|pytest|vitest|jest|mocha|spec|coverage|npm\s+test|npx\s+vitest|npx\s+jest)\b/i;

const GIT_PATTERNS =
  /\bgit\s+(push|pull|commit|merge|rebase|checkout|branch|stash|log|diff|status|add|reset|cherry-pick|tag|fetch|clone)\b/i;

// Compilation / packaging / dependency install
const BUILD_PATTERNS =
  /\b(npm\s+(install|i|run\s+build|ci)|pnpm\s+(install|i|build|add)|yarn\s+(install|build|add)|pip(3?)\s+install|poetry\s+(install|build|lock)|brew\s+install|apt(-get)?\s+install|cargo\s+(add|build|install)|go\s+(build|install|mod)|make(\s|$)|mvn\s+(install|package|build|compile)|gradle\s+(build|assemble)|tsc(\s|$)|webpack|vite\s+build|rollup|esbuild|docker(-compose)?\s+build|rustup)\b/i;

// Deployment / infrastructure / cloud
const DEPLOY_PATTERNS =
  /\b(kubectl|k9s|helm|terraform|pulumi|ansible(-playbook)?|fly(ctl)?\s+deploy|vercel(\s|$)|netlify(\s|$)|gcloud|cdk\s+(deploy|synth|bootstrap)|aws\s+(s3|deploy|ecr|ecs|eks|lambda|cloudfront|iam|secretsmanager)|docker\s+push|serverless\s+deploy|railway\s+up|kamal|skaffold|argocd|tilt|nomad|consul)\b/i;

const DEBUG_KEYWORDS =
  /\b(fix|bug|error|broken|failing|crash|issue|debug|traceback|exception|stack\s*trace|not\s+working|wrong|unexpected|status\s+code|404|500|401|403)\b/i;

const FEATURE_KEYWORDS =
  /\b(add|create|implement|new|build|feature|introduce|set\s*up|scaffold|generate|make\s+(?:a|me|the)|write\s+(?:a|me|the))\b/i;

const REFACTOR_KEYWORDS =
  /\b(refactor|clean\s*up|rename|reorganize|simplify|extract|restructure|move|migrate|split)\b/i;

const BRAINSTORM_KEYWORDS =
  /\b(brainstorm|idea|what\s+if|explore|think\s+about|approach|strategy|design|consider|how\s+should|what\s+would|opinion|suggest|recommend)\b/i;

const RESEARCH_KEYWORDS =
  /\b(research|investigate|look\s+into|find\s+out|check|search|analyze|review|understand|explain|how\s+does|what\s+is|show\s+me|list|compare)\b/i;

// -------------------- tool sets --------------------

export const EDIT_TOOLS = new Set([
  "Edit",
  "Write",
  "FileEditTool",
  "FileWriteTool",
  "NotebookEdit",
  "cursor:edit",
]);
export const READ_TOOLS = new Set([
  "Read",
  "Grep",
  "Glob",
  "FileReadTool",
  "GrepTool",
  "GlobTool",
]);
export const BASH_TOOLS = new Set(["Bash", "BashTool", "PowerShellTool"]);
export const TASK_TOOLS = new Set([
  "TaskCreate",
  "TaskUpdate",
  "TaskGet",
  "TaskList",
  "TaskOutput",
  "TaskStop",
  "TodoWrite",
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
  return tools.some(
    (t) => t === "WebSearch" || t === "WebFetch" || t === "ToolSearch",
  );
}
function hasMcpTools(tools: string[]): boolean {
  return tools.some((t) => t.startsWith("mcp__"));
}
function hasSkillTool(tools: string[]): boolean {
  return tools.some((t) => t === "Skill");
}

// -------------------- classification --------------------

export interface TurnInput {
  userMessage: string;
  tools: string[];
  hasPlanMode: boolean;
  hasAgentSpawn: boolean;
}

function classifyByTools(turn: TurnInput): ActivityCategory | null {
  const { tools, userMessage } = turn;

  if (turn.hasPlanMode) return "plan";
  if (turn.hasAgentSpawn) return "agents";

  const hasEdits = hasEditTools(tools);
  const hasReads = hasReadTools(tools);
  const hasBash = hasBashTool(tools);
  const hasTasks = hasTaskTools(tools);
  const hasSearch = hasSearchTools(tools);
  const hasMcp = hasMcpTools(tools);
  const hasSkill = hasSkillTool(tools);

  if (hasBash && !hasEdits) {
    if (TEST_PATTERNS.test(userMessage)) return "test";
    if (GIT_PATTERNS.test(userMessage)) return "vcs";
    if (DEPLOY_PATTERNS.test(userMessage)) return "deploy";
    if (BUILD_PATTERNS.test(userMessage)) return "build";
  }

  if (hasEdits) return "code";
  if (hasBash && hasReads) return "explore";
  if (hasBash) return "code";
  if (hasSearch || hasMcp) return "explore";
  if (hasReads && !hasEdits) return "explore";
  if (hasTasks && !hasEdits) return "plan";
  if (hasSkill) return "misc";

  return null;
}

function refineByKeywords(
  category: ActivityCategory,
  userMessage: string,
): ActivityCategory {
  if (category === "code") {
    if (DEBUG_KEYWORDS.test(userMessage)) return "debug";
    if (REFACTOR_KEYWORDS.test(userMessage)) return "refactor";
    if (FEATURE_KEYWORDS.test(userMessage)) return "feat";
  }
  if (category === "explore") {
    if (RESEARCH_KEYWORDS.test(userMessage)) return "explore";
    if (DEBUG_KEYWORDS.test(userMessage)) return "debug";
  }
  return category;
}

function classifyNoTools(userMessage: string): ActivityCategory {
  // Brainstorming and conversation both fall under Chatting (no tools used)
  if (BRAINSTORM_KEYWORDS.test(userMessage)) return "chat";
  if (RESEARCH_KEYWORDS.test(userMessage)) return "explore";
  if (DEBUG_KEYWORDS.test(userMessage)) return "debug";
  if (FEATURE_KEYWORDS.test(userMessage)) return "feat";
  return "chat";
}

export function classifyTurn(turn: TurnInput): ActivityCategory {
  const toolBased = classifyByTools(turn);
  if (toolBased) return refineByKeywords(toolBased, turn.userMessage);
  return classifyNoTools(turn.userMessage);
}
