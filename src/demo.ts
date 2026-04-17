// Demo/sanitized mode — replaces real project names, paths, branches,
// session titles, and prompts with plausible fake data. For screenshots
// and recordings where you don't want to leak real project names.
//
// Uses a seeded PRNG so output is deterministic (same fake names each run).

import type { Project, Session } from "./types.js";

// Seeded PRNG (mulberry32) — deterministic fake data
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FAKE_PROJECTS = [
  "acme-api",
  "dashboard",
  "mobile-app",
  "infra",
  "data-pipeline",
  "auth-service",
  "web-client",
  "ml-engine",
  "docs-site",
  "cli-tools",
  "shared-libs",
  "monitoring",
  "gateway",
  "scheduler",
  "notifications",
  "billing",
  "search-index",
  "analytics",
  "config-service",
  "testing-framework",
];

const FAKE_ORGS = [
  "mycompany",
  "projects",
  "workspace",
  "dev",
];

const FAKE_BRANCHES = [
  "main",
  "develop",
  "feature/auth-v2",
  "feature/dashboard-redesign",
  "fix/memory-leak",
  "feature/api-pagination",
  "refactor/db-layer",
  "feature/websocket-support",
  "fix/race-condition",
  "feature/caching",
  "chore/deps-update",
  "feature/search",
  "fix/timeout-handling",
  "feature/dark-mode",
  "feature/export-csv",
  "hotfix/null-check",
  "feature/notifications",
  "refactor/error-handling",
  "feature/i18n",
  "fix/cors-headers",
];

const FAKE_TITLES = [
  "Implement user authentication flow",
  "Fix database connection pooling",
  "Add pagination to API endpoints",
  "Refactor error handling middleware",
  "Set up CI/CD pipeline",
  "Implement WebSocket support",
  "Add search functionality",
  "Fix memory leak in worker",
  "Update dependencies and fix breaking changes",
  "Add dark mode toggle",
  "Implement CSV export feature",
  "Fix race condition in queue",
  "Add caching layer for API responses",
  "Refactor database migrations",
  "Implement notification system",
  "Add rate limiting to endpoints",
  "Fix CORS configuration",
  "Implement file upload handler",
  "Add integration test suite",
  "Refactor state management",
  "Fix timezone handling in scheduler",
  "Add health check endpoints",
  "Implement retry logic for API calls",
  "Fix null pointer in auth middleware",
  "Add metrics and monitoring",
  "Implement SSO integration",
  "Refactor query builder",
  "Add batch processing support",
  "Fix session timeout handling",
  "Implement audit logging",
];

function pick<T>(arr: T[], rand: () => number): T {
  return arr[Math.floor(rand() * arr.length)]!;
}

function sanitizeSession(
  session: Session,
  projectName: string,
  rand: () => number,
): Session {
  return {
    ...session,
    // Keep structural fields intact (dates, sizes, metrics)
    // Replace identifying content
    projectName,
    projectPath: `/Users/dev/projects/${projectName}`,
    fullPath: `/Users/dev/.claude/projects/${projectName}/${session.sessionId}.jsonl`,
    firstPrompt: "",
    summary: "",
    title: pick(FAKE_TITLES, rand),
    titleSubtitle: undefined,
    gitBranch: pick(FAKE_BRANCHES, rand),
    isWorktree: false,
  };
}

export function sanitizeProjects(projects: Project[]): Project[] {
  const rand = mulberry32(42); // fixed seed for determinism
  const nameMap = new Map<string, string>();

  // Build unique names by cycling through orgs × projects deterministically
  let orgIdx = 0;
  let projIdx = 0;
  function nextUniqueName(): string {
    const name = `${FAKE_ORGS[orgIdx % FAKE_ORGS.length]}/${FAKE_PROJECTS[projIdx % FAKE_PROJECTS.length]}`;
    projIdx++;
    if (projIdx % FAKE_PROJECTS.length === 0) orgIdx++;
    return name;
  }

  return projects.map((project) => {
    let fakeName = nameMap.get(project.originalPath);
    if (!fakeName) {
      fakeName = nextUniqueName();
      nameMap.set(project.originalPath, fakeName);
    }

    const fakePath = `/Users/dev/projects/${fakeName.split("/")[1]}`;

    return {
      originalPath: fakePath,
      name: fakeName,
      sessions: project.sessions.map((s) =>
        sanitizeSession(s, fakeName!, rand),
      ),
    };
  });
}
