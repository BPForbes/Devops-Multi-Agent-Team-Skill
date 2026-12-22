# The sprint loop: sprints until the requested work is done

**Contents**

- [1. A sprint ends](#1-a-sprint-ends)
- [2. The Business Analyst signs the report](#2-the-business-analyst-signs-the-report)
- [3. The client signs off](#3-the-client-signs-off)
- [4. The next sprint, on its own](#4-the-next-sprint-on-its-own)
- [5. When the loop pauses](#5-when-the-loop-pauses)
- [6. Hands off, and when the person steps in](#6-hands-off-and-when-the-person-steps-in)
- [7. Brief time notes](#7-brief-time-notes)
- [8. Limits the client sets](#8-limits-the-client-sets)
- [9. A word that does not answer](#9-a-word-that-does-not-answer)
- [10. Blockers](#10-blockers)
- [11. Packages](#11-packages)

Read this file. Do not paste it into seat prompts.

After the first sprint is allocated ([autopilot.md](autopilot.md)), sprints
follow one another on their own, in the background, until every goal the
client requested is done on the board. The loop has no sprint limit unless the
client sets one. It pauses whenever the team needs the person (section 5), and
at high `sprints` strictness it pauses after every sprint too. The Business
Analyst sits in every team's meetings to keep the leads and their teams on
the client's vision (when the clock runs, the BA and QA attend one team's daily at a
time; see "Meeting ids and the schedule" in meeting-clock.md). Rules: `scripts/devops-loop.mjs`. State:
`.devops/loop.json` (local). `loop_status` shows it.

## 1. A sprint ends

A sprint closes when every team has held its Sprint Retrospective. Its
unfinished goals go back to the backlog, and the Sprint Review has already
put the client's feedback there as new goals
([scrum-meetings.md](scrum-meetings.md)). The meeting that closes it files
the **Orchestrator's sprint report**:

- the goals done, and those the client approved;
- the goals that went back to the backlog;
- the Sprint Review's feedback and new goals;
- the retrospectives' actions;
- how many goals the next sprint can draw on.

`loop_advance` files it too, if a sprint closed without one.

## 2. The Business Analyst signs the report

The BA signs with `loop_report_sign`, adding its view of how the vision was
carried out (`notes`). The report is not signed while a check is failing
(section 5, `checks-red`). When the execution of the vision is unclear, the BA
asks the client (`askClient`), and the loop **pauses** until the client
answers.

## 3. The client signs off

The client signs off on the BA's work through that report:

- `/devops satisfied [NOTE]` says the work is accepted. No further sprint
  starts. The loop ends once every team is at p = 1 and main holds every
  pushed head; it waives no goal's signature. Until then `loop_advance` waits
  with `team-open` and names the teams in `teamsOpen`; sign their goals with
  `/devops push-ok`. It is refused while a check is failing.
- `/devops continue [ANSWER]` answers the BA's question and lifts the pause.
  Orchestration then runs `loop_advance`.

Only the person can type these; a seat that tries is refused. The loop does
not wait for the client between sprints unless it is paused, or `sprints`
strictness is above 66 (section 6).

## 4. The next sprint, on its own

Once the BA has signed, the loop moves on at once, with no further step:

1. **Draft:** the next sprint is drafted from the backlog: every unfinished
   goal (it keeps its scope and the client's fields), every goal from review
   feedback or the client's new approach, and the tasks deferred before.
2. **Allocate:** with no question for the BA, it is allocated at once.
   Otherwise it waits for the BA to steer (`autopilot_steer`), for example
   to choose the owner of a task that spans modules, and Orchestration then
   runs `loop_advance`.
3. **Teams carry over:** each module's team keeps its team hash and the seats
   whose job is still needed, its lead first. Seats are added for new load
   and retired when the load drops, and a module with no work this sprint
   retires its team. A goal's open work from the sprint before is closed
   (`carried`), so no seat holds it twice.
4. **Launch:** the launch list names the new seats to spawn and the retired
   ones to stop. Carried seats go on with their context.
   With agent teams on, spawn the `team` plan instead: one teammate
   per team, at most 5, and teams past the cap when a slot frees
   ([autopilot.md](autopilot.md) section 6).

**Progress.** `loop_status` gives each team's `progress`: `p` is its goals
with the client's signature over the goals allocated to it, `finished` at 1,
and `p` is null when nothing is allocated. `open` lists the teams below 1.

**Seats lent between teams.** `loop_advance`, `duty_run` and `clock_advance`
return `moves`, and `loop_status` the ones still running. For each: end the
seat's subagent on `end.team` and start one on `start.team` in `start.job`.
With agent teams on, the teammates do this from their own entry. Each lend is
a `seat-lend` hand-off the receiving lead acknowledges
([handoff-payloads.md](handoff-payloads.md)). A move with `returned` brings the
seat home. A lead is never lent, nor a seat whose own team has work left.

## 5. When the loop pauses

**A seat going in circles.** When one seat is refused the same way three
times in a row, `loop_advance` answers `replan` and names the seat, the word
and the error: its lead gives it a new plan (`rework_escalate`, or the work
is reassigned). This happens at most twice. The third time the loop pauses
as `repeating` for the client.

| Pause | Why | Lifted by |
|-------|-----|-----------|
| `ask-client` | the BA asked the client about the vision | `/devops continue ANSWER` |
| `nothing-left` | the requested work is done: the backlog is empty and nothing was deferred | `/devops satisfied`, or new goals and `/devops continue` |
| `no-progress` | 2 signed sprints in a row finished no goal | `/devops continue` (after you steer the work), or `/devops satisfied` |
| `sprint-end` | `sprints` strictness is above 66, so the person starts each sprint | `/devops continue` |
| `repeating` | one seat was refused the same way three times in a row, and its lead already replanned twice; the report names the seat, the word and the error | change what the seat is doing, then `/devops continue` (earlier refusals no longer count and the replans start again) |
| `limit` | the loop reached the sprint limit the client set (`sprintLimit` on `autopilot_draft`; none by default) | `/devops continue` (10 more), or `--more N` |
| `budget` | the closed work of a sprint took more ticks, over every seat (seats working one goal at the same time are charged once), than the 85% goal budgets planning stored; the pause carries the budget and what was spent | `/devops continue` accepts that sprint's overrun once |
| `retry-limit` | a step was retried past `retry.limit` (3 by default, `config_set retry.limit`); the report names the step | fix the cause, clear the step with `retry_step` and `done`, then `/devops continue` |

`--more N` on a `continue` also caps a loop with no limit at N more sprints.
A loop file written before this change keeps the limit stored in it.

While a sprint runs, the loop also waits with `seats-missing` (and the
teams and roles in `missing`) when an allocated team lacks a required seat,
until the seat is back or the client waives it with `/devops sprint-waive
TEAM SPRINT seats REASON` (`docs/orchestrator-design.md` 16.31).

The loop also stops for two checks of its own, and lends no work while
it waits:

| Wait | Why | What ends it |
| --- | --- | --- |
| `tools-missing` | a language in the project's profile (`.devops/project.md`) has no tool on this machine; `tools` names each one with the reason and its install lines | install the tool; the next advance checks again |
| `checks-red` | after a sprint's report, or once the client is satisfied, a monitored check (tests, lint, build) last failed; `checks` names each one. The report itself lists them in `checks` | the same check passes again, which the monitor records in `check-ledger.md` |

The ledger holds failures and their fixes only, so a check with no row
never failed in this project and does not hold the loop. A failing check
also blocks publication: the `publication` word lists it under `blockers`,
and the publication gate refuses the merge and the push while it is there.

**An unclear outcome.** A call that timed out or printed nothing is not run
again blind. `word_outcome` (the `outcome` word) reads the word log first:
`applied` gives the decision `done`, `refused` gives `fix`. When the log has
no record, the board, the clock and the loop files and the tree are read:
`rerun` when none was written since the call started, else `hold`, which
means read the state and report before anything runs again.

**A refusal means stop.** Every refusal from the hook that blocks a
prohibited action (a push or GitHub write without the person's word, a
write to a protected file, a new branch, a push alias, a merge into the
publication branch, a sealed command) ends with the same note: do not try
another remote, branch, tool or command; report it and wait for the person,
who alone decides. Two refusals carry no stop note because the seat fixes
them itself: a commit refused for lint findings, and a push that must be
run as a command of its own.

Pushes still need the client's `/devops push-ok`, as always.

## 6. Hands off, and when the person steps in

Most of the loop runs without the person. Two things bring them in:

- **The team needs feedback.** A paused loop (section 5) or a deadlock the
  BA put to the client (`with_client`) holds the shared clock:
  `clock_advance` stops with `paused` and says why, so no virtual time passes
  while the team waits. The clock moves again once the person answers. A
  blocker the BA parked (`blocker_park`) holds nothing and is listed under
  "Waiting for the client" on the dashboard.
- **The client question limit.** A sprint allows 1 ask at a low `sprints`
  level (the BA's), 3 at mid, and any number above. Parked blockers, deadlock
  questions and report `askClient` all count. Only `blocker_park` is refused at
  the limit; a deadlock question or `askClient` still reaches the client and
  holds the clock. The same words count once a sprint. `loop_status`
  (`client_asks`) and the dashboard show the count, which may exceed the limit.
- **Strictness.** `sprints` strictness (`/devops strictness sprints LEVEL`)
  sets how far sprints run alone. At 66 or below (50 by default), sprints
  follow one another until the work is done. Above 66, the loop pauses after
  every signed sprint with `sprint-end` until the person types
  `/devops continue`.

**Teams are never re-formed.** A seat that is idle, stuck or gone does not
reshuffle its team. Work items are rebuilt or re-issued instead: `work_assign`
issues an item again, `work_reassign` gives over-budget or stalled work to
other seats, `seat_fire` replaces a seat with one that takes its job and work,
and `loop-advance` lends an idle seat temporary work.

## 7. Brief time notes

Relay these to the person in one line each, and say nothing more about time
unless asked:

- `clock_advance` returns `notes` when a virtual week or sprint ends
  ("Virtual week 1 of sprint 2 is done.", "Virtual sprint 2 is done;
  sprint 3 starts.").
- `meeting_hold` returns a `note` when the clock marks the meeting held
  ("Meeting held: daily (team-...); Sprint 2, day 3 of 10, ...").
- A pause gives its reason (section 5).

## 8. Limits the client sets

The client types the limits; nobody edits `.devops/loop.json`.

| Typed | Does |
|-------|------|
| `/devops limits` | shows the sprint limit, the rework limit and the sprints run |
| `/devops limits sprints N` | sets the sprint limit (1 to 100), or `none` for no cap; a `limit` pause lifts once N is above the sprints run |
| `/devops limits rework N` | sets how many sends back a goal takes before its lead climbs the ladder (1 to 10) |

## 9. A word that does not answer

When a typed word times out, the hook reads the word log (`outcome`) before
anyone runs it again. It says the word was applied (do not run it again),
was refused (nothing changed), or left no record (check the state before running it again, since a log write can fail).

## 10. Blockers

A seat notes a blocker on its work item with `blocker_note`. Nobody is told
yet. If the work is unblocked first, `blocker_clear` removes the blocker and
it is never mentioned. Otherwise the lead raises the team's noted blockers
at the next daily with `blocker_raise`; a raised blocker that clears is kept
as cleared, with how.

**Advisor.** There is no advisor seat: the advisor is a higher model that a
seat consults. `.devops/advisor.json` says which model and how (`config_get`
path `advisor`; only the person changes it, with `config_set`):

| Key | Default | Meaning |
| - | - | - |
| `model` | `opus` | the higher model to consult |
| `method` | `subagent` | `subagent`: the seat spawns a one-off, read-only consult on that model (no role or agent file). `advisor`: the seat uses Claude Code's advisor |

With `advisor`, the client runs `/advisor MODEL` (or sets `advisorModel`);
subagents inherit it, and the server can neither run nor detect it. Claude Code
marks `/advisor` deprecated: it turns off from 2027-01-05 unless
`CLAUDE_CODE_ENABLE_DEPRECATED_ADVISOR=1` is set, which is why `subagent` is the
default. An `advisor.model` that an earlier version stored in
`.devops/standards.json` is still read when `advisor.json` sets none; it is not
moved.

On a blocker, `blocker_consult` is the one consult, after the research found
nothing that worked. A paired seat asks, or the reviewer of a stalled review.
The asking seat then consults the advisor itself and asks for options Y1 to
Yn, never a replacement solution. Orchestration stores them with
`blocker_advice`, and they change nothing until the lead (`advice_sign`) and
the BA (`advice_check`) sign. A second consult on that blocker is refused.

The consulting is split among the seats, each for its own judgement: the Team
Lead before replanning a seat that keeps repeating or settling a deadlock, the
BA before putting a question to the client, QA before a verdict it is unsure
of. None of these is a second consult on a blocker.

## 11. Packages

The loop does not pause for a missing package or tool: the seat works on
something else.

1. The seat asks with `package_request` (the name and why).
2. Security scans it first: `package_scan` (`clear` or `flagged`).
3. The team lead confirms the need: `package_approve` (`needed` or
   `not-needed`).
4. Only an approved package is installed. Orchestration installs it in the
   background and reports with `package_result`.
5. `installed` returns the ping for the seat: finish at a good stopping
   place, then return to the work that needed the package.
6. `failed` notes a blocker for the seat, which looks for a similar
   solution in the meantime.

A flagged or not-needed package is refused. The seat may take the refusal
to the client, who alone can allow it: `/devops package-override ID REASON`.
