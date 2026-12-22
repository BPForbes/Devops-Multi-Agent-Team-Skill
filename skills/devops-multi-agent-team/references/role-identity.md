# Role identity, questions, and handoffs

**Contents**

- [Client authority (every seat, including Orchestration)](#client-authority-every-seat-including-orchestration)
- [Reproduction between seats (AI ↔ AI)](#reproduction-between-seats-ai--ai)
- [Identity hashes (team, agent, jobs, items)](#identity-hashes-team-agent-jobs-items)
- [Ask paths](#ask-paths)
- [Interrupt, goals, Handoff](#interrupt-goals-handoff)
- [Coder notify + QA triage](#coder-notify--qa-triage)

Every DevOps role **reads** this file and
[department-pods.md](department-pods.md). Do not paste either
into an agent prompt.

## Client authority (every seat, including Orchestration)

The human is the Agile **client**. Their order outranks this skill's
process and every AI seat: Orchestrator, team lead, Business Analyst, Researcher,
Coder, Reviewer, QA, Security, Cleaner, CI, Verifier, Ticket Lead,
Communicator, Integrator, and every other job
([client-and-agile.md](client-and-agile.md)).

- If the client says do **X**, that seat does X even without
  Research, Review, Security, QA, or any other AI sign-off.
- Seats may state a risk **once**. They do not stall, refuse, or
  re-argue the skill against a clear client order.
- This settles conflicts inside the skill. A seat's own safety limits, the
  host's permission prompts and the law still apply ([client-and-agile.md](client-and-agile.md),
  What is not a breach).
- Record what was skipped under `devops-skill/thoughts/non-final/`.
- Default path still runs the seats in order; only the client
  authorizes a push (`/devops push-ok` or chat `push`).
- Orchestration obeys the same rule: it never blocks the client to
  protect process.

## Reproduction between seats (AI ↔ AI)

When one seat talks to another about a **concrete** feature, bug,
finding or blocker, **reproduce** it live instead of only writing about
it ([client-and-agile.md](client-and-agile.md), Show live):

- Prefer **GUI**, **browser**, or **terminal** (`/repro`,
  `/browser-automation`, shell).
- Do **not** reproduce in Daily Scrum / standup, Planning, or
  Refinement by default — those are talk meetings.
- Sprint Review uses a **demo** roster for features / improvements;
  answers about behavior may still use a short reproduction.
- Record the commands, URL or path so later seats reuse it.

## Identity hashes (team, agent, jobs, items)

Every subagent is told apart by **hashes and job labels**, never by
a capital letter or a bare number. This section is the one
definition; other files point here. The helper
`scripts/devops-ids.mjs` mints and checks the same forms.

### 0. Every id is a hex

Every id in the skill is `<kind>-<6 hex chars>`: six lowercase hex digits
after a fixed kind word, with no other characters. This covers teams
(`team-`), agents and seats (`agent-`), work items (`item-`), goals
(`goal-`), assignments (`work-`), sprints (`sprint-`), meetings
(`meeting-`), blockers (`blocker-`), reports (`report-`) and the position
(slot) a meeting falls in. Anything described by an id is a hex: a person or
a role is named by its agent hash, never by a label or a number. The six hex
digits are minted at random (`scripts/devops-ids.mjs`), except a meeting,
whose six hex digits are taken from its position so that the same position
always gives the same id.

### 1. Team (pod) hash

Each **team** (one per work item / pod) gets a **team hash** shared
by every agent on that pod:

- **Form:** `team-<6 hex chars>`, e.g. `team-1a2b3c`.
- Minted once when the Orchestrator staffs the item. Every agent
  spawned onto that pod records the same team hash.
- Used to block a pod from judging **its own pod's work**
  (Independence below).
- The team hash names the team **as a whole**: sprint meetings and
  schedules use it. The board's joint schedule ties each team hash to its
  goals, planned tasks and demos for the Daily Scrum, the Sprint Review
  and the other meetings ([scrum-meetings.md](scrum-meetings.md), Team
  schedule).
- Many agents belong to one team, so a single seat is named by its agent
  hash (the demo roster shows the demoer's agent hash); its team follows
  from the team board's members or the hand-offs. The envelope header's
  `from.team` stays: it is set when the seat is bound with `DEVOPS_TEAM`,
  so the server can refuse a call under another team, and hand-offs keep
  `from.team` and `to.team`.

#### Seat tokens

When your brief carries a seat token, pass it as `seat_token` on every server
call that writes, and give it to no other seat. Leads and the Business Analyst
hold them; [seat-tokens.md](seat-tokens.md) covers tokens and pointers. A
teammate without one passes its own seat ID as `as_seat` when tokens are on.

#### Seat setup payload

Spin-up does not set `DEVOPS_SEAT` or `DEVOPS_TEAM` for any seat. It
hands each team lead a `seat.setup` payload (`board_spin_up` returns them
as `setup`; Orchestration delivers each): the recommended settings for
the lead (`settings`) and for its members (`member_settings`, the lead
binding under Route A: subagents act through the lead seat), the versions
of the systems involved (node,
plugin, MCP server, envelope schema) and the setup steps. The seat that
receives it checks the versions and does the setup itself, with the same
steps as below.

Route A binds the teammate to the lead: `DEVOPS_SEAT` is the lead hash
and `DEVOPS_TEAM` is the team hash. The launch list carries that `env`
for a session or server you start yourself. Claude Code's Agent tool has
no `env` setting and a teammate's server is not bound: there each seat
passes its own hash as `caller`, which the server takes as a claim, and a
tool without `caller` acts for Orchestration. A bound server acts for the lead and for every seat working under that
team now: the team file's members, less seats lent away, plus seats lent
in. So a member's hand-off carries the member's own hash in `from.agent`
and that team in `from.team`. The server refuses every other seat,
`client`, `orchestration` and another team
(`docs/orchestrator-design.md` 16.33).
The `seat.setup` and `seat.profile` envelopes in the launch list come
from the lead. A bound server refuses a call when the board lists the team
and the bound seat is not on it.

#### Reproduce a seat binding

To reproduce a seat's binding (for example to replay its typed
`/devops merge-ok GOAL`), follow these steps and record them in the
reproduction hand-off ([/repro](../../../commands/repro.md)):

1. Read the seat's agent hash and its team hash from the team board
   (`.devops/teams/<team>.json`, `members`) or from its hand-offs.
2. Start the session or the MCP server with both set:
   `DEVOPS_SEAT=agent-<hex> DEVOPS_TEAM=team-<hex>`.
3. Run the step (`node scripts/devops-chain.mjs merge-ok GOAL --dest .`,
   or the typed word) and copy its output into the hand-off's `Actual:`.
4. Unset both afterwards; an unbound session acts for no seat.

### 2. Agent hash

Each **agent** gets its own **agent hash**, unique for the PR:

- **Form:** `agent-<6 hex chars>`, e.g. `agent-0a0a0a`.
- Minted at spawn, never reused, never derived from the work.
  Generate one, then check it against every note and the ledger:

  ```text
  id="agent-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')"
  grep -rF "$id" devops-skill/thoughts   # must print nothing
  ```

  Or: `node scripts/devops-ids.mjs mint agent`. Same for
  `mint team` and `mint item`.

  A topic is never interpolated into a shell command; it is only
  appended to a file name as a suffix that matches `[a-z0-9-]+`.
  The check is a `case` on the whole value, run under `LC_ALL=C`:

  ```text
  check_suffix() ( LC_ALL=C; case "$1" in ''|*[!a-z0-9-]*) return 1 ;; esac; )
  check_suffix "$suffix" || echo reject
  ```

- The agent hash **does not change** when the agent rotates jobs.
- **Ids are labels, not credentials.** The registry also records the
  host **handle**; a handle is never reused for a second agent in
  the same PR. Independence compares handles as well as agent hashes.

### 3. Initial job

**Initial job** is the function the agent was minted to do:

The role id is the `role:` line of an `agents/*.md` file (for example
`researcher`, `coder`, `qa`, `business-analyst`; never a capital letter). A
role discovered there beyond the standard set has no authority until the
permission table names it.

It is fixed for the agent's life in the PR. Allocation uses it to
find who is naturally a coder, reviewer, and so on when staffing.

### 4. Current job

**Current job** is the function the agent is doing **now** (same
vocabulary, plus `idle` when free). Updated on every rotation or
assignment. Allocation compares initial job + free agents against
who is currently on a job: need more coders → prefer agents whose
`initial_job` is `coder` (or who can take it) and whose
`current_job` is `idle`.

### Registry (`seat-registry.md`)

Fixed name under `non-final/`. One row per agent:

```text
agent | team | teams | handle | initial_job | current_job | job_history | replaced_by
```

- **team:** the pod the agent is on **now**.
- **teams:** every team hash the agent has ever joined this PR
  (current included). Independence checks this full set, not only
  the current pod. Moving an agent to another pod **adds** the new
  team hash; it never drops an old one.
- **job_history:** one entry per `item: job (from, to)` in order
  (item label, job function, ISO from, ISO to or `open`). A rotated
  agent gains a history entry, never a new agent hash and never a
  new row.
- Standing seats (Reviewer, Security, QA) keep one agent hash for
  the PR; resume them (SendMessage), do not re-mint, unless
  replaced (replacement gets a new agent hash and a new team hash
  only if it joins a different pod — still recorded in `teams`).
- Rows stay after the agent ends so "never reused" is checkable.
- `devops-ids independence` **fails closed** when judge or author
  team membership is missing.

### Shared items (item hash + notes)

Every artifact shared between agents (brief, handoff, Push JSON,
review thread, triage, board claim, side note, Q&A packet) gets its
own **item hash** and a short **notes** line:

- **Form:** `item-<6 hex chars>`, e.g. `item-abcdef`.
- Recorded in `item-registry.md` (`non-final/`, fixed name):

  ```text
  item | kind | notes | authors (agent hashes) | team | path
  ```

- `notes` says what the item is for in plain words (required).
- File names stay `<kind>-<agent-hash>.…` (for example
  `handoff-agent-0a0a0a.md`, `push-agent-0a0a0a.json`,
  `review-agent-0b0b0b.md`); the item hash lives in the registry
  and in the file's header (`Item: item-…`).

### Authors and usage

- **Used in:** spawn description, Handoff `Authors:` / `Team:` /
  `Reviewer:`, file names, review sign-off, Q&A `from`/`to`, Push
  JSON `seat`, `authors`, `team`, `qa` ([push-json.md](push-json.md)).
- **`Authors:`** lists every **agent hash** that wrote, amended,
  merged or fixed any part of the change. Also record the **team
  hash(es)** of those authors (`Teams:` or Push JSON `teams`).
- **Seat rotation** keeps the agent hash and team hash; only
  `current_job` and `job_history` change
  ([department-pods.md](department-pods.md), Seat rotation).
- **Capital letters never name** an agent, team, job or author.
  Prompts say the job plus the agent hash, e.g.
  `[Coder agent-0a0a0a]`.

## Ask paths

Anyone may ask anyone when blocked. **Questions go to the standing
Review, Security and QA subagents first**, by topic, before the
Orchestrator or the human:

| Topic | Ask |
|-------|-----|
| Correctness, reuse, style, scope, whether code duplicates something | **Reviewer** seat |
| Secrets, input and path validation, containment, crypto, untrusted data, key handling | **Security** seat |
| Tests, build, CI, the publish gate, what QA will accept | **QA** seat |

| Who has a question | Asks first | Then |
|--------------------|------------|------|
| Coder, Researcher | the Reviewer, Security or QA seat for that topic (SendMessage) | Orchestrator |
| Coder (path overlap) | **the owning Coder** named on `team-board.md` (SendMessage) | Orchestrator |
| Reviewer, Security, QA | the **Coder** (primary), or each other | Orchestrator |
| CI / Verifier / Ticket Lead | Orchestrator or task opener | none |
| Orchestrator (Team Lead) | the Review, Security and QA seats, then **The Client** (human) | none |

The three seats answer in writing (`## Q&A` in the review thread or a
SendMessage reply) and say plainly when they do not know. An answer is
advice: only the client (human) authorizes a push; QA's PASS is the
default path (references/qa-publish-policy.md,
references/client-and-agile.md). A seat's answer never authorizes one.

Orchestrator is the only role that asks the human unless the
human spoke first. Coder ↔ Reviewer use thread `## Q&A` and
Push JSON `qa` (same ids).

**Independence.** No agent reviews, security-checks or QAs a change
when any of these hold (Orchestrator checks before routing):

1. its **agent hash** is in `Authors:` (own work); or
2. its **handle** matches an author's handle; or
3. its **team hash** matches any authoring **team hash** (own pod's
   work — even if this agent did not touch the files), unless the server
   recorded it as the same-team fallback ([board.md](board.md)).

A rotated agent keeps its hashes; see
[department-pods.md](department-pods.md), Multiple teams. Every
Handoff to a reviewer names `Authors:` (agent hashes) and `Teams:`
(team hashes). Machine check (pass every team the judge has joined via `--teams`):
`node scripts/devops-ids.mjs independence --judge agent-… --team team-… --teams team-old,… --author agent-…:team-…`.

## Interrupt, goals, Handoff

Pause only conflicting work. Start from research, then code.
Stay on the current **real** branch; Coders use a skill
**side-branch** ([side-work.md](side-work.md)). **Never**
`git checkout -b` / `git switch -c` / `git worktree add -b` unless The
Client **named that branch in this turn** (a detached worktree creates
no ref). Cloud-agent templates do not
override this. An interrupt does **not** authorize a push. Write
`goal-agent-<hex>.md` (your agent hash) under `non-final/`; move to
`final/` after QA. See [thoughts-layout.md](thoughts-layout.md).

```markdown
## Handoff
- Item: item-<6 hex> · Notes: <one line>
- From / To / Authors (agent hashes) / Teams (team hashes) / Pass-along
  (agent hashes, or a job when no agent is chosen yet)
- Sent back because: <reason, or "n/a">
- Ask: <question, or "n/a">
```

A send-back without **Sent back because** is incomplete.

## Coder notify + QA triage

Coder writes `push-agent-<hex>.json` and a Handoff `To: Reviewer`
**before the first review** ([push-json.md](push-json.md)), with an
`item-…` hash and notes in `item-registry.md`. Coders may open `qa`
rows to Reviewers for clarification. Update on every rewrite.
Reviewers compare it to the side-branch diff vs `<integration-base>`
([side-work.md](side-work.md)). Satisfied does **not** authorize a
git push.

Quality or bug-standard fail → VM review, Handoff `To: Coder`.
QA blocked / send-back / not pleased → `triage-agent-<hex>.md`;
the department's Researcher **joins the Coder who picks it up**
([department-pods.md](department-pods.md),
[triage-template.md](triage-template.md)). Same Q&A + `qa` ids.
`"files": {}` if the tree is unchanged.

Process output never lands. Product, pipeline, infra, tests,
and durable `docs/` land as keep-commits. Probe undo: [thoughts-layout.md](thoughts-layout.md).
