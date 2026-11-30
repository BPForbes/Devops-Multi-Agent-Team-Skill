# Report D: idle seats and temporary roles (scripts/devops-duty.mjs)

## Built (new files only; devops-board.mjs, orchestrate, server, package.json, hooks untouched)
- idleSeats(board, known=[]): seats in seatRoles with empty `workInbox` (board.mjs:workInbox), no `held` row, no
  live temporary marker. Idle is derived, never stored.
- temporaryWork: composes `assignWork` (board.mjs) and writes `seatRoles[seat].temporary = {job, goal, work, from,
  at}` plus a history row `{from,to,goal,at,temporary:true}`. Refuses: caller not orchestration, seat not idle
  (open/held work or a live loan), judging job without mayJudge, coding a goal the seat already judged. A coder loan
  adds the seat and its team to goal.author_agents / goal.authors at assignment.
- finishTemporary (per the coordinator's ruling): runs `completeWork` (board.mjs) if still accepted, then ALWAYS
  returns the seat to `from`: the promotion step is dropped, a return row tagged `temporary: true` is appended,
  `primary` is unchanged, the marker is cleared. It returns the board (no `outcome`). releaseTemporary: `releaseWork` + same return.
- mayJudge(board, agent, goal): false if agent is in author_agents or has a non-released coder row on the goal, holds
  open judging work on it (workInbox), shares a team with goal.authors, or `independenceOk` (devops-ids.mjs) fails
  against the authors; teams come from the agent's assignment rows and handoffs. Fails closed on missing teams.
- dutyPlan(board, goals), applyDuty(board, plan, {at, mint}), dutyView(board) -> {idle, temporary, line}.
  Plan picks per idle seat the need matching its current role, else the one closest to done; each need once.
- The `temporary` shape is exactly the one the Reviewer asked for. Marker carries `from` (not `prior`).

## Not built / deviations
- No `teams`/`handle` on seatRoles (told not to); teams are derived from assignment rows and handoffs.
- Rule 4 (completeWork promotes unconditionally) is not changed in board.mjs; for loans it is undone by finishTemporary; `mayJudge`/`temporaryWork` refuse that goal. `assignWork` itself still checks only the team:
  the Orchestrator must route judging assignments through mayJudge (see wiring). Test "never 4" covers the guard.
- Rule 5 (`holdsRole` uses primary): stream P's call sites; not touched.
- A stale marker (work completed by calling completeWork directly) is ignored by idle/view and overwritten by the
  next loan; use finishTemporary/releaseTemporary to clear it.
- Rule 6 "briefs exist before coding" and rule 9 "three distinct judges" not enforced.
- Rule 7: team history can't be dropped since it is derived.
- Resolved by ruling: a stint never promotes; promotion belongs to a seat's own stage work.

## Results
- `node --test scripts/devops-duty.test.mjs`: tests 15 (duty), pass 15, fail 0. With devops-board.test.mjs: 53 pass.
- `node scripts/devops-lint.mjs check --staged` (my two files staged): PASS, 0 blocking, 0 non-blocking.
- Not run: claude plugin test, mcp-smoke, full `node --test scripts/` (the directory form errors on this node).
- Patch: patches/D.patch holds only the two new files (not the unrelated working-tree changes in the worktree).

## Update after review-D (blocker fixed)
- mayJudge/judgedBefore now read all rows in any state plus handoffs (stakesOn); tests: done reviewer then qa
  refused, handoff-only judge refused coding, never-2 with open and done rows, never-9 asserts the loan board.
- One `lendableReason` serves assertLendable and canTake; `need` imported from devops-board.mjs; one judging list
  (JUDGING_JOBS via namespace import with LOCAL_JUDGING_JOBS fallback, equality test).
- Dashboard loan column reads dutyView's live loans (test with a stale marker).
- Results: node --test duty, dashboard, vision, board tests: 26 and board tests pass, 0 fail; lint PASS, 0 blocking.
- Not done: handles (none on the board); finishing a loan with unknown `from` is now refused at the loan.

## Update after review-D3
- Purity: settleLoans/finishTemporary clone first; tests assert the given board is deepEqual before/after
  (finishTemporary, dutyView, lendIdle).
- applyDuty catches per seat and returns `skipped: [{seat, reason}]`; lendIdle logs skips and carries `skipped`.
- Cost: dutyPlan takes a `limit` (MAX_LOANS_PER_ADVANCE) and stops planning at it; bestFor probes lazily (own role
  first, first fit), so the assignWork probe clone runs for far fewer pairs.
- finishTemporary strips only the promotion step after THIS stint's loan row (test: an earlier real promotion on the
  same goal is kept).
- dutyView/dutyPlan/temporaryWork settle ended loans on read (no write); dutyView returns `roles`; the dashboard uses
  them (D2.patch updated). Test: a loan completed with completeWork shows idle in its prior role.
- JUDGING_JOBS imported from devops-board.mjs (needs W1's export); LOCAL_JUDGING_JOBS and its test deleted. STAGES is an
  explicit frozen array.
- Cap test asserts which seat waits (the last in order). Lending only from loop-advance: wiring/D3.md.
- Results: node --test duty, duty-loop, dashboard, loop, board, vision: 80 tests, 80 pass; lint PASS, 0 blocking
  (board.mjs only had W1's `export` added locally to run; it is not in any of my patches).
- Not done: a runWord test that a BA loop-sign does not lend (needs the wiring); rule 9 (three distinct judges).
