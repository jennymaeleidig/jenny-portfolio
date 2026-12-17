## Agent skills

### Issue tracker

Issues live in Linear workspace `jennymaeleidig` (team `JEN`, project `portfolio`), managed with the `linear_jennymaeleidig` MCP server. See `docs/agents/issue-tracker.md`.

### Triage labels

Five-role vocabulary mapped to Linear labels: `Needs Triage`, `Needs Info`, `Agent Ready`, `Human Only`, `Wont Fix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root plus `docs/adr/`. See `docs/agents/domain.md`.

### Stitch design system

`.stitch/DESIGN.md` is canonical and committed; the Stitch Canvas `DESIGN.md` is a published copy. Edit locally, push with `stitch save file DESIGN.md --file .stitch/DESIGN.md --etag <remote-etag>`, and after any Stitch agent turn re-fetch and reconcile remote `DESIGN.md` before overwriting either side. Canvas-only reference uploads under `reference/` are agent context, not repo sources.
