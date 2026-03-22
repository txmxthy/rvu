import { Command } from "commander";
import chalk from "chalk";
import { parseTimeRange, getFilterLabel } from "./filter.js";
import { scanAllSessions, totalSessionCount, flattenSessions } from "./scanner.js";
import { renderDashboard } from "./dashboard.js";
import type { FilterOptions } from "./types.js";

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

const program = new Command()
  .name("claude-sessions")
  .description("Browse and resume Claude Code sessions")
  .version("0.1.0");

// Default: TUI browser
program
  .command("browse", { isDefault: true })
  .description("Interactive session browser (default)")
  .option("--since <duration>", "Time filter: today, week, month, '3 days'", "7 days")
  .option("--branch <branch>", "Filter by git branch")
  .option("--project <name>", "Filter by project name")
  .action(async (opts) => {
    const { filter, sinceLabel } = buildFilter(opts);
    if (process.stdout.isTTY) {
      renderDashboard(filter, sinceLabel);
    } else {
      // Non-interactive: output as JSON
      const projects = await scanAllSessions(filter);
      const sessions = flattenSessions(projects);
      console.log(JSON.stringify(sessions, null, 2));
    }
  });

// Shortcut commands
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
    .action(async (opts) => {
      const { filter, sinceLabel } = buildFilter({ ...opts, since });
      if (process.stdout.isTTY) {
        renderDashboard(filter, sinceLabel);
      } else {
        const projects = await scanAllSessions(filter);
        console.log(JSON.stringify(flattenSessions(projects), null, 2));
      }
    });
}

// List command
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

    // Plain table
    for (const session of sessions) {
      const time = new Date(session.modified).toLocaleString();
      const name = session.summary || session.firstPrompt?.slice(0, 60) || session.sessionId.slice(0, 8);
      const branch = session.gitBranch ? ` [${session.gitBranch}]` : "";
      console.log(
        `${chalk.dim(time)}  ${chalk.bold(session.projectName)}  ${name}${chalk.green(branch)}  ${chalk.dim(session.messageCount + " msgs")}`,
      );
    }

    console.log(chalk.dim(`\n${sessions.length} sessions`));
  });

// Status command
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

program.parse();
