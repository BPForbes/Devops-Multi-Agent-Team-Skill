# Review of stream T (acceptance tests), reviewer seat R (not the author)

Looked at (wt/T/scripts at 22:39Z, files existed): devops-acceptance-fixture.mjs (134 lines), -comments (123), -hours (151),
-closure (203), -duty (113). I re-read nothing later; T.patch has since landed in patches/ and I did not review it.
Method: for each test I asked "what code change would still leave it green?" Line numbers are per file.

## Blockers (the test cannot fail, or it checks something other than its name, or it needs fields nobody was told about)

B1 closure.test:12,22,107,128,148,157,167,175,183 and fixture.patchGoal:113. The tests build state with fields T
   invented: `kind` (bug|feature|docs), `evidence` as `[{type,text}]`, `sensitive`, `security_blocked`, `client_signed`.
   decisions.md D4 and Addendum B name none of them. The coder of W2 cannot know them; the tests stay red or force W2 to
   adopt T's schema. They also bypass the existing paths that already carry this state: a bug goal comes from
   `fileBugReport`/`bugIssue` (scrum.mjs), the client signature from `goalVerdict` -> `clientSignOff` (the Done chain),
   the security sign-off from goal state `security` and the handoff `security-signoff`. Fix: either put the field names
   in Addendum B (Orchestrator decision) or build the state through those board functions.
B2 closure.test:154-163 ("grants no push and skips no security sign-off"). The final assertion filters
   `board.reports` for `approved`; the fixture creates no report, so the list is empty whatever the code does. The first
   half only tests the invented `security_blocked`. Fix: create a real merge report (scrum.mjs prepareMerge path) and
   assert it stays unapproved, and assert a goal with no security sign-off (existing state) is not closed.
B3 closure.test:99-103 ("a bad stored value reads as all"). It never stores a bad value. The fail-safe default is the
   main safety property of D4 (unknown or missing = `all`). Fix: write a garbage `devops.closure` with `git -C dest
   config` and assert `closure` shows `all` and `close` does not auto-close an evidenced bug. Same for an empty value.
B4 duty.test:297-309 (two writers lose no hours). `Promise.resolve().then(run)` runs `execFileSync` inside each
   callback; they execute one after the other, so no two writers overlap and the lock is never exercised. It passes with
   no lock at all. Fix: `execFile`/`spawn` asynchronously and start all children before awaiting any.
B5 duty.test:261 `assert.equal(readBoard(dest).assignments === undefined, false)`: `readBoard` runs `normalizeBoard`,
   so `assignments` always exists. Tautology. Replace with "no assignment row was created" (compare row count before and
   after a refused call).
B6 duty.test, whole file: none of the independence rules (reports/R-duty-rules.md section 5) is tested. Missing: a seat
   that coded goal G is not lent to review/QA/secure G; a QA seat that coded G cannot review G; no second concurrent loan
   for one seat; no loan past OPEN_WORK_LIMIT; promotion after finishing G does not put the author in a judging role for G;
   a loan appends to history. Without these the stream D verdict "done" proves only the happy path. (D10 was decided after
   my rules, so this is the largest gap in the file.)
B7 comments.test:193-202 ("answer the BA in the same thread"). It checks both strings are stored somewhere in
   `board.threads` and ends with `assert.ok(ask.thread)`; it never compares `ask.thread` with `answer.thread`. The title's
   claim cannot fail. Fix: `assert.equal(answer.thread, ask.thread)` and one thread with two messages, or rename the test.
B8 hours.test:320-324 name says "unknown, released or another seat work" but no released work is tested (the
   released case appears only in the reassign test, :363). Add the case or fix the name.

## Requested changes (fix before the tests are used as acceptance)

R1 fixture.mjs:100-110 `refuses(run, reason)` passes on any throw. Most calls omit `reason` (hours.test:298 passes
   `undefined` on purpose), so a TypeError, a typo in the word's input check or a missing-field error looks like a correct
   denial. Fix: require a reason pattern for every role denial, or at least reject `TypeError`/"Cannot read" and assert the
   message names the refusal (who may run it). The check "refused because the word is missing" is good; keep it.
R2 Missing role negatives (each role in the table must be refused; today only some are):
   - hours.test:331 budget: reviewer, security, coder2 not tried. :385 reassign: reviewer, security, coder2 not tried.
   - closure.test:91 level setting: qa, reviewer, security, otherLead, outsider not tried; :176 close: qa, reviewer,
     security, outsider not tried; :60 concern covers all, good.
   - duty.test:258: coder, qa, reviewer, security not tried.
   - comments: BA or lead of ANOTHER team (fixture has one BA only; `otherLead` is tried, another BA is not), a seat released
     from the work, a closed goal, unknown goal, malformed goal id (`__proto__` is only tried for `status`), non-string
     text, `kind` values `bug|repro|review` accepted. Also reviewer/security "may comment but not change anything else":
     they are tried on hours (:297) but not on budget, reassign, concern, close, duty, closure.
R3 closure.test:35-55 and 46-55: nothing tests that the ring `concerns.log` is BOUNDED (D6). Write many overwrites and
   assert the log length stays at the ring capacity and keeps the newest. Also no test for the optional `tree` input
   (valid, invalid, absent) and none for `commit` as a 64-hex SHA-256 id or uppercase hex; BAD_COMMITS rejects `abc`
   (:15) which makes a short SHA illegal: say so in the contract or drop that row.
R4 closure.test:113-123 accepts any non-blank evidence text. D4 says the evidence is something "the orchestrator can
   check" (a passing check-ledger line, a reproduction note, a fixed-in tree). Add the negative: evidence that no ledger
   line backs, or a failing line, does not close. Needs the contract to say how the check works (Orchestrator).
R5 comments.test:177-179 stamps: only asserts non-empty and different between two seats. Pin the vocabulary in Addendum
   B (assignee, lead, ba, qa, reviewer, security) and assert the exact value.
R6 comments.test:230-236 and :221-228: only 2 of the 8 statuses are pinned by a state (triaged, in-development); the other
   six (open, testing, qa, ba-review, human-signoff, closed-by-policy) are never produced. And `backlog -> triaged`
   (:233) is a mapping decisions.md D5 does not state; in my round 1 notes triage is a `triage` handoff, not backlog.
   Cite the source or move the mapping into Addendum B.
R7 hours.test:286-292: "no float tail" (`String(out.logged).length < 8`) imposes a rounding rule D1 does not state. Either
   add it to the contract or keep only the tolerance check. Also `assert.equal(<bool>, true)` should be `assert.ok`.
R8 hours.test, missing cases: neither `hours` nor `points` given; both given; an hours entry on a points budget (D1 says
   "in the row's unit": does it count?); a budget lowered below what is logged; a budget set twice; `note` too long or
   not a string; a work row `done`/`released`/`carried` (see B8); reassign on a row that has no budget set (never over
   budget) with the goal not stalled; reassign assigns real rows (check goal, job, team, `released_by`, the old row state
   `released`, and that `held`/OPEN_WORK_LIMIT still apply: hours.test:361-362 only counts lengths).
R9 duty.test:243-254: the promotion assertion allows `researcher` or `coder`, so it passes if nothing is promoted; assert the
   exact outcome the contract gives (return to `temporary.from`, or next role on the chain for a finished row) and the
   history row.
R10 duty.test:264-271 asserts `open.length <= 1`; the name says "open work limit" (OPEN_WORK_LIMIT is 3). It also passes
   when duty assigns nothing. Assert exactly one loan and that a seat already at the limit gets none.
R11 duty.test:286-295 repeats scripts/devops-caller.test.mjs (base file, same "cannot act as" check). The project rule is
   one test per behaviour; delete it or move it there.
R12 fixture.mjs:84 writes `.devops/loop.json` by hand and :42 `board.allocations` by hand: acceptable (the real paths need
   a draft and a full allocation) but say so, and note `seedAllocation` omits fields `allocateAutopilot` writes. The
   person is modelled as `caller: undefined` (:25, :97) while Addendum A says person-only words need the person token:
   state in the fixture how the token is represented to `runWord`, or every "PERSON may set the level" test (closure.test:95,
   :102, :115...) will fail against stream S's real gate.

## Nits

N1 fixture.mjs:79 and every test: `mkdtemp` directories are never removed (60+ per run). Add a cleanup `after` hook.
N2 comments.test:155, :149 `assert.ok(x.thread)` checks truthiness only; compare to a thread id shape (`thread-<hex>`).
N3 comments.test:221-228 `STATUSES.includes` is true for any of 8 values; assert a value for the fixture's known state.
N4 hours.test:329 `assert.deepEqual` on two strings: use `assert.equal`.
N5 duty.test:273-277 `accepted()` is declared after its first use (works by hoisting, reads badly) and mutates a row by hand
   instead of calling `acceptWork` (board.mjs), which the fixture already imports.
N6 comments.test:204-211: also assert how a comment shows in the dashboard/status output if it is shown there (UNVERIFIED
   whether `writeDashboard` prints message bodies); raw ESC and newlines must not reach a prompt.
N7 Coupling: tests use only Addendum B words and result shapes, except `patchGoal`/`stall` field names (B1) and
   `completeWork`/`boardChange` imports in duty.test:12,16 (existing functions: fine). `stall()` matches the real counter
   (`event: 'returned'`, devops-vision.mjs:stalledGoals): good.

## Good (keep)

Own temp dir per test; fixed timestamp `AT` (no clock flakiness); fixture built from `createSprint`, `addGoal`,
`assignWork`, `acceptWork` rather than new code; `refuses` rejects "unknown word"; bad-input tables for hours/branch/commit;
"a comment changes nothing but the threads" and "bad hours change nothing" compare whole-board state.

## Verdict
Do not accept T as the acceptance suite until B1-B8 are fixed. P, S and W1 had not landed when I wrote this (patches/ held
BA, BA2, D, R, T only); I will review them when they appear.
