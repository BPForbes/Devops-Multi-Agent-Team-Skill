<!-- docs-new: orchestrator (server, team lead, seat profile, envelopes; design, partly built) -->
# Orchestrator and management layer: design

Status: design, partly built. Built in this stack: the store (phase 2), work
items (phase 4, with the item's job from phase 5) and team boards (phase 12).
The other phases are design only; their first code was removed as unused and
is not planned yet.

Read the schemas in `docs/schemas/envelopes.schema.json`. The envelopes
below are the wire format; this document says what they mean.

The Done chain's signature items (merge-ok, merge-deny, done, the BA's
scan, the merge report and the client's decision) are `chain.signature`
envelopes (`Signature`), recorded on the board by
`scripts/devops-scrum.mjs`; see references/scrum-meetings.md, Done.

## Terms

- **Manager** means the team lead: the seat that plans sprints, sets
  commitments, runs meetings and escalates. It is a seat, not the human. It
  holds no approval authority and never pushes or changes a gate.
- **Human** is the person who approves pushes (`/devops push-ok`) and answers
  decisions only they can make.

## 0. Roles

Placement: the server runs outside any seat and counts ticks itself. There is
no clock seat. A seat may be one agent or several; a seat of one agent is still
a seat, and every rule that says "another seat" applies to it. The server
writes no code and reviews no work.

Two rules hold throughout: management plans, and serving routes. The
server never plans; the planners never touch the gates.

| Role | Owns | Does not |
|------|------|----------|
| **Server (orchestrator)** | routing envelopes, counting ticks, opening and closing sprints on schedule, enforcing gates and state transitions, the board, the append-only event log, overdue flags | plan, prioritise, judge work |
| **Manager seat (team lead)** | sprint planning, meetings, priorities, commitments, escalation to the human | push, approve, change any gate |
| **Work seats** | research, coding, review, QA, security | assign their own work, change others' state |

The manager is a seat like any other. Its identity comes
from the server (section 10), and their permissions are a role table, not
a trust in their messages.

The team lead delegates and also works. The lead hands items to pod seats
through Assignment, and takes items of its own. The lead's own items enter the
same queue, follow the same states, count against the same limits, and obey
the same independence rules as any seat's. Writing an item does not give the
lead authority over it: the lead's code is reviewed by another team, and by a
member of the lead's pod only under the fallback of 16.11.

Work seats keep primary and secondary jobs (the existing model in
`role-identity.md`). A seat has one **primary** job and may take
**secondary** jobs when it is idle. When capacity is short, primary jobs
are filled first. A researcher may code, a coder may review, but never
review its own item (independence, unchanged).

## 1. Time model

Time is agent time, measured in ticks and points. Nothing counts human hours.

- A **tick** is the unit of time. A tick advances when either
  `N` work items have completed or `M` minutes have elapsed since the
  last tick, whichever comes first. `N` and `M` are configuration on the
  server (defaults set in round 3, section 16).
- A **sprint** is `K` ticks. The server opens and closes sprints.
- Leases, deadlines, check-in intervals and question timeouts are all
  written in ticks. A deadline is a tick number, never a wall-clock time.
- Every human-facing report maps ticks to wall-clock time, using the
  server's recorded tick start times. A tick that has no start time (for
  example after a restart) is shown as "unknown", never guessed.

Only the server emits `Tick` events. Any seat that needs the time reads the
last tick from the board.

## 2. Work intake

A request becomes a **goal** (existing: goal memory, `goal-<hex>`). A goal
becomes **work items** (`WorkItem`), each with:

- `acceptance`: the acceptance criteria, as a list of checkable lines.
- `deps`: ids of items that must be done first.
- `priority`: integer, lower is sooner.
- `size`: an estimate in items (the unit the tick counts).
- `owner` is not set at intake. Ownership comes from assignment (section 3).

New goals and items land in the backlog. The manager pulls them into
sprints at planning. Nothing enters a sprint without the manager.

## 3. Assignment

The manager sets **commitments** for a sprint: which items, and how many
per seat. The server then matches items to seats:

1. Primary first. An item whose primary job is short is offered to an
   idle seat whose primary job matches.
2. Then secondary. An item with no primary taker goes to an idle seat
   with a secondary job that matches, by idle capacity.
3. Limits. A seat holds at most `max_concurrent` items (default 1 per
   job; configuration). No item has two owners at once.
4. Fairness. Among eligible seats, the seat that has been idle longest
   wins. Among eligible items, the lowest `priority` then oldest
   `created_tick` wins, so nothing starves.
5. Independence. Review, QA and security never go to a seat that was assigned
   the item. They go to another team; a member of the same team takes them only
   when no other team can (16.11).

An assignment is an `Assignment` envelope with a lease (section 4).
The lead may be an assignee. A lead's own item is an ordinary item: the
server matches it, leases it, and routes its handoffs. It is not exempt from
any rule because the lead wrote the assignment.

Reassignment happens when a lease expires, a seat reports failure, or a
primary job needs the seat. The reassignment is an event, never an
overwrite.

## 3b. Blocked agents: temporary research and help

An agent that cannot finish an acceptance criterion because it lacks
information is **blocked** in the sense of section 4.2. Before it asks anyone,
it takes a **temporary research job**.

### 3b.1 Temporary job

- The assignment keeps the agent's **initial job** (the job it was minted for),
  its **primary job** (its current primary work) and adds a **temp job**:
  `temp: { job: "researcher", for_item }`. It has no set length.
- While it holds a temp job it has the same read access as a research seat:
  the board, the codebase, project and external documentation, and online
  sources. It has no write access beyond its own notes, and no push or gate
  authority.
- The temp job ends when the question is closed (section 3b.3) or when the
  agent returns to its primary work. It has no time limit. It is an event, never
  an overwrite.
- A temp job does not change independence. An agent that researched an item
  for its temp job is an author-adjacent seat: it may not review that item
  (section 10).

### 3b.2 Help ladder

The agent works down the ladder and stops at the first answer it can verify.
Each step has an exit condition, and each request is a `HelpRequest` envelope.

1. **Project documentation.** The repo's docs, memory and existing decisions.
   Exit: the answer is in the project.
2. **Documentation of the tools the project uses.** Languages, frameworks,
   systems, software and hardware the project depends on. Anything that is not
   first principles. Exit: the vendor or project docs answer it.
3. **Online resources.** A precise query, written as one question with the
   names, versions and error text it needs. The query and the source are
   recorded. Exit: a source answers it.
4. **A teammate.** Another agent on the same team, chosen by job (for example
   a coder asks a coder). Any member of the team may be asked. Skipped when the
   team has no other agent.
5. **The team lead.** Skipped only if the lead is the agent asking.
6. **Another team.** Ask an agent on another team first, then that team's
   lead. Independence still applies: the helper may advise, but may not judge
   the item.

### 3b.3 Verification and closing

An answer is **closed** only the way a PR or QA item is closed: a verifier
other than the author records the verdict with evidence. Until then it is
open, and an open answer may inform a plan but may not appear as the basis for
a handoff or a commit.

- **Author.** The agent that received the answer (the requester) and the
  seat that wrote it are different seats where possible; the author of the
  answer may never be its verifier.
- **Verifier.** Another agent, chosen by the same help ladder rules, on any
  team. The verifier may not be the author of the item under question.
- **Verdict.** `PASS` or `BLOCKED`, in the form of the QA publish gate line.
  `BLOCKED` names what is missing, as a triage note does.
- **Evidence.** Exactly one of: a command and its exit code (test run), a
  source file and line, a reproduction note, or vendor documentation with the
  version. Evidence is always recorded, never just asserted.
- **Tree.** When the answer concerns code, the verifier records the tree hash
  it checked (`git rev-parse HEAD^{tree}`), as QA does. A new commit voids the
  verdict.
- **Structure.** Each closed answer records, in order: the question, the
  answer, the evidence, the verifier, and the tick it was closed. This is the
  triage structure (what was asked, what was found, what is left) applied to
  help.

### 3b.4 Limits

- Each step is bounded in ticks; a step that times out moves to the next step.
- Each agent may open at most 3 help requests per item; the fourth escalates
  to the manager (team lead) directly.
- Every request and answer is logged, so the same question is not asked twice.

## 4. Monitoring

### 4.1 Leases and heartbeats

- A seat renews its lease each tick by sending a `Heartbeat` (or a
  `CheckIn`, which also renews). The lease is `expires_tick` on the
  assignment.
- A lease that expires returns the item to the queue, emits an
  `assignment.expired` event, and triggers a one-on-one (section 5.3).
- A seat that holds the clock for 3 ticks past its lease (the clock lists it
  as `delayed`) is fired and replaced in the same `clock-advance`: the
  firing is on the loop's Business Analyst's payload, a replacement under a
  new hash takes its role, team and open work, and the lead place goes by the
  rule `fireSeat` uses. A stalled Business Analyst is raised to the person,
  not fired.
- The presence tick (`presenceTick`) runs on each advance and each clock
  advance that lists a delayed seat. It re-issues every planned seat that is
  missing: fired with no replacement, or absent from its team's file (the
  seats `seatsNow` uses). The team-file source judges only what it can see: a
  shared seat (QA, reviewer, security) and a seat of a team with no file always
  count as live, and the tick judges nothing while no team file lists a seat.
  A re-issued team seat is added to its team's file, so it is live on the
  next tick and is not re-issued again. The file is written inside the board change: when that write fails the
  board is left as it was, no seat is minted, the tick returns `failed` (and
  `clock-advance` returns `presence_error`) and the next tick tries again. The Business
  Analyst's log names both hashes, the old and the new, the team, and the ids
  of the work handed off (`[team T; handed off: w1, w2]`). A missing Business
  Analyst is never replaced by the loop: replacing it is the person's word.
  A vacancy that cannot be re-issued is listed in `skipped`; it does not stop
  the other vacancies or the idle ladder. A re-issue keeps an earlier firing
  record of the seat under `earlier`.
- A seat that is still working after its lease expired may not finish
  silently: its later completion is recorded against the old lease and
  refused if a new owner has taken the item.

### 4.1b The idle ladder and the end of the loop

One idle algorithm (`idleLadder`, `scripts/devops-idle.mjs`) serves the
presence tick, the loop advance's lending (`lendIdle`), `dutyPlan` and the
staffing report. `IDLE_ORDER` is the order an idle seat looks for work in; the
first rung that applies is taken, and one task never goes to two seats. A rung
only offers work the seat may take (`canTake`), and work goes to the team with
the most goals left per working seat.

A seat does its own team's work, and a team has its entire work done before a
seat of it helps another (the client, 2026-12-21). While the team has work left,
its seats take no task of another team on any rung, though nothing at home fits
them. Every seat is first offered its own team's work in its role; then the
seats of unfinished teams go before the helpers.

A team has its entire work done (`allWorkDone`, `devops-progress.mjs`) when it
has no open work row (assigned, accepted or held) and every goal it builds or
judges is `done`. A goal is done at the team lead's sign-off after Security, so
one at review, QA or Security still counts: it can be sent back. The client's
signature is not waited for, since it comes after the Sprint Review; $p_t$ alone
says when a team is finished and the loop may end. A loan's row does not count
for the team that lent the seat. A team with nothing allocated, or a seat on no
team, may help. Judging that no team is allocated to, or whose team has no live
seat for it, is the building team's work: 16.11 says which of its members may
judge.

1. `own-team`: an unowned task of its role on its own team.
2. `busiest-team`: the same, on the team with the most work per working seat,
   for a seat whose own team is done.
3. `side-work`: an open refinement or spike item (`openSideWork`): a backlog
   goal in no sprint, or an idea not yet decided, the widest sigma first
   (`itemEstimate`) and items with no estimate last. The board holds no
   documentation records, so documentation is not a source. The seat is
   recorded in `board.sideClaims` until the item is no longer open; the item
   is not given to a second seat, and a seat holds one claim at a time. A
   claim never keeps a seat from a task of rungs 1, 2 or 4. A claim is released when its seat is fired, re-issued
   or no longer on the board, and lapses after a day. `limit` counts task moves only.
4. `new-role`: an unowned task in another role, its own team's first; another
   team's only when its own team is done. It is a temporary loan: the seat keeps
   its role, and the log says so.

`loopDone` ends the loop only when the client is satisfied, every team is at
$p_t = 1$, main holds every pushed head and no unblocked work is open. Open work (`openUnblockedWork`) is
the board's `OPEN_WORK_STATES` rows (assigned, accepted) on goals not yet
done. Work held for a seat move, work on a done goal, and work or a goal with
an open blocker are parked, so a blocked task never holds the loop. A team's
progress is $p_t = \text{signed}_t / \text{allocated}_t$ (`progressOf`): a goal
counts only through the client's `chain.signature` for it. `/devops satisfied`
waives no goal's signature: while a team is below 1 the loop waits with
`team-open` and names the teams in `teamsOpen`. A team with nothing allocated
has no $p_t$ and holds nothing. The heads are read from the local
`origin/main` with read-only
git (`readGit`: a per-subcommand option allow-list, no `--output`, no
dash-leading ref) and no fetch is made, so the read may be stale. The wait
output carries `workOpen`, `teamsOpen`, `missingHeads` and `main` (`tip`, `at`, `stale`);
`stale` is true when the tip is over a day old or cannot be read. Fetch, then
advance again. A head merged together with other changes has a different tree
and reads as missing (the same limit as the chain's `onBase`).

Activity that renews a lease (S-23): the tools in `ACTIVITY_TOOLS` (work,
thread, hand-off, raise and bug tools) through the server, the typed words in
`ACTIVITY_WORDS` (`hours`, `comment`, `deadlock-raise`, `blocker-raise`,
`pass-send`), and a turn that only thinks, through the stop hook
(`markThinking`). A seat with no task of its role stays idle and is listed in
`idle`; the ladder never invents work for it.

**Lending between teams (S-69).** Each loan to another team is a `seat-lend`
hand-off on the shared board (`settleLends` in `devops-lend.mjs`), signed by
Orchestration, from the lending team to the receiving team's lead, who
acknowledges it with `handoff_ack`. It carries the seat, its own role, the job
and the work row, and is never read as a step of the item (`isLend`). The word
that lent the seat (`loop-advance`, `duty`, `clock-advance`) returns `moves`:
the subagent to end on one team and to start on the other; `loop-status` lists
the live ones. The code cannot start a subagent, so the teammate or
Orchestration carries the moves out. The rules:

- A seat whose own team has work left is never lent (`helpRefusal`). The loan
  itself (`temporaryWork`), the hand-off (`settleLends`) and Orchestration's
  `seat-move` all refuse it; the person may still move such a seat.
- A signer (`lendSigner`) is the exception: no seat of the building team may
  sign, so a seat of an unfinished team may, and one of a done team is
  picked first.
- A lead (of the team files, or of a team's newest allocation) is never lent.
- With a staffing plan, a loan to another team in a job that is not the seat's
  own is refused when its role would act with fewer seats than planned
  (`floorRefusal`). A loan in its own role leaves the count unchanged.
- A lent seat is recalled when its home team has work left again, such as a
  goal sent back; the same pass lends it to no other team. A signer is
  recalled only for a goal its team did not have open at the lend.
- The lent seat stays a seat of its own team. The receiving team's binding
  accepts it while the loan runs (`lentSeats`); it gains no vote there.

Deliberate deviations from the plan (S-23, S-59):

- The presence tick runs on each loop advance and on a clock advance that lists
  a delayed seat, not on every clock tick.
- The new-role rung is a temporary loan: the seat keeps its role and no team is
  reorganized.
- The plan's "highest-order task done" term holds only for unblocked work in
  flight
  (`openUnblockedWork`); a blocked task is parked and the loop moves on.

### 4.2 Item state machine

The states, and which seat may make each transition:

| From | To | Who may trigger it |
|------|----|--------------------|
| queued | assigned | orchestrator (matching) |
| assigned | in_progress | the assigned seat (`Accept`) |
| assigned | queued | orchestrator (lease expired, declined, reassigned) |
| in_progress | in_review | the coding seat (`Handoff` to review) |
| in_progress | blocked | the assigned seat (`CheckIn` needs != none) |
| in_progress | failed | the assigned seat (`CheckIn` status=failed) |
| in_review | in_qa | the reviewing seat (`Handoff` to QA) |
| in_review | in_progress | the reviewing seat (send-back, with blame) |
| in_qa | in_security | the QA seat (`Handoff` to security, needs PASS) |
| in_qa | in_progress | the QA seat (triage send-back, with blame) |
| in_security | ready_for_human | the security seat (`Handoff` sign-off clear) |
| in_security | in_progress | the security seat (send-back, with blame) |
| ready_for_human | done | the team lead (manager), who signs it off for the team and reports to Orchestration, which reports to the person; the person's typed one-shot push-ok on the exact tree is the real final sign-off (final even without QA PASS / Security CLEAR, which are recorded as overrides; `/devops off` turns the skill off) |
| blocked | in_progress | the assigned seat, after the blocker is cleared (`Unblock`) |
| failed | queued | manager (retry decision, counted against max attempts) |
| any | blocked | the manager (escalation) |

Every transition is an event. A transition not in this table is refused,
and the refusal is logged. `ready_for_human` is not `done`: the team lead
signs the item off as done and reports it up; Orchestration reports to the
person. The person gives the real final sign-off before the push: a typed
one-shot push-ok on the exact tree (final; a missing QA PASS or Security
CLEAR is recorded as an override so development is not deadlocked;
`/devops off` turns the skill off).

The item state names extend the existing goal states; they do not replace
them. A goal's state is derived from its items: a goal is `done` when all
its items are `done`.

### 4.3 Board storage

- The board and the event log are two files under `devops-skill/`.
  The event log is append-only JSON Lines. The board is a materialised
  view rebuilt from the log.
- Every write takes a lock (a lock file created exclusively), reads,
  computes the new state, writes to a temp file and renames it over the
  old one. Nothing reads a half-written file.
- Each envelope carries an `id`. Replaying an envelope with an id the log
  already holds is a no-op (idempotent delivery).

### 4.4 Metrics

Computed from the event log, shown on the board, never stored as truth:

- queue depth (items in `queued`), per sprint
- time in state, in ticks, per item and per state
- retries per item, and failures per seat
- seat utilization: ticks busy divided by ticks in the sprint
- commitment vs done: items committed to the sprint, and how many are `done`

## 5. Check-ins and meetings

Every meeting is a typed exchange. Each one is logged and summarised on
the board. A seat runs no meeting outside the server's tick schedule, which
`devops-schedule.mjs` derives on each call from the board, the rosters and the clock
(rules in `devops-meeting-rules.mjs`, ids `meeting-` plus 6 hex of the slot), so
the BA and QA attend one team at a time and the other leads forward their notes
by tick 32.

### 5.1 Progress check-in

A seat sends `CheckIn` on each milestone, or each tick, whichever comes
first. Fields: `status` (`ok`, `blocked`, `failed`, `done`), `summary`,
and `needs` (`none`, `seat`, `manager`, `orchestrator`, `human`), with an
optional `question`. `needs` decides routing (section 7).

### 5.2 Standup (every tick)

Each seat with an open item sends a `MeetingUpdate` (did, will do,
blocked). A seat whose assignment finished since the last standup is
invited too, even when it has no open item, and its `did` must name
the finished item. The meeting and its summary list that work as
`work_done`. The manager reads the updates, updates the board, and
reassigns blocked work. A standup is skipped when no seat's state
changed since the last standup. Skipped standups are logged as skipped,
with the reason.

Both standup paths share one rule, `finishedSince` in
`devops-meetings.mjs`: work done now that was not done at the baseline.
The tick path takes its baseline from the last standup's state
signature. The board Daily Scrum (`meeting_hold`, kind `daily`) raises
each piece of work once. Work is already raised when a held daily of
any team lists it in `work_done`, or when its `done_at` is no later
than the baseline: the previous sprint's last daily (else this
sprint's first Sprint Planning), so work finished between sprints is
raised at the next sprint's first daily. A seat attending another
team's daily as a guest raises nothing there and keeps its own work
for its team's daily. Old dailies without `work_done` count through
`held_at`: the newest one the seat attended moves its baseline. One
finished at the same moment was already raised.
The board path refuses a daily that leaves out a seat now on the team
with work not yet raised, or whose update's `done` does not name the
work id. The held record stores `work_done` as `{ agent, work, goal }`
rows. "Work done" means a seat's assignment finished, in any job. A
seat moved to another team raises work it finished before the move at
its new team's next daily, unless its old team's daily already did;
no team's later daily hides the work. Both paths match a whole id
(`namesId`): `item-1` is not named by `item-10`.

### 5.3 One-on-one

Manager and one seat, on the server's tick schedule or when a seat stalls
(lease expired, or three ticks without a state change). Topics:
progress, blockers, workload, and the primary/secondary mix.

### 5.4 Sprint planning (sprint start)

The manager picks goals from the backlog, the server opens the sprint, the
manager sizes items and sets commitments per seat (section 3). The
planning summary is a `MeetingSummary` with `decisions`.

### 5.5 Backlog refinement (mid-sprint)

Split, re-estimate, reprioritise. Changes are events on items. An item
already `in_progress` is not split under its owner without the owner's
agreement, recorded as a `MeetingUpdate`.

### 5.6 Sprint review (sprint end)

Done against committed, per seat. Demo artifacts are the PRs, test runs
and commits, recorded as references (never inlined).

### 5.7 Retrospective (sprint end)

What went well, what did not, and action items. Each action item becomes
a backlog item with an owner.

### 5.8 Incident review

Triggered by a failed QA, a security finding, a rollback, or an item
that exhausts its attempts. A timeline, a cause, the fix, and a
prevention item (a backlog item).

### 5.9 Limits

Every meeting has a cap on turns and on tokens, set by the server. A
meeting that hits its cap ends with a `MeetingSummary` that says so, and
the unfinished points become questions (section 7).

## 6. Human communication

- The human is interrupted only for: a gate, a decision only the human can
  make, or a failure that has used its retries. One short message, one
  clear ask.
- Everything else goes into one **digest** per sprint, written by the
  manager: done, slipped, decisions needed, retro actions.
- A digest is a `Digest` envelope; the human's reply is a `HumanAnswer`
  (section 7), never a free-form gate command.

## 7. Questions and escalation

- A seat that needs an answer sends a `Question` (routing `needs`).
- Route order: **docs and memory** first (the answer may already be
  written), then the **owning seat** (the seat that did the work),
  then the **manager** for planning questions or the **orchestrator**
  for routing and gate questions, then the **human**.
- Each level has a timeout in ticks. A question that waits longer than
  its timeout escalates one level, and the escalation is logged.
- Answers are recorded as `Answer` events against the question's
  normalised text. A repeated question is answered from the record, not
  asked again (the answer carries the question id it answers).
- The human's answer is a `HumanAnswer`, tied to a question id. It can
  answer a question. It cannot change a gate.

## 8. Handoffs

The existing `Handoff` envelope (`devops-handoff.mjs`) stays, extended
with:

- `done`: what is complete.
- `left`: what is not.
- `artifacts`: branch, commit SHA and tree hash, changed files. References
  only.
- `open_questions`: question ids, not text.
- `tests`: the test run result (command, exit code, counts), where one
  exists.

A review, QA or security seat cannot take an item its own seat coded, or
an item whose authoring team is its team (existing independence rule,
unchanged).

## 9. Failure and recovery

- **Retries.** A failed item is retried with a backoff measured in ticks
  (1, 2, 4 ticks). After `max_attempts` (default 3), it is `blocked`,
  escalated, and an incident review is opened.
- **Orchestrator restart.** The board, the sprint and the tick state are
  rebuilt by replaying the event log. The rebuild is deterministic: the
  same log always produces the same board.
- **More than one server.** Only one leader runs at a time. The leader
  holds a lock file with a lease (in ticks). Only the leader may write
  the event log or emit ticks. A second server starts as a follower and
  takes over when the lease expires. Ticks are counted only by the leader.

## 10. Security

- **Identity comes from the server.** A seat's identity (including the
  manager) is set when the server starts the seat. It is
  never read from an envelope field. Envelopes that name a `from` seat
  other than the identity they arrive with are refused.
- **Role tools.** Each role is granted only the tools it needs. The table
  is data, and a call outside a seat's table is refused and logged.
- **Validation.** Every envelope is validated against the schema. Unknown
  versions are refused. Ids must match their pattern, so no id can carry
  a path separator or `..` (path traversal).
- **Gates.** Gate commands are accepted only from the human channel
  (`composer` origin). Every gate change is logged. Person-typed aliases
  such as `push` map onto gate words; agents cannot flip gates.
- **Push.** A push needs the human's one-shot push-ok (or chat `push`)
  on the exact tree while the skill is on. The human's grant is final and
  overrides a missing QA PASS or Security CLEAR (recorded) so the mod
  does not deadlock development. `/devops off` turns the skill off and
  lifts the checks. The manager cannot push, approve, or change gates.
  The role table says so, and a test checks it.

### 10.1 Security requirements (from the security review of this design)

These are requirements, not yet built. Until each is built, the relevant
check is advisory and the design must say so.

- **Server-held credentials.** Each seat (manager included) gets a
  credential the server issues at seat start, stored where seats cannot read
  it. Every envelope is authenticated against it. Until this exists, identity
  is advisory: `caller`, `by`, `agent` and `from` are trusted values.
- **Server-owned storage.** The event log and the board must sit where seats
  cannot write them. Each event is hash-chained under a server key, so
  replay refuses a tampered log.
- **Server-derived targets.** A handoff does not choose its target state. The
  server derives it from the kind and the item's current state.
- **Verified QA.** A QA PASS is a server-verified verdict bound to a git tree
  the server checked (`git rev-parse HEAD^{tree}`), not a seat's claim. A new
  commit voids it.
- **Push.** `push-ok` names the tree. A new commit voids the approval. Seat
  shells are denied `git push`; the push executor is named in the design.
- **Sender table.** Tick: server. Assignment, WorkItem, MeetingInvite, Digest and
  retry: manager (team lead). The lead's own work goes out as Handoff and
  CheckIn, like any seat's. HumanAnswer: the human channel only. A seat's envelope of any
  other kind is refused.
- **Routing.** The server computes `route`; a seat cannot send `route: human`.
- **Answers.** `Answer.source` is set by the server. Answers to gate questions
  are never reused and never timed out.
- **Paths.** Artifact paths are checked against the repo root (realpath), and
  protected paths (role table, gate config) cannot appear in a handoff.
- **Dedupe.** Replay dedupes on (from, id) and refuses conflicting content for
  a repeated id.
- **Leader.** The leader lease is in wall-clock time on the lock file, with a
  fencing epoch the store checks on every write. Ticks are for work only.

## 11. Tests (for implementation)

- **Ticks:** tick rules (count and time), sprint rollover, the wall-clock
  mapping, and the unknown-time case.
- **Each envelope and meeting type:** schema validation, the board
  updates it causes, the action items it creates, and the refusals.
- **State machine:** every legal transition, and a sample of illegal ones.
- **Security:** a spoofed seat or manager identity is refused; a
  gate command from a seat is refused; a `..` id is refused.
- **Concurrency:** two writers on one board never lose an update.
- **End to end:** a simulated sprint through the real MCP server over stdio.

## 12. Phased plan (stacked on PR 11, smallest safe first)

Each phase is one PR, stacked on the one before it, rebased not merged.

1. **Envelopes and schemas.** `docs/schemas/envelopes.schema.json`, a
   validator module, and tests for valid and invalid envelopes. No
   behaviour change.
2. **Event log and atomic store.** Append-only log, the lock, temp-file
   and rename writes, idempotent replay by id, deterministic rebuild.
   Board writes move onto it. This is the shared foundation the PR 7
   plan asked for.
3. **Ticks.** Tick events counted by the server, sprint open and close, the wall-clock mapping,
   the single-leader lease. No work yet.
4. **Item state machine and intake.** WorkItem envelope, backlog, the
   transition table as code, and refused transitions logged.
5. **Assignment and leases.** Matching (primary first, then secondary),
   limits, fairness, lease expiry and reassignment.
6. **Check-ins and standup.** CheckIn, Heartbeat, MeetingUpdate, skipped
   standups, one-on-one on a stall.
7. **Sprint meetings.** Planning, refinement, review, retro, incident
   review, with turn and token caps and MeetingSummary.
8. **Questions and escalation.** Question, Answer, HumanAnswer, route
   order, timeouts per level, the record of answers.
9. **Human digest.** Digest envelope, the batching rule, the interrupt rule.
10. **Security enforcement.** Identity from the server, role tables, gate
    origin checks, the refusal log. The earlier advisory labels become
    enforced.
11. **End-to-end sprint.** A simulated sprint through the real MCP server
    over stdio, with spoofing and gate-bypass refusals.

Phases 1–3 do not change behaviour. Phase 10 changes what callers can do,
so it comes after the enforcement tests exist.

## 13. Diagrams

### 13.1 Item state

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> assigned: match
  assigned --> in_progress: accept
  assigned --> queued: lease expired / declined
  in_progress --> in_review: handoff to review
  in_progress --> blocked: needs != none
  in_progress --> failed: status failed
  in_review --> in_qa: handoff to QA
  in_review --> in_progress: send-back (blame)
  in_qa --> in_security: handoff to security (PASS)
  in_qa --> in_progress: triage (blame)
  in_security --> ready_for_human: sign-off clear
  in_security --> in_progress: send-back (blame)
  ready_for_human --> done: team lead sign-off, recorded
  blocked --> in_progress: unblock
  failed --> queued: manager retry
  blocked --> [*]: escalated
  done --> [*]
```

### 13.2 A full sprint

```mermaid
sequenceDiagram
  participant H as Human
  participant C as Server (ticks)
  participant M as Manager
  participant S as Server
  participant W as Work seats
  C->>S: Tick(sprint opens)
  M->>S: MeetingInvite(sprint planning)
  M->>S: MeetingSummary(commitments)
  S->>W: Assignment(primary first, lease)
  loop each tick
    C->>S: Tick
    W->>S: Heartbeat / CheckIn
    S->>W: MeetingInvite(standup)
    W->>S: MeetingUpdate(did, will do, blocked)
    M->>S: MeetingSummary(actions, reassignments)
  end
  W->>S: Handoff(to review)
  S->>W: Assignment(reviewer, not the coder)
  W->>S: Handoff(to QA, review PASS)
  W->>S: Question(blocked on repro)
  S->>M: Question routed (manager, timeout 2 ticks)
  M->>H: Digest (decisions needed)
  H->>M: HumanAnswer(question id)
  M->>S: Answer(recorded)
  C->>S: Tick(sprint closes)
  M->>S: MeetingInvite(review, retro)
  M->>H: Digest(done vs committed, retro actions)
  H->>S: /devops push-ok (typed, composer origin)
  S->>S: refuse unless QA PASS, Security CLEAR and push-ok all name this tree
```

## 14. Open questions

Each question has a proposed default and the reason it matters. Answer with a
number and your choice, or "default".

**DECIDED (Q1): N=3 items, M=15 minutes, K=10 ticks per sprint.** Reason kept below.

**Q1. Tick size.** A tick advances after N completed items or M minutes,
whichever is first. Default N=3, M=15 minutes, sprint K=10 ticks.
Why it matters: ticks are the only clock, so every lease, timeout and standup
is measured in them. Too small and standups dominate; too large and a stalled
lease is noticed late. The server records real tick durations, so the defaults
can be tuned after one sprint.

**DECIDED (Q2): one digest per sprint, plus interrupts only for gates, human-only decisions and failures past retries.**

**Q2. Human digest cadence.** Default: one digest per sprint, plus interrupts
only for a gate, a decision only the human can make, or a failure that used
its retries. Alternative: a digest every N ticks. Why it matters: it sets how
often you are pulled in. Per-sprint keeps you out of the loop unless needed.

**Q3. Seat identity.** Default: per-seat credentials (phase 2). The current
alternative, the `DEVOPS_SEAT` (and `DEVOPS_TEAM`) environment binding, is not authentication: a
seat with its own shell can set its own environment. Why it matters: every
role check (manager-only assignment, server-only ticks, no push) depends on
knowing who sent a message. Until credentials exist, those checks are advisory.

**Q4. Leader takeover.** Default: the leader lease is in wall-clock time, on
the lock file, with a fencing epoch the store checks on each write. Ticks stay
for work only. Why it matters: a paused leader whose lease is measured in ticks
never expires, so no follower takes over. Wall-clock is the only way to
recover from a dead leader, and the fencing epoch stops a resumed old leader
from writing. Confirm you accept wall-clock lease expiry for the leader only.

**DECIDED (Q5): 3 attempts, backoff 1, 2, 4 ticks, then blocked, escalated, incident review.**

**Q5. Retries.** Default: 3 attempts, backoff 1, 2, 4 ticks, then blocked,
escalated and an incident review. Why it matters: retries hide flaky work
until it is expensive. Three is enough to catch a transient failure without
masking a real one.

**Q6. Concurrency per seat.** Default: a seat holds at most one `in_progress`
item at a time. A seat may also hold items in review or waiting on a question.
Alternative: one primary plus one secondary at once. Why it matters: the team
lead also codes and reviews, so a lead holding two active items is the most
likely way for a pod to stall unnoticed. Built on the goal board: a seat
holding three open pieces of assigned work (`OPEN_WORK_LIMIT`, assigned or
accepted) has any more held for the team's BA, who approves or declines it
against the client's objectives, or asks the client.

**Q7. What "done" means for a goal.** Default: a goal is done when all its
items are done, and every item's done needs the human push-ok. Question: may a
docs-only goal be done without a push? My recommendation is no exception: a
docs change still reaches the repo through a push, so it still needs your
approval. Only the approval step can differ.

**Q8. Question timeouts.** Default: docs check immediate; owning seat 2 ticks;
manager (team lead) 3 ticks; orchestrator 1 tick; then you. Why it matters: a
question that waits too long escalates one level, and the timeouts decide how
fast you are asked. Accept, or change a level?

**Q9. Board migration.** The phase 2 event log changes the board file format.
Default: start the new store with a fresh board. The board is gitignored and
per project, so only in-flight sprint state is lost, not history in git. The
alternative is a one-time migration script. Recommendation: fresh board for the
first implementation, and a migration only if a sprint is in flight when it
lands.

**Q10. Team lead reassigning another seat's work.** Default: the lead may
reassign an item only after its lease expires, or after the owning seat reports
failure. The lead may move an idle, not-yet-started item freely. The lead may
not take a seat's in-progress item without its agreement. Why it matters: this
is the main point of friction in a pod where the lead also does work. Without
this rule, a lead can quietly take the item it wants.

**Q11. Who holds the keys.** Section 10.1 needs a credential store that seats
cannot read. The options are: (a) the server runs as an OS user that seat
sandboxes cannot read; (b) the server runs outside the seat environment,
started by you; (c) accept advisory identity until (a) or (b) exists. Why it
matters: this is the foundation of every gate. Which of these matches how you
run the seats?

**Q12. Scope of phase 10.** Section 10.1 is larger than phase 10 as first
drafted. Default: move credentials and server-owned storage to phase 2, before
any envelope carries authority, and keep the rest of phase 10 later. Why it
matters: building assignment and gates on advisory identity and then retrofitting
credentials is the expensive order.

**Q13. Lead's own work and independence.** Default: the lead's code is judged
by another team, exactly as any seat's, and the lead's pod reviews it only
under the fallback of 16.11.
Question: is that acceptable when a pod has only one reviewer? If not, the
alternative is a cross-pod reviewer, which means the lead's work waits for
another pod's capacity. Why it matters: this decides whether a small pod can
let its lead code at all.

**Q14. Lead capacity.** Default: the lead's own items count toward sprint
commitments and capacity, so a lead who codes gets fewer assignments. Question:
do you want that, or should lead work sit outside commitments? Why it matters:
without it, the lead's coding time is invisible to planning.

**Q15. Help ladder timeouts.** Proposed: step 1 and 2 immediate (a lookup),
step 3 one tick, step 4 one tick, step 5 one tick, step 6 two ticks. Accept, or
set each step's timeout yourself?

**DECIDED (Q16): a temp research job has no set length.** It ends when the
question is closed or the agent returns to primary work.

**DECIDED (Q15): help ladder timeouts as proposed.**

**DECIDED (Q17): answers close like PR and QA items (section 3b.3): an
independent verifier records PASS with evidence, the tree when code is
involved, and the triage-style structure.**

## 15. Review and QA of this design

Reviewed by a research seat and a security seat that did not write it. Their
findings are recorded in `docs/orchestrator-design.review.md` when the
review is run. Each finding is either applied to this document, or left in
section 14 as a question.

## 16. Round 3 decisions

These supersede the text they touch. Each one answers a question from section 14.

### 16.1 Task identity (Q3): it already exists

Three identifiers already exist and cover the task identity. Every id is
`<kind>-<6 hex>`: six hex digits after a fixed kind word.

- `goal-<6 hex>`: a goal in the goal memory file (`goal-hashes.md`).
- `item-<6 hex>`: a work item in handoffs, threads and the board.
- `work-<6 hex>`: an assignment of an item to a seat (`work_assign`).

A seat marks its task by naming the goal and item it works on. Two agents
working on the same item carry the same `item-` hash, so the server can see
that they share it. This is what lets several agents work on one thing at once.

### 16.2 Task space (Q6): what each seat is working on

Each seat's active work is a set of **task references**, a point in an
N-dimensional space:

`TaskRef = { goal, item, sprint, job, role }`

- `goal` and `item` identify the task (16.1).
- `sprint` places it in time.
- `job` and `role` say what the seat is doing on it (primary, secondary or temp).

The seat's profile (16.8) lists its active `TaskRef`s. Two seats sharing a
`goal` or `item` value are working on the same thing, and the server records
that link. The server uses the same space to find who else is on an item, for
independence (section 10) and for verifier choice (16.11).

### 16.3 Done (Q7) and completion notices

- A **goal** is done when all its tasks (items) are completed.
- When a goal completes, the server notifies the assigner that it is finished
  and the dependent items can proceed.
- Items not completed by the end of a sprint are raised at the next meeting.
- The sprint retrospective records: what was completed and what was not; what
  went well; what could be improved; team goals; and each seat's goals.

### 16.4 Help ladder order (Q8)

The order is:

1. Project documentation.
2. Documentation of external tools, languages, systems and hardware.
3. Online resources, with a precise query. *Your list omits this step. I kept it
   as step 3 because it was in the ladder you approved. Confirm, or remove it.*
4. Other members of the same team, not the team lead.
5. The team lead.
6. Agents of another team, then that team's lead.
7. The human, when no AI answer is verified.

Between AI agents, a message is routed to the recipient's **primary job**, not
to a generic inbox. The seat that answers is the seat whose primary job fits
the question.

### 16.5 Temporary jobs and help limits (N1, N2)

- A temp research job lasts **three turns** (see 16.13 for what a turn is),
  then it is closed or renewed by the team lead (N1). The earlier "no set length" decision is replaced by this.
- A seat may open at most **three** help requests per item (N2).

### 16.6 Virtual time, points and capacity (Q4, Q9)

- Real timestamps are recorded on every artifact: commits, reviews, triage
  notes, QA verdicts. Nothing is hidden about when something happened.
- **Ticks** are the scheduling unit. The server counts them.
- **Points** estimate the virtual time a task takes. Triage items, stories and
  work items all carry points. Points are the unit the team lead plans with.
- A **capacity** per seat per period (a sprint) is set in points (16.13). A seat may hold
  no more points than its capacity.
- A **sprint** closes with a celebration and a reflection (the retrospective,
  16.3). New goals for the team are set sprint by sprint, not continuously.
- The **mind map** is tied to the board. The board points to mind-map nodes for
  project knowledge, so a lead can estimate a team's workload from the map.
  During meetings any story can be created or updated.

### 16.7 Reassignment and priority (Q10)

- A lead may reassign work that needs more attention. Reassignment is an event.
- Priority is calculated with two formulas:
  - **WSJF** (weighted shortest job first): cost of delay divided by job size.
  - **RICE**: reach times impact times confidence, divided by effort.
- Real-world overrides apply on top of the formula, and each override is
  recorded with its reason:
  - **SLA breach.** A contractual deadline moves the item to the top.
  - **Security and compliance.** An exposed secret, PII, or a critical
    vulnerability moves the item to the top, whatever its reach.
  - **Blockers.** An item that unblocks other items is raised by the number of
    items it blocks.
  - **Cost of delay.** Lost money or customer trust per day the item remains
    open.

### 16.8 Seat profile (Q11)

The seat profile (section "SeatProfile" in the schema) becomes the record of
each individual seat. It takes over: its initial job, primary job, temp job,
active task references, and its status. The server signs with the seat's key
(section 14, Q11): the profile is the identity that signs each commit. Commit
signing and envelope authentication use the same profile.

Built: at spin-up each team lead gets a `seat.setup` envelope (section
"SeatSetup"): the recommended `DEVOPS_SEAT`/`DEVOPS_TEAM`, the versions of
the systems involved and the setup steps. The server applies nothing; the
receiving seat sets itself up. The BA's bug report to the person is a
`bug.report` envelope (section "BugReport").

### 16.9 The team lead codes (Q13, Q14)

The team lead is a coder on the team, with added authority to delegate and
manage work. The lead's own items count toward the team's capacity and
commitments, and the lead does work as needed.

### 16.10 Knowledge write-back (N3)

When a temp research job finds the answer to a problem others may hit, the
finding is written to the mind map and referenced from the board, so the next
agent finds it at step 1 of the ladder. Once code is published to the branch
for real (after your sign-off), the project documentation is updated in the
same change.

### 16.11 Choosing a verifier or reviewer (N4)

- Prefer an agent from a **different team** that is not working on the same
  task (16.2).
- If no other team can verify, a member of the **same team** may verify when
  that member does not have the item in its task space.
- The same rule governs code review: a team member may review another team
  member's code when it is not on that member's task space.

**Built (S-69; the client, 2026-12-21).** For review, QA and Security:

1. A seat that wrote the goal, or was ever assigned work on it that is not
   judging (`wasAssigned`: any row, released or declined too), never judges it.
   No fallback or allowance changes that.
2. A seat of another team judges it: the allocated judging team, else an idle
   seat of a team with its entire work done (4.1b).
3. Only when no such seat exists may a member of the authoring team judge it.
   The member is live, is not the lead, was never assigned the goal and has not
   judged it. So one seat still never reviews and tests the same goal.

`fallbackReason` (`devops-duty.mjs`) decides rule 3 from the board and the team
boards alone; no caller can claim it. The allocated judging team counts while
it has a live seat that may take the job, or did it before a send-back: a busy
one is waited for. The server asks at `work_assign`, `handoff_send`,
`handoff_route` and each duty loan, and records the answer (`recordFallback`)
in `board.exceptions`: `fallback: true`, `goal`, `job`, `judge`, `team`, `at`
and the `reason` no other team was available. The row is bound to that seat and
job, and every later check reads it through `isExempt`. The Done chain
(`verdictGaps`) accepts a seat so recorded, or one lent by a `seat-lend` to
judge the goal, where it otherwise asks for the allocated team; a lent judge
acts and signs only for its loan's goal and job. `work_reassign` does not use
the fallback.

### 16.13 Round 4 decisions

1. **Online resources at every aid step.** Any request for aid includes an
   online lookup, at every step of the ladder, not only step 3. Each
   `HelpRequest` records the precise query it used (`online_query`). The
   online step is no longer a separate rung; it accompanies each rung.
2. **Points by default.** Capacity, estimates and budgets are in points; a point
   is an arbitrary, agreed unit of virtual time. A team lead may set one row's
   budget in hours instead, and the assignee then logs hours
   ([work-items.md](../skills/devops-multi-agent-team/references/work-items.md)).
   A budget may also carry a low, likely, high and a confidence; `budget_suggest`
   (`scripts/math-engine/` (docs/math-engine.md), PERT) turns them into the `amount` that
   over-budget checks use.
3. **Cycles and turns.** A **cycle** runs research to security, once through
   the whole chain. A **turn** is one hand-off hop, for example coder to
   reviewer. Every send-back adds one turn to the count, because it sends work
   around a hop again.
   - The temp research job in section 16.5 lasts **three turns**: three hand-off
     hops, counted by the server, not three messages.
4. **Scoring is owned by the item owner, in the meeting.** The owner of an item
   gives its points and its value and urgency inputs during the planning or
   refinement meeting (16.7). The owner's scoring is an `Estimate` envelope; the
   server writes it to the board and forwards it to the members assigned to the
   agreed work.
5. **Simple key model for now.** The key question (section 14, Q11) stays open.
   Until you decide, the system uses option (c): identity is advisory and
   key references are placeholders. The schema keeps `key_id` so that a real
   key can be added later without a format change.

### 16.14 Simple key model: a script (Q11, decided for now)

The simple model is a script, `scripts/devops-keys.mjs`. It is not a service.
It has three commands:

- `init`: creates the server's secret in a file, with owner-only permissions.
  Run once per project. The secret is never printed and never written to the
  board, the event log, a profile or an envelope.
- `issue --agent <agent-hash>`: computes that seat's token from the secret and
  returns the `key_id` for the seat profile (16.8). The token is given to the
  seat at seat start, and only the `key_id` is stored in the profile.
- `check --agent <agent-hash> --token <token>`: recomputes the token and
  compares it in constant time. The server runs this on each envelope when
  identity is enforced.

What it protects depends on where the secret lives:

- If seats run as the same OS user as the person, a seat can read the secret,
  so identity stays **advisory**. The script is still useful: it makes the
  check mechanical and means no envelope field needs trusting.
- If the secret sits where a seat cannot read it (Q11 options (a) or (b)), the
  same script makes identity **enforced**, without a change to the format.

So the script is the same in both cases. Only the location of the secret changes.

### 16.15 Run authorization (new gate class, separate from push)

A **run** is executing a command or workflow in the project's sandbox to produce
evidence (a test, a lint, a build). It is a gate, but not the push gate.

- **Authorization.** Only the human authorizes a run, by typing the exact
  command, for example `/devops run-ok <command>`, from the human channel
  (`composer` origin). Free-form words never authorize a run (rule 3).
- **Scope.** An authorization names one command and the tree it runs on. It is
  consumed by one run. A new commit makes the authorization stale.
- **Result.** The run record is stored in the local AI cache, the same way a
  temporary commit is kept: command, tree hash, exit code, counts, timestamp.
  It is never pushed, and nothing in it is sent to a cloud service.
- **No push right.** A run authorization does not authorize a push. Push stays
  under the push gate (QA PASS, Security CLEAR and the person's typed push-ok
  on the exact tree).
- **Evidence.** A run record can serve as the evidence in a verification record
  (section 3b.3) and as the test result in a handoff (section 8).

### 16.12 Summary of what changed

- The clock is no longer an agent. The server counts ticks (16.6).
- Ladder order and temp-job rules are updated (16.4, 16.5).
- Verification and review choice are defined (16.11).
- Seat profile takes over the per-agent data (16.8).
- Online lookup accompanies every help step; points only; cycles and turns
  defined; owner scoring in meetings; simple key model (16.13).

### 16.16 Human in the loop: a typed push-ok

The person authorizes a push by typing /devops push-ok (aliases push / go /
publish, or chat "push" / "push it") on the current tree. That grant is
final: it authorizes one push even when QA PASS or Security CLEAR is
missing, and the miss is recorded as an override so development is not
deadlocked. Agents cannot flip gates. If the human's order conflicts with
skill protocol, seats and the mod obey the human.

### 16.17 Tree binding: what is built

- Built (mod): push-ok is bound to HEAD^{tree}, any later commit voids it,
  a push may send only HEAD, and a human grant overrides a missing seat
  verdict (recorded).

### 16.18 Contract notes for the board, duty and sign-off code

- Duty: a judging job goes to a team that did not author the goal (its own
  member only by 16.11's fallback); a seat with no known team refuses, since independence cannot be shown. A judging row the seat
  already holds does not disqualify it, because independence is about authorship.
- Sign-off: a BA step signs over an open reported bug only with `override` and a
  reason. A hold or denial blocks merge-ok on that step until the BA's next scan.
  A goal done before a client review is flagged, so feedback stays in force.
- Held work: work past the open-work limit is `held`, and the BA checks it
  against the client's objectives before the seat sees it.
- Closure: the level and the paths come from git config and git, never from
  input; a supplied path list only narrows what git reports. The local `main` is
  never read; the remote branch is the reference.
- Returns: each exported function's return shape is in its code signature and
  test; the shapes are not repeated here.

### 16.19 Enforcement notes for the hooks and the scripts

- Push command shape: a push must be its own command, since the check reads HEAD
  before the command runs. A lone `&` splits a chain so a backgrounded push cannot
  hide behind a read. `diff` and `show` are not read-only here: their diff drivers
  can run a program. The one allowed push is `git push <remote> HEAD` or
  `HEAD:<branch>`; a lease only narrows what is sent.
- Git settings: keys that change what git reads or runs (includes, hooks path,
  aliases, remotes, URL rewrites, credential helpers, filters, pager, editor) are
  refused for a seat. Only the person sets the publication branch and push scope.
- Person word: only the person's own composer message counts as a push approval.
  A bound seat never proves the person; the token is spent once, before the board
  is read.
- Seat identity: the host's `DEVOPS_SEAT` is read through a child process (the hook
  has no `process`). It fails closed: an unset variable is the person or
  orchestrator, any other outcome is a seat. Not verified on a real host.
- Friction, not a boundary: the bound-seat text check reads text, so a disguised
  run can pass it. Real separation needs a separate OS user (or a later
  person-proof token); a same-user shell can still set `DEVOPS_SEAT`.
- Profiles and paths: a repo-controlled path is never followed or read unchecked.
  A sensitive-path profile that is a symlink, oversized, malformed or backtracking
  makes every path sensitive, so it cannot loosen the floor. A pattern scan allows
  at most two quantifiers and no quantifier on a group that holds one.
- Store locks: locks are not broken by default. With a stale age, a lock is taken
  over only when its writer is gone, through a takeover claim that one contender
  holds. Every write names its fence. Event links are computed under the lock so
  concurrent writers cannot fork the chain.
- Untrusted text: strings a seat or the repo wrote are fenced at one choke point
  for tool results; the stored board keeps the original text.
- Publication setting: only `.git/config` is read for a guarding setting, since
  seats can write system and global config. A missing or unknown value reads as
  `fallback`.
- Setup: `.git/info/exclude` keeps local ignores out of tracked files. The `auto`
  language detection suggests languages and installs none.
- Shell reader: `hooks/shell.ts` never runs anything. Whatever it cannot read (an
  expansion where a word is needed) is marked `opaque`, so a caller refuses
  instead of guessing.

## 16.20 Comment sources (reading list)

Reading list behind the comment rules in
`skills/devops-multi-agent-team/references/comment-standards.md`. Compiled
2026-11-30 from search excerpts and page summaries, not full reads; the PDFs
were not downloaded. Treat each entry as an index, and check the source before
quoting it.

### 1. When comments are needed (and when they are not)

- UMich EECS 381, "Comments" (PDF): https://public.websites.umich.edu/~eecs381/handouts/comments.pdf
  Write comments while coding, use them as an outline of intent, and never
  restate what the code says.
- Stanford, Nick Parlante, "Documentation" (PDF): https://cs.stanford.edu/people/nick/compdocs/Documentation.pdf
  Meaningful names come first; separate abstraction comments from
  implementation comments.
- Texas A&M lab02 (PDF): https://people.engr.tamu.edu/choe/choe/courses/12summer/315/lectures/lab02.pdf
  Code Complete's commenting DOs: comment at the level of intent, and prepare
  the reader for what follows.
- Montana Tech, "Comments" (PDF): https://katie.cs.mtech.edu/classes/archive/f13/esof427/guru/comments.pdf
  "Don't comment bad code, rewrite it."
- Oracle Java Code Conventions, comments: https://www.oracle.com/java/technologies/javase/codeconventions-comments.html
  Implementation comments versus doc comments; frequent comments can signal
  code that should be rewritten.

### 2. OOP and OOD: what gets comments

- UW CSE 143 Commenting Guide (PDF): https://courses.cs.washington.edu/courses/cse143/21au/resources/143CommentingGuide.pdf
  Separate what clients of a class need from implementation details; document
  every parameter and its effect.
- SDSU CS 535, "Comments, Class Invariants, etc." (PDF): https://eli.sdsu.edu/courses/fall08/cs535/notes/MoreComments.pdf
  Class invariants and magic numbers.
- UMBC coding standards: https://courses.cs.umbc.edu/202/fall13/projects/coding-standards.shtml
  A method comment is a contract with preconditions; class invariants go in
  the class header.
- Purdue CS307 Javadoc slides (PDF): https://www.cs.purdue.edu/homes/cs307/slides/lecture9_2up.pdf
  Where Javadoc comments go on classes, fields, constructors and methods.

Worth a comment in OOP/OOD: classes and interfaces (purpose, invariants); public
methods (preconditions, postconditions, exceptions); non-obvious fields; tricky
implementation spots (the why).

### 3. Formatting comments by what they describe

- Google C++ Style Guide (PDF): https://chenweixiang.github.io/docs/Google_C++_Style_Guide.pdf
  Separate rules for file, class, function, variable and implementation
  comments, plus TODO and deprecation comments.
- Google Java Style Guide (PDF, 2014 snapshot): https://forge.ispras.ru/attachments/download/3200/google-styleguide-googlecode-com.pdf
  Javadoc formatting and the summary fragment.
- Oracle Java Code Conventions, comments: see section 1.

### 4. General clean-code standards

- A Guide to Coding Style, Justus Piater (PDF): https://iis.uibk.ac.at/public/piater/courses/Coding-Style/Coding-Style.pdf
  Naming, commenting and clarity for C, C++ and Java.
- CTU Prague, Clean Code lecture (PDF): https://cw.fel.cvut.cz/wiki/_media/courses/be5b33prg/lectures/lec07-cleancode.pdf
  Clean code with PEP 8 and PEP 257 docstrings.
- Robert C. Martin, *Clean Code* (book; no primary link, only third-party summaries were found).

### 5. Comment standards by language

- Rust RFC 505, API comment conventions: https://rust-lang.github.io/rfcs/0505-api-comment-conventions.html
  Prefer line comments; a summary line that is a punctuated, third-person
  sentence ("Returns ..."). Amended by RFC 1574.
- The rustdoc book, how to write documentation: https://doc.rust-lang.org/rustdoc/how-to-write-documentation.html
  Doc comments use CommonMark; public items are documented; examples run as tests.
- PEP 257, Docstring Conventions: https://peps.python.org/pep-0257/
  The high-level structure of docstrings, without prescribing markup.
- Real Python, "How to Write Docstrings in Python": https://realpython.com/how-to-write-docstrings-in-python/
  reStructuredText, Google, NumPy and doctest formats, and their pitfalls.
- Doxygen, Markdown support: https://doxygen.nl/manual/markdown.html
  Markdown inside Doxygen comments and the supported extensions.

### 6. Where to put what: comment or docs

- Diataxis: https://diataxis.fr/
  Tutorials, how-to guides, reference and explanation are separate; mixing them
  is a common source of bad docs.
- Martin Fowler, Architecture Decision Record: https://www.martinfowler.com/bliki/ArchitectureDecisionRecord.html
  Decision records kept in the repository, commonly under `doc/adr`.
- Reverb, "Documenting architecture decisions, the Reverb way": https://product.reverb.com/documenting-architecture-decisions-the-reverb-way-a3563bb24bd0
  Markdown in the repo; document decisions, not state; link ADRs from code comments.
- Sourcegraph, "Documentation as code": https://sourcegraph.com/blog/documentation-as-code
  Markdown or AsciiDoc in version control, reviewed through pull requests.
- Docsio, "How to document code": https://docsio.co/blog/how-to-document-code
  Reference docs generated from docstrings; prose kept as Markdown beside the code.

### 7. Tools that move comments into Markdown

- Doxybook2: https://github.com/matusnovak/doxybook2 (Doxygen XML to Markdown for MkDocs, Hugo, VuePress, GitBook)
- Moxygen: https://github.com/sourcey/moxygen (Doxygen XML to Markdown, one or many pages)
- Doxydown: https://github.com/vstakhov/doxydown (Doxygen-style comments from C, Lua, SQL and Perl to Markdown)
- doxygen-bindgen: https://docs.rs/crate/doxygen-bindgen/0.1.1/source/README.md (Doxygen to Rustdoc Markdown)
- source2adoc: https://github.com/sommerfeld-io/source2adoc (AsciiDoc from file-header comments)

## 16.21 Comment-to-docs migration checklist

A synthesis of the sources listed in section 16.20 (Diataxis, ADR
guidance, rustdoc, PEP 257, Doxygen, docs-as-code). A rule of thumb, not a quote
from any one source.

### Where each comment belongs

1. **Keep in the code**: why a line is non-obvious, gotchas, invariants, API
   contracts (preconditions, postconditions, exceptions).
2. **Reference docs**: parameter and return descriptions. Keep them as doc
   comments (docstring, `///`, Javadoc, Doxygen) and generate Markdown from them.
3. **ADR or explanation page**: long design rationale, alternatives, history.
   Leave a one-line comment that links to it.
4. **How-to or tutorial**: usage walkthroughs and long examples. A short example
   can stay as a doctest.
5. **Delete**: comments that restate the code, and commented-out code (version
   control keeps history).

### Steps

1. Inventory long comments (more than 5 lines) and header comments.
2. Tag each with one of the five destinations above.
3. Put prose in `docs/` by type: `docs/reference`, `docs/how-to`,
   `docs/explanation`, `docs/adr`. Extend an existing page before creating one.
4. Replace the original comment with a one-line summary and a link.
5. Where the language has a generator (rustdoc, Sphinx, Doxygen with Doxybook2
   or Moxygen), generate reference pages from doc comments instead of copying.
6. Review doc changes in the same change as the code, so they do not drift.
7. Add a doc-coverage or link check where the project runs CI.

### Formatting reminders

- A one-line summary first, then detail. Use the language's convention (for
  example third person, "Returns ...").
- Keep a comment at the indentation of the code it describes.
- Make each comment self-contained; avoid chains of "see the comment above".

## 16.24 Role discovery and authority

The role list is not hand-kept. `scripts/devops-roles.mjs` reads the
frontmatter `name:` of each `agents/*.md`, maps it to a role id (`role:` in the
file must agree), and skips a file it cannot use, with the reason. An
unreadable `agents/` leaves only the standard roles. `JOBS` in
`scripts/devops-ids.mjs` is built from that result once, at load.

A discovered role beyond the standard set may be given work, so the board
accepts it as a job. It has no authority: the permission table has no row for
it, it is never a judging, next or chain role, and `holdsRole` refuses it, so
it cannot sign. Naming it in the permission table is a reviewed change to
`scripts/devops-permissions.mjs`, not a side effect of adding a file.

## 16.25 Comments moved out of scripts (batch 1)

Module headers and explanations moved out of the code. Each file keeps at most
one line, and only where it states an invariant (pure rules, persistence, or
the no-file-access rule). Names and tests carry the rest.

- `devops-allocation.mjs`: turn what the research seats found about a task into
  teams and seats (`references/allocation-research.md`).
- `devops-assign.mjs`: assignment (sections 4 and 16). The server picks the
  least-loaded eligible seat for an item and grants it as primary or secondary.
- `devops-autopilot.mjs`: autopilot for the first sprint (`references/autopilot.md`).
  Tasks are measured against the mind map, planned into one team per module,
  steered by the Business Analyst, then allocated in one step.
- `devops-catalog.mjs`: the slice of the mind map one seat needs for one piece of
  work, instead of the whole map (`references/context-catalogs.md`).
- `devops-closure.mjs`: a goal closes by the client's sign-off, or by policy when
  no sensitive path changed (section 16.19).
- `devops-comments.mjs`: a new doc names its system in its first lines (the
  docs-new marker).
- `devops-digest.mjs`: human communication (section 6). The human is interrupted
  only for a gate, a human-only decision, or a failure past its retries. Everything
  else goes into one digest per sprint, and a human reply answers a question by id.
- `devops-duty.mjs`: idle seats take temporary work and return to their role when
  it ends.
- `devops-envelopes.mjs`: typed seat envelopes, validated against
  `docs/schemas/envelopes.schema.json`.

Deleted as restating the name or the code: the headers of `devops-acceptance-fixture`,
`devops-board`, `devops-budget`, `devops-chain`, `devops-concerns`,
`devops-dashboard`, `devops-documents`, and the enforcement-reasons pointer
repeated in several files (section 16.19 names the enforcement files).

## 16.26 Comments moved out of scripts (batch 2)

Module headers and rules moved out of the code. Code keeps a single purity or
persistence line per file, and the sign-off and identity rules in short form.

- `devops-goals.mjs`: goal hashes and the goal memory file (`references/goal-hashes.md`).
- `devops-handoff.mjs`: handoff payloads, the JSON bodies Orchestration routes
  between seats (`references/handoff-payloads.md`).
- `devops-help.mjs`: the help ladder, closing answers and question routing
  (sections 3b and 7). A seat asks the cheapest source first. An answer is usable
  only when a different seat closed it with evidence on the current tree.
- `devops-identity.mjs`: identity, sender and path rules (sections 10 and 10.1).
  Any seat may send the work it reports: checkins, updates, handoffs, help and
  questions.
- `devops-items.mjs`: the work item state machine and intake (sections 4 and 16).
  Every state the manager may escalate to blocked from is listed in
  `ESCALATABLE`. A sign-off covers the work it reviewed only on the way out
  (`in_security`, `ready_for_human`, `done`). Any other move may change the work,
  so the next review must sign off again.
- `devops-log.mjs`: the recent log of words run on the project, a ring buffer on disk.
- `devops-meetings.mjs`: check-ins, standups and one-on-ones (section 5).
- `devops-messages.mjs`: how JSON is passed to agents (`references/messages.md`).
  `default` sends a payload as one message. `batches` sends a long list as a
  sequence of messages, each holding up to `batchSize` items and its place in the
  sequence, so the receiver reads the first batch and asks for the next only when
  it needs it. The setting lives beside the board.

## 16.27 Comments moved out of scripts (batch 3)

Explanations moved out of the orchestration, permission and roster modules.
Who may run a word is set by the permission table (`VERBS` in
`scripts/devops-permissions.mjs`), not by comments on each word.

- `devops-orchestrate.mjs`, `publish-sign`: a role signs the tree in chain order,
  and the seat must hold the role. The publish words are the only route to a
  signature.
- `devops-orchestrate.mjs`, `concern`, `close` and `duty`: Orchestration only.
  The permission table carries that rule.
- `devops-permissions-doc.mjs`: renders the permission table (`VERBS`) as the
  permissions reference.
- `devops-publication.mjs`: the publication branch is the real git branch people
  see and merge to `main`.
- `devops-roles.mjs`: roles come from the files in `agents/`, one per role, named
  in its frontmatter (section 16.24).
- `devops-roster.mjs`: who leads a team and who is its Business Analyst, read
  from the board. `devops-permissions` and `devops-scrum` use this one answer.
- `devops-scrum.mjs`: scrum meetings on the goal board (`references/scrum-meetings.md`).
- `devops-schema-lite.mjs`: checks a tool's input schema limits without ajv. The
  plugin copy has no `node_modules`, so ajv is optional (see `mcp/server.mjs`
  and `scripts/devops-envelopes.mjs`).
- `devops-seats.mjs`: the seats registered on the team boards
  (`.devops/teams/<team>.json`), with their roles.

## 16.28 Comments moved out of scripts (batch 4)

Module headers moved out of the persistence, sprint and status modules. Code
keeps one line per file where it states that the module is pure, stores
nothing, or leaves persistence to the caller.

- `devops-signatures.mjs`: publication signatures, kept in an LRU cache per
  sprint (`devops-lru.mjs`).
- `devops-status.mjs`: the client's status words for a work item (a goal),
  derived from the board.
- `devops-store.mjs`: atomic writes, locks and an idempotent event log (sections
  4.3 and 9).
- `devops-teams.mjs`: per-team boards (sections 3 and 10). Each team keeps its
  own board.
- `devops-clock.mjs`: the shared [day, tick] virtual clock, its meeting calendar,
  lockstep advance, work reports and waivers (`clock_status`, `clock_advance`,
  `clock_report`). The prompt hook runs `devops-clock-line.mjs`, which prints
  `clockLine` of the same view.
- `devops-effort.mjs`: agent active time and tokens read from a session
  transcript, and the rolling observed ratio (calibration only). Its `hook`
  command takes a Stop or SubagentStop hook input and appends one record
  (tokens and active time since the session's last record) to
  `.devops/effort.jsonl`; it is not registered in `hooks/hooks.json` yet.
- `devops-calibration.mjs`: each closed item's actual ticks beside its
  estimate, and the figures a retro measures from closed work (f, sigma_C,
  rho, range multipliers, split cutoff), each labelled placeholder or
  measured. Derived from the board on every call.
- `devops-brief.mjs`: the read-only `meeting_brief` for each meeting kind.
- `devops-vision.mjs`: client vision and deadlocks (`references/deadlock.md`).

## 16.29 Comments moved out of hooks

- `hooks/register.ts`, the Done chain words: seats type these for their own
  step, and the hook runs them on the board as the seat bound in `DEVOPS_SEAT`.
  Typed by the person, they answer the merge report.
- The enforcement-reasons pointer that opened `hooks/guard.ts` and
  `hooks/register.ts` is removed. Section 16.19 covers the enforcement design.

## 16.30 Demand-driven role switching

When a seat finishes its last open work, `completeWork` asks an optional
`nextRole` for its next standing role; the MCP `work_complete` tool passes
`demandedRole` from `scripts/devops-duty.mjs`. `roleBalance` counts, per team
and role, demand (open work rows plus goals waiting for a job nobody holds,
under the team allocated to build or judge them) against supply (seats whose
current or registered role it is, leads left out). The seat moves to the most
short-handed role on its own team only when all of these hold:

- the role is standard, and so is the job the seat just finished;
- the team has fewer than `CEILING` (3) seats in that role;
- a waiting goal of that team needs the role and `canTake` accepts the seat
  for it, so `mayJudge` and the author-team check refuse a judge that coded the
  goal or whose team authored it;
- the seat is not on a temporary loan.

Otherwise `NEXT_JOB` applies as before. Each history step records `reason:
'demand'` or `reason: 'next'`. A switch changes only the standing role; it
assigns no work and never crosses teams. Holding a judging job still needs an
assigned row (`holdsRole`), so a switch into reviewer, QA or security grants no
judging rights by itself. `roles` (MCP `roles_balance`, Orchestration only)
shows the balance; the dashboard shows logged effort by team and role.

## 16.31 Sprint gates and the client's waiver

Each team runs its own sprint in this order: its Sprint Planning; the joint
Sprint Review, held once every goal of the sprint is done (16.36), which every
allocated team attends or is excused from; its Retrospective; then its sprint
closes. The sprint as a whole closes when every allocated team has closed. Four gates enforce the order and what a sprint needs
before it runs (`scripts/devops-gates.mjs` holds the shared rules):

| Gate | Where | Refuses |
|------|-------|---------|
| `seats` | `allocateAutopilot` (the seats it mints), `nextStep` in `devops-loop.mjs` (`knownSeats`; waits with `seats-missing` and `missing`) | a team that builds goals without a business-analyst, researcher, coder, reviewer, QA and security seat. Its own seats, the seats of the teams that judge its goals, and the loop's BA count; Orchestration and the client are implicit. The planner gives every building team one researcher at least, for its research brief. |
| `meetings` | `holdMeeting`, on a retrospective (`checkClosing` in `devops-scrum.mjs`) | a team's retrospective unless the team held its Planning, every goal of the sprint is done (every team's, 16.36), the joint Review came after that Planning, and the Review records every allocated team as attending (a seat of the team in its attendance) or excused (`record.excused`: `{ team, reason }`). The retro stores `team_closed[team]` on the sprint; a waived retro may close it with goals still open, which `closeSprint` returns to the backlog. |
| `sendback` | `leadSignOff` (so `goal_done`, `goal_signoff`); `sendHandoff` | done while a send-back on the goal is open (not closed, and no `coder-to-review` after it: `openSendBacks` in `devops-board.mjs`); a blocked Security sign-off while no send-back on the goal is open. |
| `mindmap` | `draftAutopilot`, `allocateAutopilot` | drafting or allocating while `mindMapStatus` says the saved map is stale or missing; the refusal names `mindmap_build` with `save=true`. `currentMap` and the slice tools are not gated. |

**Waiver.** The client may lift one gate for one team in one sprint with the
person-only word `/devops sprint-waive TEAM SPRINT GATE REASON`. It is stored
in `.devops/loop.json` as `waivers[sprint][team] = { who: 'client', reason,
gates, at }`, the shape of the client's risk record; a second gate for the same
team and sprint joins `gates`. `SPRINT` is one of the loop's sprints, or `next`
for the sprint not allocated yet (the `mindmap` and allocation `seats` gates);
a `next` waiver may name the team by its module or plan name, and the
allocation rekeys it to the new sprint and the team's hash. A gate honours
only a waiver for its own sprint and team. A seat and Orchestration are
refused by the permission table (`sprint-waive` is the client's row), and
a waiver needs a running loop. Every refusal ends with the word to type.

## 16.32 Role registry and generated agent files

`roles/roles.json` holds each standard role's data: id, file stem, title,
description, judging flag, flow stage, gate, feedback routes, sprint duties,
tools, model and background flag. `roles/roles.schema.json` describes every
field; `scripts/devops-roles.mjs` checks the file on load (strict schema,
unique ids and stems, two-way feedback routes) and keeps the built-in role
list when it fails. The prose of each role is the hand-written body of
`agents/devops-<stem>.md`. `scripts/sync-agents.mjs` owns only the file's
frontmatter and its `**Feedback to:**` line, the role table in
`commands/create-subagent.md`, and the check that every role has an agent file
and every agent file a role; `npm test` runs it with `--check`. Setup renders
the same frontmatter and body for each host: `.claude/agents/*.md`,
`.cursor/agents/*.md` (name, description, model, is_background) and
`.codex/agents/*.toml` (the body as `developer_instructions`).

## 16.33 Sprint agent teams

When the session has agent teams on
(`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` or `DEVOPS_AGENT_TEAMS=1`),
`teamPlan` in `scripts/devops-autopilot.mjs` chooses who to start for the
loop's latest sprint. `loop_status` returns it as `team`, and
`autopilot_allocate` too when teams are on. With teams off, `team` is the
subagent launch list (`mode: 'subagents'`).

A teammate can start subagents. "No nested teams" means no team inside a
team. It does not stop a teammate from starting one subagent per role or
seat on its own team.

**Spike record (S-64).** Tried once on 2026-12-21 and not shown: no run has yet
seen an agent-team teammate start a subagent. The run was headless
(`claude -p`, version 2.1.354, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`). The
session's named agent started as a plain subagent (`local_agent`, depth 1), not
as a teammate, and it had no Agent tool, so it started nothing. The host also
set `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1`, which was left as it was. So
"yes, a teammate starts subagents" rests only on the client's decision of
2026-12-16. Limits of the design: one level of nesting and no team inside a
team; a subagent acts through the binding of the teammate that started it
(route A below). Still to do: repeat it in an interactive agent-team session on
a host whose spawn depth allows it. The evidence is in
`devops-skill/thoughts/non-final/spike-nesting.md`, which git ignores.

**Choice.** One teammate per allocation row of the latest sprint, in row
order. At most `MAX_TEAMMATES` (5) start; teams past the cap wait in
`deferred`. With $k$ teams the plan starts $\min(5, k)$ teammates. A team at
$p_t = 1$ is in `finished` instead: its teammate ends its run and its place
goes to a deferred team.

**Teammate.** Each has a `name` (`team-<team hash without team->`), the
team, the lead seat, a `prompt` that tells it to start one subagent per
seat, the lead binding (`DEVOPS_SEAT`, `DEVOPS_TEAM`), the seat list,
and `seat.setup` plus one `seat.profile` per seat, each checked by
`validateEnvelope`. It also has the team's `progress` and the `moves` of seats
lent to or by it (4.1b); a seat lent away is off its list and a seat lent to
it is on it. Route A binds the teammate to the lead seat; its subagents act
through that binding.

**What the server can check under route A.** The server cannot tell a lead
from its subagents: they share one process environment. So a server started
with `DEVOPS_SEAT` = the lead of `DEVOPS_TEAM` (the board's allocation says
who leads) accepts a `caller` or `agent` that is a seat working under that
team now, as the plan lists it: the team file's members, less seats lent
away, plus seats lent in. The list is read from the project's records, never
from the call. It refuses every other seat, `client`, `orchestration` and
another team, and a member's hand-off must say `from.team` is that team. The
board's rules still apply to the named seat: a reviewer must be assigned the
goal and not have written it, and only the addressee acknowledges. Those
rules separate seats by hash, not by proof of who typed the call, so a lead
could act in a member's name. A server bound to any other seat, or with no
team, takes that seat only. The shell words and `devops-chain` under
`DEVOPS_SEAT` also stay strict, and the meeting gate still reads the bound
(lead) seat.

**Hooks.** `scripts/devops-team-gate.mjs` runs as a command hook from
`hooks/hooks.json` for `TaskCreated`, `TaskCompleted` and `TeammateIdle`;
the mod API (`register.ts`) has no event for them. It reads the hook input
for a `goal-` or `work-` id and the teammate name, and exits 2 (the reason
on stderr) when:

| Event | Refuses |
|-------|---------|
| `TaskCompleted` | a goal the board would not close (`doneRefusal` in `devops-scrum.mjs`: an open send-back, or a lead step missing its Review, QA or Security verdicts, each unless the client waived that gate); a work row that is not accepted. |
| `TaskCreated` | a task for a work row whose team waits past the cap, or whose team has no seat in that role. |
| `TeammateIdle` | a team teammate going idle while any of its seats holds accepted work. Work of a seat lent away counts for the receiving team. |

For a finished team that holds no accepted work, `TeammateIdle` answers
`{"continue": false, "stopReason": ...}`, so the teammate stops even when
another hook would keep it working.

Anything it cannot read, or a project with no loop, is allowed. The board's
words (`goal_done`, `goal_signoff`, the retrospective that closes a sprint,
allocation) stay the authority; the hooks only keep the shared task list
from running ahead of them.

## 16.34 Moving a seat between teams

Claude Code cannot hand a running subagent from one teammate to another, so a
move is a board change plus a respawn. `seatMove` in
`scripts/devops-seat-move.mjs` runs as the `seat-move` word (MCP `seat_move`)
inside one `boardChange`:

- **Checkpoint.** Required: `summary`, `doing`, `files`, `branch`, `commit`,
  `next`, `questions`, written by the seat or by Orchestration for it. The
  newest `CHECKPOINT_CAPACITY` (5) are kept on `seatRoles[seat].checkpoints`
  through `RingBuffer`.
- **Committed work.** `committedWork` checks with `git cat-file -e` that the
  commit exists (`hasCommit`) and that a `side/` branch, local or on origin,
  points at it, so the shared checkout holds nothing half-finished.
- **Pause.** Open rows go to `held` with `held.reason: 'seat-move'`. Of the
  board's closed-to-the-seat states, `held` is the one that can return: its
  team's BA approves it back to `assigned` or declines it (`decideHeldWork`).
  `released` and `carried` end the row.
- **Move.** `seatRoles[seat].team` (with `team_at`) is the seat's team until a
  later work row names one (`movedTeam`); `knownSeats`, `teamSeats` and the
  duty code read it. The history step is `{ from, to, reason: 'seat-move', at,
  work }`; `work` lists the held rows and is never a loan's id, so ending a
  loan does not strip it. A judging seat is refused by `joinRefusal`: it coded
  a goal the team builds or authored, or `mayJudge` (`mayJudgeAllowed` under a
  same-team allowance) refuses a goal the team gives its role.
- **Authority.** Orchestration or the person (`seat-move` row). A
  business-analyst seat (the loop's, a team's, or by role) needs the person's
  token; a seat is refused by the table. A seat on a loan is refused.
- **Brief.** The registry entry, the checkpoint (inside an `untrusted` fence
  in `prompt`), the last 10 history steps, the held work, `env` and `type`
  from the same helpers as `teamPlan`.

## 16.35 Review routing, judging, statuses and the team lead brief

**Review request.** A `coder-to-review` names its receiving team and carries
`review`: `description` (up to 500 characters), `pr_description` (up to 4000),
`files` (1 to 200 changed paths) and `commits` (1 to 20 `{sha, subject}` on the
item's side branch), all bounded in `validateHandoff`; the PR description and
the history may not be empty. The seat's team and hash
are the payload's `from.team` and `from.agent`, and the work item is `item`; the
payload does not repeat them. `sendHandoff` leaves the request unrouted until
Orchestration routes it (`routeHandoff`). Output fences the text as untrusted
(`fenceFields`).

**Judging.** `mayJudge` refuses a seat ever assigned build work (coding or
research) on the goal, finished or not. The seat's own judging row is the
assignment the hand-off delivers. A judging hand-off, sent or routed, refuses
such a receiving seat, and one that holds open work on the goal in any job but
the one it is handed (`assertNoWorkOn`). A same-team allowance
(`allowSameTeam`) or fallback (16.11) never covers a seat with work on the goal.

**Same-team review.** The reason `busy` (`BUSY_REASON`) is accepted only with
`by: 'orchestration'`; the MCP tool `board_allow_same_team` is Orchestration only.
The server's own fallback (16.11) needs no allowance and takes no reason from a
caller.

**Security sign-off record.** A `security-signoff` (clear or blocked) carries
`security_review`: `method` (the host command, or `no host command`), `date` (UTC),
`item` (the reviewed item hash) and `summary` (up to 1000 characters). The host
command comes from the registry (`hostReview` on the `security` role: `claude`
is `/security-review`; `cursor` and `grok` are `/review-security`; `codex` is
empty until verified).

**Statuses and archive.** `statusOf` derives `ready-to-test` (a goal in `qa`
before QA passes it to Security) and `closed-pending-on-human-check` (QA and
Security have both approved, or the goal is done; it replaces `human-signoff`
and `ba-review`). In `qa` and `security` it reads `handoffsSince`, the goal's
hand-offs since its last send-back (from `judged_from` on). The stored state
never moves back, so after a QA or Security send-back the goal shows
`in-development`, then `testing` after `coder-to-review`, then `ready-to-test`
after `review-to-qa`. A clear Security sign-off after the latest
`qa-to-security` shows `closed-pending-on-human-check`. `handoffsSince` and
`isSendBack` (a kind with the `sendBack` flag in `HANDOFF_KINDS`, or a review
request its lead sent back) live in `devops-board.mjs`; the scrum verdict
gates, the peer check and `statusOf` share them.
`knownStatusOf` answers `undefined` for a state the board does not know, so the
dashboard shows `-` without reading an error message.

Only the client closes: `isClosed` (devops-board.mjs) is the client's signature
or a close record with `by: 'client'`. A policy close reads
`closed-pending-on-human-check` and stays listed until the client's push-ok. A
reopen (`reopenGoal`) drops a policy close record into the `reopened` history
event, so the reworked goal shows its working status and can close again. The
push-ok (`clientSignOff`) sets
`archived: true` at once, as does `closeGoal` on a client-signed goal;
`activeGoals` hides archived and closed goals from the dashboard, and nothing is
deleted. The mind map holds no goal nodes (a guard test checks it).

**Demo candidates.** `demoCandidates` lists the sprint's done goals whose merge
report is with the person (`heldByPerson`); the BA may schedule them on the
Sprint Review roster, and every other done goal must be on it. The `status`
word (MCP `autopilot_status`) returns them as `candidates` (`candidatesFor`): all
of them to the loop's BA, and its teams' goals to a BA a team named at Planning
(`analystFor`), for `sprint` or the current sprint; it changes nothing. Every
seat is refused the `close` word (Orchestration records it); only the client's
sign-off closes a goal.

**Team lead brief.** `agents/devops-team-lead.md` is a brief-only file
(`BRIEF_ONLY_ROLES`). `discoverRoles` lists it under `briefs`, never as a role,
so `team-lead` is not in `JOBS` and no seat can be assigned it. `devops_brief`
role `team-lead` serves it through the hook's `roleBrief` (`hooks/brief.ts`, the
one reader; the scripts copy was removed). The lead is the existing `manager`
seat. Its spawn brief carries one line, `leadBriefLine`, that points at the brief
instead of pasting it: `teammateBrief` adds it when the seat is a lead
(`isLead`), and `launchList` gives it to each lead as `read`. The brief names
six core responsibilities (align, support planning and execution, remove
impediments, coach, team health, keep progress visible) and the budget rule:
even budgets (2, 4, 6), up to about 2x expected, past 2x a delay against the
lead. The overrun check-in stays at 1x; the 2x check is sprint 2 work.

**Sprint Planning.** It gates the team's Retrospective and the sprint, not a
goal's done (16.31 table).

## 16.36 One collective sprint

Every team shares one sprint in time. A team works until every goal of the
sprint is done; its own meetings never wait for another team.

**Dailies and refinement all sprint.** `checkOrder` in `devops-scrum.mjs`
needs only the team's own Planning before a Daily Scrum or Refinement; no
review, held or not, stops them. Each team plans once a sprint.

**Review and retro once all is done.** The joint Sprint Review (one a sprint)
is refused while `openSprintGoals` names a goal: one in the sprint not
`done`, or a goal of an allocated team that has not held its Planning yet.
`checkClosing` refuses a retro the same way (`checkSprintDone`), then needs
the joint review after the team's Planning, recording every allocated team
as attending or excused. The roster lists every Done goal. A goal that stays
blocked, or a team that never plans, holds the review; the refusal names the
way out, the client's `meetings` waiver (16.31) for each team, whose retro
then closes its sprint early. `closeSprint` returns the open goals to the
backlog. A sprint closed that way records no joint review and no demos.

**A finished team helps.** It does not plan again or pull backlog goals; it
takes work off other teams' plates through the existing offers, each one
accepted by the seat (`acceptWork`, `work_accept`) before it starts:

| Path | What happens |
|------|--------------|
| Duty | `lendIdle` (each `loop-advance`, or `duty_run` with assign) offers idle seats of a team with its entire work done open work on other teams' goals (`temporaryWork`, 4.1b). The `TeammateIdle` hook (`devops-team-gate.mjs`) refuses a teammate's idle while `dutyPlan` has work for its seat and the client is not satisfied. |
| Reassign | A lead hands over-budget or stalled work to a seat of a finished team (`reassignWork`, `work_reassign`). |
| Daily | A lead reallocates its own seats onto a goal and job at the Daily Scrum (`applyReallocations`). |

**Without the BA.** The BA is shared, so it may be at another team's meeting
or busy. A lead may hold Planning, Refinement or Review without it
(`businessAnalyst` left out). `askAnalyst` then opens a thread on the first
goal discussed (else the team's first goal), from the lead, to the BA the
team named at its Planning, else the loop's BA (`analystFor` with `loopBa`,
which `meeting_hold` passes). Its message lists the goals discussed and
`record.openQuestions`. The BA is asked only as needed: with no open
questions no thread opens, and the record keeps `ba_absent: { ba }`, the BA
who was away. With `record.askClient: true` (the BA is busy) the thread also
asks the client (`ask_client`); it is refused with no open questions. The
thread keeps its `meeting`. Refinement asks on a backlog goal no team builds,
so the meeting's team stands in: `askingTeam` (`devops-roster.mjs`) gives
the permission context its team (`contextOf`, `placeOf`) and `commentOn` its
speaker team. The asking team overrides the goal's team on that thread, so
a review question on another team's roster goal belongs to the asking team:
that goal's own lead is not its lead there. The meeting's lead, the BA (MCP
`thread_reply` takes no `team`), Orchestration and the client reply on it (`comment --thread`); the
opener, and for this thread also those four, resolve it (`resolveOn`, MCP
`thread_resolve`, or `comment --thread T TEXT --resolve`). The dashboard
lists the thread under "Waiting for the client" until the client has
written on it; it then stays off for good, even for a later question on
it, since each meeting asks on a new thread. A seat with open work on the
goal may reply as an assignee but not resolve; another team's lead may do
neither. The record keeps `ba_ping: { to, client, questions, thread }`.
A BA who is named must attend. This is the lead's question, on the board; the
BA's `askClient` text on a sprint report (`signReport`) is a separate channel
that pauses the loop.

**Client desires.** Goals carry the client's desires: `objective`,
`acceptance` and the client's own vision notes (`goal-vision`, source
`client`). Planning, Refinement and Review records keep `desires` for the
goals they discuss (`clientDesires`): the chosen goals, the refined items, and
the roster and new goals.

## 16.37 Lead decision before review, judge check at routing, host review method

**Lead decision.** Every `coder-to-review` waits for its sending team's
decision before a seat on another team acts on it, whether it is unrouted or
sent straight to a named seat. One check, `checkLeadOk`, refuses the action
until `lead_ok` is set: `routeHandoff` runs it, `ackHandoff` runs it for an
addressee on another team, and `sendHandoff` runs it on the goal's latest
review request before a `review-to-qa` or `review-send-back` from another team.
`inboxFor` hides a waiting or sent-back request from such an addressee. A seat
is on the sending team when the board says so (`teamSeats` of `from.team`), not
by the typed `to.team`. A same-team review under Orchestration's busy allowance
therefore skips the decision at ack, inbox and the reviewer's sends, while an
unrouted request still needs it at routing: the allowance already names that
team's own seat as judge, and the lead looks at the work when it is routed.
Only the goal's latest request (`sinceResend`) can be decided or routed; an
older one a newer request replaced is refused (`checkLatestRequest`).
The MCP tool `handoff_lead_decide` (`leadReviewDecision`) records the decision.
The decider is the lead of `from.team` (`teamLead`); when the lead wrote the goal,
another member of the team decides. A seat wrote the goal when it sent an
authoring hand-off, received the researcher's hand-off, or was given a coder
row on the goal in any state, or is listed in the goal's `author_agents`
(`goalAuthors`, shared with the done step's `checkSigner` and the scrum
independence check). `listedAuthors` is the one reader of `author_agents`
(`goalAuthors`, `duty.stakesOn`, closure, threads) and `addAuthor` the one
writer, so the lead, done-step and judge rules read the same authors. A lead
who coded the goal hands the decision on even when the coder sent the request.
No author ever signs or decides on its own work without a client ruling, and
there is no fallback to the lead. The lead decision and both done steps read
the plain `goalAuthors`. When the lead wrote the goal, the decision and the lead
step go to a seat of the team free of the goal (`freeMembers`); the peer step
also leaves out the lead, and the lead step leaves out the peer, so the done
step needs two free seats. When none is free, `checkMember` refuses with the way
out (`lendHint`): Orchestration runs `duty_run` with `signer GOAL` (the word
`duty --signer GOAL [--lend SEAT]`). That calls `duty.lendSigner`, which lends an
idle seat that did not write the goal to its building team through
`temporaryWork`, as a researcher (never coder, so it does not become an author;
never a judging job). `lendIdle` cannot do this: it lends only a goal's stage job,
and judging jobs go to a team that did not write the goal. The lent seat is on
the team by the board (`teamSeats`), and `checkMember` lets it past a team
board's member list, which is fixed when the board opens, through `lentTo`: a
live temporary row on that team for that same goal, so a seat lent for one goal
cannot decide or sign another. A seat that judged the goal (`judgedBefore`,
from `stakesOn`, both now in the board module and shared with duty) is refused
both when it would be lent and when it would sign. `goal_merge`, `goal_done`
and `goal_signoff` read the member list of the goal's building team from the
board when the caller leaves out `team` (`signerMembers`), so leaving it out
never skips the check. The end-to-end MCP test runs it: the author-lead
is refused, Orchestration lends, the lent seat decides and signs the lead step.
Until then the request or goal waits. Any exception,
an author signing its own work, needs a recorded BA or client ruling first. This
is the done step's rule, shared as `checkLeadOrMember` and `checkMember` (`scrum.checkSigner` calls the same
helpers). `approve` stores `lead_ok: {by, at}` and goal history `lead_approved`.
`send-back` needs a reason (the coder's feedback): the request's state becomes
`sent_back`, `lead_sent_back` keeps the reason, and `recordBlame` (the helper
`sendHandoff` uses for send-backs) blames the coder with kind `lead-send-back`.
`openSendBacks` counts that request until the coder sends a new review request,
so the goal cannot be done meanwhile. `inboxFor` shows a waiting request to its
deciders and a sent-back one to its coder.

The decision is its own tool, not `approve`: `approve` is the client's
publication approval, which a lead (`manager`) may never use (`ROLE_DENIED`). The
permission row is `handoff_lead_decide: lead or member`, both read for the
hand-off's sending team (`contextOf` takes `from.team`). `member` is kept
minimal: `rolesFor` grants it only from `ctx.sendingTeam`, which `contextOf`
sets from the board for `handoff_lead_decide` alone, to a seat `teamSeats` puts
on that team. No other row lists it, so it grants no other verb; the tests
check that every other verdict is the same with and without it. The board
check then narrows it to the lead, or a non-author member (decision 6).

**Judge check at routing.** `routeHandoff` takes the duty predicate as
`mayJudge` (the server passes `judgeFor`, as the permission guard does; the
board does not import duty). For a forward judging kind it refuses a seat that
may not judge the goal, under a same-team allowance or a fallback the server
recorded (16.11) by `mayJudgeAllowed`. A
seat whose coder row is done is now refused when routed, not later at its
verdict.

**Host review method.** The server reads the host from the MCP `initialize`
`clientInfo.name` (`hostOfClient`: a registry host named as a word of it, so
`claude-code` is `claude`), else from `DEVOPS_HOST`, which the `seat.setup`
payload recommends; `DEVOPS_HOST` goes through the same word match, so
`claude-code` there is Claude too. When neither names a registry host, the
client name as given is the host, else the `DEVOPS_HOST` value as given: an
unregistered client such as `windsurf` is held to `no host command` exactly
like `DEVOPS_HOST=windsurf`, and its row records `windsurf`. A name as given
is client text, so `hostOfClient` normalises it to a safe id before it is used
or stored: lowercase letters and digits, other runs become one dash, at most
`MAX_HOST_NAME` (40) characters. Nothing is refused; a name with no letter or
digit counts as absent.
The host is the signer's: the server passes its client's host only when it is
bound to the signing seat (`hostOf`). An unbound (Orchestration) server signing
for a claimed seat passes none, since its host is not that seat's, and the
method stays free text. `sendHandoff` records the resolved host on the
sign-off row as `host` (`unknown` when none), so QA and the client see which
host a seat claimed beside its method. Both the client name and `DEVOPS_HOST`
are the seat's own word, at the trust level of `DEVOPS_SEAT` (decision 15): a
seat that names a host it is not on can still sign with that host's method,
but the claim is recorded and can be checked. `sendHandoff` passes
`hostReviewCommand(host)` to `validateHandoff` as `reviewCommand`. On a host
with a command the `security_review.method` must be exactly that command (`/security-review` on
Claude, `/review-security` on Cursor and Grok Build). On a host with none it must be exactly `no host command`
(`NO_HOST_COMMAND`); a host the registry does not name has none. Only with no
host at all (an unbound server, or a client with no name and no `DEVOPS_HOST`)
does the method stay free text.

**Latest request reviewed.** One rule, `reviewGap` (board), says whether the
goal's latest review request lets the goal move on: it must be decided by its
team (`lead_ok`, or sent straight to a seat of that team) and have a
`review-to-qa` after it, in the `sinceResend` window. A newer request that is
undecided, sent back or not yet reviewed blocks `qa-to-security` and
`security-signoff` (`sendHandoff` refuses them, naming the request), keeps
`statusOf` from showing `closed-pending-on-human-check` in `qa`, `security` or
`done` (`heldByRequest`: `testing`, or `in-development` when the lead sent it
back, by `isSendBack`, as decision 2 asks),
and is a `review` gap at the done step (`verdictGaps`). A goal with no request
is not held by it.

**QA before Security.** `sendHandoff` refuses a `security-signoff` unless a
`qa-to-security` for the same item, addressed to the signer or the signer's
team, was sent since the goal's latest review request. `sinceResend` gives that
window, and `openSendBacks` uses the same window. It is built on
`goalHandoffEntries` (which `goalHandoffs` maps), so it honours `judged_from`:
after a reopening or a return to the backlog, a QA hand-off from before does
not satisfy the check.

## 16.38 Meeting minutes

Every held meeting gets a readable minutes document (decision 21), besides the
record `holdMeeting` keeps on the board. `writeDashboard` writes them: it runs
after every board change (`stateChange`, so the MCP `meeting_hold`, the CLI and
autopilot all reach it), and it calls `writeMinutes` with the board it read.
The minutes live in the board's thought folder,
`devops-skill/thoughts/non-final/meetings/<sprint>/<meeting>.md`.

`renderMinutes` (`scripts/devops-minutes.mjs`) reads the board only. Its header
names the kind, sprint, team (hash and the allocation's name), lead,
attendees, the Business Analyst, the minutes used and the times. The analyst is
`present` when the record names `businessAnalyst`, `pinged` when the record
carries `ba_ping` (decisions 19 and 22), `absent` when it keeps `ba_absent` (no
open questions, so no ping), and `not present` otherwise. For a ping the header
names who was pinged (the BA in `to`, the client when `client` is set, or
both), the `thread` and the open `questions`. The kind's record follows, one
section per field: lists of
rows become tables over every key the rows use, other lists become bullets.
Known fields get readable labels (sprint goal, tasks, updates, work done,
demos, retro actions); a field added later still renders under its own name,
so the minutes keep up with new meeting rules without a change here. Last come
the client's desires: the record's own `desires` (`clientDesires`, 16.36),
else, for a kind that keeps none, `clientDesires` over every goal the record
names: objective, acceptance and the client's own words.

Seat text goes through `cell`, the dashboard's escape, shared in
`scripts/devops-markdown.mjs` with `table`. It keeps the text on one line,
turns `&`, `<` and `>` into entities, and escapes `\`, `` ` ``, `[`, `]`, `!`,
`#` and `|`. So seat text cannot open a heading, link, image, code span, HTML
tag or table cell; a bare URL may still be autolinked by the viewer. Markdown
the writer builds itself, such as the dashboard's links to the minutes, is
wrapped in `markup` so `cell` passes it through. The dashboard runs every
seat-written field through `cell`: goal titles, objectives, acceptance,
vision notes, work descriptions, thread topics, deadlock questions and the
loop's pause reason. Held meetings do not change, so
`writeMinutes` rewrites a file only when its text differs; a goal's desires
changing later updates the minutes that name it. Ids are checked before they
become paths. The dashboard's Meetings section lists every meeting, oldest
first, each held one linked to its minutes. One-on-ones are not held through
the board, so they get no minutes file.

**One lead check.** `isLead(holders, agent)` in `scripts/devops-teams.mjs`
answers for a team board (a member with the manager role) and for the seat
records `knownSeats` returns (their `lead` flag). Duty and autopilot import
it; there is no second copy.
