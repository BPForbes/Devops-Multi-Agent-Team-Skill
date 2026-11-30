# Review of stream W1, revision 2 (patches/W1.patch; no W1b.patch exists)   Reviewer: P seat on temporary loan (not the author)
Inputs: patches/W1.patch, wiring/W1.md, reports/W1.md. Method: applied the patch to a clean HEAD copy (scratchpad/rv2, which lacks
fixtures, so only the W1 test files and the mutations below are trusted from that run) and read every hunk. Mutations ran against
devops-budget.mjs with devops-budget.test.mjs + devops-status.test.mjs. Not run by me: W1's full suite, lint, hook/mcp tests.
Verdict: REQUEST-CHANGES (2 blockers).

## Blockers
1. Role contract with P's guard does not fit (wiring/W1.md:23-26, 41; scrum.mjs `ROLE_KINDS`, `commentOn`). The guard returns
   the role STRING (`guard(...)` -> 'qa', 'lead', 'orch'), not an object with `.role`; its orchestration role is `orch`, not
   `orchestration`; `client` is not a commenter in the table. `commentOn` throws `unknown comment role: orch`, and
   `isSpeaker(agent, role)` (board.mjs) needs role === agent. Also wiring line 41 passes `role: input.role`, i.e. the role from
   the typed input, which defeats the stamp unless runWord overwrites it AFTER the spread. Fix: key ROLE_KINDS by the table's
   names (orch, not orchestration) and map `orch` to the speaker 'orchestration' inside commentOn; set `role` from the guard
   result after the spread (`{ ...input, role }`); decide whether the client comments (P's row has no `client`; say so or ask P).
   (P side done: the comment row now lists the most specific role first, so a QA seat with an open row returns 'qa', not
   'assignee'; before that, `commentOn` would have limited a working judge to assignee kinds.)
2. Tests that cannot fail (devops-budget.test.mjs). Mutations on devops-budget.mjs that left every W1 test green:
   (a) float sums instead of integer hundredths (budgetOf: `sum + entry[unit]*SCALE`): the "exact sums" test uses 0.1+0.2 on
   0.3, which happens to compare equal in floats; it cannot fail. A case that does: budget 0.07, one entry 0.07 (0.07*100 =
   7.000000000000001 > 7 -> wrongly over). (b) delete the open-state check in `logWork` (budget.mjs:65): no test logs on a
   finished or released row. (c) make `over` ignore the open state (budget.mjs:81): the report claims `over` is false on a
   finished row (B5); no test checks it. Mutations that DID turn red: dropping the open-row check in reassign, the mayJudge
   call, the distinct-agents check, the judged check, the stalled-or-over gate, recordAuthor, and float comparison of the
   budget. Add the three missing tests.

## Requests
- budget.mjs:78-83 `budgetOf`: an entry in the other unit never counts (test "in the budget unit" asserts it). An assignee that
  logs hours against a points budget never trips the overrun check-in and nothing says so. Refuse a log entry whose unit differs
  from the row's budget unit when a budget exists, or return a warning field.
- budget.mjs:137-140 `reassignWork`: `assignWork` can return `held: true` (newcomer already at OPEN_WORK_LIMIT) and the code
  still releases the old row and reports the held id as `assigned`. Either refuse (need !made.held) or report `held` separately,
  so a lead cannot strand a row.
- scrum.mjs `ALL_KINDS` (new) duplicates board.mjs `THREAD_KINDS`; use the export. `OPEN_STATES` (budget.mjs:21) is a fourth copy of
  the assigned/accepted set (board.mjs workInbox, duty.mjs OPEN, my permissions OPEN_STATES): export one from board.mjs. I
  will import it on the P side when it exists.
- Wiring (W1.md:56) computes `stalled` from the board, good. Make that the only path: `reassignWork` takes `stalled` from its
  caller, so a direct call with `stalled: [goal]` passes the gate; document that only runWord may call it.
- `hours` points tied to unit: `logWork` accepts both `hours` and `points` in one entry; pick one per entry.
- vision.mjs `teamOfGoal = (board, goal) => teamRowOf(board, goal)?.team`: correct (building team, newest listing), but
  `teamRowOf` does `a.teams` with no `?? []` (same as before); a board with an allocation lacking `teams` throws. Nit-level.

## Nits
- scrum.mjs:`overrunCheckIn` calls `commentOn` with role 'orchestration' for a message the assignee's log triggered; fine, but
  it will need the same role rename as blocker 1.
- board.mjs `keepsChar` is declared before the constants it reads (works, reads oddly); move the constants up.
- status.mjs `isClosed` treats a last `client` signoff as closed; documented, fine until W2's `closed` record is the only source.

## Checked and fine
- Exact integer sums really used: budgetOf scales each entry and the budget by SCALE and compares integers; setBudget and logAmounts
  validate two decimals and the caps; `hundredths` refuses NaN, Infinity, zero, over-max.
- Reassign path: open row required (mutation red), mayJudge required for judging jobs and fails closed when absent (red), a judge
  cannot newly code (red), duplicates and empty lists refused (red), gate over budget or stalled (red), authors recorded (red).
- No board function re-checks who the caller is in a way that disagrees with the table: logWork/ownWork require the row's own seat
  (the table's `assignee`), setBudget and reassignWork check nothing about `by`, commentOn checks kinds only.
- teamOfGoal delegates to teamRowOf (newest allocation listing the goal) and teamLead is findLast (newest); both consistent with
  P's `leadOf` = teamLead.
