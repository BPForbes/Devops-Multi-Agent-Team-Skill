# Re-review of stream D (patches/D.patch 538 lines refreshed, D3.patch 155 lines, wiring/D.md, wiring/D3.md), reviewer seat R

Method as in review-S2: earlier blockers (review-D.md written by the P seat: B1 two judging rows; R-duty-rules) are checked; where I can read the code I name the mutation and the test that goes red; then new
defects. `D:N` = line of D.patch, `D3:N` = line of D3.patch. I ran nothing; D reports duty tests 15/15 plus board tests and lint PASS, D3 adds 2 + 1 tests (4-loan cap test added later).
No dependence on the orphan cluster (D3 does not import devops-meetings; `devops-loop.mjs` does not import devops-duty.mjs, the idle list is passed in).

## Earlier blockers
E1 (a seat that FINISHED a judging job on a goal may be lent a second one): FIXED. `mayJudge` (D:~72-86) now builds `stakesOn` from assignment rows in ANY state, handoffs (`AUTHOR_KINDS`,
   `JUDGED_BY_RECEIVER`, `JUDGED_BY_SENDER`) and `goal.author_agents`, and refuses when the seat coded or judged. Mutation: drop `didAs(stakes, agent, 'judged')` from `mayJudge` -> D3's first test
   (`mayJudge(second.board, QA, G2) === false` after QA finished G2) goes red. Mutation: drop the handoff branch of `stakesOn` -> the D test "handoff-only judge refused coding" goes red (per D's report).
E2 two copies of the lendable decision: FIXED (`lendableReason` used by `assertLendable` and `canTake`). E3 second list of judging jobs: PARTLY: W1 now EXPORTS `JUDGING_JOBS`, so D's
   `new Set(boardApi.JUDGING_JOBS ?? LOCAL_JUDGING_JOBS)` (D:~30-31) is a dead fallback once W1 is applied, and its equality test (D:~466) then compares the list with itself. Replace by
   `import { JUDGING_JOBS } from './devops-board.mjs'` and delete `LOCAL_JUDGING_JOBS`, `boardApi` and the test. (While D lands before W1 the namespace import tolerates the missing export; order the patches.)
E4 `need` redefined: fixed (imported). E5 unknown `from`: fixed (`assertLendable` requires a current role). E6 dashboard reads two sources: fixed in D2 (live loans).

## New defects

N1 `settleLoans` / `finishTemporary` mutate the board they are given. `settleLoans` starts with `normalizeBoard(board)`, a SHALLOW copy (D:~233); `finishTemporary` returns `board` itself when the work row is
   already `done` and then assigns `done.seatRoles[seat] = settled(...)` (D:~176-182), i.e. it rewrites `seatRoles` of the caller's board object. Every other board function clones first. Today the caller
   (`boardChange`) discards the old board, so nothing breaks, but D3's test and any caller that keeps `board` (dry-run `duty`, the dashboard) sees a changed input. Add a test: `deepEqual(before, after)` on the input
   board after `lendIdle`, and `structuredClone` at the top of `settleLoans`. Mutation test for the fix: remove the clone -> that test goes red.
N2 One bad seat blocks the whole advance. `lendIdle` (D:~312-324) applies the plan with `applyDuty`, which calls `temporaryWork` for each entry; any throw (`need(!made.held...)`, `assertLendable`, `assignWork`'s own checks
   differing from the `canTake` probe, e.g. the real `at` versus the probe's `at: ''`) aborts the whole `boardChange`, and `advanceLoop` throws, so the sprint loop stops until a person looks. Catch per seat in `applyDuty`,
   skip it, and return it in a `skipped` list (and log it). Test: a plan entry that cannot be applied does not stop the others or the advance.
N3 `canTake` (D:~215-225) probes with the real `assignWork`, which `structuredClone`s the whole board; `dutyPlan` calls it for every (idle seat x open need). With 20 idle seats and 50 needs on a large board that is
   up to 1000 clones per advance. Cap by the `MAX_LOANS_PER_ADVANCE` early (stop planning once 4 picks exist) and filter by `mayJudge`/team first so the probe runs rarely. The cap is applied AFTER planning
   (`dutyPlan(...).slice(0, MAX)`, D:~314), so the work is done for all seats even though only four are used.
N4 Authority leak in the wiring (D3.md "advanceLoop"): `keepSeatsBusy` is placed in `advanceLoop`, which is also the tail of the `loop-sign` word (orchestrate.mjs `'loop-sign'` returns `next: advanceLoop(...)`).
   The BA's `sign` then lends seats to work as `orchestration` and logs `caller: 'orchestration'` (D3.md snippet `recordLog(..., caller: 'orchestration')`). P's table lets the BA run `loop-sign`
   but only orchestration may run `duty`; the BA now triggers duty indirectly, and the log attributes it to the wrong caller. Run `lendIdle` only from the orchestration-run word (`loop-advance`), or pass the real
   caller into the log and into `by`. Add a test through `runWord`: a BA `loop-sign` does not change `seatRoles`.
N5 Policy by default: `dutyPlan` hands every idle seat the next open stage need (`backlog`/`ready` -> researcher, `in_progress` -> coder, ...) with a generic description ("Temporary researcher work on goal X",
   D:~276). The seat then holds an assignment row with no real task text; a seat that accepts and completes it only to be returned makes the board look worked. Two checks needed: (a) for `backlog` goals
   with no brief, a researcher loan is sensible; for `in_progress` goals that already have a coder, `taken` includes only OPEN rows of the same job: a goal with a coder row `done` and state still `in_progress`
   gets a second coder loan: confirm this is intended; (b) a loan to code ADDS the seat as an author (`recordAuthor`) even if it never produces a change; the author record is permanent and excludes the seat from
   judging that goal. Say so in board.md/work-items (BA) so nobody is surprised.
N6 Stale promotion strip: `finishTemporary` removes from `history` every step with `from === mark.job` on the same goal that is not tagged `temporary` (`isStintPromotion`, D:~186). If the seat had legitimately been
   promoted `from: 'coder'` on that same goal EARLIER (it coded G, then is lent coder on G again), the earlier real promotion is erased too. Match on the work id or `at`, not job+goal. Test: two coder stints on one goal keep one step.
N7 When the lent work is completed through the NORMAL `work_complete`/`completeWork` word (the way D3.md says the seat finishes), `completeWork` promotes the seat (`NEXT_JOB`) and `current` becomes the promoted
   role until the next advance runs `settleLoans`. Between those two moments the seat has `temporary` still set and its row `done`: `idleSeats` counts it idle (marker not live), P's `jobRoles`
   refuses it as a judge (marker set: good), but the dashboard `dutyView` shows it as idle with `current` = promoted role. Make `completeWork`'s caller (the word) settle the loan at once, or have `liveMarker` treat a
   done row with a marker as "returning" in the view. Test the in-between state.
N8 Rule 3.8 (loan counts toward OPEN_WORK_LIMIT): a seat with 3 open rows is not idle, so no loan; but `lendableReason`/`canTake` do not look at `held` rows other than `holdsHeld`; fine. Rule 9 (three distinct
   judges on a goal): not enforced (D says so); two seats can still be lent `qa` and `security` on the same goal while a third `reviewer` is the same seat as one of them only if that seat has not judged: covered by
   `judged` stakes. OK.
N9 `mayJudge` fails closed when the seat has no recorded teams (`teams.length > 0` when there are no authors, D:~86): a freshly spawned seat with no rows is never lendable as a judge. Correct, but nothing records a
   seat's team before its first row, so brand-new seats are never idle-lent to judging jobs; document it in wiring/D.md.
N10 Tests: the cap test (D3:98-114) builds 5 seats through `completeWork` so they are promoted to `coder` and the needs are researcher jobs; it asserts 4 loans and 1 idle but not WHICH seat waits (lowest ids
   are served first: starvation of the highest id is possible if loans never end; fine since loans end). Add the assertion so a reordering is deliberate. Mutation: set `MAX_LOANS_PER_ADVANCE = 5` -> red; remove the slice -> red.
N11 D3.md says `nextStep(loop, board, idle)` returns `idle` only on `wait`; the draft and pause paths drop it. If a paused loop is where idle seats pile up (nothing left to do), lending must also run on `pause`
   (the wiring does call `keepSeatsBusy` before `nextStep` always: good), but the `paused` return then omits `busy` unless added as the wiring says; test that `loop-advance` on a paused loop reports `busy`.
N12 Nits: `PROBE_TIME = ''` still a magic value (named, fine); `STAGE_JOB`/`STAGES` order drives `rank`; `Object.keys(STAGE_JOB)` insertion order is load-bearing: freeze an explicit array. `dutyView` calls `idleSeats` and
   `liveMarker` separately: one pass. `D:~316` the file is 316 lines in one module: split `mayJudge`/stakes into `devops-independence.mjs` if it grows.

## Verdict
Request-changes, no design objection. N1, N2, N4 are the ones to fix before integration (purity, loop stoppage, authority leak); the rest are tests and policy notes. E1 (the earlier blocker) is really fixed and the
mutations above turn the tests red.
