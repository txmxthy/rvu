# Feature Requests

Prioritised feature ideas for rvu. Each includes a brief description and rough scope.

---

## Session Management

### Session tagging
Add custom tags to sessions (`t` key). Tags like "blocked", "WIP", "review", "shipped". Filter by tag in search. Store in `~/.rvu/tags.json` keyed by session ID. Show tags as coloured chips on the session row.

### Pin sessions
Star/pin important sessions to the top of their project group. `P` to toggle. Pinned sessions float above unpinned regardless of sort order. Persist in `~/.rvu/pins.json`.

### Session chains & fork visualisation
Visualise the fork tree: session A → forked to B → forked to C. Show as an indented tree or breadcrumb trail. Detect via Claude Code's fork metadata in the JSONL. Useful for understanding how a problem evolved across multiple attempts.

### Fork from preview
When viewing a session transcript (`v`), allow forking from any point — not just the latest state. `F` to fork, which runs `claude --resume <id> --fork-session` in the configured launcher. Eliminates the current workflow of running fork in a separate terminal and copy-pasting the new session ID.

### Multi-resume
Select multiple sessions (`m` to mark), then `Enter` to open all in separate tmux windows. Useful for Monday morning context recovery — open all 5 sessions from Friday at once.

### Confirm before creating worktree
When launcher is workmux and no matching worktree exists, prompt: "No worktree found for `feature/foo`. Create new worktree? [Y/n/one-off]". Options: create worktree, run as one-off tmux window (no worktree), or cancel. Prevents accidental worktree creation for quick one-off resumes.

---

## Navigation & UX

### Fuzzy finder
`Ctrl-P` style fuzzy search across all sessions (similar to [claude-history](https://github.com/raine/claude-history) by the workmux author). Rank by recency + match quality. Show inline preview. Could integrate with or complement the existing `/` search.

### Mouse support
Click to select rows, scroll wheel to navigate, double-click to expand/resume. Ink supports mouse events via `useInput` with mouse option. Low-hanging fruit for accessibility.

### Theme picker & extensible theming
`rvu theme` to switch between built-in themes (aurora, catppuccin, dracula, solarized, nord). Themes defined as JSON colour maps in `~/.rvu/themes/`. The current `theme.ts` aurora palette becomes one preset. `T` key (or config) to cycle.

### Multiple grouping modes
Beyond the current project grouping, support: group by branch, by date (today/yesterday/this week), by activity type (Code/Debug/Explore), by model. Subgrouping within: e.g. project → branch → sessions. `g` key to cycle grouping mode.

### Breadcrumb trail
Show navigation context at the top: `Acme > myproject > feature/auth-v2 > session 3a8f…`. Updates as you navigate. Helps orientation in deeply nested views.

### Pipe integration (`rvu pick`)
`rvu pick` opens the TUI, user selects a session, and it prints the session ID to stdout then exits. For scripting: `claude --resume $(rvu pick)`. Also `rvu pick --format json` for full session metadata.

---

## Integration

### PR association
Detect GitHub PRs from branch names. Use `gh pr list --head <branch>` or the GitHub API to find associated PRs. Show PR number and status (open/merged/closed) on the session row. Click/Enter to open PR in browser.

### Linear ticket inference
Infer Linear ticket IDs from branch names (e.g. `feature/DAT-472-...` → DAT-472). Show ticket title and status via Linear MCP or API. Link to Linear in the preview pane.

### Raycast plugin
Raycast extension that lists recent sessions with fuzzy search. Select to resume in terminal (via `claude --resume <id>`). Show cost, project, branch in the list. Could use `rvu list --json` as the data source, or read `~/.claude/projects/` directly.

### VS Code extension
Sidebar panel showing sessions for the current workspace. Click to resume in the integrated terminal. Show session metrics inline. Could reuse rvu's data layer as a library.

### JetBrains plugin
Same concept as VS Code — sidebar panel with session browser. Resume in the built-in terminal. IntelliJ/WebStorm/PyCharm compatible.

---

## Workmux & Launcher

### Worktree health dashboard
New view (`w` key or `rvu worktrees`) showing all git worktrees across all projects. For each: branch name, last modified, disk usage, whether the branch is merged, whether it has a matching rvu session. Offer cleanup of stale/merged worktrees.

---

## Analytics & Export

### Dashboard sharing (anonymised stats export)
`rvu export --format html --anon` generates a self-contained HTML page with charts showing usage patterns — activity mix, model breakdown, daily cost trend, tool usage, hour-of-day distribution. All content anonymised: no project names, paths, prompts, or PII. Safe to share publicly or with a team. Think "GitHub contribution graph but for Claude Code".

### Cost budget alerts
Set daily/weekly/monthly cost budgets in config. Show a progress bar in the overview banner. Flash warning when approaching limit. `rvu budget set --daily 50 --weekly 200`.

### Stats export & shareable image ("How I Use Claude")
`rvu stats` — generates a beautiful shareable image (PNG) showing your Claude Code usage patterns. Think GitHub Wrapped / Spotify Wrapped but for coding with AI. Completely anonymised — no project names, paths, prompts, or PII. Just patterns and numbers.

The image includes:
- Total cost, sessions, turns, cache hit %
- Activity breakdown donut chart (Code 45%, Debug 20%, Explore 15%...)
- Model split bar (Opus vs Sonnet vs Haiku)
- Peak hours heatmap (when you code)
- Day-of-week distribution
- Top tools bar chart (Bash, Edit, Read...)
- Streak / longest session / most productive day
- Daily cost sparkline over 30 days

Output formats: `--format png` (default, shareable), `--format json`, `--format md`.
Period: `rvu stats --since 30d`, `rvu stats --since year`, `rvu stats` (all time).

The PNG is generated server-side or via a self-contained HTML→canvas→PNG pipeline (puppeteer or satori+resvg for zero-dependency image generation). Designed to be tweeted/posted directly.

---

## Data Ideas (future)

### SQLite export
`rvu export --format sqlite` dumps all session metadata to a queryable SQLite database. Enables ad-hoc analysis with SQL. Include tables for sessions, turns, tools, costs.

### Weekly digest
Auto-generate a markdown summary of the week's work. Per-project summaries, total cost, key sessions, activity breakdown. Could email via sendgrid or just write to a file.

---

## Not planned (but interesting)

- **Obsidian/Notion sync** — push summaries as daily notes
- **Slack notifications** — notify on long-running session completion
- **API server mode** — `rvu serve` as a local REST API
- **Webhook triggers** — fire URLs on session events
