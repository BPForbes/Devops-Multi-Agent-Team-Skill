# Scrum meetings

Read this file. Do not paste it into agent prompts.

The **client (human)** is the supreme authority
([client-and-agile.md](client-and-agile.md)). Meetings organise AI work;
they never override a clear client order, and they never change a gate.

Every **authoring** and **judging** team holds its own Sprint Planning,
Daily Scrums, Backlog Refinement and Retrospective. The **Sprint Review
is joint**: one review for the whole sprint, all teams together, hosted
by one allocated lead. The team lead the sprint's allocation names
(the team's manager seat) schedules that team's meetings with
`meeting_schedule` and holds them with `meeting_hold`, recording who
attended, how long it took and what it decided. A scheduled meeting
writes one `meeting.invite`; a held meeting writes one `meeting.summary`
whose action items name seats of that team; a Daily Scrum also writes
one `meeting.update` per developer update. Sprint Review feedback that
names a goal sends that goal back to work. The lead assigns work on
the team with `work_assign`. Orchestration schedules
the first Sprint Planning when it spins up the board
([allocation-research.md](allocation-research.md)). A sprint's meetings
and allocation are read at `devops://meetings/<sprint>`.

| Meeting | When | Timebox | What it records |
|---------|------|---------|-----------------|
| Sprint Planning | start of the sprint, first, once (per team) | 2 hours per sprint week | sprint goal, backlog goals chosen, tasks, the client's desires per goal; Business Analyst present, or asked |
| Daily Scrum | each day, all sprint (per team) | 15 minutes | done / today / blockers; **stress** and **strain**; lead **reallocations** onto higher-priority work; BA present |
| Backlog Refinement | any time in the sprint (per team) | 1 hour per sprint week | upcoming goals clarified, sized (1–13), ordered, the client's desires per goal; BA present (objectives + cost), or asked |
| Sprint Review | once every goal of the sprint is done, every team's; **once for the whole sprint** (joint) | 1 hour per sprint week | BA's attendance and demo roster (ahead); **live demos** of features/improvements via GUI / browser / terminal (bugs optional); AI questions and answers; feedback; new backlog goals |
| Sprint Retrospective | after the joint review, once per team | 45 minutes per sprint week | went well, bottlenecks, at least one agreed improvement; **reproduce** a bottleneck or fix only when proof is needed |

Sources checked against the code (`timebox` in `scripts/devops-scrum.mjs`):
the Scrum Guide 2020 (https://scrumguides.org/scrum-guide.html) gives Sprint
Planning at most 8 hours, the Sprint Review 4 and the Retrospective 3 for a
one-month Sprint (shorter for shorter Sprints), and the Daily Scrum 15
minutes. The per-week boxes above make exactly 8, 4 and 3 hours over 4
weeks, and `scripts/devops-timeboxes.test.mjs` pins that. Capacity and
Refinement are this project's own meetings, not Guide events. The repository
holds no COCOMO constants; the values to use if an effort model is added are
Basic COCOMO from Boehm, *Software Engineering Economics* (1981), as printed
at https://en.wikipedia.org/wiki/COCOMO: effort = a * KLOC^b with (a, b) =
(2.4, 1.05) organic, (3.0, 1.12) semi-detached, (3.6, 1.20) embedded;
intermediate COCOMO uses a = 3.2, 3.0, 2.8 with the same b.

Teams share one sprint. Order: each team's Planning first, once; each team
holds its own Daily Scrums and Refinement all sprint, never blocked by
another team; one joint Review for the sprint, refused until every goal of
the sprint (every team's) is done; then each team's Retrospective, refused
the same way. A team that finishes early does not plan again or pull new
goals: it offers help on other teams' goals (duty loans, the lead's
reassignment, Daily Scrum reallocations), and the seat accepts the work
first. Sprint Planning
is a sprint gate, not a per-goal gate: a goal's done is never refused for its
team's Planning, only the team's Retrospective is (below). Each team runs
its own sprint: its Retrospective is refused unless the team held its
Planning before the joint Review and that Review records every allocated
team as attending or excused, so teams get feedback from each other. The
Retrospective closes that team's sprint; when every allocated team has
held its retrospective, the sprint closes. Unfinished goals return to the
backlog as today. The client may waive this order for one team in one
sprint with `/devops sprint-waive TEAM SPRINT meetings REASON`; the other
sprint gates are in `docs/orchestrator-design.md` 16.31.

## The shared clock: when meetings come due

Seats share one virtual clock, a [day, tick] pair: 15 virtual minutes a tick,
32 ticks a day (9:00 to 17:00), 10 weekdays a sprint, then a new sprint
starts at [1, 1]. One story point is 8 ticks. `clock_status` is the one
source for the day and the sprint; seats quote it and never state a day
themselves.

| Meeting | When on the clock | Ticks |
|---------|-------------------|-------|
| Capacity (per team: its lead and the BA) | day 1, tick 1 | 4 |
| Sprint Planning (per team) | day 1, tick 5 | 16 (2 hours a sprint week) |
| Daily Scrum (per team) | day 1 after planning (tick 21), then tick 1 of days 2 to 10 | 1 |
| Backlog Refinement (per team) | days 3 and 8, tick 2 (once a virtual week) | 4 |
| Sprint Review (joint) | day 10, tick 2 | 8 |
| Sprint Retrospective (per team) | day 10, tick 10 | 6 |

A sprint keeps the calendar it opened with (`calendars` in clock.json): a
sprint that started before the capacity meeting existed keeps planning at
tick 1 and its daily at tick 17, so meetings already held keep their ids.

**Capacity meeting.** The lead and the BA meet first; coders do not attend
and keep working through its 4 ticks (lead 268 working ticks a sprint,
coder 272). `meeting_hold` stores a record the server computes from the
team file seats, never typed by the lead: each seat's working ticks, raw
points R (ticks over 8), the focus factor f (0.8 until a retro measures
it), capacity C = f x R, sigma_C (10% of C until three velocities exist,
then their sample deviation), velocity
(mean and sample sd of the last 3 closed sprints, once there are 3) and
`plan_points` = the smaller of C and the mean velocity. The BA floats
between teams and is not counted in C; a BA wanted by several teams at
once sits in one, and the other leads forward their notes. A goal shared
with another team (R7) counts in each team's plan. Sprint Planning is
refused until the team holds its capacity meeting (or the client waives the
team's `meetings` gate), and stores `commit`: Pr(fits) of the chosen goals
against `plan_points`, the most TE that fits at 85%, and
`below_confidence` when Pr(fits) is under 85% (stored, not refused).
`record.confidence` (0.5 to 0.99) chooses another confidence for that most-TE
figure (`max_te`) and the flag; the per-goal budgets below stay at 85%.
Ranges come from `record.estimates`, else the cold-start range around each
goal's refined points. `commit.budgets` gives each goal its 85% budget
(`capacityFor` over its range, in points and ticks), the corner floor, the
efficiency of the next point (1 at the most a point can buy, 0.5 at the
buffer limit) and `buffer_limit`, past which each point buys under half the
best gain. The capacity brief lists `oversized`: goals whose 85% budget is
more than one coder can do in a sprint (272 ticks, 34 points), to split or
spike. The maths is `scripts/math-engine/` (docs/math-engine.md) (the PERT confidence
tab of the plan).

**Log, then attend.** While a meeting that takes a seat is due, that seat's
`work_accept`, `work_hours` and `clock_report` are refused; finishing and
judging work already taken (`work_complete`, `goal_*`, hand-offs, threads)
stays open so the day 10 review never deadlocks. A team's meeting takes that
team's seats only: another team's seats keep working. The joint review takes
every seat. The gate keys on the bound seat; on an unbound server `work_accept`
keys on the seat it names, and the rest count every due meeting. `clock_status`
lists each due meeting's items of concern: blockers and work done since the
last daily, unsized and split-or-spike goals for refinement (an item whose
range has sigma/TE above the split cutoff is flagged), done goals for the
review, and for the retro the team's closed items with their z-scores. The
clock stores who attended each meeting, by hash.

**Brief.** `meeting_brief` (read-only) gives the lead the numbers for one
meeting: its items of concern and, by kind, the capacity preview, the
candidate goals with a suggested budget each, work over budget, the split
cutoff, or the measured figures. It takes a meeting id (board or clock), or
a kind and a team. It changes nothing, adds no gate and no tool waits on it.
A teammate reads these figures and does not recompute them: split or spike a
wide item, re-plan the widest open item when the daily chance to finish
falls, read z-score outliers first at review, and feed measured ratios back
at retro. The coder reads its item's budget, TE and sigma; the reviewer the
z per closed item; QA and the BA the chance to finish. A seat that reports
an estimate sends a validated `work.estimate` envelope (`work_estimate`);
the brief reads the stored points.

The daily brief gives `finish`, `{ percent, z }`: the chance in percent
(one decimal) that the team's open work fits the capacity left, phi(Z), with
Z (two decimals) = (K - R) / sqrt(sum sigma^2 + sigma_C^2). `chance_to_finish`
repeats the percent. K is f times the seats' working ticks left over 8: the
record's seats, minus the meetings still ahead, read from the clock position
the server passes. With no clock or no seats in the record, K falls back to
the held record's plan points less the points already done (else the capacity
preview when seats are given). R is the sum of TE over the team's open work
with a budget. rho is the measured
correlation after 3 sprints, else 0, the same rule as the planning commit.
`finish` is null with no capacity or no sized item (Z is also null when there
is no spread).

The review brief is the one joint review: it lists every item closed in the
sprint, all teams, each with its team, actual, TE, sigma and z (the retro's
scores) and a band: z above 1 is `needs-attention`, z below -1 is
`going-well`, otherwise `on estimate`; an item with no sigma or no estimate
has no z and the band `no spread`.

The planning brief adds `mvt_point`, `efficiency`, `past_stop` and
`set_budget` to each sized goal. The goal's range is the estimate given at
Sprint Planning (kept in the planning record as `estimates`), else the cold
start around its points. `set_budget` is the sum of the budgets set on the
goal's work rows, in points; `efficiency` is read there, and `past_stop` is
true when the set budget is above `buffer_limit`: a set budget far below the
estimate has a low efficiency too, but it is not past the stop. With no
budget set, `efficiency` and `buffer_limit` come from the budget the
planning meeting stored, else from the range at the 85% budget, about 0.585
for any single range, so `past_stop` is false. `mvt_point` is searched
between the 50% budget and the 85% budget, then in [0, buffer_limit] when
that window holds none, and is null when neither does. A flat range
(low, likely and high equal) is a certain size: its budget and buffer limit
are that value and `mvt_point` is null.

A daily brief also lists `open_blockers`: every open blocker on the team's
work or goals, noted, raised or parked, with its item, goal, the seat that
noted it and the reason. The lead raises the noted ones at the daily
(`blocker_raise`). Both lists put the costliest first: `cost` is the item's TE
times `gate_chance`, the chance it gates another team. That chance is 0 when
no other team is `waiting` (it builds an open goal that depends on the
blocked goal, shares it, or handed work on it to the team), else 1 less the
team's chance to finish. An item with no estimate has a null cost and comes
last.

**Re-plan.** `meeting_hold` stores the chance to finish on the daily's record.
The next daily brief returns it as `previous_chance`; when the chance fell,
or is under 85% with no previous one, `replan` names the team's open item
with the widest sigma. `open_items` gives each open sized item its budget in
points, TE and sigma, widest first.

The refinement brief's `widest_first` is the side work an idle seat takes
(backlog goals in no sprint, and ideas not decided), widest sigma first and
unsized ones last. Before planning is held, the planning brief's
`commit_preview` is the commit block for the team's open goals: Pr(fits), the
most TE at 85% and rho. The retro brief also lists `far_from_peers`.

The daily's `finish` counts each open item's expected points left: its TE less
the ticks already logged on it, never below zero. That applies while the
capacity left comes from the clock.

**Actual against estimate.** When a seat reports a work item done on the
clock, the item's actual ticks are stored on its work row beside the
estimate in force (the first close wins). `work_complete` also closes an
item that has recorded ticks, at its last tick and adding none; ticks
reported after that (deferred ones) still count, until a `done` report
makes the close final. An item with no recorded tick gets no actual. A
budget with no range takes the measured multipliers once they exist. An
item with a budget gets a z-score: (actual points - TE) / sigma. The
dashboard lists the newest closed items.

**What a retro measures.** Each figure stays a placeholder until closed
work can replace it, and is labelled `placeholder` or `measured` with what
it needs and has:

| Figure | Placeholder | Measured from | Needs |
| --- | --- | --- | --- |
| Focus factor f (per team) | 0.8 | delivered points over raw points R, mean of the last 3 sprints | 1 sprint with a capacity record |
| sigma_C (per team) | 10% of C | sample deviation of the last 3 velocities | 3 closed sprints |
| rho | 0.3 | sum(S^2 - n) / sum n(n - 1) over sprints, S the summed z-scores of a sprint's n items | 3 sprints with 2 items or more |
| Range multipliers | 0.7 and 1.75 | 10th and 90th percentile of actual over likely | 8 closed items |
| Split cutoff | 0.35 | 75th percentile of sigma/TE, at least 0.25 | 8 closed items with a given range |

The retro record stores them (`measured`) with the team's per-item
z-scores and the items more than 2 sigmas from their estimate. Capacity,
planning, refinement and new budgets read the measured values once they
exist. Once rho is measured, the commit chance uses it: the items' variance
is (1 - rho) * sum(sigma^2) + rho * (sum sigma)^2. Until then no correlation
is applied.

**Idle seats.** A seat is listed for firing when it held the clock for 3
ticks and showed no activity for as long. Logging or finishing work,
comments, threads and hand-offs each mark the seat active, so a seat that
is asking or circling back is not idle. A bound seat (`DEVOPS_SEAT`) also
renews its mark with any tool call in its session (`PostToolUse`) and any
write tool of the server (read-only tools write nothing), so a long turn of
work is not idle. The stop hook renews
it too: each turn a seat ends (`Stop`, `SubagentStop`) marks it and records
its tokens and active time in `.devops/effort.jsonl`. A seat that only
reasons is covered by its open turn: `UserPromptSubmit` and `SubagentStart`
open one, `Stop`, `SubagentStop`, `StopFailure` and `SessionEnd` close it.
While a turn is open the seat may be silent for 12 ticks, not 3; the bound
frees the clock from a turn that crashed or was interrupted.
The clock only lists the seat, with the payload (`seat`, `kind`,
`reason`, `order`); the BA sends it with `seat_fire`, and the dashboard
logs the fired seat, its team, its replacement (same role) and the work
handed off.

**Holding early.** `meeting_hold` may hold a meeting before it is due only
when each attendee with open work has logged every tick up to its start (ticks
inside a meeting already held for them count). So on day 1 the lead holds
capacity, then planning; a coder with open work reports ticks 1 to 4 first. A
daily is marked for today only and a refinement for this virtual week only, so
an extra refinement is recorded on the board without spending next week's. A
team's second Daily Scrum on the same virtual day is refused.

Orchestration moves the clock with `clock_advance`. A tick passes only when
every seat with open work has reported it (`clock_report`, lockstep); idle
seats never hold it. The clock stops at every due meeting: the team lead
holds it with `meeting_hold`, which marks the clock's meeting held, or the
client waives it (`/devops clock-waive MEETING|due REASON`), and a waived
meeting takes no time. A held meeting's ticks pass once, as the clock crosses
them, and bring every seat to the present; they are clock time, not working
ticks. While the client sits in a meeting (`/devops clock-join MEETING`,
then `/devops clock-leave`) the clock does not move. While a meeting is due a
seat can neither report work nor accept new work. A seat holds the clock
while it has not finished the current tick; once the rest of the team has
worked (or waited, idle) 3 ticks past that tick, the seat is returned as
`delayed`, with the fire payload of a firing. The `clock-advance` word fires
the seat itself, on the Business Analyst's payload (the BA is the sender), and
a replacement under a new hash takes its place; no `fire` word is needed. A
stalled Business Analyst is not fired: it is raised to the person.
Each activity mark sets the seat's lease, `lease_expires_tick`, 3 ticks past
the mark. A
report records work from where the seat left off and stops before the next
meeting or one day ahead of the clock; the ticks that do not fit come back
as `deferred`, and a `done` with ticks deferred leaves the item open until a
later report records them. A project with no clock file has no clock gates:
`meeting_hold` and `clock_report` do not start one there. A sprint whose
retros close it keeps its calendar until the clock leaves that virtual
sprint, so the held retros' ticks still pass; a sprint allocated after day 1
tick 1 joins the clock at the next virtual sprint. At a sprint rollover the
unfinished items come back as `carry` for the next Sprint Planning.

### Meeting ids and the schedule

A clock meeting has an `id`, `meeting-` and 6 hex (`meeting-3f9a21`; every id
is a hex, see [role-identity.md](role-identity.md)), and a
`slot`, the older `s1-d3t2-refinement-team-ab12cd` form. Every word and tool
that takes a meeting (`clock-waive`, `clock-join`, `schedule_skip`,
`schedule_forward`) accepts either for one release; records are written under
the id, and older `clock.json` files with slot keys still read as held or
waived. The schedule (`schedule_status`, `schedule_due`, and the `due` and
`next` rows of `clock_status`) is derived on every call from the board, the
rosters and the clock; only `held`, `waived`, `skipped`, `forwarded` and
`booked` are stored. The BA and QA attend one team at a time at the dailies (rotating by
day) and both attend the joint review; the other leads forward their notes by
tick 32 of the day (`schedule_forward`; typed: `/devops schedule-forward
MEETING [NOTE]`). The note text (at most 2000 characters) is stored with the
`forwarded` fact, and `schedule_due` shows it under `notes`, fenced as
untrusted, to the seats it was owed to, for the rest of the sprint; sending
again without text keeps the earlier note. A note not sent by then shows as
`overdue` and does not stop the clock. Planning, refinement and retro are
unchanged.

**Booked meetings (S-06).** A team lead or the BA books a meeting of any kind
with `schedule_book` (typed: `/devops schedule-book KIND TEAM DAY TICK SUBJECT
USERS [TICKS] [with TEAMS]`): the teams, the attendees (agent hashes on those
teams' rosters, from the team files and the board's allocation), the goal or
work item it is about, the day and tick, and its length (the kind's, unless
given). The schedule tools show that goal or work item as the row's `subject`.
A booking in the past, across the end of a day, with a seat off the
rosters, or over a meeting an attendee already has is refused. When it is due
it stops the clock like the calendar's meetings and only its attendees sit
in it; the booker or an attendee holds it with `schedule_hold`, or the person
waives it. Circle backs are threads, not bookings.

**Helpers.** A lead may name seats of other teams as `helpers` (typed: `helpers
SEATS` after the other arguments). A helper is listed on the meeting only: it is
never required, never due, takes no clock time, blocks no booking by a clash,
cannot hold the meeting and is never recorded as attended. A helper must be a
seat of another team and never a seat of the booking teams. A subagent may
also ask another team's seat for help on the existing help ladder (step
"other team"); that ask does not make the helper required.

**Fast lookups (S-08).** The schedule is indexed per seat: its meetings
sorted by start with each prefix's latest end, and the notes it still has to
forward. A running server keeps the rows and index for `schedule_due` while
the board, clock and team files they came from are byte for byte the same,
so a write by any process rebuilds them. A repeat lookup costs that
comparison (linear in those files' size) and a binary search. The
double-booking check indexes once per booking. Both are O(log k) once built,
for a seat's k meetings; on 600 random bookings they accept and refuse exactly as a full
scan does.

## Daily Scrum: stress, strain and reallocation

Each developer's update still covers done, today and blockers. In
addition the lead and Business Analyst record:

- **stress** — open load on high-priority goals (priority 1 first): which
  goals, points still open, seats still on them.
- **strain** — higher-priority goals delayed or blocked while
  lower-priority work still has seats.
- **reallocations** — the lead's moves: which agent leaves which work and
  joins which higher-priority goal or job, and why. The BA notes cost
  (deferred scope, seat-time). Free-text reallocations (a `to` and a
  reason, with no goal and no job) are record-only: they stay on the
  meeting record and do not move board work. Only a reallocation that
  names both a goal and a job moves board work: the seat is assigned
  that job (its id lands on the move as `work`), and the open work it
  leaves, named by its work id in `from`, is released.

Only the team lead decides a reallocation; the BA does not veto it.

## Bug flow: from the Daily Scrum to the board

1. **Raise it at the Daily Scrum.** Whoever finds a bug raises it with
   the team at the next Daily Scrum. The team discusses it, and the record
   keeps it under `bugs`: the finder's agent hash, a title, how the code
   behaves now (`behavior`), how it should behave (`expected`), the
   possible solutions (one or more) and code snippets, and the goal it
   touches when there is one.
2. **The BA reports it to the client.** The BA, attending that standup,
   contacts the person through Orchestration with a bug report
   (`bug_report`, a `bug.report` envelope): the issue, the reason for the
   report, the proposed solution(s), the files, lines and code snippets,
   an easy-to-read explanation and the plan of attack. Report:
   `bug_to_person`.
3. **The client decides.** The person types
   `/devops bug REPORT fine` (the behavior is fine; nothing more happens),
   `/devops bug REPORT fix N` (use proposal N) or
   `/devops bug REPORT fix YOUR ALTERNATIVE`. Only the person may answer.
   Report: `bug_fine` or `bug_fix`.
4. **The team lead makes the issue.** From the BA's report and the
   client's choice, the team lead adds the issue to the board
   (`bug_issue`): a backlog goal of kind `bug` with the issue draft
   (`issue_draft`: title and body opening with the work item,
   `Work item: goal-<hex> (bug)`, then the explanation, now/expected, the
   client's fix, the plan, files, lines and snippets) and the client's
   choice (`client_feedback`). Filing that draft as an issue in the
   project's repo is the team lead's job, outside the board and outside
   this branch; the board never files it. Report: `issue_drafted`.
5. **The team lead records the real issue.** Once filed, the lead records
   its number (`bug_filed`). A real issue is titled `#<number>
   <description>`: the bug goal and its draft take that title, the goal
   keeps the number (`issue`), and the goal the bug touches lists it
   (`bug_issues`). A title without the number and a description, or a
   body that does not name the work item hash, is refused. The work item
   stays of kind `bug`. A listed issue stops counting as a reported bug
   once its bug goal is done.
6. **The team lead assigns it, without overworking the team.** The lead
   may give the bug goal to a seat at once (`assign`), or leave it in the
   backlog for planning. Work that would take a seat past three open
   pieces (assigned or accepted; `OPEN_WORK_LIMIT`) is **held** and goes
   to the team's BA (a `load` ping in `devops://reports`), who checks it
   against the client's objectives (`work_decide`): approve gives it to
   the seat, decline drops it with a reason. When the BA cannot decide,
   it asks the client through Orchestration (`ask`, a load report); the
   person answers `/devops load REPORT approve|decline [REASON]`. Until
   then the seat does not see the work. This holds for any assignment,
   not only bugs.

While the client's fix is open, the bug counts as a reported bug on the
goal it touches, so the BA does not sign that goal (see the chain below).

## Demo vs reproduction (live surfaces)

([client-and-agile.md](client-and-agile.md), Show live):

- **Sprint Review** → **demo** Done features / improvements (bugs
  optional) on GUI / browser / terminal.
- **AI ↔ AI** on a concrete feature, bug, finding, or blocker →
  **reproduce** it live (`/repro` for failures) so the other seat sees
  the behavior; cuts questions.
- **Daily Scrum, Planning, Refinement** → **no** reproduction by
  default (status and planning talk). Reproduce only if a seat is stuck
  on a specific failing item in that meeting.

## Sprint Review (joint, all teams)

One Sprint Review per sprint. All teams attend. The Business Analyst
**prepares ahead**:

1. **Attendance** — which agent hashes will attend (every team that has
   Done feature or improvement work should send a demoer). A team attends
   when one of its seats is in the attendance; a team that cannot attend
   is listed in `excused` as `{ team, reason }`. The held review records
   both (`teams`, `excused`).
2. **Demo roster** — who demos which Done goal, and which **surface**
   (GUI, browser, terminal, other). **Bug fixes are not required** in
   the demo; **features and improvements should** be demoed live.
   Every AI seat that can demo does so. The roster lists **every** Done
   goal of the sprint; a bug fix is listed with kind `bug` so it skips
   the demo. A goal the person holds for sign-off may be added to the
   roster but is not required there. The board refuses a roster that
   leaves another Done goal out.
   A goal the client marked Done past missing Review, QA or Security
   checks is listed as Done. The roster does not show those checks as
   passed; the risk record on the goal says they were skipped.

**Team schedule.** Meetings look at a team as a whole by its team hash.
The board keeps a joint table for the sprint (`teamSchedule`, read at
`devops://meetings/<sprint>` as `schedule`): for each team hash, its lead,
the goals it builds and judges, the tasks it planned at Sprint Planning and
its demos. A held Daily Scrum records its team's row (`schedule`); the
Sprint Review records every team's. A single seat, such as the demoer, is
still named by its own agent hash.

During the review:

- Demoing teams **run** the rostered work live on the named surface
  (not only describe it).
- Other AI seats **ask questions**; demoing teams **answer**. When the
  answer is about a concrete behavior, **reproduce** that step live
  instead of only explaining in prose. Questions and answers are
  recorded on the meeting (`questions`) and kept for later refinement.
- Feedback and new backlog goals are recorded. A goal added here
  states its client `objective`, its `acceptance` criteria, its
  `priority` (1 is first) and its `owner` team. The board refuses one
  that omits any of those. Refinement still accepts objective,
  acceptance and owner when they are supplied; priority is required
  there already. A new approach after a denial still requires only
  objective and acceptance; priority and owner stay optional on that path.

## Sprint Retrospective (per team)

After the joint review. Talk is enough for most went-well / actions
items. When a bottleneck or agreed improvement needs proof, the seat
that owns it **reproduces** the failing or fixed path live so the team
does not argue from memory. Record what was shown with the actions.

## Daily Scrum (no repro by default)

Done / today / blockers, stress, strain and reallocations only. Do not
run live reproductions in the standup unless a single concrete failure
is blocking the day and a 30-second terminal or browser run clears it.

## Done: the sign-off chain; client decides last

A goal goes Done through an ordered chain of signatures, each recorded
on the goal (`signoffs`, plus a `<step>_signoff` history event). Every
step's signer runs two words, in order: **merge-ok**, then **done**,
which promotes the goal to the next signature. A signer who rejects the
work runs **merge-deny** with a reason instead. A role's approval is its
sign-off: merge-ok and done are recorded as that role's signature.

**Each seat types the command.** A seat types `/devops merge-ok GOAL`,
`/devops merge-deny GOAL REASON` or `/devops done GOAL` for its own step
(the BA's first `done` adds `--demoer AGENT` and `--meets`). The hook runs it on the board as the seat the
session was bound to (`DEVOPS_SEAT`, and `DEVOPS_TEAM`) through
`scripts/devops-chain.mjs`; Orchestration routes the data from there. The
same steps are the `goal_merge` and `goal_done` tools. A seat's typed
word never grants a push: only words the person types (the composer
origin) do, and a seat session without `DEVOPS_SEAT` is refused.

**Signature envelopes.** Every signature item is one `chain.signature`
envelope (`docs/schemas/envelopes.schema.json`, `Signature`) in the
board's `signatures`: merge-ok and merge-deny (`ok`, `deny`), each done
(`signed`), the BA's scan (step `scan`), Orchestration's merge report
(step `report`, signer `orchestration`) and the client's decision (signer
`client`). The goal's `signoffs`, `reviews` and `scans` point to their
envelope (`sig`). Envelopes stay when a goal is reopened.

**The BA scans as needed.** Every merge-ok pings the goal's Business
Analyst (the one the building team named at Sprint Planning): the ping is
recorded on the goal (`pings`, a `ba_pinged` history event) and listed
under `baPings` in `devops://reports` until the BA scans that step.
merge-ok does not wait for a scan. The BA scans what is being merged when
it sees a need, checking that it matches the client's intentions
(`goal_scan`): `ok`, or `hold` or `deny` with a reason. While the BA's
latest scan of the step holds or denies it, merge-ok on that step is
refused; a later `ok` scan lifts it. A scan never reopens the goal
(merge-deny does), and the BA signing its own step pings no one. The
client's push-ok is not held by a scan.

1. **Peer**: when a member believes the goal is done, it looks for
   another member of its own team first (team members work on the same
   thing), and asks Orchestration only when none is free. The verifier
   wrote none of the goal, is not the lead, and acts under the building
   team's hash (and is on the team board's member list when the team has
   one). The goal has passed security; a later send-back voids the
   verification.
2. **Team lead**: the lead signs under the same Security and independence
   rules as before, and only after a current peer verification. If the
   lead worked on the goal, another member of the team (not the peer)
   signs this step instead. The goal becomes `done` (team Done), and a
   done report is filed as `awaiting_ba`. `goal_signoff` is this step's
   done on its own.
3. **BA, first signature**: when a worthy item (a feature or an
   improvement) meets the client's expectations and can be demoed on the
   sprint's **scheduled** Sprint Review. The goal must state its objective
   and acceptance criteria, and the BA confirms the goal meets them, by
   task (`meets`); the check is recorded (`expectations`). The signature
   records the demo entry (`kind`: feature or improvement; the demoer's
   agent hash; optional `surface`). Report: `ba_signed`. The BA is the one
   the building team named at its Sprint Planning.

   **Signing a bug goal** (`kind: bug`). A bug has no demo. When fixing
   it is the client's objective (the goal states its objective and
   acceptance criteria), the BA signs it against them (`meets`). When it
   was found during development (no client objective), the seat that
   signed the lead step first raises it to the BA with a reason
   (`/devops raise GOAL REASON`, `goal_raise`); the raise is recorded
   (`raised`) and pings the BA, and the BA's signature carries it.

   **An unfixed reported bug is not signed.** Only reported bugs count: an
   issue in the project's repo that the goal lists (`bugIssues` at
   Refinement or Sprint Review, stored as `bug_issues`), a bug found in
   discovery (QA's triage hand-off on the goal that is not done; see
   `/triage`), or a bug report on the goal the client had fixed whose bug
   goal is not done. While one is open, the BA's merge-ok or done is
   recorded as **merge-deny** with the reason `bug fix needed` (and the
   bugs). The goal reopens and goes back to the **backlog** (out of the
   sprint) until the bug is fixed, and the coders are told through a
   `bug fix needed` thread on the goal in their inbox. The goal records an
   issue draft (`bug_fix.issue_draft`) the team lead may file in the
   project's repo, and the fix is planned like other work. The same holds
   at the BA's second signature. QA signs before the BA, so this is rare.

   **BA override for a big matter.** The BA may sign over open reported
   bugs when the matter is big enough: merge-ok and done with
   `--override REASON` (`override` on `goal_merge` and `goal_done`). The
   reason is required and the signature envelope records it with the bugs
   it signs over (`override: { reason, bugs }`).
4. **Orchestration prepares** (`report_prepare`): Orchestration starts the
   merge presentation for the reports the BA signed. Report: `preparing`.
5. **BA, second signature**: while Orchestration prepares the merge
   presentation. Report: `to_orchestration`.
6. **Merge report** (`report_forward`): Orchestration delivers the big
   picture: the real branch, how the work fits the overall design, the
   implementation summary and the risks. Report: `to_person`.
7. **Client** (the person only): `/devops push-ok REPORT...` (or
   `merge-ok`, `done` with report ids) approves the named merge reports,
   signs their last step, and grants one push of the current tree through
   the push gate. Report: `approved`. When that push happens, each named
   report records who pushed it, when, and the tree (`pushed_by`,
   `pushed_at`, `pushed_tree`). An item is judged on its own: unrelated
   reports, denied or unsigned, never block it. Only a goal it depends on
   (`depends_on`, set from `dependsOn` at Refinement or Sprint Review) can:
   a dependency that is denied or not yet approved refuses the approval
   and grants no push. The person may add `--risk REASON` (quote it when
   it has spaces), and `--goal GOAL` for a goal the lead cannot mark Done
   because Review, QA or Security has not handed it on. That writes a risk
   record — who (the client), when, which checks or which dependency were
   skipped, and the reason — on the goal, on the merge report, and in a
   `chain.signature` envelope (`verdict: skipped`, via `recordSignature`).
   A skipped check is never stored as a pass in verdicts, the report, the
   demo roster or the merge report. `--goal` alone records the risk and
   grants no push; the lead may then sign. A seat (`DEVOPS_SEAT`, including
   `merge-ok` and `done`) cannot pass `--risk`. A bare push-ok (or chat `push`) naming no report
   is refused while merge reports wait for the client: it must name the
   ones it approves. With no report waiting, the bare word still grants
   the push (the client override) and approves nothing.
   `/devops merge-deny [REPORT...] REASON`
   withdraws the push grant and sends the reports (all waiting ones when
   none is named) back to the BA. Report: `denied`.
8. **New approach** (`report_new_approach`): after a denial the BA, on
   standby, asks the client why if the reason is unclear, then turns the
   feedback into new backlog goals (objective, acceptance criteria,
   optional priority and owner), linked to the report (`from_report`) and
   carrying the client's reason (`client_feedback`). Report: `reworked`.
   The BA notes the feedback on the mind map (`mindmap_note`); the
   Researcher still builds and structures the map.

**IMPORTANT: virtual history into real history.** The client's approval
(push-ok, merge-ok or done naming merge reports) is what allows the
virtual history of those items (side worktrees, `local/` refs, review
threads) to move into real history. When it moves, the PR branch the
person sees and reviews carries **compressed** history: keep-commits only,
everything else folded ([virtual-git.md](virtual-git.md), step 6). The
temporary virtual-git branches (listed in the merge plan's `side`) are
deleted only **after** the person merges the real PR: Orchestration runs
`node scripts/devops-chain.mjs merged --base <base> REPORT...`, which
refuses until each pushed tree is on the base, records the merge
(`merged_at`, `merged_by`) and then deletes them. No seat merges a PR.

**merge-deny and reopening.** QA, Review and Security send work back with
their existing send-back hand-offs, which carry the reason. On the chain,
merge-deny by a step's signer reopens the goal: it returns to
`in_progress` (to the backlog when denied for an unfixed bug), its verdicts and signatures start over, and its live report
becomes `reopened`. Any feedback can reopen a goal: the building team's
BA (for example after Sprint Review feedback) or the client may deny any
step, even on a Done goal. A Done goal that is reopened is flagged
`needs_client_review`: the BA asks Orchestration to have the client review
the recommendations. Where an AI recommendation conflicts with the
client's, the client's most recent feedback stands. The BA follows up on
the reason for every denial; any seat that needs clarification asks
through a board thread or a hand-off.

The lead's Done is a **team** Done, not the client's final word. The
client's typed `/devops push-ok` (or chat `push`) on the exact tree is the
real final sign-off before a push, and it is final even without QA PASS
or Security CLEAR ([qa-publish-policy.md](qa-publish-policy.md)). If the
client ordered the work without seat sign-offs, do the work and record
the override under `devops-skill/thoughts/non-final/`; do not stall the
meeting process against that order. The board's client step comes only
after the BA's two signatures; it never replaces them
([client-and-agile.md](client-and-agile.md)).

Only the lead holds a meeting, attendees are agent hashes (the BA's
hash among them when named as `businessAnalyst`), and a meeting that runs
past its timebox is refused. The BA is shared and may be busy: a lead may
hold Planning, Refinement or Review without it. When the meeting lists
`openQuestions`, the board opens a thread to the BA on the first goal
discussed; with none, it only records the BA as absent. With `askClient:
true` (the BA is busy, and only with open questions) the thread asks the
client too, listed on the dashboard under "Waiting for the client" until
the client answers on the thread (`/devops comment --thread T TEXT`, add
`--resolve` to close it). The meeting's lead, the BA and Orchestration can
reply to and close that thread too, even on a backlog goal no team builds.
Planning, Refinement and Review records keep `desires`: each discussed
goal's objective, acceptance and the client's own vision words.
