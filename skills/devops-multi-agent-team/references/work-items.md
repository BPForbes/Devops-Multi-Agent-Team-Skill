# Work items: statuses, comments, hours, closure

**Contents**

- [Who may do what](#who-may-do-what)
- [Sprint gates](#sprint-gates)
- [Status](#status)
- [Comments and check-ins](#comments-and-check-ins)
- [Hours and budget](#hours-and-budget)
- [Found in and fixed in](#found-in-and-fixed-in)
- [Closure](#closure)
- [Idle seats](#idle-seats)
- [Moving a seat to another team](#moving-a-seat-to-another-team)

A **work item is a goal** ([goal-hashes.md](goal-hashes.md)). The assignment
row (`work_assign`) is its per-seat child and carries the hours and the
budget. Team-board items ([department-pods.md](department-pods.md)) are a
different thing and are unchanged.

An assignment may carry a **brief** (`work_assign`, `brief`): the
`objective`, the `output` wanted, the `tools` to use and the `boundaries`.
The objective and the output are required when a brief is given. The brief
is stored on the row, so the seat does not have to guess what done means.

Every word here is run as `runWord(dest, word, input)`. The caller is the
agent hash of the bound seat, `orchestration`, or the person; how that is
decided is in [board.md](board.md), Identity. A word a caller may not run is
refused with the reason. Over MCP the new tools take no `caller`: the
server's binding is the caller (a bound seat, or `orchestration` on an
unbound server).

## Who may do what

| Word | Input | Who may run it |
|------|-------|----------------|
| `comment` | `goal` or `thread`, `text`, `kind?`, `checkin?` | assignees of the goal, its team lead, the BA, QA, reviewer, security, orchestration, the person; kinds are limited per role |
| `hours` | `work`, `hours?`, `points?`, `note?` | the assignee of that work, for itself |
| `budget` | `work`, `amount`, `unit?`, `low?`, `likely?`, `high?`, `confidence?` | the lead of the work's team, or orchestration |
| `reassign` | `work`, `agents`, `reason` | the lead of the work's team, only when over budget or stalled |
| `status` | `goal` | anyone |
| `concern` | `goal`, `kind`, `branch`, `commit`, `tree?` | orchestration only |
| `closure` | `level?` | showing: anyone; setting: the person, through the hook |
| `close` | `goal` | orchestration only |
| `duty` | `assign?`, `signer?`, `lend?` | orchestration only |
| `roles` | - | orchestration only |
| `seat-move` | `seat`, `to`, `reason`, `checkpoint` | orchestration; a business-analyst seat only the person, through the hook |

Anyone may read `status` and the closure level. Only the words above change
anything. The full table, generated from the code: [permissions.md](permissions.md).

## Sprint gates

A goal is not done while a send-back on it is open: neither closed by its
addressee nor followed by a new `coder-to-review`. A blocked Security
sign-off needs a send-back to the coder first. Allocation needs every
required seat and a current mind map, and a team closes its sprint only
after its Planning, the joint Review and its Retrospective. The client may
waive one gate for one team in one sprint (`/devops sprint-waive TEAM
SPRINT|next seats|meetings|sendback|mindmap REASON`); a seat or
Orchestration may not. Design: `docs/orchestrator-design.md` 16.31.

## Status

`status` derives a goal's status from its state and its hand-offs since the
last send-back; nothing stores it.

| Goal state | Status |
|------------|--------|
| `backlog`, `ready` | `open`; `triaged` for a bug goal in the backlog |
| `in_progress` | `in-development` |
| `review` | `testing` |
| `qa`, before QA's `qa-to-security` | `ready-to-test` |
| `security`, or `qa` after QA's `qa-to-security` | `qa` |
| `qa`, `security`, after a send-back | `in-development`; `testing` once the coder sends it to review; `ready-to-test` once it is back with QA |
| `qa`, `security`, Security's latest sign-off after QA's is `clear` | `closed-pending-on-human-check` |
| `done` | `closed-pending-on-human-check` |
| a policy close (`closed.by` is `policy`) | `closed-pending-on-human-check` |
| closed (a client-authored `closed` record, or the client's sign-off) | `closed` |

A `blocked` goal shows the status of the state it left. `done` is the lead
step; it is not closed. A send-back never moves the stored state back. A
send-back counts as one in `qa` and `security` only; a goal in `review` that
its reviewer or lead sends back still shows `testing`.

## Comments and check-ins

A comment is a message on a board thread ([board.md](board.md), Threads).
The server stamps the writer's role on it. `kind` is `discussion` (default),
`checkin`, `bug`, `repro` or `review`, and each role writes only some kinds:

| Role | Kinds |
|------|-------|
| assignee | discussion, checkin, bug, repro |
| lead, the person | all five |
| BA | discussion, checkin |
| QA | all five |
| reviewer | discussion, review, repro |
| security | discussion, review |
| orchestration | discussion, checkin |

A reply uses the thread's kind. A `checkin` carries `{ status, needs,
summary }`: `status` is `ok`, `blocked`, `failed` or `done`; `needs` is
`none`, `seat`, `manager`, `orchestrator` or `human`; `summary` is
required; any other key is refused. Text must be a string of at most 10000
characters; control characters are stripped when it is stored. A reviewer,
QA or security seat comments as a judge only while it holds a judging row on
the goal and may judge it; otherwise it is treated as an assignee. BA or QA asks for progress with
a `checkin`; the lead or an assignee answers on the same thread. A comment
changes nothing else.

## Hours and budget

A budget is `{ unit, amount }` on the assignment row: points (default) or
hours, above 0 and at most 100000, two decimals. The lead may set hours for
a row.

A budget may carry `low`, `likely`, `high` (low <= likely <= high; `likely` is
required with the others) and a `confidence` between 0 and 1, stored beside
`amount`, which stays the figure over-budget checks use. Get an `amount` with
`budget_suggest` (read-only, PERT: mean + z * spread; with only `likely` it
uses the cold-start multipliers at 85%, marked `cold`: 0.7 and 1.75 until 8
closed items measure them), then store it with `work_budget`. It is an
estimate until measured. When the caller gives no `likely`, a budget in
points takes the goal's points as M, so the range is stored beside every
budget of a sized goal. A flat range (low = likely = high) is certain: the
amount is that value and `percent` is 100, while `confidence` stays the one
asked for, so `work_budget` can store it.

A log entry is hours (above 0, at most 24) or points (above 0, at most
1000), with a note of at most 500 characters. The log is append-only, holds
at most 500 entries per row, and a seat logs only its own open work.

Over budget is derived and judged only in the budget's unit: hours logged
against a points budget do not count. No budget means never over budget.
The first time a row goes over, one check-in thread to the lead is opened.

Budget rule: the lead gives even budgets (2, 4 or 6 points). Up to about 2x
the budget is expected; past 2x is a delay recorded against the lead, who
answers for the team's overruns. The check-in stays at 1x for now; the 2x
check comes in sprint 2.

`reassign` needs the row to be over budget or its goal stalled; without a
`reason` the recorded reason is that condition (`over budget` or `stalled`).
`released` is the list of released work ids (empty when the seat keeps the
row), `assigned` the new work ids (a row past a seat's open-work limit is
held). A seat listed twice is refused. The previous assignee's hours stay on
its row. The dashboard shows a status column and, per work row, budget,
logged amount and `OVER`.

## Found in and fixed in

`goal.concerns` holds `found` and `fixed`, each `{ branch, commit, tree }`.
`commit` is a full hex id, `tree` is optional and the branch is checked as a
git ref. `found` is recorded when the lead files the bug issue; `fixed` is
recorded by the hook when the person's push-ok is consumed, from the pushed
branch, commit and tree (a detached HEAD records no branch). The `concern`
word lets orchestration write either by hand. Each key is overwritten, and
`concerns.log` keeps the last 20 overwrites as `{ at, by, kind, to,
replaced }`.

## Closure

A goal is closed when it carries a `closed` record, set by the client's
signature or by the closure policy. The level is `devops.closure`, read from
the repository's own local git config only (a global or second value is
ignored); a missing or unknown value reads as `all`. Only the person sets
it, through the hook with a token.

| Level | Closes without the person |
|-------|---------------------------|
| `all` (default) | nothing: every goal needs the person |
| `bugs-evidenced` | a bug goal with evidence |
| `basic-evidenced` | a bug goal or a docs-only goal, with evidence |
| `all-but-risky` | any goal the checks below allow |

At every relaxed level a policy close needs all of these, and otherwise
`close` refuses with `needs the person` and the reasons:

- the changed paths, derived from git between the goal's found and fixed
  trees, all inside an allowlist: tests, `docs/`, and the root `README*` and
  `CHANGELOG*.md`. Hooks, `mcp/`, `.github/`, `.devops/`, `skills/`, agents,
  commands, rules, `package*.json`, the guard modules and the "Sensitive
  paths" line of `.devops/project.md` always wait for the person;
- the goal's review, QA and a clear Security hand-off, from independent
  seats, since the last send-back, and the Done chain at `ba_final`;
- evidence of `{ type: 'check', ref }` (a hand-off id of this goal that
  is `qa-to-security` or a clear `security-signoff`, with a `tree` equal to
  `concerns.fixed.tree`) or `{ type: 'repro', note }`; a bug also needs a
  fixed-in commit. Evidence for another tree is stale and waits;
- `concerns.fixed.tree` equal to the merge report's pushed tree;
- no override or recorded risk, and no open reported bug.

Until hand-offs carry a `tree` field, no policy close can succeed, so every
goal needs the person. A close by policy records `closed.by = 'policy'` with
the level and evidence; a goal whose last sign-off is the client's closes
`by: 'client'`. A policy close grants no push and skips no sign-off; the
merge report stays live and `closed.awaits_push_ok` says so. No word
reopens a closed goal: open a new goal instead.

## Idle seats

No seat sits idle. `duty` lists seats with no open work and, with `assign`,
lends each one temporary work in another role.

With `signer GOAL` (`/devops duty --signer GOAL [--lend SEAT]`), Orchestration
lends one idle seat that did not write the goal to its building team, as a
temporary researcher. That seat takes the lead decision on a review request,
or a done step, when every free seat of the team wrote the goal: no author
decides or signs its own work. The refusal names this word.

- Seats are known from the team boards (`.devops/teams/*.json`); team leads
  are never lent. A seat with no recorded team can be lent a researcher or
  coder job (it joins the goal's building team), never a judging job.
- Orchestration's `loop-advance` lends at most 4 seats per advance and the
  rest wait for the next; `duty` with `assign` lends every idle seat at once.
  `loop-sign` lends none.
- A seat helps another team only when its own team's entire work is done
  ([board.md](board.md), Finished teams help the busiest team). A signer is
  the exception: its signature waits for a seat the building team lacks.
- A goal's review, QA or Security goes to another team's seat first. When none
  can take it, an idle member of the building team that was never assigned the
  goal is lent to judge it ([board.md](board.md), Same-team fallback).
- A loan is temporary. When its work is done or released, the seat returns to
  the role it came from. A loan never promotes a seat.
- A seat is promoted along researcher, coder, reviewer, QA, security only when
  it finishes its own stage work. If its team is short of another standard
  role (below 3 seats in it) on a goal the seat may take, it moves there
  instead; it never crosses teams, never judges a goal it or its team wrote,
  and a seat on loan keeps the fixed order. `roles` shows demand against
  seats per team and role. Design: `docs/orchestrator-design.md` 16.30.
- A seat never judges a goal it coded or researched; a coder loan makes the
  seat an author of that goal for good. A seat with no role record is not lent.
- The board records the primary, current and temporary role of each seat.

## Moving a seat to another team

A running subagent cannot be handed to another teammate, so `seat-move`
(MCP `seat_move`) moves the seat on the board and team `to`'s lead starts a
new subagent for it. In one board change it:

1. takes the outgoing seat's `checkpoint` (`summary`, `doing`, `files`,
   `branch`, `commit`, `next`, `questions`) and keeps the newest 5 on the seat;
   it is refused without one;
2. checks the checkpoint names a commit: `commit` must be a full hash in the
   repository, and a `side/` branch (local or on origin) must point at it; with
   no side branch the result says only the commit was checked. It does not
   check that the commit holds the seat's uncommitted edits or that the
   checkout is clean, so the seat commits its work before it moves;
3. holds the seat's open work (`held`, `held.reason: 'seat-move'`), which its
   team's BA approves back to the seat or declines;
4. puts the seat on `to` with a history step `{ from, to, reason, at, work }`;
   a reviewer, QA or security seat cannot join a team whose goals it coded or
   any goal of which it may not judge there (`joinRefusal`);
5. returns `brief`: the role's registry data, the checkpoint (fenced as
   untrusted in its `prompt`), recent history, the held work, the subagent
   `type`, and the `env` (`DEVOPS_SEAT`, `DEVOPS_TEAM`) for a server started
   by hand.

A seat cannot move itself or another seat, and a seat on a loan is refused
until the loan ends. Orchestration moves no seat whose team has work left; the
person may. Design: `docs/orchestrator-design.md` 16.34.
