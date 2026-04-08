// Resume-dispatch: how does "Enter" on a session open it?
//
// Launcher modes (how the window opens):
//   inline  — exec claude --resume in-place (rvu exits, claude gets TTY)
//   tmux    — new tmux window with claude --resume (rvu stays alive)
//   workmux — workmux add/open (worktree + split panes, rvu stays alive)
//
// Sandbox (orthogonal, only applies to workmux):
//   off — workmux runs on host
//   on  — workmux add --sandbox (runs in Docker container)

import { execFileSync, execSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Session } from "./types.js";
import type { LauncherKind } from "./config.js";

// Debug log — writes to ~/.rvu/launcher.log when RVU_DEBUG is set.
function debugLog(msg: string): void {
  if (!process.env.RVU_DEBUG) return;
  const logDir = join(homedir(), ".rvu");
  const logFile = join(logDir, "launcher.log");
  try {
    mkdirSync(logDir, { recursive: true });
    const ts = new Date().toISOString();
    appendFileSync(logFile, `[${ts}] ${msg}\n`);
  } catch {
    // non-fatal
  }
}

export interface LaunchResult {
  success: boolean;
  mode: "inline" | "spawned" | "noop";
  message?: string;
  error?: string;
}

export interface LaunchOptions {
  fork?: boolean;
  sandbox?: boolean;
}

function resolveCwd(session: Session): string {
  const candidate = session.projectPath;
  if (candidate && existsSync(candidate)) return candidate;
  return homedir();
}

function imageExists(name: string): boolean {
  try {
    execSync(`docker image inspect ${name}`, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function isInstalled(bin: string): boolean {
  try {
    execSync(`which ${bin}`, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function claudeArgs(sessionId: string, opts?: LaunchOptions): string[] {
  const args = ["--resume", sessionId];
  if (opts?.fork) args.push("--fork-session");
  return args;
}

// Find an existing worktree for a project path.
// workmux stores worktrees at <project>__worktrees/<branch>/
function findWorktree(projectPath: string): string | null {
  const projectName = basename(projectPath);
  const worktreeDir = join(dirname(projectPath), `${projectName}__worktrees`);
  if (!existsSync(worktreeDir)) return null;

  try {
    const entries = readdirSync(worktreeDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
    if (entries.length === 0) return null;
    return entries[0]!;
  } catch {
    return null;
  }
}

// ============================================================================
// Inline — blocks terminal, rvu exits
// ============================================================================

function launchInline(session: Session, opts?: LaunchOptions): LaunchResult {
  const cwd = resolveCwd(session);
  const args = claudeArgs(session.sessionId, opts);
  debugLog(`inline: session=${session.sessionId} cwd=${cwd} fork=${!!opts?.fork}`);
  try {
    execFileSync("claude", args, { stdio: "inherit", cwd });
    debugLog("inline: claude exited successfully");
    return { success: true, mode: "inline" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown error";
    debugLog(`inline: error — ${msg}`);
    return { success: false, mode: "inline", error: msg };
  }
}

// ============================================================================
// tmux — new window, just claude, no worktree
// ============================================================================

function launchTmux(session: Session, opts?: LaunchOptions): LaunchResult {
  const cwd = resolveCwd(session);
  const shortId = session.sessionId.slice(0, 8);
  const windowName = `claude:${shortId}`;
  const inTmux = Boolean(process.env.TMUX);
  const cArgs = claudeArgs(session.sessionId, opts);

  debugLog(`tmux: session=${session.sessionId} cwd=${cwd} inTmux=${inTmux}`);

  try {
    if (inTmux) {
      const args = [
        "new-window", "-c", cwd, "-n", windowName,
        "claude", ...cArgs,
      ];
      debugLog(`tmux: spawning tmux ${args.join(" ")}`);
      const child = spawn("tmux", args, { detached: true, stdio: "ignore" });
      child.on("error", (e) => debugLog(`tmux: spawn error — ${e.message}`));
      child.unref();
      return { success: true, mode: "spawned", message: `Opened tmux window ${windowName}` };
    }

    const sessionName = `rvu-${shortId}`;
    const args = [
      "new-session", "-d", "-s", sessionName, "-c", cwd,
      "claude", ...cArgs,
    ];
    debugLog(`tmux: spawning detached tmux ${args.join(" ")}`);
    const child = spawn("tmux", args, { detached: true, stdio: "ignore" });
    child.on("error", (e) => debugLog(`tmux: spawn error — ${e.message}`));
    child.unref();
    return {
      success: true,
      mode: "spawned",
      message: `Started detached tmux session ${sessionName} — attach with: tmux attach -t ${sessionName}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "tmux spawn failed";
    debugLog(`tmux: error — ${msg}`);
    return { success: false, mode: "spawned", error: msg };
  }
}

// ============================================================================
// workmux — proper worktree + split panes, optionally sandboxed
// ============================================================================

function launchWorkmux(session: Session, opts?: LaunchOptions): LaunchResult {
  const sandbox = opts?.sandbox ?? false;

  debugLog(`workmux: checking prerequisites (sandbox=${sandbox})`);
  if (!isInstalled("workmux")) {
    return { success: false, mode: "noop", error: "workmux not installed — github.com/raine/workmux" };
  }
  if (!Boolean(process.env.TMUX)) {
    return { success: false, mode: "noop", error: "workmux requires tmux" };
  }
  if (sandbox && !imageExists("sandbox:latest")) {
    return { success: false, mode: "noop", error: "sandbox image not built — run: rvu sandbox setup" };
  }

  const cwd = resolveCwd(session);
  const id = session.sessionId;
  const shortId = id.slice(0, 8);
  const cArgs = claudeArgs(id, opts);
  const resumeCmd = `claude ${cArgs.join(" ")}`;

  debugLog(`workmux: session=${id} cwd=${cwd} sandbox=${sandbox}`);

  // Try to reconnect to an existing worktree
  const worktree = findWorktree(cwd);
  debugLog(`workmux: existing worktree=${worktree ?? "none"}`);

  if (worktree) {
    const openArgs = ["open", worktree, "--continue"];
    debugLog(`workmux: opening existing worktree: workmux ${openArgs.join(" ")}`);
    const child = spawn("workmux", openArgs, { cwd, detached: true, stdio: "ignore" });
    child.on("error", (e) => debugLog(`workmux: open error — ${e.message}`));
    child.unref();
    return { success: true, mode: "spawned", message: `Reopened worktree: ${worktree}` };
  }

  // No existing worktree — create one with workmux add
  const addArgs = ["add", "--auto-name", "-p", resumeCmd];
  if (sandbox) addArgs.push("--sandbox");
  debugLog(`workmux: creating worktree: workmux ${addArgs.join(" ")}`);
  const child = spawn("workmux", addArgs, { cwd, detached: true, stdio: "ignore" });
  child.on("error", (e) => debugLog(`workmux: add error — ${e.message}`));
  child.unref();
  return {
    success: true,
    mode: "spawned",
    message: `Created worktree${sandbox ? " (sandboxed)" : ""} for ${shortId}`,
  };
}

// ============================================================================
// Dispatch
// ============================================================================

export function launchSession(
  session: Session,
  kind: LauncherKind,
  opts?: LaunchOptions,
): LaunchResult {
  switch (kind) {
    case "inline":
      return launchInline(session, opts);
    case "tmux":
      return launchTmux(session, opts);
    case "workmux":
      return launchWorkmux(session, opts);
  }
}
