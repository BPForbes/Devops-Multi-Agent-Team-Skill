# The meeting clock and schedule

**Contents**

- [The shared clock: when meetings come due](#the-shared-clock-when-meetings-come-due)
- [Capacity meeting](#capacity-meeting)
- [Log, then attend](#log-then-attend)
- [The meeting brief](#the-meeting-brief)
- [Re-plan](#re-plan)
- [Actual against estimate](#actual-against-estimate)
- [What a retro measures](#what-a-retro-measures)
- [Idle seats](#idle-seats)
- [Holding early](#holding-early)
- [How the clock moves](#how-the-clock-moves)
- [Meeting ids and the schedule](#meeting-ids-and-the-schedule)
- [Booked meetings (S-06)](#booked-meetings-s-06)
- [Helpers](#helpers)
- [Fast lookups (S-08)](#fast-lookups-s-08)

When each meeting of [scrum-meetings.md](scrum-meetings.md) comes due, and what the
clock does while one is.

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

## Capacity meeting

The lead and the BA meet first; coders do not attend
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

## Log, then attend

While a meeting that takes a seat is due, that seat's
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

## The meeting brief

`meeting_brief` (read-only) gives the lead the numbers for one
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

## Re-plan

`meeting_hold` stores the chance to finish on the daily's record.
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

## Actual against estimate

When a seat reports a work item done on the
clock, the item's actual ticks are stored on its work row beside the
estimate in force (the first close wins). `work_complete` also closes an
item that has recorded ticks, at its last tick and adding none; ticks
reported after that (deferred ones) still count, until a `done` report
makes the close final. An item with no recorded tick gets no actual. A
budget with no range takes the measured multipliers once they exist. An
item with a budget gets a z-score: (actual points - TE) / sigma. The
dashboard lists the newest closed items.

## What a retro measures

Each figure stays a placeholder until closed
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

## Idle seats

A seat is fired when it held the clock for 3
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
`clock_advance` lists the seat in `delayed` and fires it in the same step (see
How the clock moves); the dashboard logs the fired seat, its team, its replacement
(same role) and the work handed off.

## Holding early

`meeting_hold` may hold a meeting before it is due only
when each attendee with open work has logged every tick up to its start (ticks
inside a meeting already held for them count). So on day 1 the lead holds
capacity, then planning; a coder with open work reports ticks 1 to 4 first. A
daily is marked for today only and a refinement for this virtual week only, so
an extra refinement is recorded on the board without spending next week's. A
team's second Daily Scrum on the same virtual day is refused.

## How the clock moves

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

## Meeting ids and the schedule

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

## Booked meetings (S-06)

A team lead or the BA books a meeting of any kind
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

## Helpers

A lead may name seats of other teams as `helpers` (typed: `helpers
SEATS` after the other arguments). A helper is listed on the meeting only: it is
never required, never due, takes no clock time, blocks no booking by a clash,
cannot hold the meeting and is never recorded as attended. A helper must be a
seat of another team and never a seat of the booking teams. A subagent may
also ask another team's seat for help on the existing help ladder (step
"other team"); that ask does not make the helper required.

## Fast lookups (S-08)

The schedule is indexed per seat: its meetings
sorted by start with each prefix's latest end, and the notes it still has to
forward. A running server keeps the rows and index for `schedule_due` while
the board, clock and team files they came from are byte for byte the same,
so a write by any process rebuilds them. A repeat lookup costs that
comparison (linear in those files' size) and a binary search. The
double-booking check indexes once per booking. Both are O(log k) once built,
for a seat's k meetings; on 600 random bookings they accept and refuse exactly as a full
scan does.
