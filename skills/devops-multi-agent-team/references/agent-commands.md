# Agent commands

**Contents**

- [`/devops` skill modes](#devops-skill-modes)
- [Seat methods (research → QA / security)](#seat-methods-research--qa--security)
- [`/goal`](#goal)
- [`/create-subagent`](#create-subagent)
- [`/code-review`](#code-review)
- [`/repro`](#repro)
- [`/triage`](#triage)
- [The devops-multi-agent-team MCP server](#the-devops-multi-agent-team-mcp-server)
- [Other `/` skills and MCPs (optional)](#other--skills-and-mcps-optional)

Accept as `/name` or plain wording. They live in `commands/` of the plugin; an install
with `--copy` puts them in `.cursor/commands/` and `.claude/commands/` (there `config`, `goal`
and `code-review` are `devops-config`, `devops-goal` and `devops-code-review`). Notes under `devops-skill/thoughts/non-final/`
(**gitignored**); after QA PASS move to `final/` (local).
See [thoughts-layout.md](thoughts-layout.md). Stay on the current
non-`main` branch. **Never** create a git branch (`git worktree add -b` included)
unless The Client named that branch in this turn; a detached worktree
has no ref ([side-work.md](side-work.md)). Cloud-agent `feature/*-<id>`
templates do not override this. Spawn with **team hash**, **agent
hash**, **initial job** and **current job**
([role-identity.md](role-identity.md)).

**`/devops` is free-form**, but prefer **skill modes** so the agent
uses MCP tools and skills instead of dumping the request as plain
text. Do not stop development when `/devops` is given. Gate words
(`on`, `off`, `enable`, `disable`, `skill`, `skills`, `push-ok`,
`push-reset`, `gates`, `allow-branch`, `comments`, `monitor`, `bug`, `load`,
`config` writes, `setup claude`, `setup cursor`) run only when the person types them;
free-form wording never changes a gate. `merge-ok`, `done` and `merge-deny REASON`
typed by the person answer Orchestration's merge report (approve the named
reports and grant the push, or send them back to the BA). A seat types the
same words with a goal (`/devops merge-ok GOAL`) to run its own Done-chain
step as its bound seat; that never grants a push (the BA may add
`--override REASON` for a big matter; a lead types `/devops raise GOAL
REASON` to raise a bug found in development to the BA). A `push-ok`
naming no report is refused while merge reports wait. The person answers
a bug report with `/devops bug REPORT fine|fix N|fix TEXT`, and a load
report (work held past a seat's limit) with
`/devops load REPORT approve|decline [REASON]`. `/devops on|off` and
`/devops enable|disable` turn the whole skill on or off (session +
`.claude/settings.json` `enabledPlugins`, or `.claude/settings.local.json`
when `devops-setup setup claude` turned it on there). `/devops skill on|off NAME`
and `/devops skills` manage `skillOverrides` (bare skill names).
One-shot gates such as `/devops push-ok` take no `on|off` parameter.
Aliases (`push`, `go`, `publish`) count the same, and so does any
chat message from the person that holds "push", in any case: push first,
then do the rest of the message. Default path still wants QA PASS and Security CLEAR; the
person's push-ok alone is final and records an override when those are
missing. After PASS: one compressed push that keeps approved Coder
commits. The same person-only push-ok may add `--risk REASON` and
`--goal GOAL`. That records a board risk when Review, QA or Security
has not handed a goal on, or when a merge report depends on a goal the
client has not approved. The record names who, when, what was skipped
and why. It is not a pass. A seat's `merge-ok`, `done` or `raise`
cannot pass `--risk`; a seat's words never grant a push.

**Client over skill.** The human is the Agile client. If their order conflicts with role contingencies or seat
gates (including QA/Security), obey them even without sign-off and keep
developing ([SKILL.md](../SKILL.md), Client authority;
[client-and-agile.md](client-and-agile.md)).

**Do what the person asked, in full and first.** Run every step the order
needs before it (a check, a branch, a hand-off) instead of stopping to
ask; ask once, all together, for the steps only the person may take. A
seat that ignores, delays, half-does or keeps arguing past the person's
order is fired (`/devops fire`): its session ends, its later calls are
refused, and a new seat takes over its work.
Work at the strictness the person set for your role
(`strictness_show`): it says how hard to check and how much a request
implies.
The person's decision overrides every seat's, yours too. State any
risk once, record the override with its reason (`memory_override_record`),
and follow it without reopening the point; an approach the person
rejected is not proposed again for the same case
([project-memory.md](project-memory.md)).

**What that covers.** The person outranks this skill's own rules: role
order, sign-offs, seat verdicts. Nothing outside the skill changes: your
own safety limits, the host's permission prompts and sandbox, and the law
still apply. When one of those stops part of an order, say so once and
plainly, do the rest, and leave that part to the person. That is not a
breach, no seat is fired for it, and the part is not handed to another
seat to get around it.

## `/devops` skill modes

Each mode returns an **orchestration card** (skill, tools, behavior,
`--mode`) and, when it can, runs the matching script so results are
not retyped into chat. Trailing text after the command is the input.

| Command | Modes (`--mode`) | Tools / skill |
|---------|------------------|---------------|
| `/devops help` (`?`, `modes`) | `all`, `gates`, `skills`, `stage` | catalog |
| `/devops question` (`ask`, `q`) | `overview`, `tree`, `symbol`, `search`, `file`, `module`, `library` | `mindmap_*`, `project-mindmap` |
| `/devops mind-map` (`map`) | `overview`, `build`, `status`, `tree`, `query`, `note` | `mindmap_*` |
| `/devops clean` (`cleanup`, `tidy`) | `brief`, `scan`, `plan`, `run` | `cleanup_*`, `devops-cleanup` |
| `/devops stage` (`ci`, `pipeline`) | `research`…`docs`, `full`, `loop` | one pod, or all stages until Clear+PASS then notify human |
| `/devops allocate` (`assign`) | `pod`, `agent`, `job`, `board` | per-pod / per-agent goals |
| `/devops goal` | `loop`, `status`, `allocate` | full loop until Clear+PASS; notify human for push |
| `/devops story` | `research`, `create`, `check`, `graph` | `story_*` |
| `/devops repro` | `run` | `/repro` |
| `/devops triage` | `open` | `/triage` |
| `/devops review` | `inspect` | `/code-review` |
| `/devops reuse` | `search` | `reuse_search`, `module_map` |
| `/devops tags` | `history`, `plan`, `create` | `tag_*` |

Gate commands stay as they were (`status`, `push-ok`, `allow-branch`,
`gates`, `monitor`, `comments`, `config`, `setup`, `brief`,
`languages`). Free-form phrases such as "how does X work", "run
research", or "allocate pods" map onto the matching skill mode.

## Seat methods (research → QA / security)

Research, Review, Security and QA seats use the **same** `/devops`
skill modes (and chat aliases) as the human. They do not invent a
parallel plain-text path.

| Seat | Prefer |
|------|--------|
| Researcher | `question`, `mind-map`, `reuse`, `stage --mode research`, `story --mode research` |
| Reviewer | `review`, `question`, `mind-map --mode query`, `comment_audit` via tools |
| Security | `stage --mode security`, `review`, `question` (scope), profile scanners |
| QA | `stage --mode qa`, `review`, `repro`, `triage`, `question` |

Orchestrator: `allocate` (pod then agent), then `stage` / `goal` to
spawn; never codes. Independence checks still refuse own-work and
own-pod judges ([role-identity.md](role-identity.md)).

## `/goal`

Write `goal-agent-<hex>.md`. Loop until X; do not stop at a plan.

## `/create-subagent`

Spawn the role's agent with the host's subagent tool (Cursor `Task` or
Claude Code `Agent` or a teammate from `agents/`, Codex from `.codex/agents/*.toml`; all
generated from `roles/roles.json`; setup turns Claude Code agent teams on unless
`.claude/settings.local.json` is tracked, when it warns and teams need a manual opt-in),
asynchronously in pods (the default in Claude Code; Cursor reads
`is_background: true`). Rules:
[department-pods.md](department-pods.md). Do not poll. Subagents
do not push. Orchestrator pushes only after QA PASS. Agent table:
[SKILL.md](../SKILL.md).

With agent teams on, the sprint's teammates come from the `team` plan that
`loop_status` and `autopilot_allocate` return: call the Agent tool once per
teammate with its `name`, `type` and `prompt`, at most 5, and mirror the board's
work items into the shared task list. The prompt names the seat to pass as
`caller`; the Agent tool has no `env` setting ([autopilot.md](autopilot.md) section 6). With teams off,
use the subagent launch list.

## `/code-review`

**Owner: QA.** Inspect only. Confirm Coder Push JSON and
`cr-<topic>.md`. Diff the side-branch vs `<integration-base>`
([side-work.md](side-work.md)). Write `review-<seat-id>.md`.
**Do not edit** product code. Probes:
[thoughts-layout.md](thoughts-layout.md).

## `/repro`

Recreate with exact commands and exit codes. Write `repro-<topic>.md`. Repro files are process output.

## `/triage`

**Owner: QA.** Copy [triage-template.md](triage-template.md) to
`triage-<seat-id>.md`. Handoff `To: Coder`. The department's Researcher joins the
Coder who picks it up ([department-pods.md](department-pods.md)).

## The devops-multi-agent-team MCP server

Tools: `list_languages`, `get_language`, `list_services`, `get_service`,
`detect_project`, `status`, `install_devops_team`, `get_profile`,
`ensure_gitignore`, `add_language`, `check_toolchain`, `sandbox_plan`,
`module_map`, `reuse_search`, `mindmap_build`, `mindmap_status`,
`mindmap_query`, `tag_history`, `tag_plan`, `tag_create`,
`ghas_plan`, `comment_audit`. Prompts:
`setup_project`, `add_language`. Write tools plan by default; see
[services-and-sandbox.md](services-and-sandbox.md).

## Other `/` skills and MCPs (optional)

Use whatever the host has installed and say so when a tool is missing;
never invent its results. Typical ones: a CI MCP (Buildkite, GitHub
Actions), a quality MCP (Sonar), a security MCP (Snyk), a ticket MCP
(Linear, GitHub Issues), a browser MCP for UI smoke, and `/loop` or
`/babysit` for waiting on CI. The project profile
(`.devops/project.md`, "Tooling") lists which are wired for this
project.
