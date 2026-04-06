// Resume-dispatch: how does "Enter" on a session open it?
//
// Three modes:
// - inline:  exec claude --resume in-place (rvu exits, claude gets TTY)
// - tmux:    new tmux window with claude --resume (rvu stays alive)
// - sandbox: workmux sandbox run with claude --resume (sandboxed container, rvu stays alive if in tmux)

import { execFileSync, execSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Session } from "./types.js";
import type { LauncherKind } from "./config.js";

// Debug log — writes to ~/.rvu/launcher.log when RVU_DEBUG is set.
// Append-only, timestamped, so you can tail -f it while rvu is running.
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
  // "inline" means the caller should exit rvu (claude has taken the TTY).
  // "spawned" means the launcher opened elsewhere; rvu can stay running.
  // "noop" means we did nothing meaningful (e.g. missing prerequisite).
  mode: "inline" | "spawned" | "noop";
  message?: string;
  error?: string;
}

function resolveCwd(session: Session): string {
  const candidate = session.projectPath;
  if (candidate && existsSync(candidate)) return candidate;
  return homedir();
}

// Check if a Docker image exists locally.
function imageExists(name: string): boolean {
  try {
    execSync(`docker image inspect ${name}`, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// Check if a binary is on PATH.
export function isInstalled(bin: string): boolean {
  try {
    execSync(`which ${bin}`, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export interface LaunchOptions {
  fork?: boolean;
}

function claudeArgs(sessionId: string, opts?: LaunchOptions): string[] {
  const args = ["--resume", sessionId];
  if (opts?.fork) args.push("--fork-session");
  return args;
}

// Inline (legacy) — current behaviour. Blocks until claude exits.
function launchInline(session: Session, opts?: LaunchOptions): LaunchResult {
  const cwd = resolveCwd(session);
  const args = claudeArgs(session.sessionId, opts);
  debugLog(`inline: session=${session.sessionId} cwd=${cwd} fork=${!!opts?.fork}`);
  try {
    execFileSync("claude", args, {
      stdio: "inherit",
      cwd,
    });
    debugLog("inline: claude exited successfully");
    return { success: true, mode: "inline" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown error";
    debugLog(`inline: error — ${msg}`);
    return { success: false, mode: "inline", error: msg };
  }
}

// tmux — spawn into a new window inside the current tmux session if we're
// already inside tmux; otherwise start a fresh tmux session.
function launchTmux(session: Session, opts?: LaunchOptions): LaunchResult {
  const cwd = resolveCwd(session);
  const shortId = session.sessionId.slice(0, 8);
  const windowName = `claude:${shortId}`;
  const inTmux = Boolean(process.env.TMUX);
  const cArgs = claudeArgs(session.sessionId, opts);

  debugLog(`tmux: session=${session.sessionId} cwd=${cwd} inTmux=${inTmux} fork=${!!opts?.fork}`);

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
      return {
        success: true,
        mode: "spawned",
        message: `Opened tmux window ${windowName}`,
      };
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
    // Return the first worktree found — workmux open will attach to it
    return entries[0]!;
  } catch {
    return null;
  }
}

// sandbox — resume inside a sandboxed container via workmux.
//
// Smart fallback:
//   1. If an existing worktree exists for this project → workmux open (reconnect)
//   2. Otherwise → workmux sandbox run (ephemeral container)
//
// Requires: workmux on PATH.
function launchSandbox(session: Session, opts?: LaunchOptions): LaunchResult {
  debugLog(`sandbox: checking workmux installed`);
  if (!isInstalled("workmux")) {
    debugLog("sandbox: workmux not found");
    return {
      success: false,
      mode: "noop",
      error: "workmux not installed — run: rvu sandbox doctor",
    };
  }

  // Check the sandbox image exists before attempting to launch
  if (!imageExists("sandbox:latest")) {
    debugLog("sandbox: image not found");
    return {
      success: false,
      mode: "noop",
      error: "sandbox image not built — run: rvu sandbox setup",
    };
  }

  const cwd = resolveCwd(session);
  const id = session.sessionId;
  const shortId = id.slice(0, 8);
  const inTmux = Boolean(process.env.TMUX);

  debugLog(`sandbox: session=${id} cwd=${cwd} inTmux=${inTmux}`);

  // Check for an existing worktree we can reconnect to
  const worktree = findWorktree(cwd);
  debugLog(`sandbox: worktree=${worktree ?? "none"}`);
  if (worktree && inTmux) {
    try {
      debugLog(`sandbox: opening existing worktree ${worktree}`);
      const child = spawn(
        "workmux",
        ["open", worktree],
        { cwd, detached: true, stdio: "ignore" },
      );
      child.on("error", (e) => debugLog(`sandbox: workmux open error — ${e.message}`));
      child.unref();
      return {
        success: true,
        mode: "spawned",
        message: `Opened existing worktree: ${worktree}`,
      };
    } catch (e) {
      debugLog(`sandbox: workmux open failed, falling through — ${e}`);
      // Fall through to ephemeral
    }
  }

  // No existing worktree (or not in tmux) — ephemeral sandbox run
  const cArgs = claudeArgs(id, opts);
  const workmuxArgs = [
    "sandbox", "run", cwd, "--",
    "claude", ...cArgs, "--dangerously-skip-permissions",
  ];

  try {
    if (inTmux) {
      // Use tmux split/respawn to run workmux directly (no sh -c wrapper)
      // so it gets a proper TTY. tmux new-window with a command string goes
      // through sh -c which doesn't allocate a TTY for docker.
      const tmuxArgs = [
        "new-window", "-c", cwd, "-n", `sandbox:${shortId}`,
        "workmux", ...workmuxArgs,
      ];
      debugLog(`sandbox: tmux ${tmuxArgs.join(" ")}`);
      const child = spawn("tmux", tmuxArgs, { detached: true, stdio: "ignore" });
      child.on("error", (e) => debugLog(`sandbox: tmux spawn error — ${e.message}`));
      child.unref();
      return {
        success: true,
        mode: "spawned",
        message: `Sandboxed session in tmux window sandbox:${shortId}`,
      };
    }

    // Not in tmux — take over terminal
    debugLog(`sandbox: inline spawnSync workmux ${workmuxArgs.join(" ")}`);
    const result = spawnSync("workmux", workmuxArgs, { cwd, stdio: "inherit" });
    debugLog(`sandbox: spawnSync exited status=${result.status} signal=${result.signal}`);
    if (result.error) {
      debugLog(`sandbox: spawnSync error — ${result.error.message}`);
      return { success: false, mode: "inline", error: result.error.message };
    }
    return { success: true, mode: "inline" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "sandbox spawn failed";
    debugLog(`sandbox: error — ${msg}`);
    return { success: false, mode: "spawned", error: msg };
  }
}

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
    case "sandbox":
      return launchSandbox(session, opts);
  }
}
