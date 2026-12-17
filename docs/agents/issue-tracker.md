# Issue tracker: Linear

Issues and specs for this repo live in Linear, in the `jennymaeleidig` workspace, team `JEN` (`Jennymaeleidig`), project `portfolio`. Use the `linear_jennymaeleidig` MCP server for all operations. Through `codemode`, each operation is a tool call `tools.mcp__linear_jennymaeleidig__<tool>({...})`. The server is enabled in user-level `~/.pi/agent/mcp.json`; sign in with `pi mcp login linear_jennymaeleidig` if its connection needs authentication.

Issue identifiers look like `JEN-123`. Refer to issues by identifier, not by an internal UUID. Old closed GitHub issues from `jennymaeleidig/jenny-portfolio` remain as a historical archive and are not the tracker of record.

## Wayfinder labels

This Linear workspace already has the wayfinder labels. The wayfinder skill names them with a `wayfinder:` prefix; use the existing Linear label strings instead of creating prefixed duplicates:

| Skill label           | Label in Linear tracker |
| --------------------- | ----------------------- |
| `wayfinder:map`       | `Map`                   |
| `wayfinder:research`  | `Research`              |
| `wayfinder:prototype` | `Prototype`             |
| `wayfinder:grilling`  | `Grilling`              |
| `wayfinder:task`      | `Task`                  |

Maps and their tickets carry only these labels, never triage labels. If one is missing from the team, create it with the Linear label name in the table, not the `wayfinder:`-prefixed form.

## Conventions

- **Create an issue**: `save_issue` with title, description, team `JEN`, project `portfolio`, and the appropriate labels. Set the status as needed; new issues start in triage unless the spec says otherwise. Use markdown in the description.
- **Read an issue**: `get_issue` with the issue identifier (for example `JEN-123`). Include comments with `list_comments` when the conversation matters.
- **List issues**: `list_issues` filtered by team/project, status, and labels. Use `list_issue_statuses` to learn the workspace's real status IDs and names before filtering or setting status.
- **Make an issue a sub-issue of a parent**: set the child's parent to the parent issue through `save_issue` (or indent it as a child in Linear). If the client cannot set parentage, put `Part of JEN-<parent>` at the top of the child description.
- **Blocking**: use Linear's native issue relations, the canonical UI-visible representation. Create a "blocked by" relation from the child to the blocker via `save_issue` when supported. Where relations aren't available through the client, put a `Blocked by: JEN-<n>, JEN-<n>` line at the top of the child description. A ticket is unblocked when every blocker is completed or canceled.
- **Count open blockers**: inspect the issue's blocked-by relations and count blockers whose status is not a completed/canceled status from `list_issue_statuses` (0 means startable). Do not count completed or canceled blockers.
- **Comment on an issue**: `save_comment` with the issue identifier and the markdown body. Read existing comments with `list_comments`.
- **Apply / remove labels**: `save_issue` with the issue identifier and updated label names or IDs. Discover the workspace labels with `list_issue_labels`; create missing labels with `create_issue_label` rather than making near-duplicates.
- **Close**: post the explanation with `save_comment`, then move the issue to the workspace's completed or canceled status via `save_issue` (use `list_issue_statuses` for the exact status). Linear doesn't have GitHub's `gh issue close --comment` pitfall, but still verify the comment was posted.
- **Projects and teams**: the repo's issues belong to the `portfolio` project in team `JEN`. Do not file issues into unrelated projects such as `x86-soundscape` unless the user explicitly asks.

File issues only into the user's own Linear workspace. Never file them into an unrelated workspace or project.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, check Linear's GitHub integration or the repo's pull requests for external PRs, then mirror triage decisions onto the linked Linear issue (or create/label an issue when no link exists). Linear is the source of truth for labels and status.

## When a skill says "publish to the issue tracker"

Create a Linear issue in team `JEN`, project `portfolio`, using `save_issue`.

## When a skill says "fetch the relevant ticket"

Read the Linear issue by identifier using `get_issue` (and `list_comments` when comments matter), as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single Linear issue with **child** issues as tickets.

- **Map**: a single issue labelled `Map`, holding the Notes / Decisions-so-far / Fog description. Create it with `save_issue` and label `Map`.
- **Child ticket**: an issue linked to the map as a Linear sub-issue (parent = the map). Where sub-issues aren't available, add the child to a task list in the map description and put `Part of JEN-<map>` at the top of the child description. Labels: the existing wayfinder type labels `Research` / `Prototype` / `Grilling` / `Task`. Once claimed, assign the ticket to the driving dev (use `list_users`/`get_user` if you need a user ID).
- **Blocking**: see **Blocking** under Conventions, using Linear's native issue relations.
- **Frontier query**: list the map's open sub-issues, drop any with an open blocker (see **Count open blockers**) or an assignee; first in map order wins.
- **Claim**: assign the issue to the current user (`whoami` then `save_issue`), the session's first write.
- **Resolve**: post the answer with `save_comment`, move the issue to the completed status via `save_issue`, then append a context pointer (gist + link to the issue) to the map's Decisions-so-far section in the map description.
