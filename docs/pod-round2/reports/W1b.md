# Report W1b: hours, budget and status on the dashboard

Built on base + D + D2 (applied in wt/W1) and on W1 (it imports devops-budget.mjs, devops-status.mjs, devops-scrum.mjs).
patches/W1b.patch changes only scripts/devops-dashboard.mjs and scripts/devops-dashboard.test.mjs; it applies
(`patch -p1 --dry-run`) onto the D2 versions of those two files. No wiring needed.

## What it shows (extends `renderDashboard`; no second renderer; the existing `table` and `cell` helpers)
- Goals table: new `Status` column from `statusOf` (a goal in an unknown state shows `unknown`, so the dashboard that
  every writer regenerates cannot crash on an old board).
- New section `## Hours and budget`: one table of open or budgeted work rows (Work, Goal, Seat, State, Budget as
  `amount unit`, Logged in the budget's unit, `OVER` from the derived `budgetOf(...).over`), then
  `### Overrun check-ins for the lead` from `budgetPings` (Work, Goal, Lead, Seat).
- `renderDashboard` now normalizes the board it is given (old boards without assignments, seatRoles, threads render).

## Tests (scripts/devops-dashboard.test.mjs, 4 added to D2's 3)
status column; budget, logged, OVER and the lead ping; pipes escaped and newlines flattened in a goal title (new
section's goals table) AND in a seat's `doing` text (D2's Seats section); an old hand-made board (no budgets, no
seatRoles, no assignments), an unknown goal state, and a work row with no budget.

## Results (exact, in wt/W1)
- `node --test scripts/devops-dashboard.test.mjs`: `# pass 7  # fail 0`.
- `node --test scripts/*.test.mjs`: `# tests 513  # pass 512  # fail 1`; the one failure is the package-files test
  (scripts/devops-budget.mjs not yet in package.json `files`, wiring/W1.md section 1).
- `node scripts/devops-lint.mjs check --staged`: `DENY, 1 blocking`, NOT in my files:
  `scripts/devops-duty.mjs:306 [unused-symbol] lendIdle is declared but never used` (stream D's file, from D.patch).
  My two files are clean. Stream D must use or delete `lendIdle`.
- Not run: plugin test, mcp-smoke.

## Notes
- The Work-description bullet in `workSection` (D/base code, `- Description: ${row.description}`) is not a table cell, so a
  newline in a description can still break out of its list item. Not changed (outside this task); worth a one-line `cell`.
- `cell` collapses all whitespace, so multi-line free text shows on one line; a backslash before a pipe is not specially handled.

Revision 2: the dashboard imports `OPEN_WORK_STATES` from devops-board.mjs (the one open-state set); W1b.patch refreshed. Dashboard tests pass (7).
