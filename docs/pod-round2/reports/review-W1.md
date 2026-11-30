# Review of stream W1 (patches/W1.patch, 650 lines), reviewer seat R (not the author)

Read: W1.patch, reports/W1.md, wiring/W1.md, and the base code it extends. `board:N`/`scrum:N`/`status:N` = line in the patch
file (cat -n of patches/W1.patch) because the new code is only in the patch. I ran nothing; W1 reports 482/482 and lint PASS.
Dependency on the orphan cluster: YES. scrum:390 `import { checkCheckIn } from './devops-meetings.mjs'`. That makes the
orphan module live: scrum.mjs is loaded by orchestrate.mjs, so devops-meetings.mjs now ships and loads on every run. Decision (b)
says leave the cluster alone; this is also the right reuse of the check-in vocabulary (my round 1 R4). The Orchestrator must
decide: accept the dependency (then the module is no longer an orphan and its other exports are dead weight) or move
`checkCheckIn` and the vocabulary to a live module. No import cycle (meetings imports nothing).

## Blockers

B1 Two comment gates and two lead lookups. D8 says one role check in front of openThread/replyThread, and stream P owns the single
   permission table. W1 builds its own role derivation `commentRole` (scrum:420-431: lead, BA, judge job, assignee) next to
   P's `rolesFor` (`comment` row), and its own lead lookup `teamLead` (board:104-107, `findLast`) next to P's `leadOf`
   (`find`, first match) and `teamLeadOf` (orchestrate.mjs:192). W1.md notes the duplicates and leaves them. For a goal carried
   across sprints (two allocations list the goal; a lead can change) `teamLead` and `leadOf` answer differently, so one gate allows
   and the other refuses the same call. Pick one function (P's `leadOf` with the "latest allocation" rule), delete the others.
   Likewise `needManager` (board:116-120) duplicates P's budget/reassign rows; if the permission table is the one place, these
   throw from the table and the board function keeps only the data rule.
B2 Float sums decide a permission. `budgetOf` (board:160) sums plain JS numbers: 0.1 + 0.2 = 0.30000000000000004 > 0.3, so a row
   with a 0.3 h budget that logged 0.1 and 0.2 is "over budget" and the lead may reassign it. Round to a fixed precision (store
   minutes, or sum in integer hundredths) and add the test. Related: `points` has no upper bound (board:140): two entries of 1e308 sum
   to Infinity. Cap points and cap the number of entries per row (the log is unbounded storage).
B3 Contract mismatch with Addendum B and the acceptance tests (they will be red; the Orchestrator must settle each):
   - `comment` opening a `checkin` thread requires `checkin: {status, needs, summary}` (scrum:478-479); Addendum B gives
     `{goal, text, kind?}` only, and T's tests call `kind: 'checkin'` with text. Make the structured check-in optional or put it in
     the contract.
   - `reassign` returns `released` as ONE id or null (board:199); T expects an array and `assigned.length`; duplicates in `agents` are
     refused (board:171) while T expects them deduped.
   - `statusOf`: `backlog` is `open` unless `kind==='bug'` or an open `triage` handoff (status:552, 563-569); T expects `backlog` ->
     `triaged`. `kind` is a field no one defined (see review-T B1).
   - Roles may write only listed kinds (`ROLE_KINDS`, scrum:404-413): BA cannot write `bug|repro|review`, an assignee not `review`.
     decisions D8/Addendum B list kinds without that restriction. Either state it in the contract or drop it.
   - No cap on comment text or on `note` (scrum:443-448, board:150): T expects a 200000-char text to be refused; the board file grows
     without bound otherwise.
B4 Independence on reassignment. `reassignWork` (board:181-200) hands a row to any distinct agent hashes. A seat that already
   QA'd or reviewed the goal can be given a coding row on it (reports/R-duty-rules.md 3.4 and 5.1-5.2: judge-then-code voids its own
   verdict and it becomes an author), and `assignWork`'s check is team-only. Call D's `mayJudge`/duty check for each new seat
   (inject it as W1 injects `stalled`), and add the seat to the goal's authors at assignment (rule 3.5).
B5 `reassignWork` does not require the row to be open. With `keeps` true (board:188) nothing releases the row, so helpers can be
   added on a `done`/`released`/`carried` row, and `overBudget` is true on a finished row. Add `need(open states)` first.

## Requested changes

R1 `openThread`/`replyThread` now accept `agent: 'orchestration'|'client'` for EVERY caller (board:13, :40, :75). The MCP tools
   `thread_open`/`thread_reply` pass `agent` straight through; an unbound server can post as the client. Keep those two functions
   strict and let `commentOn` (the one gate) pass a separate, trusted speaker.
R2 `commentRole` (scrum:420-431) grants a judging role from ANY row with a judge job, including released, done, held and carried
   rows (line 426 has no state filter, while the assignee branch does), and does not use the independence check. A released QA keeps
   commenting as `qa`. Filter by open state and, for judges, by D's `mayJudge`.
R3 `commentRole` trusts the typed strings `'client'` and `'orchestration'` (scrum:421). That is only as strong as the caller binding;
   say so next to the function and make sure the person token (stream S) is what produces `'client'` at the word layer.
R4 `replyThread` does not validate `kind` and `openThread` does not validate `work` (board:42-43, :52, :81): a direct caller
   stores any string / unknown work id. Validate both in the board functions.
R5 `commentOn` opening topic is `body.slice(0, 60)` of raw text (scrum:487). Control characters and newlines from the comment
   reach thread titles and dashboards. Strip them (also where the body is stored and shown).
R6 `logHours` (scrum:513-518) writes a second thread as a side effect of an hours word; Addendum B's result is
   `{work, logged, budget, over}` only. State the side effect in the contract, make it idempotent per work (it is: `checkinFor`),
   and test that resolving the thread then logging again opens a new one on purpose or not.
R7 `statusOf` (status:552-588): an unknown goal state returns `undefined` silently (`BY_STATE[state]`); throw. `isClosed` treats
   "last sign-off is the client" as closed (status:561), but D3 says closed is the stored record; show both reasons or store at the
   client signature, not two sources. Test `STATUSES.length === 8` (status test :649) is a restated constant.
R8 W1 acknowledges but leaves `teamOfGoal` (devops-vision.mjs:40, FIRST match) vs `teamRowOf` (board:98, LAST match): same job,
   different answer for carried goals. Make one the other's caller.
R9 Tests (budget.test): good unit coverage of the board functions, but no test through `runWord` (no WORDS entries yet), none for a
   role change after reassignment, none for the float case (B2), caps (B2), non-open rows (B5), judging seats (B4), unbound/`__proto__`
   work ids (`workRow(board, '__proto__')` reads `assignments['__proto__']`, board:109-113), or a goal that no team builds
   (`speakerTeam` throws a clear message at scrum:438: test it).
R10 Comment standards: several doc comments only restate the name: board:165 `/** True when the work has logged more than its budget. */`,
   board:97 (`teamRowOf`), board:156; scrum:466 is one ~110-column line inside a doc block (limit 80, check `long-line`).
   `devops-meetings` doc/comments are not mine to judge. List the kept comments in the Push JSON `comments`.

## Nits

N1 board.mjs grows from 578 to ~700 lines and scrum.mjs from 1724 to ~1860: put hours/budget/reassign into one small new script
   (the task allowed edits to board.mjs for the assignment row only; `teamRowOf`, `teamLead`, `reassignWork` are not row fields).
N2 `ROLE_KINDS.orchestration` and `.client` exist but `QA` cannot write `review`; check that `qa` reviewing is not a legitimate kind.
N3 `LOGGABLE` (board:95) and `OPEN_WORK` (scrum:399) and `OPEN_STATES` (P) are the same set; import one.
N4 `budgetPings` returns a `lead` computed by `teamLead` (scrum:530); with B1 fixed it follows.

## Good
Derived-not-stored `over`; append-only log; the unit-safe sum (hours on a points budget do not count) with a test; one overrun
check-in per row; role stamped by the board; `item` optional keeps old item threads working; reuse of `checkCheckIn`, `releaseWork`,
`assignWork`, `workInbox`, `ownWork`, `heldPings` pattern, `stalled` passed in (no cycle). No git or fs in the pure modules.
Verdict: request-changes (B1-B5).
