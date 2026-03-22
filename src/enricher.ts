import type { Session, SessionMetrics } from "./types.js";
import { computeSessionMetrics } from "./metrics.js";

const cache = new Map<string, SessionMetrics>();

export async function enrichSession(session: Session): Promise<SessionMetrics> {
  const cached = cache.get(session.sessionId);
  if (cached) return cached;

  const metrics = await computeSessionMetrics(session);
  cache.set(session.sessionId, metrics);
  return metrics;
}
