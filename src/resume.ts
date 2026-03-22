import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import type { Session } from "./types.js";

export interface ResumeResult {
  success: boolean;
  error?: string;
}

export function resumeSession(session: Session): ResumeResult {
  let cwd = session.projectPath;

  if (!existsSync(cwd)) {
    cwd = homedir();
  }

  try {
    execFileSync("claude", ["--resume", session.sessionId], {
      stdio: "inherit",
      cwd,
    });
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }
}
