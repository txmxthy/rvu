import { readdirSync, statSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import type { Project } from "../types.js";

export interface WorktreeInfo {
  project: string;
  branch: string;
  path: string;
  lastModified: Date;
}

export function scanWorktrees(projects: Project[]): WorktreeInfo[] {
  const results: WorktreeInfo[] = [];
  const seen = new Set<string>();

  for (const p of projects) {
    const projectDir = p.originalPath;
    const projectName = basename(projectDir);
    const parentDir = dirname(projectDir);
    const wtDir = join(parentDir, `${projectName}__worktrees`);

    if (seen.has(wtDir)) continue;
    seen.add(wtDir);

    try {
      const entries = readdirSync(wtDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const wtPath = join(wtDir, entry.name);
        try {
          const stat = statSync(wtPath);
          results.push({
            project: p.name,
            branch: entry.name,
            path: wtPath,
            lastModified: stat.mtime,
          });
        } catch { /* skip */ }
      }
    } catch { /* no worktrees dir */ }
  }

  return results.sort((a, b) => b.lastModified.getTime() - a.lastModified.getTime());
}
