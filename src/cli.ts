import { Command } from "commander";
import chalk from "chalk";
import { parseTimeRange, getFilterLabel, filterByHere, filterByScope } from "./data/filter.js";
import { scanAllSessions, totalSessionCount, flattenSessions } from "./data/scanner.js";
import { renderDashboard } from "./ui/dashboard.js";
import { runPicker } from "./ui/picker.js";
import type { FilterOptions } from "./types.js";
import type { SortMode } from "./data/sort.js";
import { SORT_MODES } from "./data/sort.js";
import { summarizeBatch, getSummaryCachePath } from "./data/summaries.js";
import { getConfig, saveConfig, configPath, LAUNCHER_KINDS, LAUNCHER_DISPLAY, getPersonalPatterns } from "./config/config.js";
import type { LauncherKind, ScopeMode } from "./config/config.js";
import { computeOverview } from "./data/aggregation.js";
import { enrichSession, getSessionMetricsCache } from "./data/enricher.js";
import { formatCost } from "./ui/format.js";
import { exportCsv, exportJson, writeExport } from "./data/export.js";
import {
  detectCurrency,
  loadCurrencySnapshot,
  getRate,
} from "./config/currency.js";
import {
  sandboxSetup,
  sandboxBuild,
  sandboxInit,
  sandboxDoctor,
  sandboxShell,
  sandboxDestroy,
} from "./launcher/sandbox.js";
import { setCurrencySnapshot, getCurrencyCode } from "./ui/format.js";
import { sanitizeProjects } from "./data/demo.js";
import { getLivePricing } from "./config/pricing.js";

// Initialise the currency snapshot before any command runs, allowing
// per-invocation override via --currency.
async function initCurrency(override?: string): Promise<void> {
  if (override) {
    const code = override.toUpperCase();
    const rate = (await getRate(code)) ?? 1;
    setCurrencySnapshot(code, rate);
    return;
  }
  const snap = await loadCurrencySnapshot();
  setCurrencySnapshot(snap.code, snap.rate);
}

function buildFilter(opts: {
  since?: string;
  branch?: string;
  project?: string;
}): { filter: FilterOptions; sinceLabel: string } {
  const sinceLabel = opts.since || "7 days";
  const range = parseTimeRange(sinceLabel);
  return {
    filter: {
      ...range,
      branch: opts.branch,
      project: opts.project,
    },
    sinceLabel,
  };
}

function parseSort(s: string | undefined): SortMode {
  if (!s) return "recent";
  if ((SORT_MODES as readonly string[]).includes(s)) return s as SortMode;
  return "recent";
}

// Per-invocation launcher override (not persisted).
let launcherOverride: LauncherKind | null = null;
// Global --here flag (set in preAction from global opts or subcommand opts).
let globalHere = false;
// Global --demo flag.
let globalDemo = false;
// Global scope mode (work by default, --all or --personal overrides).
let globalScope: ScopeMode = "work";
// Personal patterns from config (loaded in preAction).
let personalPatterns: string[] = ["personal"];

export function getLauncherOverride(): LauncherKind | null {
  return launcherOverride;
}

const program = new Command()
  .name("rvu")
  .description("rvu — global TUI session browser for Claude Code")
  .version("0.1.0")
  .option("--currency <code>", "Override active currency (ISO 4217, e.g. GBP)")
  .option(
    "--launcher <kind>",
    `Override launcher for this run: ${LAUNCHER_DISPLAY.map((d) => d.label).join(" | ")}`,
  )
  .option("--here", "Scope to sessions from current directory")
  .option("--all", "Show all sessions (work + personal)")
  .option("--personal", "Show only personal sessions")
  .option("--demo", "Sanitize all names/paths for screenshots");

// Load currency + live pricing exactly once, before any command runs.
// Pricing fetch is fire-and-forget-safe (fallback table handles failure).
program.hook("preAction", async (thisCommand) => {
  const opts = thisCommand.opts() as {
    currency?: string;
    launcher?: string;
    here?: boolean;
    all?: boolean;
    personal?: boolean;
    demo?: boolean;
  };
  await Promise.all([initCurrency(opts.currency), getLivePricing()]);
  if (opts.here) globalHere = true;
  if (opts.all) globalScope = "all";
  else if (opts.personal) globalScope = "personal";
  if (opts.demo) globalDemo = true;
  const cfg = await getConfig();
  personalPatterns = getPersonalPatterns(cfg);
  if (opts.launcher) {
    const raw = opts.launcher.toLowerCase().replace("-", " ");
    const match = LAUNCHER_DISPLAY.find((d) => d.label === raw);
    if (match) {
      launcherOverride = match.launcher;
      // sandbox override will be picked up from config if set via `rvu launcher`
    } else if ((LAUNCHER_KINDS as string[]).includes(raw)) {
      launcherOverride = raw as LauncherKind;
    } else {
      console.error(
        chalk.red(
          `Unknown launcher: ${opts.launcher}. Valid: ${LAUNCHER_DISPLAY.map((d) => d.label).join(", ")}`,
        ),
      );
      process.exit(1);
    }
  }
});

// Default: TUI
program
  .command("browse", { isDefault: true })
  .description("Interactive session browser")
  .option("--since <duration>", "Time filter: today, week, month, '3 days'", "7 days")
  .option("--branch <branch>", "Filter by git branch")
  .option("--project <name>", "Filter by project name")
  .option("--here", "Scope to sessions from current directory")
  .option("--sort <mode>", `Sort: ${SORT_MODES.join("|")}`, "recent")
  .action(async (opts) => {
    const { filter, sinceLabel } = buildFilter(opts);
    const sort = parseSort(opts.sort);
    const herePath = (opts.here || globalHere) ? process.cwd() : undefined;
    if (process.stdout.isTTY) {
      renderDashboard(filter, sinceLabel, sort, getLauncherOverride(), herePath, globalDemo, globalScope, personalPatterns);
    } else {
      let projects = await scanAllSessions(filter);
      if (herePath) projects = filterByHere(projects, herePath);
      projects = filterByScope(projects, globalScope, personalPatterns);
      if (globalDemo) projects = sanitizeProjects(projects);
      console.log(JSON.stringify(flattenSessions(projects), null, 2));
    }
  });

// Shortcut subcommands
for (const [name, since] of [
  ["today", "today"],
  ["week", "week"],
  ["month", "month"],
] as const) {
  program
    .command(name)
    .description(`Browse sessions from ${name}`)
    .option("--branch <branch>", "Filter by git branch")
    .option("--project <name>", "Filter by project name")
    .option("--here", "Scope to sessions from current directory")
    .option("--sort <mode>", `Sort: ${SORT_MODES.join("|")}`, "recent")
    .action(async (opts) => {
      const { filter, sinceLabel } = buildFilter({ ...opts, since });
      const sort = parseSort(opts.sort);
      const herePath = (opts.here || globalHere) ? process.cwd() : undefined;
      if (process.stdout.isTTY) {
        renderDashboard(filter, sinceLabel, sort, getLauncherOverride(), herePath, globalDemo, globalScope, personalPatterns);
      } else {
        let projects = await scanAllSessions(filter);
        if (herePath) projects = filterByHere(projects, herePath);
        projects = filterByScope(projects, globalScope, personalPatterns);
        console.log(JSON.stringify(flattenSessions(projects), null, 2));
      }
    });
}

// Plain/JSON list
program
  .command("list")
  .description("List sessions (non-interactive)")
  .option("--since <duration>", "Time filter", "7 days")
  .option("--branch <branch>", "Filter by git branch")
  .option("--project <name>", "Filter by project name")
  .option("--here", "Scope to sessions from current directory")
  .option("--json", "Output as JSON")
  .action(async (opts) => {
    const { filter } = buildFilter(opts);
    let projects = await scanAllSessions(filter);
    if (opts.here || globalHere) projects = filterByHere(projects, process.cwd());
    projects = filterByScope(projects, globalScope, personalPatterns);
    if (projects.length === 0) {
      console.log(chalk.dim(`No sessions found for ${process.cwd()}. Try without --here.`));
      return;
    }
    const sessions = flattenSessions(projects);

    if (opts.json) {
      console.log(JSON.stringify(sessions, null, 2));
      return;
    }

    for (const session of sessions) {
      const time = new Date(session.modified).toLocaleString();
      const name = session.title || session.sessionId.slice(0, 8);
      const branch = session.gitBranch ? ` [${session.gitBranch}]` : "";
      console.log(
        `${chalk.dim(time)}  ${chalk.bold(session.projectName)}  ${name}${chalk.green(branch)}  ${chalk.dim(session.messageCount + " msgs")}`,
      );
    }
    console.log(chalk.dim(`\n${sessions.length} sessions`));
  });

// Status one-liner — overview stats for the selected period.
// Matches the dashboard's Overview banner: cost, calls, sessions, cache hit.
program
  .command("status")
  .description("One-line session summary (cost, calls, sessions, cache hit)")
  .option("--since <duration>", "Time filter: today, week, month, '30 days'", "7 days")
  .option("--here", "Scope to sessions from current directory")
  .option("--format <fmt>", "Output format: text | json", "text")
  .action(async (opts: { since: string; format: string; here?: boolean }) => {
    const range = parseTimeRange(opts.since);
    let projects = await scanAllSessions(range);
    if (opts.here || globalHere) projects = filterByHere(projects, process.cwd());
    projects = filterByScope(projects, globalScope, personalPatterns);
    if (projects.length === 0) {
      console.log(chalk.dim(`No sessions found for ${process.cwd()}. Try without --here.`));
      return;
    }
    const sessions = flattenSessions(projects);

    // Warm metrics in parallel so the overview has data to report.
    const CONCURRENCY = 4;
    const queue = [...sessions];
    async function worker(): Promise<void> {
      while (queue.length > 0) {
        const s = queue.shift();
        if (!s) break;
        try {
          await enrichSession(s);
        } catch {
          // skip unreadable sessions
        }
      }
    }
    const workers = Array.from(
      { length: Math.min(CONCURRENCY, queue.length) },
      () => worker(),
    );
    await Promise.all(workers);

    const overview = computeOverview(projects, getSessionMetricsCache(), {
      from: range.since,
      to: range.until,
    });
    const periodLabel = getFilterLabel(opts.since);

    if (opts.format === "json") {
      const out = {
        cost: overview.totalCost,
        costUsd: overview.totalCost,
        currency: getCurrencyCode(),
        calls: overview.totalCalls,
        sessions: overview.totalSessions,
        cacheHitPct: overview.cacheHitPct,
        inputTokens: overview.totalInput,
        outputTokens: overview.totalOutput,
        cacheReadTokens: overview.totalCacheRead,
        cacheWriteTokens: overview.totalCacheWrite,
        period: opts.since,
        periodLabel,
      };
      console.log(JSON.stringify(out, null, 2));
      return;
    }

    // Text: `$54.32 NZD · 1,234 calls · 47 sessions · 87% cache hit · last 7 days`
    const sep = chalk.dim(" · ");
    const parts = [
      chalk.bold(formatCost(overview.totalCost)),
      `${chalk.bold(overview.totalCalls.toLocaleString())}${chalk.dim(" calls")}`,
      `${chalk.bold(overview.totalSessions.toLocaleString())}${chalk.dim(" sessions")}`,
      `${chalk.bold(`${overview.cacheHitPct.toFixed(0)}%`)}${chalk.dim(" cache hit")}`,
      chalk.dim(periodLabel.toLowerCase()),
    ];
    console.log(parts.join(sep));
  });

// Summarize subcommand — spawns `claude -p` to fill summaries for uncached sessions
program
  .command("summarize")
  .description("Generate LLM summaries for sessions (uses `claude -p` headless)")
  .option("--since <duration>", "Time filter", "30 days")
  .option("--branch <branch>", "Filter by git branch")
  .option("--project <name>", "Filter by project name")
  .option("--concurrency <n>", "Parallel claude processes", "4")
  .option("--force", "Regenerate summaries even if cached")
  .option("--limit <n>", "Cap how many sessions to summarise (most recent first)")
  .action(async (opts) => {
    const { filter } = buildFilter(opts);
    const projects = await scanAllSessions(filter);
    let sessions = flattenSessions(projects);
    if (opts.limit) sessions = sessions.slice(0, parseInt(opts.limit, 10));

    const concurrency = parseInt(opts.concurrency, 10) || 4;
    const cachePath = await getSummaryCachePath();

    console.log(
      chalk.dim(
        `Summarising up to ${sessions.length} sessions, concurrency=${concurrency}`,
      ),
    );
    console.log(chalk.dim(`Cache: ${cachePath}\n`));

    const startedAt = Date.now();
    let lastPrint = 0;

    await summarizeBatch(sessions, {
      concurrency,
      force: Boolean(opts.force),
      onProgress: (done, total, id, result) => {
        const now = Date.now();
        if (now - lastPrint < 200 && done !== total) return; // throttle
        lastPrint = now;
        const isErr = result instanceof Error;
        const text = isErr
          ? chalk.red(`error: ${result.message}`)
          : typeof result === "string" && result
            ? chalk.white(result)
            : chalk.dim("(skipped — empty transcript)");
        const pct = total > 0 ? Math.round((done / total) * 100) : 100;
        process.stdout.write(
          `\r${chalk.cyan(`[${done}/${total} ${pct}%]`)} ${id.slice(0, 8)} ${text}\n`,
        );
      },
    });

    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(chalk.dim(`\nDone in ${elapsed}s`));
  });

// Export: multi-section CSV (paste into a spreadsheet) or structured JSON
program
  .command("export")
  .description("Export usage data as CSV or JSON")
  .option("--since <duration>", "Time filter", "30 days")
  .option("--branch <branch>", "Filter by git branch")
  .option("--project <name>", "Filter by project name")
  .option("--here", "Scope to sessions from current directory")
  .option("--format <fmt>", "csv | json | sqlite", "csv")
  .option("--output <path>", "Write to file instead of stdout")
  .action(async (opts: {
    since: string;
    branch?: string;
    project?: string;
    here?: boolean;
    format: string;
    output?: string;
  }) => {
    const { filter } = buildFilter(opts);
    let projects = await scanAllSessions(filter);
    if (opts.here || globalHere) projects = filterByHere(projects, process.cwd());
    projects = filterByScope(projects, globalScope, personalPatterns);
    if (projects.length === 0) {
      console.log(chalk.dim(`No sessions found. Try --all or a different period.`));
      return;
    }
    const sessions = flattenSessions(projects);

    // Warm metrics (concurrency 4) — mirrors `status`
    const queue = [...sessions];
    async function worker(): Promise<void> {
      while (queue.length > 0) {
        const s = queue.shift();
        if (!s) break;
        try {
          await enrichSession(s);
        } catch {
          // skip
        }
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(4, queue.length) }, () => worker()),
    );

    const range = { from: filter.since, to: filter.until };
    const metrics = getSessionMetricsCache();

    const fmt = opts.format.toLowerCase();
    if (fmt === "sqlite") {
      const { exportSqlite } = await import("./data/sqlite-export.js");
      const outPath = opts.output || "rvu-export.db";
      exportSqlite(projects, metrics, outPath);
      if (opts.output) console.error(chalk.dim(`Wrote ${opts.output}`));
      return;
    }
    let content: string;
    if (fmt === "json") {
      content = exportJson(projects, metrics, range) + "\n";
    } else if (fmt === "csv") {
      content = exportCsv(projects, metrics, range);
    } else {
      console.error(chalk.red(`Unknown format: ${opts.format}. Use csv, json, or sqlite.`));
      process.exit(1);
    }

    await writeExport(content, opts.output);
    if (opts.output) {
      console.error(chalk.dim(`Wrote ${opts.output}`));
    }
  });

// Currency subcommand: get / set / reset persistent currency override
program
  .command("currency [code]")
  .description(
    "Show or set the display currency (ISO 4217). Auto-detects from $LANG / locale by default.",
  )
  .option("--reset", "Clear override and revert to auto-detection")
  .action(async (code: string | undefined, opts: { reset?: boolean }) => {
    const cfg = await getConfig();
    const detected = detectCurrency();

    if (opts.reset) {
      await saveConfig({ currency: null });
      console.log(
        chalk.dim(`Cleared override. Auto-detected: `) + chalk.bold(detected),
      );
      return;
    }

    if (code) {
      const upper = code.toUpperCase();
      const rate = await getRate(upper);
      if (rate === null) {
        console.error(
          chalk.red(`Unable to fetch rate for ${upper}. `) +
            chalk.dim(
              `Check it's a valid ISO 4217 code (https://en.wikipedia.org/wiki/ISO_4217).`,
            ),
        );
        process.exit(1);
      }
      await saveConfig({ currency: upper });
      console.log(
        chalk.dim(`Currency set to `) +
          chalk.bold(upper) +
          chalk.dim(` (1 USD = ${rate.toFixed(4)} ${upper})`),
      );
      console.log(chalk.dim(`Config: ${configPath()}`));
      return;
    }

    // Show current
    const active = cfg.currency || detected;
    const source = cfg.currency ? "override" : "auto-detected from locale";
    console.log(
      chalk.bold(active) +
        chalk.dim(` (${source})`),
    );
    if (active !== "USD") {
      const rate = await getRate(active);
      if (rate !== null) {
        console.log(chalk.dim(`1 USD = ${rate.toFixed(4)} ${active}`));
      }
    }
    console.log(chalk.dim(`Config: ${configPath()}`));
  });

// Launcher subcommand: show / set / reset persistent launcher preference
program
  .command("launcher [kind]")
  .description(
    `Show or set how Enter opens a session. Valid: ${LAUNCHER_DISPLAY.map((d) => d.label).join(", ")}`,
  )
  .option("--reset", "Clear override and revert to default (inline)")
  .action(async (kind: string | undefined, opts: { reset?: boolean }) => {
    const cfg = await getConfig();

    if (opts.reset) {
      await saveConfig({ launcher: null, sandbox: null });
      console.log(chalk.dim("Cleared launcher override. Default: ") + chalk.bold("inline"));
      return;
    }

    if (kind) {
      // Accept "workmux-sandbox" or "workmux sandbox" or plain launcher names
      const raw = kind.toLowerCase().replace("-", " ");
      const match = LAUNCHER_DISPLAY.find((d) => d.label === raw);
      if (match) {
        await saveConfig({ launcher: match.launcher, sandbox: match.sandbox });
        console.log(chalk.dim("Launcher set to ") + chalk.bold(match.label));
        if (match.sandbox) {
          console.log(chalk.dim("Sessions will resume in a sandboxed container via workmux."));
          console.log(chalk.dim("Run 'rvu sandbox doctor' to verify prerequisites."));
        }
      } else if ((LAUNCHER_KINDS as string[]).includes(raw)) {
        await saveConfig({ launcher: raw as LauncherKind });
        console.log(chalk.dim("Launcher set to ") + chalk.bold(raw));
      } else {
        console.error(
          chalk.red(`Unknown launcher: ${kind}. Valid: ${LAUNCHER_DISPLAY.map((d) => d.label).join(", ")}`),
        );
        process.exit(1);
      }
      console.log(chalk.dim(`Config: ${configPath()}`));
      return;
    }

    // Show current
    const launcher = cfg.launcher ?? "inline";
    const label = launcher === "workmux" && cfg.sandbox ? "workmux sandbox" : launcher;
    const source = cfg.launcher ? "override" : "default";
    console.log(chalk.bold(label) + chalk.dim(` (${source})`));
    console.log(chalk.dim(`Config: ${configPath()}`));
  });

// Budget subcommand: set / show / clear cost budget alerts
program
  .command("budget")
  .description("Set cost budget alerts (USD)")
  .option("--daily <amount>", "Daily budget in USD")
  .option("--weekly <amount>", "Weekly budget in USD")
  .option("--monthly <amount>", "Monthly budget in USD")
  .option("--clear", "Clear all budget settings")
  .action(async (opts) => {
    if (opts.clear) { await saveConfig({ budget: null }); console.log(chalk.dim("Budget cleared")); return; }
    const budget: Record<string, number> = {};
    if (opts.daily) budget.daily = parseFloat(opts.daily);
    if (opts.weekly) budget.weekly = parseFloat(opts.weekly);
    if (opts.monthly) budget.monthly = parseFloat(opts.monthly);
    if (Object.keys(budget).length === 0) {
      const cfg = await getConfig();
      if (!cfg.budget) { console.log(chalk.dim("No budget set. Use --daily, --weekly, or --monthly.")); return; }
      // Show current
      for (const [k, v] of Object.entries(cfg.budget)) console.log(`${k}: $${v}`);
      return;
    }
    await saveConfig({ budget });
    console.log(chalk.dim("Budget saved:"), budget);
  });

// Sandbox subcommand group
const sandbox = program
  .command("sandbox")
  .description("Container isolation for Claude Code sessions");

sandbox
  .command("setup")
  .description("Interactive first-time sandbox setup (build image, configure workmux)")
  .action(sandboxSetup);

sandbox
  .command("build")
  .description("Build the sandbox container image")
  .action(() => sandboxBuild());

sandbox
  .command("init")
  .description("Scaffold sandbox config in the current project")
  .action(sandboxInit);

sandbox
  .command("doctor")
  .description("Check sandbox prerequisites and configuration")
  .action(() => sandboxDoctor());

sandbox
  .command("shell")
  .description("One-off hardened shell in the current directory")
  .action(() => sandboxShell());

sandbox
  .command("destroy")
  .description("Remove sandbox image and back up config")
  .action(() => sandboxDestroy());

// Pick: interactive session picker, prints result to stdout for piping
program
  .command("pick")
  .description("Pick a session interactively (prints to stdout for piping)")
  .option("--since <duration>", "Time filter", "7 days")
  .option("--branch <branch>", "Filter by git branch")
  .option("--project <name>", "Filter by project name")
  .option("--here", "Scope to sessions from current directory")
  .option("--format <fmt>", "Output: id | json | resume-cmd", "id")
  .action(async (opts: {
    since: string;
    branch?: string;
    project?: string;
    here?: boolean;
    format: string;
  }) => {
    const { filter } = buildFilter(opts);
    let projects = await scanAllSessions(filter);
    if (opts.here || globalHere) projects = filterByHere(projects, process.cwd());
    projects = filterByScope(projects, globalScope, personalPatterns);
    const sessions = flattenSessions(projects);

    if (sessions.length === 0) {
      process.stderr.write(chalk.dim("No sessions found. Try a wider filter.\n"));
      process.exit(1);
    }

    const session = await runPicker(sessions);

    if (!session) {
      process.exit(1);
    }

    const fmt = opts.format.toLowerCase();
    if (fmt === "json") {
      process.stdout.write(JSON.stringify(session, null, 2) + "\n");
    } else if (fmt === "resume-cmd") {
      process.stdout.write(`claude --resume ${session.sessionId}\n`);
    } else {
      process.stdout.write(session.sessionId + "\n");
    }
  });

// Share: anonymised HTML export
program
  .command("share")
  .description("Generate anonymised HTML usage report")
  .option("--since <duration>", "Time filter", "30 days")
  .option("--output <path>", "Write to file instead of stdout")
  .action(async (opts: { since: string; output?: string }) => {
    const range = parseTimeRange(opts.since);
    let projects = await scanAllSessions(range);
    projects = filterByScope(projects, globalScope, personalPatterns);
    const sessions = flattenSessions(projects);
    const queue = [...sessions];
    async function worker(): Promise<void> {
      while (queue.length > 0) {
        const s = queue.shift();
        if (s) try { await enrichSession(s); } catch { /* skip */ }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, () => worker()));

    const { generateShareHtml } = await import("./data/share.js");
    const html = generateShareHtml(projects, getSessionMetricsCache(), range.since, range.until);

    if (opts.output) {
      const { writeFile } = await import("node:fs/promises");
      await writeFile(opts.output, html);
      console.error(chalk.dim(`Wrote ${opts.output}`));
    } else {
      process.stdout.write(html);
    }
  });

program.parse();
