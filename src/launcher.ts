// Resume-dispatch: how does "Enter" on a session open it?
//
// The original behaviour was `execFileSync("claude", ["--resume", id])`,
// which takes over the terminal and exits rvu. Users who live inside tmux
// often prefer the new session to land in a fresh tmux window so rvu stays
// alive and they can flip back to browse another one. workmux is planned
// but not implemented yet; we surface a friendly stub for now.

import { execFileSync, execSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import type { Session } from "./types.js";
import type { LauncherKind } from "./config.js";

export interface LaunchResult {
  success: boolean;
  // "inline" means the caller should exit rvu (claude has taken the TTY).
  // "spawned" means the launcher opened elsewhere; rvu can stay running.
  // "noop" means we did nothing meaningful (e.g. workmux stub).
  mode: "inline" | "spawned" | "noop";
  message?: string;
  error?: string;
}

function resolveCwd(session: Session): string {
  const candidate = session.projectPath;
  if (candidate && existsSync(candidate)) return candidate;
  return homedir();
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

  // A session's title is a nice tmux window name too, but tmux constrains
  // to printable chars; use the short id for determinism.
  const claudeCmd = ["claude", "--resume", session.sessionId].join(" ");

  const inTmux = Boolean(process.env.TMUX);

  try {
    if (inTmux) {
      // new-window inside the current tmux session
      spawn(
        "tmux",
        ["new-window", "-c", cwd, "-n", windowName, claudeCmd],
        {
          detached: true,
          stdio: "ignore",
        },
      ).unref();
      return {
        success: true,
        mode: "spawned",
        message: `Opened tmux window ${windowName}`,
      };
    }

    // Not inside tmux — start a detached tmux session
    const sessionName = `rvu-${shortId}`;
    spawn(
      "tmux",
      ["new-session", "-d", "-s", sessionName, "-c", cwd, claudeCmd],
      {
        detached: true,
        stdio: "ignore",
      },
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

// Check if a binary is on PATH.
function isInstalled(bin: string): boolean {
  try {
    execSync(`which ${bin}`, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// workmux — uses tmux under the hood. We check workmux is installed,
// verify we're inside tmux, then open a tmux window (workmux manages
// tmux sessions/windows).
function launchWorkmux(session: Session): LaunchResult {
  if (!isInstalled("workmux")) {
    return {
      success: false,
      mode: "noop",
      error: "workmux not installed — get it at github.com/raine/workmux",
    };
  }

  const inTmux = Boolean(process.env.TMUX);
  if (!inTmux) {
    return {
      success: false,
      mode: "noop",
      error: "workmux requires tmux — start a tmux session first",
    };
  }

  // workmux uses tmux under the hood — open a new tmux window with the
  // claude resume command, similar to tmux mode.
  const cwd = resolveCwd(session);
  const shortId = session.sessionId.slice(0, 8);
  const windowName = `claude:${shortId}`;
  const claudeCmd = ["claude", "--resume", session.sessionId].join(" ");

  try {
    spawn(
      "tmux",
      ["new-window", "-c", cwd, "-n", windowName, claudeCmd],
      { detached: true, stdio: "ignore" },
    ).unref();
    return {
      success: true,
      mode: "spawned",
      message: `Opened tmux window ${windowName} (workmux)`,
    };
  } catch (err) {
    return {
      success: false,
      mode: "spawned",
      error: err instanceof Error ? err.message : "workmux spawn failed",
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
    case "workmux":
      return launchWorkmux(session);
  }
}
