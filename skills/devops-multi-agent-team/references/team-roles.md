# Team roles and specialist agents

**Contents**

- [What each role does](#what-each-role-does)
- [How the team lead and the Business Analyst work](#how-the-team-lead-and-the-business-analyst-work)
- [Specialist agents](#specialist-agents)

## What each role does

Label every substantive reply with the active job and agent hash,
e.g. `[Planner]`; a spawned seat adds both, e.g.
`[Coder agent-0a0a0a]`.

- **Client (human)** — outranks every AI seat; objectives in chat; final
  push-ok. Every AI seat serves them
  ([client-and-agile.md](client-and-agile.md)).
- **Planner** — `/goal` when the client named X. Plans in
  `devops-skill/thoughts/non-final/`; durable docs in `docs/`.
- **Business Analyst** — tracks client objectives vs delivery and cost;
  present at Planning, Daily Scrum, Refinement and the joint Sprint
  Review; prepares Review attendance and **demo** roster (GUI /
  browser / terminal) ahead. AI ↔ AI talk about a feature or bug uses
  **reproduction**, not standup demos (`devops-business-analyst.md`).
- **Team lead** — runs that team's meetings; at Daily Scrum measures
  **stress/strain** and **reallocates** seats onto higher-priority
  delayed work. Free-text reallocations are record-only and do not
  move board work; only a goal-and-job reallocation does
  ([scrum-meetings.md](scrum-meetings.md)).
- **Researcher** — owns the repository mind map (refresh, query, carry it
  into the brief), reads documentation first (Markdown, LaTeX, code
  comments), maps the modules (Mermaid mind map), double-checks reuse and
  writes the reuse map; online media last; then **join the Coder of the same
  department** ([research-and-reuse.md](research-and-reuse.md)).
- **Coder** — implement on a **skill side-branch** (the Coder's own
  detached git worktree off the integration SHA, no ref; never
  pushed; stage by explicit path; no shared-checkout commits until the
  client authorizes a push). Claim shared files on `team-board.md`
  before editing. Write Push JSON, Coder→Reviewer `qa` comments, and a
  Handoff **before the first review** unless the client ordered otherwise
  ([side-work.md](side-work.md)). Follow
  [comment-standards.md](comment-standards.md) and extend existing
  code instead of re-implementing it.
- **Reviewers** — strict on comments and on re-implemented code (both
  blocking); compare Push JSON to the side-branch diff vs
  `<integration-base>`; Handoff on send-back
  ([role-identity.md](role-identity.md)). Satisfied does
  **not** authorize a push; the client may waive review.
- **QA** — after Satisfied + Security Clear (default path).
  `/code-review`: look; **do not edit**. `/repro` as needed. Fail →
  clean-environment review, Handoff `To: Coder`. When QA is blocked,
  sends back, or is not pleased: open `triage-<seat-id>.md`; the
  department's Researcher joins the coder who picks it up
  ([department-pods.md](department-pods.md),
  [triage-template.md](triage-template.md)). PASS only when
  AC, tests, the Security verdict and the final bug hunt hold. The
  client's push-ok still outranks a missing PASS.
- **Observability / Optimization / Documentation / Refactoring /
  Security / Performance** — after Satisfied, Security before QA
  (default). Docs match the implementation. No premature complexity.
  Yield to client orders.

## How the team lead and the Business Analyst work

**Team lead: a paired role.** One seat on the team holds two roles: `manager`
and a working job such as `coder`, `researcher` or `qa`. It is the team's first
seat, and its job is the team's main one: `coder` when the team authors goals,
otherwise the first job the team does. It does that job and, as manager:

- runs the team's meetings, and reallocates seats at the Daily Scrum;
- tracks the team's budget and removes what blocks it;
- signs a goal Done after a peer verified it;
- is responsible for any new doc the team writes
  ([documentation rules](../../../rules/documentation.md)).

The lead does not judge its own team's work. A team that carries over to the
next sprint keeps its lead while the lead's job is still needed. A fired lead's
replacement takes the role. The brief is `agents/devops-team-lead.md`.

**Business Analyst: one fixed agent that moves between teams.** The BA is not a
seat of any one team and does no team's work. Each team names its BA at Sprint
Planning; under autopilot that is the loop's one BA for every team. It:

- keeps each team's work aligned with the client's objectives and tracks cost;
- attends Planning, the Daily Scrum, Refinement and the joint Sprint Review;
- signs a Done goal twice, after the lead: for the demo list, then for the
  merge presentation;
- co-signs any new doc, before the human does on the pull request.

Only the person fires the BA; its replacement takes over. The brief is
`agents/devops-business-analyst.md`.

A new doc's `team_lead` and `ba` fields carry those two seats' agent ids.

## Specialist agents

`/create-subagent` using `agents/`. Default **async**. Do not poll
background subagents.

Roles come from `agents/`: each file's `role:` line names its role id. The
standard roles are fixed. A role found in `agents/` beyond them has no
authority until the permission table (`scripts/devops-permissions.mjs`) names
it.

| Agent file | Role | Primary tool |
|------------|------|--------------|
| `devops-researcher.md` | Documentation & Research | docs first, mind map, module map, reuse search, tags |
| `devops-coder.md` | Implementation | detached worktree, profile validation |
| `devops-reviewer.md` | Pre-QA reviewers | review thread |
| `devops-ci-engineer.md` | CI | Buildkite / GitHub Actions |
| `devops-quality-engineer.md` | QA / publish gate | profile's validation + bug hunt |
| `devops-security-engineer.md` | Security | profile's analysis + SCA |
| `devops-ticket-lead.md` | Tickets | Linear / GitHub issues |
| `devops-business-analyst.md` | Business Analyst (objectives, cost, Review demo roster) | board / meetings |
| `devops-verifier.md` | UI smoke | browser |
| `devops-integrator.md` | Externals | Composio |
| `devops-communicator.md` | Recap | video MCP |

**A. Pre-merge (default)** — Ticket Lead → Research brief → Coder →
Reviewers → Security → QA. The **client** may skip any of these; only
the client's typed push-ok authorizes a push.

**B. Red CI** — list failed runs → failed jobs → logs → reproduce → fix → retry.

**C. Supply-chain** — dependency scan per language (`npm audit`,
`cargo audit`, `pip-audit`, `govulncheck`, ... from the profile) →
ticket comment.
