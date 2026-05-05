import { readdir, readFile, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { homedir } from "node:os";
import type {
  Session,
  SessionsIndex,
  Project,
  FilterOptions,
} from "../types.js";
import { applyFilters } from "./filter.js";
import { shortProjectName } from "../ui/format.js";
import { extractTitle } from "./title.js";
import { loadAllSummaries, RVU_SUMMARY_MARKER } from "./summaries.js";

/** Quick check: does this session have only one real user prompt? */
async function checkHeadless(filePath: string): Promise<boolean> {
  try {
    const rl = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });
    let realUserTurns = 0;
    for await (const line of rl) {
      if (!line.includes('"type":"user"')) continue;
      if (line.includes("tool_result")) continue;
      realUserTurns++;
      if (realUserTurns >= 2) { rl.close(); return false; }
    }
    return realUserTurns <= 1;
  } catch {
    return false;
  }
}

function isRvuSummarizerSession(firstPrompt: string): boolean {
  if (!firstPrompt) return false;
  return firstPrompt.includes(RVU_SUMMARY_MARKER);
}

function getClaudeDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

function decodeProjectPath(dirName: string): string {
  // Encoded as: -Users-dev-Projects-myapp
  // Original:   /Users/dev/Projects/myapp
  // Heuristic: replace leading dash with /, then try to reconstruct
  // by checking which path segments exist on disk
  const withSlashes = dirName.replace(/^-/, "/").replace(/-/g, "/");
  return withSlashes;
}

interface JsonlFirstUserMessage {
  sessionId: string;
  slug?: string;
  cwd?: string;
  gitBranch?: string;
  firstPrompt: string;
}

async function readJsonlMetadata(
  filePath: string,
): Promise<JsonlFirstUserMessage | null> {
  try {
    const stream = createReadStream(filePath, { encoding: "utf-8" });
    const rl = createInterface({ input: stream, crlfDelay: Infinity });
    let linesRead = 0;

    for await (const line of rl) {
      linesRead++;
      if (linesRead > 20) break; // Don't read too far

      try {
        const parsed = JSON.parse(line);
        if (parsed.type === "user" && parsed.message) {
          const content =
            typeof parsed.message.content === "string"
              ? parsed.message.content
              : Array.isArray(parsed.message.content)
                ? parsed.message.content
                    .filter((b: { type: string }) => b.type === "text")
                    .map((b: { text: string }) => b.text)
                    .join(" ")
                : "";

          rl.close();
          stream.destroy();
          return {
            sessionId: parsed.sessionId,
            slug: parsed.slug,
            cwd: parsed.cwd,
            gitBranch: parsed.gitBranch,
            firstPrompt: content,
          };
        }
      } catch {
        // Skip unparseable lines
      }
    }

    rl.close();
    stream.destroy();
  } catch {
    // File read error
  }
  return null;
}

async function scanProjectDir(
  projectsDir: string,
  dir: string,
  filter: FilterOptions,
  rvuSummaries: Map<string, string>,
  tagsGetter?: (sessionId: string) => string[],
): Promise<Project | null> {
  const dirPath = join(projectsDir, dir);
  const now = Date.now();

  // Track sessions from index by ID to avoid duplicates
  const indexedSessionIds = new Set<string>();
  let originalPath: string | null = null;
  let sessions: Session[] = [];

  // Try reading sessions-index.json first (fast path)
  const indexPath = join(dirPath, "sessions-index.json");
  try {
    const raw = await readFile(indexPath, "utf-8");
    const index: SessionsIndex = JSON.parse(raw);
    originalPath = index.originalPath;

    if (index.entries?.length) {
      // Stat each indexed JSONL in parallel for file size
      const indexEntries = index.entries.filter(
        (e) => !e.isSidechain && !isRvuSummarizerSession(e.firstPrompt),
      );
      await Promise.all(
        indexEntries.map(async (e) => {
          indexedSessionIds.add(e.sessionId);
          let fileSize = 0;
          try {
            const st = await stat(e.fullPath);
            fileSize = st.size;
          } catch {
            // file may have been removed
          }
          // Prefer a locally-generated rvu summary if present
          const rvuSummary = rvuSummaries.get(e.sessionId);
          const t = rvuSummary
            ? { title: rvuSummary, kind: "user" as const, subtitle: undefined }
            : extractTitle(e.firstPrompt, e.summary);
          const headless = await checkHeadless(e.fullPath);
          sessions.push({
            ...e,
            fileSize,
            projectName: "", // Set later
            isActive: now - e.fileMtime < 60_000,
            isWorktree: false,
            isHeadless: headless,
            title: t.title,
            titleKind: t.kind,
            titleSubtitle: t.subtitle,
          });
        }),
      );
    }
  } catch {
    // No index or corrupt — that's fine, we'll scan JSONL files
  }

  // Scan for JSONL files not in the index
  try {
    const files = await readdir(dirPath);
    const jsonlFiles = files.filter(
      (f) => f.endsWith(".jsonl") && f !== "sessions-index.json",
    );

    // Process unindexed JSONL files
    const unindexedFiles = jsonlFiles.filter((f) => {
      const sessionId = f.replace(".jsonl", "");
      return !indexedSessionIds.has(sessionId);
    });

    if (unindexedFiles.length > 0) {
      await Promise.all(
        unindexedFiles.map(async (file) => {
          const filePath = join(dirPath, file);
          const sessionId = file.replace(".jsonl", "");

          try {
            const fileStat = await stat(filePath);
            const mtime = fileStat.mtimeMs;

            // Quick date filter before reading file contents
            const fileModified = new Date(fileStat.mtime);
            if (fileModified < filter.since || fileModified > filter.until) return;

            const meta = await readJsonlMetadata(filePath);
            const modified = fileStat.mtime.toISOString();
            const created = fileStat.birthtime.toISOString();

            // Use cwd from JSONL to get the original path if we don't have it
            if (!originalPath && meta?.cwd) {
              originalPath = meta.cwd;
            }

            const firstPrompt = meta?.firstPrompt || "";
            if (isRvuSummarizerSession(firstPrompt)) return;

            const rvuSummary = rvuSummaries.get(sessionId);
            const t = rvuSummary
              ? { title: rvuSummary, kind: "user" as const, subtitle: undefined }
              : extractTitle(firstPrompt, "");
            const headless = await checkHeadless(filePath);
            sessions.push({
              sessionId,
              fullPath: filePath,
              fileMtime: mtime,
              fileSize: fileStat.size,
              firstPrompt,
              summary: "", // No summary without index
              messageCount: 0, // Unknown without full parse
              created,
              modified,
              gitBranch: meta?.gitBranch || "",
              projectPath: meta?.cwd || originalPath || decodeProjectPath(dir),
              isSidechain: false,
              projectName: "", // Set later
              isActive: now - mtime < 60_000,
              isHeadless: headless,
              isWorktree: false,
              title: t.title,
              titleKind: t.kind,
              titleSubtitle: t.subtitle,
            });
          } catch {
            // Skip files we can't stat/read
          }
        }),
      );
    }
  } catch {
    // Can't read directory
  }

  if (sessions.length === 0) return null;

  // Resolve project path and name
  if (!originalPath) {
    // Try to get it from any session's projectPath
    const withCwd = sessions.find((s) => s.projectPath);
    originalPath = withCwd?.projectPath || decodeProjectPath(dir);
  }

  const projName = shortProjectName(originalPath);

  // Set project name on all sessions
  for (const s of sessions) {
    s.projectName = projName;
    if (!s.projectPath) {
      s.projectPath = originalPath!;
    }
  }

  const filtered = applyFilters(sessions, filter, tagsGetter);
  if (filtered.length === 0) return null;

  // Sort by modified descending
  filtered.sort(
    (a, b) =>
      new Date(b.modified).getTime() - new Date(a.modified).getTime(),
  );

  return {
    originalPath: originalPath!,
    name: projName,
    sessions: filtered,
  };
}

// Merge worktree projects (e.g. myproject__worktrees/feature-x) into their
// parent project (myproject). All sessions get the parent's projectName and
// end up under one Project entry in the TUI.
function mergeWorktreeProjects(projects: Project[]): Project[] {
  // Bucket: key = canonical parent path, value = the Project that owns it.
  const bucket = new Map<string, Project>();

  for (const p of projects) {
    let canonicalPath: string;

    const isWt = p.originalPath.includes("__worktrees");
    if (isWt) {
      // /path/to/myproject__worktrees/feature-x → parent is /path/to/myproject
      const idx = p.originalPath.indexOf("__worktrees");
      canonicalPath = p.originalPath.slice(0, idx);
      // Tag all sessions from this worktree directory
      for (const s of p.sessions) s.isWorktree = true;
    } else {
      canonicalPath = p.originalPath;
    }

    const existing = bucket.get(canonicalPath);
    if (existing) {
      // Merge sessions into the existing bucket entry
      for (const s of p.sessions) {
        s.projectName = existing.name;
      }
      existing.sessions.push(...p.sessions);
    } else {
      // First time seeing this canonical path — create the bucket entry
      const name = shortProjectName(canonicalPath);
      p.originalPath = canonicalPath;
      p.name = name;
      for (const s of p.sessions) {
        s.projectName = name;
      }
      bucket.set(canonicalPath, p);
    }
  }

  // Re-sort sessions within each merged project
  for (const p of bucket.values()) {
    p.sessions.sort(
      (a, b) =>
        new Date(b.modified).getTime() - new Date(a.modified).getTime(),
    );
  }

  return [...bucket.values()];
}

export async function scanAllSessions(
  filter: FilterOptions,
  tagsGetter?: (sessionId: string) => string[],
): Promise<Project[]> {
  const projectsDir = join(getClaudeDir(), "projects");

  let dirs: string[];
  try {
    dirs = await readdir(projectsDir);
  } catch {
    return [];
  }

  const rvuSummaries = await loadAllSummaries();
  const results = await Promise.all(
    dirs.map((dir) => scanProjectDir(projectsDir, dir, filter, rvuSummaries, tagsGetter)),
  );

  const projects = results.filter((p): p is Project => p !== null);

  // Merge worktree projects into their parent. workmux stores worktrees at
  // <project>__worktrees/<branch>/ — sessions in those dirs logically belong
  // to the parent project.
  const merged = mergeWorktreeProjects(projects);

  // Sort projects by most recent session
  merged.sort((a, b) => {
    const aTime = new Date(a.sessions[0]!.modified).getTime();
    const bTime = new Date(b.sessions[0]!.modified).getTime();
    return bTime - aTime;
  });

  return merged;
}

export function flattenSessions(projects: Project[]): Session[] {
  return projects.flatMap((p) => p.sessions);
}

export function totalSessionCount(projects: Project[]): number {
  return projects.reduce((sum, p) => sum + p.sessions.length, 0);
}
