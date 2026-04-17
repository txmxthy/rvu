// Back-compat shim around the launcher dispatcher. Existing callers that
// just want "resume this session with whatever mode is active" use this.

import type { Session } from "../types.js";
import { launchSession, type LaunchResult } from "./launcher.js";
import type { LauncherKind } from "../config/config.js";

export interface ResumeResult {
  success: boolean;
  mode: LaunchResult["mode"];
  message?: string;
  error?: string;
}

export function resumeSession(
  session: Session,
  kind: LauncherKind = "inline",
): ResumeResult {
  const result = launchSession(session, kind);
  return {
    success: result.success,
    mode: result.mode,
    message: result.message,
    error: result.error,
  };
}
