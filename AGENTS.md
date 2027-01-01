## Agent skills

### Issue tracker

Issues live in Linear workspace `jennymaeleidig` (team `JEN`, project `portfolio`), managed with the `linear_jennymaeleidig` MCP server. See `docs/agents/issue-tracker.md`.

### Triage labels

Maps skill triage roles to Linear statuses (`Backlog`, `Todo`, `Done`, `Canceled`, `Duplicate`) and labels (`Needs Triage`, `Needs Info`, `Agent Ready`, `Human Only`); native triage is off, so `needs-triage` is `Backlog` + `Needs Triage`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root plus `docs/adr/`. See `docs/agents/domain.md`.

## Local verification

Match CI checks before pushing:

```sh
npm run format:check
npm run lint
npm run build
npm test
```

### Bash 3.2 compatibility check (macOS)

All build and layout shell scripts target stock macOS Bash 3.2 (`docs/adr/0001-bash-3-2-compatibility-floor.md`), and CI runs a `macos-latest` verification job alongside Ubuntu. On macOS, install the build dependencies (`brew install cmark-gfm gawk gnu-sed grep coreutils`) and pin stock `/bin/bash` ahead of Homebrew on `PATH` before running the build and test suite:

```sh
shim_dir=$(mktemp -d)
ln -s /bin/bash "$shim_dir/bash"
PATH="$shim_dir:$PATH" bash --version
PATH="$shim_dir:$PATH" npm run build
PATH="$shim_dir:$PATH" npm test
rm -rf "$shim_dir"
```
