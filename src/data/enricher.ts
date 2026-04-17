import type { Session, SessionMetrics, Project } from "../types.js";
import { computeSessionMetrics, computeProjectMetrics } from "./metrics.js";

const sessionCache = new Map<string, SessionMetrics>();
const projectCache = new Map<string, SessionMetrics>();

export async function enrichSession(session: Session): Promise<SessionMetrics> {
  const cached = sessionCache.get(session.sessionId);
  if (cached) return cached;

  const metrics = await computeSessionMetrics(session);
  sessionCache.set(session.sessionId, metrics);
  return metrics;
}

export async function enrichProject(project: Project): Promise<SessionMetrics> {
  const cached = projectCache.get(project.originalPath);
  if (cached) return cached;

  const metrics = await computeProjectMetrics(project, sessionCache);
  projectCache.set(project.originalPath, metrics);
  return metrics;
}

export function getSessionMetricsCache(): Map<string, SessionMetrics> {
  return sessionCache;
}
