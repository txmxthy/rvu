# Changelog

## 0.1.0 (2026-05-06)

Initial release.

### Features

- **Interactive TUI** — Browse every Claude Code session across all projects in one terminal UI
- **Session resume** — Press Enter to resume any session. Launcher modes: inline, tmux, workmux, workmux-sandbox
- **Metrics** — Per-session cost, tokens, cache-hit %, activity breakdown, model usage, tool counts
- **Transcript preview** — Full-screen scrollable transcript pager (v key)
- **Trends & calendar** — GitHub-style heatmap, daily sparklines, hour-of-day distribution, activity mix
- **Activity classifier** — 13 categories (Code, Debug, Feat, Refactor, Test, Explore, Plan, Agents, Git, Build, Deploy, Chat, Misc)
- **LLM summaries** — Generate session titles via `claude -p` headless
- **Search & filter** — `/` to search, `--since`, `--branch`, `--project`, `--here` flags
- **Export** — CSV, JSON, SQLite formats
- **Currency** — Auto-detected from locale, any ISO 4217 code, Frankfurter exchange rates
- **Demo mode** — `--demo` flag for sanitized screenshots
- **Container sandbox** — Resume sessions in hardened Docker containers via workmux
- **Worktree grouping** — Sessions from `__worktrees/` directories merge into parent project
- **Session management** — Pin (P), tag (t), rename (r), fuzzy find (f), mouse support
- **CLI subcommands** — browse, list, status, export, summarize, currency, launcher, sandbox, pick
