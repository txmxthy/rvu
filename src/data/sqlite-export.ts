import Database from "better-sqlite3";
import type { Project, SessionMetrics } from "../types.js";

export function exportSqlite(
  projects: Project[],
  metricsMap: Map<string, SessionMetrics>,
  outputPath: string,
): void {
  const db = new Database(outputPath);

  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      session_id TEXT PRIMARY KEY,
      project_path TEXT,
      project_name TEXT,
      git_branch TEXT,
      title TEXT,
      title_kind TEXT,
      first_prompt TEXT,
      summary TEXT,
      message_count INTEGER,
      created TEXT,
      modified TEXT,
      file_size INTEGER,
      is_active INTEGER,
      is_worktree INTEGER,
      is_sidechain INTEGER
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS metrics (
      session_id TEXT PRIMARY KEY,
      turns INTEGER,
      total_cost REAL,
      cache_hit_pct REAL,
      total_input_tokens INTEGER,
      total_output_tokens INTEGER,
      total_cache_read_tokens INTEGER,
      total_cache_write_tokens INTEGER,
      FOREIGN KEY (session_id) REFERENCES sessions(session_id)
    )
  `);

  const insertSession = db.prepare(
    `INSERT OR REPLACE INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  const insertMetrics = db.prepare(
    `INSERT OR REPLACE INTO metrics VALUES (?,?,?,?,?,?,?,?)`,
  );

  const allSessions = projects.flatMap((p) => p.sessions);
  let done = 0;

  const insertAll = db.transaction(() => {
    for (const s of allSessions) {
      insertSession.run(
        s.sessionId, s.projectPath, s.projectName, s.gitBranch,
        s.title, s.titleKind, s.firstPrompt, s.summary,
        s.messageCount, s.created, s.modified, s.fileSize,
        s.isActive ? 1 : 0, s.isWorktree ? 1 : 0, s.isSidechain ? 1 : 0,
      );
      const m = metricsMap.get(s.sessionId);
      if (m) {
        insertMetrics.run(
          s.sessionId, m.turns, m.totalCost, m.cacheHitPct,
          m.totalInputTokens, m.totalOutputTokens,
          m.totalCacheReadTokens, m.totalCacheWriteTokens,
        );
      }
      done++;
      if (done % 10 === 0) {
        process.stderr.write(`\rExporting ${done}/${allSessions.length} sessions...`);
      }
    }
  });

  insertAll();
  process.stderr.write(`\rExported ${done}/${allSessions.length} sessions to ${outputPath}\n`);
  db.close();
}
