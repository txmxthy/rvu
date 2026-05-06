# Contributing to rvu

Thanks for your interest in contributing to rvu.

## Getting started

```bash
git clone https://github.com/txmxthy/rvu
cd rvu
npm install
npm run dev    # run from source
npm run build  # compile to dist/
```

## Development

rvu is built with TypeScript, React (Ink for terminal UI), and Commander.js for CLI. The codebase is organized into:

- `src/data/` — session scanning, metrics parsing, filtering, sorting
- `src/ui/` — TUI components (dashboard, preview, calendar, trends)
- `src/launcher/` — session resume modes (inline, tmux, workmux, sandbox)
- `src/config/` — settings, pricing, currency, model definitions

## Pull requests

1. Fork the repo and create a branch from `main`
2. Make your changes
3. Ensure `npm run build` passes
4. Open a PR with a clear description of what changed and why

## Reporting bugs

Open an issue with:
- What you expected to happen
- What actually happened
- Steps to reproduce
- Your Node.js version and OS

## Feature requests

Open an issue describing the feature and why it would be useful.
