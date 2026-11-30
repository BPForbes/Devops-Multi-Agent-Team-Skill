# Review of stream D4 (patches/D4.patch on D.patch..D3.patch; wiring/D4.md; reports/D4.md), by the Security seat (not the author)

Method: read the patch and wiring; read INT2's `team_board_open` (mcp/server.mjs:1768-1806), `openBoard` (devops-teams.mjs:47) and the
orchestrate callers; ran probes against wt/D; ran 8 mutants on a scratch copy of wt/D (duty, duty-loop, seats, teams suites: baseline 40
pass, 0 fail). Line refs are wt/D files. Not run: lint, mcp-smoke, the wiring in INT2 (D4's `knownSeats` is not wired there yet: INT2 still
calls `dutyPlan(board)`, `idleSeats(board)`, `lendIdle(board, { at })`, orchestrate.mjs:287, 301, 474-478, 531).

## Answers to the questions
1. Can an unregistered or forged seat be lent? Unregistered: no. A seat with no `seatRoles` record, no rows and not in `known` has no role
   (`assertLendable`: "has no role to return to", duty.mjs:142-150). FORGED: yes, see B1. "Registered" means "listed on any file under
   `.devops/teams/`", and that registry is written by team leads and by any process that can write the folder.
2. Can `known` come from the caller's input? Not today. `duty`, `lendIdle` and the loop words in INT2 pass nothing from `input`, and D4's
   wiring computes `knownSeats(dest)` server side. But the library takes it from an options bag at three public entry points
   (`temporaryWork` reads `args.known`, duty.mjs:168; `applyDuty`/`lendIdle` options; `mayJudge` 4th argument). Safe only while no word,
   MCP tool or `--input FILE` spreads input into them; nothing tests that (R2).
3. Independence for a seat known only from a team board: code is right. `teamsSeen` adds `known.teams` (duty.mjs:64-70), so a seat
   registered on the authors' team is refused. A judging job for a seat with no team fails closed. The lead is not in `known` (see R3).
   No test pins it (B3 below, T1).
4. `readMembers` for old callers: same result as before. Old `members?.map(m => m.agent)`; new `readMemberRows(file)?.map(m => m.agent)`
   (teams.mjs:13-19): file missing gives undefined, members missing gives undefined, a non-array `members` throws in both. Callers
   (orchestrate deadlock-forward, chain `actor`) unaffected. OK.

## Blockers
B1 Registry forgery: `knownSeats` (seats.mjs:31-46) trusts every `*.json` in `.devops/teams/` with no check on file name, team id,
   agent id or who wrote it. Probe (wt/D): a file `evil.json` with members `orchestration` (coder), `not an agent` (qa) and `agent-0a0a0a`
   (reviewer) returns all three as known seats on team `evil`. Writers: (a) MCP `team_board_open` is `row('team','lead')`
   (permissions.mjs:75): any lead opens a board for any `team` string with `agent: { type: 'string' }` members; `openBoard` checks only
   role names and uniqueness (teams.mjs:47-66), not that an agent is real; (b) a seat with Edit/Write (the hook seal on `.devops/teams/`
   is advisory). Effect: the duty loop lends phantom or foreign seats to temporary work (assignments, "judges" that never act, a goal
   stalled behind a phantom), and a real seat can be pulled into a team to be given work. Fix: a seat is registered only when
   (1) `isAgentId(agent)` and `isTeamId(team)` hold, (2) the team is named in `board.allocations` (written by Orchestration at
   allocate, autopilot.mjs:425-429), and (3) the file name equals its `team`. Skip and log everything else. Tests: a forged `evil.json`,
   a board for an unallocated team via the real `openBoard`, `agent: 'orchestration'`, each yields no known seat.
B2 A hostile or damaged team file stops the loop. Probe: `{bad` in `.devops/teams/team-aaaaaa.json` makes `knownSeats` throw a
   SyntaxError (seats.mjs:34 via teams.mjs:15), and `keepSeatsBusy`/`duty` call it on every `advance`, so any writer of that folder halts
   the sprint loop. Catch per file, skip it, report it in the result (`skipped: [{ file, reason }]`); never throw from a registry read.
   (Counts as a blocker because it is the same trust problem as B1: the registry is data from an untrusted writer.)

## Requests
R1 `idleSeats(board, known)` now expects objects (`known.map(entry => entry.agent)`, duty.mjs:118-123). The old contract was hashes;
   `idleSeats(board, ['agent-0a0a0a'])` returns `[undefined]` silently (probe). Validate the shape (throw on a non-object) or accept both.
   Same for `dutyPlan`'s third argument, which changed from a number to an options object (duty.mjs:304): `dutyPlan(b, goals, 3)` now
   ignores the 3 (limit becomes Infinity) without an error. Throw on a number.
R2 Add a test that `known` cannot come from input: run the real `duty` word (and `loop-advance`) with `input.known` set to a forged seat,
   and with `--input FILE` JSON carrying `known`, and assert nothing is lent. After wiring only; today it passes by absence.
R3 The lead is dropped from `known` entirely (`filter(seat => !seat.roles.includes(LEAD_ROLE))`, seats.mjs:43), so (a) a lead who is
   also an ordinary member of another team loses that membership for independence, and (b) "leads are never lent" holds only for
   `known`: a lead with a `seatRoles` record and no open work is idle through `Object.keys(seatRoles)` (duty.mjs:118) and lendable today.
   Return leads with `lead: true`; let `teamsSeen` use every membership; make `idleSeats`/`assertLendable` refuse a lead. Test both.
R4 `team: seat.teams[0]` (seats.mjs:44) is the first file in sorted order, so which team a lent seat joins depends on file names.
   Document or choose by the goal (the team that is allocated the goal). Later `authorize` checks `mayJudge(board, id, goal)` with no
   `known` (permissions.mjs:151-153): after the loan the seat's other memberships no longer count; pass `known` there or record
   all its teams on the row.
R5 Add the missing independence test (T1): a registered seat with finished rows on OTHER and `teams: [OTHER, TEAM]` must not judge a goal
   authored by TEAM. Written and run: passes on D4, FAILS under mutant M1 (below), so it pins the property.

## Mutation results (scratch copy; baseline 40 pass)
| mutant | change | result |
|--------|--------|--------|
| M1 | drop `known.teams` from `teamsSeen` | 2 red, but only the positive lend tests; the independence property is pinned by NO test (T1 fails under M1) |
| M2 | drop `if (fresh) role.primary = from` | 1 red (good) |
| M3 | judging guard in `teamFor` removed (`JUDGES.has(job) ? undefined : ...`) | SURVIVES: dead code, `lendableReason` refuses first. Remove the guard or test it through `canTake` |
| M4 | leads kept in `knownSeats` | 1 red (good) |
| M5 | `teams.at(-1)` instead of `[0]` | 1 red (good) |
| M6 | lend team from rows only | 2 red (good) |
| M7 | role from the board removed | 1 red (good) |
| M8 | `readMembers` also drops rows with no `agent` | SURVIVES: no test of old `readMembers` behaviour with odd rows; add one (rows without agent give `undefined` entries, as before) |

## Nits
N1 seats.mjs:1-5 and reports/D4.md claim leads "are never listed or lent"; true for `known` only (R3).
N2 `jobOfSeat` returns the first role that is a job; a seat registered `['qa', 'coder']` is read as qa. Say so in the docstring.
N3 duty.mjs:5 import line wraps to three lines after `allocatedSprintOf`; fine, but `roleView` and `workInbox` lines are now 2 short lines: run the lint gate.
N4 wiring/D4.md "dashboard: not applied" leaves registered seats with no work invisible there; fine, say it in board.md.

## Verdict
Request changes: B1 and B2 first (validate and allocation-bind the registry; never throw), then R1-R5. The duty changes themselves
(`teamFor`, `roleOf`, `fresh` primary, the options object) are sound and mostly well tested; the weakness is trusting `.devops/teams/`.
