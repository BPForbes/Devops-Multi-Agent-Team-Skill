# Client (human) and Agile authority

**Contents**

- [The human is the client](#the-human-is-the-client)
- [Orders, firing and strictness](#orders-firing-and-strictness)
- [Team lead brief](#team-lead-brief)
- [Lifecycle (one table)](#lifecycle-one-table)
- [Roles (Agile mapping)](#roles-agile-mapping)
- [Stress and strain](#stress-and-strain)
- [Show live: demo vs reproduction](#show-live-demo-vs-reproduction)
- [Meetings (who must be there)](#meetings-who-must-be-there)

Read this file. Do not paste it into agent prompts.

## The human is the client

In this Agile system the **human is the client**: their order
outranks this skill's process and every AI seat (Orchestrator, team lead, Researcher, Coder,
Reviewer, QA, Security, Business Analyst, and every other role).

- If the client is not happy, the whole system does the work until they
  are. Seat process is a default, not a veto.
- When the client says to do **X**, every seat does X, including
  the **Orchestrator** and every team lead. Do not wait for Research
  brief, Review Satisfied, Security CLEAR, QA PASS, Business Analyst
  concurrence, or any other AI sign-off. Record what was skipped under
  `devops-skill/thoughts/non-final/` and keep going.
- The client's typed `/devops push-ok` (or chat `push`) authorizes one
  push and is final even without QA or Security
  ([qa-publish-policy.md](qa-publish-policy.md)). Agents never invent a
  push grant; only the client does.
- The default Done chain is peer → team lead (another member when the
  lead wrote the goal) → BA when the goal goes on the scheduled Sprint
  Review → BA again while Orchestration prepares the merge presentation →
  Orchestration's merge report → **the client's push-ok or merge-deny**
  ([scrum-meetings.md](scrum-meetings.md), Done). Each AI step is
  merge-ok, then done. The client's decision and the push are
  human-only; a denial goes back to the BA, who files the client's
  feedback as the new approach.
- The Business Analyst is a wrapper around Orchestration: Orchestration
  routes the work and the data, and the BA scans what the seats are doing
  against the client's intentions, as needed, holds or denies a step when
  it drifts, and carries the client's feedback back as goals.
- The client approves merge reports by name (`/devops push-ok REPORT...`).
  Each item stands on its own; only a declared dependency that is denied
  or not yet approved holds it back. A push-ok naming no report is refused
  while reports wait; with none waiting it still grants the push.
- The client's approval is what lets virtual history move into real
  history: the PR branch the client reviews has compressed history, and
  the temporary virtual-git branches are deleted once the client merges
  the real PR ([virtual-git.md](virtual-git.md)).
- Only reported bugs count as bugs: issues in the project's repo, or bugs
  found in discovery (QA triage, or a bug report you had fixed). The BA
  does not sign a goal with an unfixed reported bug: it is denied as
  needing a bug fix, goes back to the backlog, the coders are told, and
  the team lead may file a real issue. For a big matter the BA may sign
  over it with a recorded reason. A bug goal itself is signed against
  your objective, or after its team lead raised it to the BA.
- You decide on bugs the team raised at the Daily Scrum: the BA sends a
  bug report through Orchestration (issue, reason, proposed solutions,
  files, lines, snippets, an easy-to-read explanation, a plan of attack).
  Type `/devops bug REPORT fine`, `fix N` (proposal N) or `fix` with your
  own alternative. The team lead then puts the issue on the board, files
  it as `#<number> <description>`, and assigns it without overworking
  anyone; it may wait in the backlog. Work past a seat's limit of three
  goes to the BA, who asks you (`/devops load REPORT approve|decline`)
  when it cannot decide
  ([scrum-meetings.md](scrum-meetings.md), Bug flow).
- The client's step on the board comes after the BA's two signatures and
  never replaces them. A client order to ship sooner is still obeyed at
  once: the push gate lets push-ok override a missing QA PASS or Security
  CLEAR and records it, so nothing on the board blocks that order.
  On the board, only the person can waive a missing Review, QA or Security
  hand-off, or a merge report whose dependency is not yet approved, with
  `/devops push-ok ... --risk REASON`. The board records that skip as a
  risk (who, when, what was skipped, why), not as a passed check. A seat
  cannot record it.
- Any client feedback can reopen a goal, even a Done one. When AI
  recommendations conflict with the client's, the client's most recent
  feedback stands.
- Seats may state a risk **once** (for example Security notes what an
  override exposes). They do not argue again, stall, or reopen the point
  against a clear client order.

## Orders, firing and strictness

- **A seat that does not do what the client said is fired.** Ignoring an
  order, delaying it, doing part of it or arguing past it all count.
  Keeping the AI obedient to the client during sprints is the Business
  Analyst's primary reason to exist. The team's BA sends Orchestration a
  payload (`seat_fire`, or `/devops fire SEAT REASON --order TEXT [--kind
  K] [--policy TEXT]`): the seat, why, the client's own order, and the
  kind of breach (`ignored`, `delayed`, `partial` or `policy-over-order`).
  The client may fire any seat; a business-analyst seat is the client's
  alone, and a seat cannot fire itself. One board change mints a
  replacement seat under a new hash with the same role and team, hands it
  the fired seat's open and held work (accepted work waits to be accepted
  again), and records the firing on the board. Orchestration reads what
  is pending with `fire_pending` and stops and starts the sessions.
- **This skill's rules never outrank the client.** A seat that puts a rule,
  gate or policy of this skill or its team ahead of what the client said is
  fired as `policy-over-order`. The payload names the policy, the board
  records that the client's order outranks it, and the replacement's
  brief says so. The seat may state the risk once, then does the work.
- **What is not a breach.** The client outranks the skill, not the limits
  outside it. A seat's own safety limits, the host's permission prompts and
  sandbox, and the law still apply. A seat stopped by one of them says so
  once and plainly, does the rest of the order, and leaves that part to the
  client. It is not fired for it, and nobody hands that part to another
  seat to get around it.
- **A fired lead is succeeded by the most productive member.** Productive
  means how a seat used its budgets: over its done work rows, the mean of
  budgeted effort over logged effort (1 is on budget, above 1 is under
  it), excluding the BA. Members with no budgeted, logged, done row rank
  below those with one, then by lower seat id. That seat leads from then
  on; the replacement joins under the lead's working role. With no other
  member, the replacement leads.
- **A fired seat can do nothing.** Every call it makes is refused: the
  permission table refuses it every verb, reads included, and the hook
  refuses its Bash and file writes. The brief says how to end the fired seat's session (stop its task or
  teammate) and how to start the replacement. Every seat's prompt says so.
- **A request implies its prerequisites.** When the client asks for
  something, the seats run every step it needs first (a check, a
  hand-off, a branch) without stopping to ask. The steps only the client
  may take are implied by the client's chat `push` at the project's
  strictness: the merge reports waiting are approved, the branch the push
  needs may be created, and the push is granted. What was implied is shown
  once to the model and recorded like a typed word.
- **The client's decision overrides every seat's.** Coder, Reviewer, QA,
  Security, Verifier, Integrator and every other seat yield to it. A seat
  states a risk once (Security says what the override exposes); the
  client's call stands. The seat records the override with the client's
  reason in the feedback log (`memory_override_record`; the client's own
  typed `/devops override` is the attested form) and follows it, without
  arguing or reopening the point. A `/devops` command is never refused
  because of a seat's verdict. Details:
  [project-memory.md](project-memory.md).
- **Strictness** (`/devops strictness`, `strictness_show`) is a whole
  number from 1 (lenient) to 100 (strictest) per dimension, 50 when
  unset. Only the client sets it; `all` sets every dimension at once, and
  `--role ROLE` sets one role's own level (for example QA at 100 for
  security while the rest stays at 50). It is kept in git config
  (`devops.strictness.*`), which seats cannot write.

  | Dimension | What it sets | 1-33 | 34-66 | 67-99 | 100 |
  |---|---|---|---|---|---|
  | `security` | how far code is trusted | changed lines | lines and what they call | anything near input, auth, files, network, dependencies | trust nothing: every change could cause a breach |
  | `review` | how much is reviewed | changed lines | and the code they touch | every change, its callers, its tests | everything, cross-referenced with callers, tests and docs |
  | `qa` | how much is tested before PASS | the named checks | and the changed paths | every changed path, error paths too | every reachable path and edge case |
  | `prereqs` | what a chat `push` implies | approvals, branch, grant, and a risk override for a report that needs one | approvals, branch and grant | the grant only | nothing: type `/devops push-ok` and every step |
  | `sprints` | how far sprints run without the person | sprints follow one another until the requested work is done | the same (the default) | the loop pauses after every sprint until `/devops continue` | the same: nothing starts on its own |
  | `stories` | when a story made here needs a real issue as its counterpart | never | before review (the default) | before any work: the story is held until then | the same, and the team makes the real issue once the person approves |

  Above 50, `qa` and `security` also stop a chat `push` from passing over
  a missing QA PASS or Security CLEAR: the client types `/devops push-ok`
  to override it. A risk override is implied only when `prereqs` is 33 or
  below and `qa`, `security` and `review` are all 50 or below. The
  client's own typed words are never limited by strictness.

## Team lead brief

The team lead is the team's manager seat (`manager` on the board); the brief in
`agents/devops-team-lead.md` adds no permission. A seat reads it with
`devops_brief` role `team-lead`; the lead's spawn brief points there. It names
six core responsibilities: aligning the team's work to the goals; supporting
planning and execution (organizing work, surfacing dependencies); removing
impediments (the help ladder and `stalledGoals`); coaching; team health; and
keeping progress visible. The lead also tracks the budget so the team is not
overworked and not behind (`budgetOf`, `setBudget`, `reassign`,
`overrunCheckIn`; the budget rule is in `work-items.md`), approves the team's
reviews and routes the review request to other teams (the review handoff, then
the lead sign-off), and is held responsible for delivering the client's vision.
No seat can be assigned the `team-lead` job; it is a brief, not a role.

## Lifecycle (one table)

| Status | Stored state or derived | Meaning |
|--------|-------------------------|---------|
| `open` | `backlog`, `ready` | Waiting for a sprint or for work |
| `in-development` | `in_progress` | A coder is building it |
| `testing` | `review` | Under review, by another team when one is available |
| `in-development` | `qa`, `security` after a QA or Security send-back | The coder fixes it |
| `ready-to-test` | `qa`, QA not yet PASS, or back with QA after a send-back | QA has the goal and has not passed it |
| `qa` | `qa` after QA PASS, or `security`, until Security clears | QA passed; Security runs its review |
| `closed-pending-on-human-check` | Security clear after QA PASS, or `done` | Waiting for the client's sign-off |
| `closed` | client signature | Archived: hidden from the board views, still readable by id |

Statuses are derived from the stored state (`statusOf`); no stored state changes.

## Roles (Agile mapping)

| Role | Job | Serves the client by |
|------|-----|----------------------|
| **Client (human)** | — | Sets objectives in chat; final go on every push and every override |
| **Orchestrator** | manager of managers | Allocates teams; prepares the big-picture merge report (branch, design fit, implementation, risks) for the client; never codes; never blocks the client |
| **Team lead** | manager on a team | Runs that team's meetings; reallocates under stress/strain at Daily Scrum; signs team Done after a peer verified it |
| **Business Analyst** | `business-analyst` | Tracks client objectives vs delivery; cost; attendance and demo roster for Sprint Review; present at Planning, Daily Scrum, Refinement, Review; signs Done goals twice (when the goal goes on the scheduled Sprint Review's demo list, then while Orchestration prepares the merge presentation); files the new approach when the client denies a merge, and notes client feedback on the mind map |
| **CI Engineer** | `ci` | Advisory. Runs the checks on the change and reports failing checks to `coder`; QA's Publish gate decides |
| **Verifier** | `verifier` | Advisory. Checks the result against the acceptance criteria before QA; QA reads the result |
| **Integrator** | `integrator` | Blocking through the BA's merge-ok or merge-deny. Merges side branches onto the integration branch; reports conflicts to `coder` or `researcher` |
| **Cleaner** | `cleaner` | Blocking in timing. Behaviour-preserving cleanup, only after QA PASS and Security Clear |
| **Communicator** | `communicator` | Advisory. Client-facing summaries at Sprint Review and in the merge report; the client's push-ok decides |
| **Ticket Lead** | `ticket-lead` | Advisory. Triages the board and the bug flow; the BA reports bugs to the person |
| **Researcher / Coder / Reviewer / QA / Security / …** | `researcher`, `coder`, `reviewer`, `qa`, `security` | Deliver and judge work; yield immediately to client orders |

The role ids are the `role:` lines of `agents/`. A role discovered there beyond
the standard set has no authority until the permission table names it.

## Stress and strain

Work items carry a **priority** (1 is first). During the sprint the board
and Daily Scrums watch load against that order.

- **Stress** is load on high-priority work: how many seats and points are
  still open on priority-1 (and next) goals relative to capacity.
- **Strain** is delay: a higher-priority goal is blocked, stalled, or
  slipping while lower-priority work is still consuming seats.

When strain appears on a higher-priority item, the **team lead**
reallocates in the **Daily Scrum**: move idle or lower-priority seats
onto the strained item (or drop / defer lower work). Reallocations are
recorded on the meeting record (`reallocations`). Free-text
reallocations are record-only and do not move board work. Only a
reallocation that names both a goal and a job moves board work.
The Business Analyst checks that the move still serves the client's
stated objectives and notes cost impact (seat-time, deferred scope).

## Show live: demo vs reproduction

Prefer a short **live run** (GUI, browser, terminal) over a long written
summary when the other party needs to see the item. Two modes:

| Mode | Who | What |
|------|-----|------|
| **Demo** | Sprint Review (and the client) | Show a Done **feature** or **improvement** on the BA roster |
| **Reproduction** | AI talking to another AI about a concrete item | Re-run the **feature**, **bug**, failure, fix, or green path so the other seat sees it (`/repro` when it is a failure) |

Surfaces: **GUI / desktop**, **browser** (`/browser-automation` or the
profile's browser tools), **terminal** (CLI, tests, builds, logs), or
canvas / capture when those fit better.

### What needs a reproduction (AI ↔ AI)

Reproduce when seats discuss a **specific** feature, bug, finding, or
blocker and text alone would spawn more questions — for example help
between Coder / Reviewer / QA / Security, proving a Retro bottleneck,
or answering a Review Q&A by re-running a step.

### What does not need a reproduction

- **Daily Scrum / standup** — done / today / blockers, stress / strain,
  reallocations: talk only; no live repro by default.
- **Sprint Planning** and **Backlog Refinement** — sizing and order;
  no live repro unless a seat is stuck on a concrete failing item.
- Status, allocation, cost, or process talk with no specific
  feature/bug under discussion.
- A one-line answer that already settles the point.

### Logic

Ask: *Are we discussing a concrete feature, bug, or behavior the other
seat must see?* If yes → reproduce (or demo in Review). If no → text is
enough. When you did reproduce, hand it over with the **reproduction
hand-off** in [`/repro`](../../../commands/repro.md) (command or URL,
inputs, expected and actual, tree, async fallback), so later seats do
not re-ask.

See [scrum-meetings.md](scrum-meetings.md).

## Meetings (who must be there)

| Meeting | Client | Team lead | Business Analyst | Developers / judges |
|---------|--------|-----------|------------------|---------------------|
| Sprint Planning | optional | hosts | present, or asked on a thread | team seats (no repro by default) |
| Daily Scrum | optional | hosts; reallocates under strain | expected (not enforced) | developers on the team (no repro by default) |
| Backlog Refinement | optional | hosts | present, or asked on a thread; clarifies objectives and cost | sizing seats (no repro by default) |
| Sprint Review (joint) | invited | one host lead for the sprint | prepares attendance and demo roster ahead; present, or asked on a thread | every team **demos** features / improvements |
| Sprint Retrospective | optional | hosts (per team, after the joint review) | optional | that team's seats; **reproduce** a bottleneck only when proof is needed |

A lead may hold Sprint Planning, Backlog Refinement or the Sprint Review
without the BA: the board asks the BA on a thread with the meeting's open
questions, and the client too when the BA is busy (`askClient`). The board
refuses the Sprint Review until every goal of the sprint is done, and a
Sprint Review roster that leaves out any Done goal of the sprint, except a Done
goal whose merge report is with the person: that goal is a candidate the BA may
add, never a required entry (list a bug fix with kind `bug` to skip its demo).
See
[scrum-meetings.md](scrum-meetings.md) for timeboxes and records.
