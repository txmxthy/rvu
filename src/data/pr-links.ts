import { execFile } from "node:child_process";

interface PRInfo {
  number: number;
  title: string;
  state: string;
  url: string;
}

const cache = new Map<string, PRInfo | null>();

export async function findPRForBranchAsync(branch: string, projectPath: string): Promise<PRInfo | null> {
  if (!branch) return null;
  const key = `${projectPath}:${branch}`;
  if (cache.has(key)) return cache.get(key)!;

  return new Promise((resolve) => {
    try {
      execFile(
        "gh",
        ["pr", "list", "--head", branch, "--json", "number,title,state,url", "--limit", "1"],
        { cwd: projectPath, timeout: 5000 },
        (err: Error | null, stdout: string) => {
          if (err) { cache.set(key, null); resolve(null); return; }
          try {
            const prs = JSON.parse(stdout) as PRInfo[];
            const pr = prs[0] ?? null;
            cache.set(key, pr);
            resolve(pr);
          } catch { cache.set(key, null); resolve(null); }
        },
      );
    } catch { cache.set(key, null); resolve(null); }
  });
}

export type { PRInfo };
