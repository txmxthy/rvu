<h1 align="center">rvu</h1>

<p align="center">Browse and resume every Claude Code session you've ever had.</p>

<p align="center">
  <a href="https://github.com/txmxthy/rvu"><img src="https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg" alt="node version" /></a>
  <a href="https://github.com/txmxthy/rvu/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache_2.0-blue.svg" alt="license" /></a>
</p>

`claude --resume` only shows sessions in the current directory. `rvu` is the missing home screen — every session, every project, in one TUI. Drill into any one, see what it cost, what activities it covered, what files it touched, what shell commands it ran. One keystroke to resume.

<p align="center">
  <img src="imgs/main_dashboard.png" alt="rvu dashboard" width="100%" />
</p>

Read-only. Never modifies `~/.claude/`. No network unless you explicitly ask for currency conversion or LLM summaries.

## Install

```bash
npm install -g rvu     # once published
npx rvu                # without installing
```

While the npm name dispute is open, install from source:

```bash
git clone https://github.com/txmxthy/rvu
cd rvu && npm install && npm run build && npm link
```

### Requirements

- Node.js 18+
- Claude Code installed (reads `~/.claude/projects/`)
- For LLM summaries (`rvu summarize`): the `claude` CLI on `$PATH`
- For sandbox mode: Docker + [workmux](https://github.com/raine/workmux)

## Usage

```bash
rvu                        # interactive browser (default: 7 days)
rvu today                  # today's sessions
rvu week                   # last 7 days
rvu month                  # last 30 days
rvu --since "3 days"       # custom range
rvu --branch main          # only sessions on a branch
rvu --project myproject    # filter to a project name
rvu --here                 # scope to current directory only
rvu --sort cost            # sort by cost (recent | count | cost | alpha)

rvu status                 # one-line summary: cost · calls · sessions · cache hit
rvu status --since 30d     # custom period
rvu status --format json   # JSON for scripting
rvu status --here          # scoped to current directory

rvu export --format csv    # multi-section CSV (paste into a spreadsheet)
rvu export --format json   # structured JSON
rvu export --since 30d --output usage.csv

rvu list --json            # JSON output for scripting
rvu list --since 30d       # plain text table

rvu summarize --since week                # generate LLM summaries (claude -p)
rvu summarize --limit 10 --concurrency 2  # caps for cost control

rvu currency               # show active currency
rvu currency GBP           # set persistent override
rvu currency --reset       # back to auto-detect
rvu --currency JPY today   # one-off override

rvu launcher               # show current launcher mode
rvu launcher tmux          # set to tmux (rvu stays alive)
rvu launcher sandbox       # set to sandboxed container

rvu sandbox setup          # interactive first-time sandbox setup
rvu sandbox doctor         # health check prerequisites
rvu sandbox init           # scaffold config in current project
rvu sandbox shell          # one-off hardened shell
rvu sandbox build          # rebuild container image
rvu sandbox destroy        # remove image and back up config

rvu --help
```

## Keys

| Key | Action |
|---|---|
| `j` / `↓` | move down |
| `k` / `↑` | move up |
| `g g` / `G` | jump to top / bottom |
| `Enter` | resume selected session (or toggle selected project) |
| `Space` / `h` / `l` | collapse / expand a project |
| `z c` / `z o` / `z a` | collapse all / expand all / toggle current |
| `/` | search (Esc to clear) |
| `s` | cycle sort: recent → count → cost → a–z |
| `t` | trends & calendar view |
| `v` | preview session transcript (Enter to resume, Esc to close) |
| `L` | cycle launcher mode: inline → tmux → sandbox |
| `M` | load metrics for visible sessions (warms cache) |
| `S` | generate LLM summaries for visible sessions |
| `T` | toggle showing empty / ghost sessions |
| `1` / `3` | step period shorter / longer (today → 7d → 30d → 3m → 6m → 1y → all) |
| `2` | reset period to 7 days |
| `?` | help overlay (full keybinding + icon legend) |
| `q` / `Ctrl-C` | quit |

## What it shows

### Overview banner

Top of the dashboard shows aggregate stats for the current period with a daily cost sparkline:

```
$54.32 NZD cost  1,234 calls  47 sessions  87% cache hit   ▁▂▁▃▆█▅▂▁▁
```

### Per-session preview pane

Select any session to see, computed live from its JSONL transcript:

- **Branch, dir, duration, modified time**
- **Turns, total cost, cache-hit %**
- **Tokens** — input / output / cached
- **By Activity** — categorised turns with cost, count, and 1-shot %
- **By Model** — Opus / Sonnet / Haiku breakdown
- **Core Tools** — Edit, Read, Bash, Grep, TodoWrite…
- **Shell Commands** — actual binaries you ran via `Bash` (git, ls, npm, kubectl…)
- **MCP Servers** — which MCP servers this session called

Select a project row instead and the preview aggregates the same metrics across every session in that project.

### Session preview (`v` key)

Full transcript pager — scroll through user/assistant turns to decide whether to resume without leaving rvu. `j/k` scrolls, `g/G` jumps top/bottom, `Enter` resumes the session, `Esc` goes back.

### Trends & calendar (`t` key)

<p align="center">
  <img src="imgs/trends.png" alt="rvu trends view" width="100%" />
</p>

Unified analysis view with bordered panes:

- **Calendar heatmap** — GitHub-style year grid, `M` to cycle metric (cost, turns, sessions, tokens, projects, cache-hit %, primary activity)
- **Daily sparklines** — primary metric + secondary series with totals
- **Hour of day** — horizontal bar chart showing when you code
- **Day of week** — which weekdays are heaviest
- **Activity mix** — stacked bars showing Code/Debug/Explore/etc breakdown per day
- **Model mix** — Opus vs Sonnet vs Haiku usage trend

`m` cycles the chart metric, `M` cycles the heatmap metric, `1/3` cycles the period.

### Activity classifier

Every turn is classified into one of 13 categories using tool-pattern + user-message keywords. No LLM calls.

| Category | Trigger |
|---|---|
| Code | Edit / Write tools |
| Debug | Code + "fix / bug / error / crash / failing" keywords |
| Feat | Code + "add / create / implement / new" |
| Refactor | Code + "refactor / rename / clean up / extract" |
| Test | Bash + `pytest` / `vitest` / `jest` / `npm test` |
| Explore | Read / Grep / Glob / WebSearch / MCP without edits |
| Plan | `EnterPlanMode`, TodoWrite-only |
| Agents | `Agent` tool spawned |
| Version Ctrl | Bash + `git push / commit / merge / rebase / …` |
| Build | `npm run build`, `cargo build`, `make`, `tsc`, `webpack`, `docker build`, `pip install`, `brew install`, … |
| Deploy | `kubectl`, `helm`, `terraform`, `pulumi`, `ansible`, `fly deploy`, `vercel`, `netlify`, `aws deploy`, `docker push`, `serverless deploy`, … |
| Chatting | No tools, free-form conversation |
| Misc | `Skill` tool only |

### 1-shot %

For categories that involve edits, the 1-shot column shows the percentage of edit turns that completed without an Edit → Bash → Edit retry cycle. **Code at 90%** means 9 / 10 edit attempts landed first try.

## Launcher modes

Press `L` in the TUI to cycle, or use `rvu launcher <mode>` to persist:

| Mode | What happens | Sandboxed? | rvu stays alive? |
|---|---|---|---|
| `inline` | `claude --resume` takes over the terminal | No | No |
| `tmux` | New tmux window with `claude --resume` | No | Yes |
| `sandbox` | Hardened container via `workmux sandbox run` | Yes | Yes (in tmux) |

## Sandbox

Resume sessions inside hardened Docker containers. Claude gets full coding tools but no access to your host filesystem (beyond the project directory), cloud credentials, SSH keys, or internal network.

### Quick start

```bash
rvu sandbox setup          # builds image, configures workmux
rvu sandbox doctor         # verify everything is ready
cd ~/my-project
rvu sandbox init           # scaffold .workmux.yaml + .claude/settings.json
rvu launcher sandbox       # set as default
rvu                        # browse sessions, Enter to resume in sandbox
```

### Security surface

| Vector | Status |
|---|---|
| Host filesystem | Project directory only (read-write). Dotfiles read-only if configured. |
| Git operations | Local only. Cannot push — no SSH keys or GitHub tokens. |
| Cloud (GCP, AWS, K8s) | Blocked. No credentials, no API domains, metadata endpoints blocked. |
| Docker socket | Not mounted. |
| SSH keys | Not mounted. |
| Internal network | Deny-by-default egress via iptables. |
| System packages | No sudo after startup. |
| User packages | Allowed (uv/npm install into /workspace). By design. |

### Subcommands

| Command | Purpose |
|---|---|
| `rvu sandbox setup` | Interactive first-time setup: check prereqs, detect dotfiles, build image, install config |
| `rvu sandbox build` | Build the `sandbox:latest` Docker image |
| `rvu sandbox init` | Scaffold `.workmux.yaml` + `.claude/settings.json` in current project |
| `rvu sandbox doctor` | Health check: binaries, image, config, auth |
| `rvu sandbox shell` | One-off hardened shell (Docker direct, `--cap-drop=ALL`, read-only rootfs) |
| `rvu sandbox destroy` | Remove sandbox image and back up config |

## CSV / JSON export

```bash
rvu export --format csv                     # multi-section CSV to stdout
rvu export --format csv --output usage.csv  # write to file
rvu export --format json                    # structured JSON
rvu export --since 30d --here               # scoped to current directory
```

CSV sections: Overview, Daily, Activity, Models, Tools, Shell Commands, MCP Servers, Projects. Designed to paste into a spreadsheet.

## Live pricing

Model costs are fetched from [LiteLLM's pricing database](https://github.com/BerriAI/litellm) and cached at `~/.rvu/pricing.json` for 24 hours. Falls back to a hardcoded table for current Claude models if the fetch fails or you're offline.

## LLM summaries

Press `S` in the TUI or run `rvu summarize`. We spawn `claude -p` headless against each session's transcript with a 6-10 word topic prompt and cache the result at `~/.rvu/summaries.json`. Subsequent runs skip cached sessions. Use `--force` to regenerate, `--limit N` to cap how many sessions to process, `--concurrency N` to throttle.

The summarizer's own sessions are auto-hidden from the list (they're tagged with a marker).

## Currency

Auto-detected from `$LANG` / `$LC_ALL` and the resolved Intl locale; defaults to USD if nothing matches.

```bash
rvu currency             # show active currency
rvu currency GBP         # set persistent override
rvu currency --reset     # back to auto-detection
rvu --currency JPY today # one-off override
```

Any [ISO 4217 code](https://en.wikipedia.org/wiki/ISO_4217) is supported. Exchange rates come from the [Frankfurter](https://www.frankfurter.app/) API (free, no key, ECB data) and cache for 24 hours at `~/.rvu/rates.json`. Override is stored at `~/.rvu/config.json`. Without network access we fall back to USD.

## How it works

`rvu` reads two things off disk:

1. **Project / session index** — `~/.claude/projects/<encoded-cwd>/sessions-index.json` for fast metadata (no parsing). Falls back to scanning JSONL files directly when the index is stale or missing (common on recent Claude Code versions for new projects).
2. **JSONL transcripts** — only when you select a session. Stream-parsed with bounded concurrency to keep memory under control even on 50MB+ files.

For each session it derives a display **title** from the first user message: strips `<command-message>` / `<local-command-caveat>` XML, detects slash commands (`<command-message>foo</command-message>` → `/foo`), commit-SHA pastes (`0c693250` → `commit 0c693250`), markdown doc pastes (`# Heading` → `doc: Heading`), and code blocks. Falls back to first sentence of prose.

Cost calculations use live LiteLLM pricing (24h cache) with a hardcoded fallback table for current Claude models.

## Environment variables

| Variable | Description |
|----------|-------------|
| `CLAUDE_CONFIG_DIR` | Override Claude Code data directory (default: `~/.claude`) |
| `NO_COLOR` | Disable all colour output (honours [no-color.org](https://no-color.org)) |
| `LANG` / `LC_ALL` | Used to auto-detect display currency |
| `CLAUDE_CODE_OAUTH_TOKEN` | Auth token for sandbox mode (passed into container) |
| `ANTHROPIC_API_KEY` | API key for sandbox mode (alternative to OAuth token) |

Local files written by `rvu`:

- `~/.rvu/config.json` — currency override, launcher preference
- `~/.rvu/summaries.json` — LLM-generated session summaries
- `~/.rvu/rates.json` — cached exchange rates (24h TTL)
- `~/.rvu/pricing.json` — cached LiteLLM model pricing (24h TTL)

## Project structure

```
src/
  cli.ts          Commander.js entry, currency + pricing hooks
  dashboard.tsx   Ink TUI, tree view, search, sort, launcher dispatch
  scanner.ts      ~/.claude/projects/ walker (index + JSONL fallback)
  metrics.ts      JSONL parser, turn grouping, per-session aggregator
  classifier.ts   13-category activity classifier (pattern + keyword)
  bash-utils.ts   Shell-command extraction from Bash tool inputs
  enricher.ts     Memoising wrapper around metrics
  title.ts        Title extraction (XML strip, kind detection)
  summaries.ts    claude -p headless integration + cache
  aggregation.ts  Per-day rollups, overview stats, hour/dow distributions, streaks
  calendar.tsx    GitHub-style heatmap with metric picker
  charts.tsx      Sparkline, HBarChart, StackedHBar reusable chart primitives
  trends.tsx      Unified trends & calendar analysis view
  preview.tsx     Full-screen transcript pager (v key)
  transcript.ts   JSONL turn walker for preview
  export.ts       Multi-section CSV + JSON export
  pricing.ts      Live LiteLLM pricing with 24h cache
  launcher.ts     Resume dispatcher (inline / tmux / sandbox)
  sandbox.ts      Sandbox subcommands (setup, build, init, doctor, shell, destroy)
  filter.ts       Time / branch / project / search / --here filters
  sort.ts         Sort modes
  config.ts       ~/.rvu/config.json read/write
  currency.ts     Locale detection + Frankfurter exchange rates
  format.ts       Cost / token / time / size formatters
  models.ts       Claude pricing (live + fallback)
  resume.ts       Back-compat shim around launcher
  theme.ts        Aurora palette + gradient
  types.ts        Type definitions

sandbox/
  image/
    Dockerfile        Python 3.12, Node 20, uv, Claude Code, ripgrep, fd, iptables
    network-init.sh   iptables deny-by-default + privilege drop
  config/
    workmux.config.yaml  Global workmux sandbox config template
  template/
    .workmux.yaml        Per-project pane layout template
    .claude-settings.json  Tool-level denylist for sandbox
```

## Inspiration

[CodeBurn](https://github.com/AgentSeal/codeburn) — same source data, but aggregate-only. `rvu` is for navigating individual sessions and resuming them. The two complement each other.

## License

Apache 2.0 — [txmxthy](https://github.com/txmxthy)
