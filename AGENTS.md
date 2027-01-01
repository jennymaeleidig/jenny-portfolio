## Agent skills

### Issue tracker

Issues live in Linear workspace `jennymaeleidig` (team `JEN`, project `portfolio`), managed with the `linear_jennymaeleidig` MCP server. See `docs/agents/issue-tracker.md`.

### Triage labels

Maps skill triage roles to Linear statuses (`Backlog`, `Todo`, `Done`, `Canceled`, `Duplicate`) and labels (`Needs Triage`, `Needs Info`, `Agent Ready`, `Human Only`); native triage is off, so `needs-triage` is `Backlog` + `Needs Triage`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root plus `docs/adr/`. See `docs/agents/domain.md`.

## Local verification

Local checks mirror `.github/workflows/ci.yml` and `.github/workflows/deploy.yml`.

### Prerequisites

Install `cmark-gfm` and `shellcheck` so local lint, pre-commit hooks, and build checks match CI:

```sh
# macOS
brew install cmark-gfm shellcheck

# Debian or Ubuntu
sudo apt-get install cmark-gfm shellcheck
```

### Commands

```sh
npm run format:check  # Prettier formatting check
npm run lint          # ESLint + ShellCheck
npm run lint:shell    # ShellCheck only (strict mode on all repository .sh files)
make build            # Build static site into dist/
make test             # Run the Node test suite
```
