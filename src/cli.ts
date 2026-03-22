import { Command } from "commander";
import chalk from "chalk";
import { parseTimeRange } from "./filter.js";
import { scanAllSessions, totalSessionCount, flattenSessions } from "./scanner.js";
import { renderDashboard } from "./dashboard.js";
import type { FilterOptions } from "./types.js";
import type { SortMode } from "./sort.js";
import { SORT_MODES } from "./sort.js";
import { summarizeBatch, getSummaryCachePath } from "./summaries.js";
import { getConfig, saveConfig, configPath } from "./config.js";
import {
  detectCurrency,
  loadCurrencySnapshot,
  getRate,
} from "./currency.js";
import { setCurrencySnapshot } from "./format.js";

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

const program = new Command()
  .name("rvu")
  .description("rvu — global TUI session browser for Claude Code")
  .version("0.1.0")
  .option("--currency <code>", "Override active currency (ISO 4217, e.g. GBP)");

// Load currency exactly once, before any command runs
program.hook("preAction", async (thisCommand) => {
  const opts = thisCommand.opts() as { currency?: string };
  await initCurrency(opts.currency);
});

// Default: TUI
program
  .command("browse", { isDefault: true })
  .description("Interactive session browser")
  .option("--since <duration>", "Time filter: today, week, month, '3 days'", "7 days")
  .option("--branch <branch>", "Filter by git branch")
  .option("--project <name>", "Filter by project name")
  .option("--sort <mode>", `Sort: ${SORT_MODES.join("|")}`, "recent")
  .action(async (opts) => {
    const { filter, sinceLabel } = buildFilter(opts);
    const sort = parseSort(opts.sort);
    if (process.stdout.isTTY) {
      renderDashboard(filter, sinceLabel, sort);
    } else {
      const projects = await scanAllSessions(filter);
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
    .option("--sort <mode>", `Sort: ${SORT_MODES.join("|")}`, "recent")
    .action(async (opts) => {
      const { filter, sinceLabel } = buildFilter({ ...opts, since });
      const sort = parseSort(opts.sort);
      if (process.stdout.isTTY) {
        renderDashboard(filter, sinceLabel, sort);
      } else {
        const projects = await scanAllSessions(filter);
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
  .option("--json", "Output as JSON")
  .action(async (opts) => {
    const { filter } = buildFilter(opts);
    const projects = await scanAllSessions(filter);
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

// Status one-liner
program
  .command("status")
  .description("One-line session summary")
  .action(async () => {
    const todayRange = parseTimeRange("today");
    const weekRange = parseTimeRange("week");
    const monthRange = parseTimeRange("month");

    const [todayProjects, weekProjects, monthProjects] = await Promise.all([
      scanAllSessions({ ...todayRange }),
      scanAllSessions({ ...weekRange }),
      scanAllSessions({ ...monthRange }),
    ]);

    const todayCount = totalSessionCount(todayProjects);
    const weekCount = totalSessionCount(weekProjects);
    const monthCount = totalSessionCount(monthProjects);
    const todayProjectCount = todayProjects.length;

    let msg = chalk.bold(`${todayCount} session${todayCount !== 1 ? "s" : ""} today`);
    if (todayProjectCount > 0) {
      msg += chalk.dim(` (${todayProjectCount} project${todayProjectCount !== 1 ? "s" : ""})`);
    }
    msg += chalk.dim(" | ");
    msg += `${weekCount} this week`;
    msg += chalk.dim(" | ");
    msg += `${monthCount} this month`;

    console.log(msg);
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

program.parse();
