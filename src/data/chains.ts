import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import type { Session } from "../types.js";

export interface ChainNode {
  parent?: string;
  children: string[];
}

const chainMap = new Map<string, ChainNode>();
let built = false;

export async function buildChains(sessions: Session[]): Promise<void> {
  if (built) return;

  // Initialize all sessions
  for (const s of sessions) {
    if (!chainMap.has(s.sessionId)) {
      chainMap.set(s.sessionId, { children: [] });
    }
  }

  // Scan JSONL files for parentSessionId
  for (const s of sessions) {
    try {
      const rl = createInterface({ input: createReadStream(s.fullPath), crlfDelay: Infinity });
      for await (const line of rl) {
        if (!line.includes("parentSessionId")) continue;
        try {
          const obj = JSON.parse(line);
          if (obj.parentSessionId) {
            const node = chainMap.get(s.sessionId);
            if (node) node.parent = obj.parentSessionId;
            // Add as child of parent
            let parentNode = chainMap.get(obj.parentSessionId);
            if (!parentNode) {
              parentNode = { children: [] };
              chainMap.set(obj.parentSessionId, parentNode);
            }
            parentNode.children.push(s.sessionId);
            break; // Only need first occurrence
          }
        } catch { /* skip malformed lines */ }
      }
    } catch { /* skip unreadable files */ }
  }
  built = true;
}

export function getChainForSession(sessionId: string): ChainNode | undefined {
  return chainMap.get(sessionId);
}

export function getChainMap(): Map<string, ChainNode> {
  return chainMap;
}
