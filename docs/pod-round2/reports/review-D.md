# Review of stream D (devops-duty.mjs, dashboard)   Reviewer: P seat on temporary loan (not the author)
Inputs: patches/D.patch, D2.patch, reports/D.md, D2.md, wiring/D.md, reports/R-duty-rules.md. Run by me: D.patch applied
to a copy of the P worktree (scratchpad/rv) with probe t.mjs. D's own tests and lint: UNVERIFIED by me.
Verdict: REQUEST-CHANGES (1 blocker).

## Blockers
1. devops-duty.mjs:mayJudge (line ~60) / assertLendable: a seat that has FINISHED a judging job on a goal may be lent a
   second judging job on the same goal. Verified: seat A given `reviewer` on G, accepted and completed it, then
   `temporaryWork(board, { seat: A, job: 'qa', goal: G, ... })` returns a board with A holding reviewer(done)+qa(open) on
   G. mayJudge checks only `workInbox` (assigned/accepted) so a done row does not count. This is R-duty-rules 5.2
   ("a seat holding two judging roles on one goal") and 9 (three different judges). `judgedBefore` already knows how to
   see done rows but is used only for the producing-job test. Fix: in mayJudge refuse when ANY non-released judging row
   exists for the seat on the goal (use judgedBefore), and make the test "never 2" use a completed row, not only an
   open one (today's test passes with an open row, so it cannot catch this).

## Requests
- Two copies of the lendable decision: assertLendable (duty.mjs ~86) and canTake (duty.mjs ~170) both encode
  "judging job needs mayJudge, producing job needs not judgedBefore". R-duty-rules 5.10 asks for ONE function. Extract
  `lendableReason(board, { seat, job, goal })` and use it in both (canTake's try/assignWork probe then only covers team
  independence).
- Second list of judging jobs: `JUDGES` (duty.mjs:15) is derived from NEXT_JOB, while board.mjs has a private
  `JUDGING_JOBS` (board.mjs ~474) and my permissions.mjs has `JOB_ROLES`. Export one list from board.mjs and import it in
  duty.mjs and permissions.mjs (I will do the permissions side).
- `need` is redefined in devops-duty.mjs:19 although devops-board.mjs exports `need` and the same file imports from it.
- Judging via hand-off without a work row: judgedBefore and mayJudge read assignment rows only. A seat that sent
  `review-to-qa` or a send-back as judge with no row can then be lent as coder on the goal. Read handoffs' judging
  senders too (board.mjs:JUDGE_JOB tells which kinds).
- Handle independence (R rules 3.4 / 5.1 "by handle") is not checked: `independenceOk` is given `{agent, teams}` only.
  Acceptable only if the board has no handles; say so in the wiring and open the question to the Orchestrator.
- `assignWork` still checks only the team (board.mjs ~497). wiring/D.md step 2 puts mayJudge before work_assign in the
  server; until then a direct work_assign can give an author's own hash a judging job. Wire both: server/word path and
  P's authorize (P's `holdsRole`/`rolesFor` now take `mayJudge`; P2.patch). Add an acceptance test through runWord.
- Dashboard (D2.patch): seatSection prints `seat.temporary` from roleView (stale markers included) while dutyView uses
  `liveMarker`; two readers disagree after a direct completeWork. Use dutyView's `temporary` list for the Loan column.
- wiring/D.md `duty` word calls `need(input.caller === 'orchestration')` and P's authorize also refuses; keep one (the
  table) and drop the inline check. The dry-run return has `idle` twice (`idleSeats` and `...dutyView`).
- finishTemporary/releaseTemporary: when `mark.from === undefined` returnPatch is `{}` and the seat keeps the loan job as
  `current` after release. Refuse a loan when `from` is unknown (assertLendable) so the case cannot occur.

## Nits
- Test "never 9": `JSON.stringify(board.seatRoles).includes('idle')` runs on the pre-loan board, so it cannot fail for a
  loan; assert on `made.board`. The second half (deleting the row hides the loan) is real.
- Test "never 7" name claims team history is never dropped, but history is derived; it really tests team overlap.
- duty.mjs comment on finishTemporary ("mayJudge reads the assignment rows to keep it off the goal") is unclear; say why:
  a loan never promotes, and mayJudge excludes the goal the stint coded.
- `at: ''` in canTake's probe is a magic value; name it.

## Checked and fine
- Idle is derived (workInbox + held + live marker), never stored. `temporary` shape is as asked; `primary` untouched;
  history rows tagged; one loan per seat; only orchestration lends (lib and word).
- Reuse: composes assignWork, completeWork, releaseWork, independenceOk, roleView; no second assignment/promotion rule.
- Coder loan marks author_agents/authors at assignment (rule 3.5); judging on a goal the seat coded is refused (tested).
- Fails closed on missing team data (tested). No stored `idle`.
