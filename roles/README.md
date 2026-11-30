# Role registry

`roles.json` is the one source for the team's standard roles. `roles.schema.json`
describes it; `scripts/devops-roles.mjs` checks it on load and falls back to the
built-in role list when the file is missing or invalid.

| Field | Meaning |
|-------|---------|
| `id` | Role id used by the board, permissions and jobs (`qa`, `ci`, ...). |
| `stem` | File name part: `agents/devops-<stem>.md`, `.codex/agents/devops-<stem>.toml`. |
| `title`, `description` | Display name; the description each host shows when choosing an agent. |
| `standard` | Always `true` here. Agent files outside the registry are non-standard and hold no authority. |
| `judging` | Reviews, QAs or security-checks other seats' work (the independence rules apply). |
| `flow` | Pipeline `stage` (research, implement, review, security, qa, docs, cleanup, merge) and its `order`. |
| `gate` | `blocking` when a gate holds the role's output, else `advisory`. |
| `feedbackTo`, `feedbackFrom` | Role ids it sends feedback to and receives it from; the two must agree. |
| `sprint` | `meetings` attended (planning, daily, refinement, review, retro) and the hand-off kinds it `sends` and `receives`. |
| `tools` | Claude Code tool list; omit to inherit every tool. |
| `model` | `inherit` (default) or a model name. |
| `background` | Written as `is_background`. |
| `body` | `roles/prompts/<id>.md`: the role's instructions. |

Edit `roles.json` or a prompt, then run `node scripts/sync-agents.mjs` to
regenerate `agents/` and the role table in `commands/create-subagent.md`.
`npm test` runs `sync-agents.mjs --check`. The autopilot and the board read the
registry at load time.

Setup renders the same entries per host: `.claude/agents/*.md`,
`.cursor/agents/*.md` and `.codex/agents/*.toml`.
