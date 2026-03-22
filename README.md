# rvu

> Global TUI session browser for Claude Code — review and resume any past session, across every project.

`claude --resume` only shows sessions in the current directory. `rvu` shows every session you've ever had, groups them by project, and gives you one-keystroke access to resume any of them with full per-session metrics.

Fully offline. Never touches the network. Never modifies `~/.claude/` — read-only.

## Install

```bash
npm install -g rvu
```

Or run without installing:

```bash
npx rvu
```

## Usage

```bash
rvu                        # browse — last 7 days
rvu today                  # sessions from today
rvu week                   # last 7 days
rvu month                  # last 30 days

rvu --since "3 days"       # custom time range
rvu --branch main          # filter by git branch
rvu --project myproject    # filter by project name
rvu --sort cost            # sort by cost (recent | count | cost | alpha)

rvu status                 # one-line summary
rvu list --json            # JSON for scripting
```

## Keys

| Key | Action |
|---|---|
| `j` / `↓` | move down |
| `k` / `↑` | move up |
| `g g` / `G` | top / bottom |
| `Enter` | resume session (or toggle project) |
| `Space` / `h` / `l` | collapse / expand project |
| `z c` / `z o` | collapse all / expand all |
| `/` | search (esc to clear) |
| `s` | cycle sort: recent → count → cost → a–z |
| `1` / `2` / `3` | today / week / month |
| `?` | help overlay |
| `q` / `Ctrl-C` | quit |

## Per-session metrics

Select any session to see:

- **By Activity** — Coding / Debugging / Feature Dev / Refactoring / Testing / etc. with cost, turns, and 1-shot % (edit turns that finished without retries)
- **By Model** — Opus / Sonnet / Haiku breakdown with cost per model
- **Core Tools** — Edit, Read, Bash, Grep, TodoWrite, etc.
- **Shell Commands** — actual commands you ran through Bash (git, ls, python, etc.)
- **MCP Servers** — which MCP servers this session called

Select a project instead of a session and the preview aggregates across all sessions in that project.

## How it works

- Scans `~/.claude/projects/` for every session (both indexed and orphan JSONL files)
- Classifier derives activity categories from tool patterns + user-message keywords
- Cost calculated from token usage via a fallback pricing table
- `rvu` respects `$CLAUDE_CONFIG_DIR` if set
- Honors `$NO_COLOR` for colorless output

## Requirements

- Node 18+
- Claude Code installed (reads `~/.claude/`)

## License

MIT
