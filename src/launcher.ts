// Resume-dispatch: how does "Enter" on a session open it?
//
// Three modes:
// - inline:  exec claude --resume in-place (rvu exits, claude gets TTY)
// - tmux:    new tmux window with claude --resume (rvu stays alive)
// - sandbox: workmux sandbox run with claude --resume (sandboxed container, rvu stays alive if in tmux)

import { execFileSync, execSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Session } from "./types.js";
import type { LauncherKind } from "./config.js";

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

// Check if a binary is on PATH.
export function isInstalled(bin: string): boolean {
  try {
    execSync(`which ${bin}`, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// Inline (legacy) — current behaviour. Blocks until claude exits.
function launchInline(session: Session): LaunchResult {
  const cwd = resolveCwd(session);
  try {
    execFileSync("claude", ["--resume", session.sessionId], {
      stdio: "inherit",
      cwd,
    });
    return { success: true, mode: "inline" };
  } catch (err) {
    return {
      success: false,
      mode: "inline",
      error: err instanceof Error ? err.message : "unknown error",
    };
  }
}

// tmux — spawn into a new window inside the current tmux session if we're
// already inside tmux; otherwise start a fresh tmux session.
function launchTmux(session: Session): LaunchResult {
  const cwd = resolveCwd(session);
  const shortId = session.sessionId.slice(0, 8);
  const windowName = `claude:${shortId}`;
  const claudeCmd = ["claude", "--resume", session.sessionId].join(" ");
  const inTmux = Boolean(process.env.TMUX);

  try {
    if (inTmux) {
      spawn(
        "tmux",
        ["new-window", "-c", cwd, "-n", windowName, claudeCmd],
        { detached: true, stdio: "ignore" },
      ).unref();
      return {
        success: true,
        mode: "spawned",
        message: `Opened tmux window ${windowName}`,
      };
    }

    const sessionName = `rvu-${shortId}`;
    spawn(
      "tmux",
      ["new-session", "-d", "-s", sessionName, "-c", cwd, claudeCmd],
      { detached: true, stdio: "ignore" },
    ).unref();
    return {
      success: true,
      mode: "spawned",
      message: `Started detached tmux session ${sessionName} — attach with: tmux attach -t ${sessionName}`,
    };
  } catch (err) {
    return {
      success: false,
      mode: "spawned",
      error: err instanceof Error ? err.message : "tmux spawn failed",
    };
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
function launchSandbox(session: Session): LaunchResult {
  if (!isInstalled("workmux")) {
    return {
      success: false,
      mode: "noop",
      error: "workmux not installed — run: rvu sandbox doctor",
    };
  }

  const cwd = resolveCwd(session);
  const id = session.sessionId;
  const shortId = id.slice(0, 8);
  const inTmux = Boolean(process.env.TMUX);

  // Check for an existing worktree we can reconnect to
  const worktree = findWorktree(cwd);
  if (worktree && inTmux) {
    try {
      spawn(
        "workmux",
        ["open", worktree],
        { cwd, detached: true, stdio: "ignore" },
      ).unref();
      return {
        success: true,
        mode: "spawned",
        message: `Opened existing worktree: ${worktree}`,
      };
    } catch {
      // Fall through to ephemeral
    }
  }

  // No existing worktree (or not in tmux) — ephemeral sandbox run
  const workmuxArgs = [
    "sandbox", "run", cwd, "--",
    "claude", "--resume", id, "--dangerously-skip-permissions",
  ];

  try {
    if (inTmux) {
      const cmd = `workmux ${workmuxArgs.map((a) => `'${a}'`).join(" ")}`;
      spawn(
        "tmux",
        ["new-window", "-c", cwd, "-n", `sandbox:${shortId}`, cmd],
        { detached: true, stdio: "ignore" },
      ).unref();
      return {
        success: true,
        mode: "spawned",
        message: `Sandboxed session in tmux window sandbox:${shortId}`,
      };
    }

    // Not in tmux — take over terminal
    spawnSync("workmux", workmuxArgs, { cwd, stdio: "inherit" });
    return { success: true, mode: "inline" };
  } catch (err) {
    return {
      success: false,
      mode: "spawned",
      error: err instanceof Error ? err.message : "sandbox spawn failed",
    };
  }
}

export function launchSession(
  session: Session,
  kind: LauncherKind,
): LaunchResult {
  switch (kind) {
    case "inline":
      return launchInline(session);
    case "tmux":
      return launchTmux(session);
    case "sandbox":
      return launchSandbox(session);
  }
}
