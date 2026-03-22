<h1 align="center">rvu</h1>

<p align="center">Browse and resume every Claude Code session you've ever had.</p>

<p align="center">
  <a href="https://github.com/txmxthy/rvu"><img src="https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg" alt="node version" /></a>
  <a href="https://github.com/txmxthy/rvu/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache_2.0-blue.svg" alt="license" /></a>
</p>

`claude --resume` only shows sessions in the current directory. `rvu` is the missing home screen — every session, every project, in one TUI. Drill into any one, see what it cost, what activities it covered, what files it touched, what shell commands it ran. One keystroke to resume.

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

## Usage

```bash
rvu                        # interactive browser (default: 7 days)
rvu today                  # today's sessions
rvu week                   # last 7 days
rvu month                  # last 30 days
rvu --since "3 days"       # custom range
rvu --branch main          # only sessions on a branch
rvu --project myproject    # filter to a project name
rvu --sort cost            # sort by cost (recent | count | cost | alpha)

rvu status                 # one-line summary
rvu list --json            # JSON output for scripting
rvu list --since 30d       # plain text table

rvu summarize --since week                # generate LLM summaries (claude -p)
rvu summarize --limit 10 --concurrency 2  # caps for cost control

rvu currency               # show active currency
rvu currency GBP           # set persistent override
rvu currency --reset       # back to auto-detect
rvu --currency JPY today   # one-off override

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
| `M` | load metrics for visible sessions (warms cache) |
| `S` | generate LLM summaries for visible sessions |
| `c` | open the calendar heatmap |
| `T` | toggle showing empty / ghost sessions |
| `1` / `2` / `3` | today / week / month |
| `?` | help overlay (full keybinding + icon legend) |
| `q` / `Ctrl-C` | quit |

## What it shows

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

### Calendar heatmap (`c` key)

GitHub-style year grid coloured by metric. Press `m` / `M` to cycle:

- cost
- turns
- sessions
- input / output / cache-read / total tokens
- distinct projects touched
- cache-hit %
- primary activity per day (each day coloured by its dominant category)

`1` / `2` / `3` switches the window between 3 / 6 / 12 months.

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

Cost calculations use a hardcoded fallback pricing table for current Claude models (Opus / Sonnet / Haiku 4.5+, with cache write / read multipliers).

## Environment variables

| Variable | Description |
|----------|-------------|
| `CLAUDE_CONFIG_DIR` | Override Claude Code data directory (default: `~/.claude`) |
| `NO_COLOR` | Disable all colour output (honours [no-color.org](https://no-color.org)) |
| `LANG` / `LC_ALL` | Used to auto-detect display currency |

Local files written by `rvu`:

- `~/.rvu/config.json` — currency override
- `~/.rvu/summaries.json` — LLM-generated session summaries
- `~/.rvu/rates.json` — cached exchange rates (24h TTL)

## Project structure

```
src/
  cli.ts          Commander.js entry, currency hook
  dashboard.tsx   Ink TUI, tree view, search, sort, calendar host
  scanner.ts     ~/.claude/projects/ walker (index + JSONL fallback)
  metrics.ts     JSONL parser, turn grouping, per-session aggregator
  classifier.ts  13-category activity classifier (pattern + keyword)
  bash-utils.ts  Shell-command extraction from Bash tool inputs
  enricher.ts    Memoising wrapper around metrics
  title.ts       Title extraction (XML strip, kind detection)
  summaries.ts   claude -p headless integration + cache
  aggregation.ts Per-day rollups for the calendar heatmap
  calendar.tsx   GitHub-style heatmap with metric picker
  filter.ts      Time / branch / project / search filters
  sort.ts        Sort modes
  config.ts      ~/.rvu/config.json read/write
  currency.ts    Locale detection + Frankfurter exchange rates
  format.ts      Cost / token / time / size formatters
  models.ts     Claude pricing
  resume.ts      Spawn `claude --resume` in correct cwd
  theme.ts       Aurora palette + gradient
  types.ts       Type definitions
```

## Inspiration

[CodeBurn](https://github.com/AgentSeal/codeburn) — same source data, but aggregate-only. `rvu` is for navigating individual sessions and resuming them. The two complement each other.

## License

MIT
