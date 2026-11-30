# Report T: acceptance tests written first

Files (all new, in the T worktree; patch in patches/T.patch): scripts/devops-acceptance-fixture.mjs,
devops-acceptance-comments.test.mjs, -hours.test.mjs, -closure.test.mjs, -duty.test.mjs. 55 tests.
They go only through `runWord` and existing exports (`createSprint`, `addGoal`, `assignWork`, `acceptWork`, `completeWork`,
`boardChange`, `readBoard`). The fixture makes a git repo, a sprint, two goals, one allocation with a lead per team, a BA in
`.devops/loop.json`, three coders with accepted work, QA/reviewer/security/idle seats.
`refuses()` fails a test whose refusal is "unknown /devops word", so a missing word can never pass as a refusal.

Coverage: permission matrix per word (writer, non-writer, other team's lead, outsider, unbound, orchestration); comments
(kinds, role stamping, inert text, size); hours (limits, bad types, append-only, assignee only, drift, points); budget and
over-budget (strict), reassign only when over budget or stalled, several seats, old seat locked out; status; concern
overwrite and ring log, orchestration only, input validation; closure default `all`, ladder, person-only set, unknown level,
evidence per level, policy close recorded `by: policy`, no merge report approved, closed twice refused; duty assign/return;
spoofed field, CLI `--as` by a bound seat, six parallel writers on the store lock.

## Results (ran: `node --test scripts/devops-acceptance-*.test.mjs` in the worktree)
`# tests 55  # pass 2  # fail 53`. Lint: `node scripts/devops-lint.mjs check --staged` -> `staged: PASS, 0 blocking, 0 non-blocking`.
Failures, by cause:
- 49 fail with `unknown /devops word: comment|hours|budget|reassign|concern|closure|close|duty`: expected, words not wired.
- `status` tests (28, 29, 30, 31): the word EXISTS (orchestrate.mjs:345) and returns `{ state: 'none' }`; collision, see wiring.
  Test 31 fails with "the call was refused" because the old word does not throw.
- test 39 (parallel writers) fails on the missing `hours` word inside the child processes.
- Passing (2): test 38 (CLI: a seat bound with DEVOPS_SEAT naming another seat with --as is refused; existing behaviour)
  and test 40 (a status read changes nothing). My first run of 38 failed because I fed it an empty input file (my bug, fixed).
No test expectation is known to be wrong, but the goal field names in the close tests are guesses (see wiring).
NOT RUN: claude plugin test, mcp-smoke, the full npm test (shared files not touched; not asked).

## Open questions
1. `status` collision (extend the old word, or rename).
2. How the person is represented to a role-checked verb once the token exists (undefined caller + token?).
3. Goal field names for kind, evidence, sensitive, security and client sign-off (closure stream decides; adjust `ready()`).
4. Two things the contract does not pin and the tests do: hours entry cap 24 and strict over-budget (decisions D1 say so).


# T, third pass (Reviewer's findings B1-B8, R1-R12 and the rulings)
Fixed: B1 (W2's real fields and a real git side branch), B2 (the "no push" test now compares the reports and asserts none
approved after a real policy close; the security half is covered by the BA-final-signature rule, which W2 says implies it),
B3 (garbage, empty, wrong-case stored levels in git config read as `all` and close nothing), B4 (async children started
together), B5 (row-count tautology replaced by a before/after comparison), B6 (independence: author never lent to judge,
independent seat may judge, authoring-team seat not lent, one loan only, history row, exact return role), B7 (thread ids
compared and shaped `thread-<hex>`), B8 (renamed), R1 (`refuses` rejects crashes), R2 (role negatives for budget, reassign,
level setting, close, concern, duty, reviewer/security on every change word), R3 (ring bounded, tree valid/invalid/absent,
commit forms: 7..64 lowercase hex), R5 (role stamps pinned), R6 (triaged only for a bug goal), R7 (float string check removed),
R8 (note limits, neither hours nor points, no budget not reassignable, real reassigned rows), R9/R10 (exact return role,
exactly one loan), R11 (CLI `--as` test removed; devops-caller.test.mjs owns it), N1 (cleanup), N2 (thread shape), N5.
Not done: R4 (evidence that a ledger line backs: W2 checks shape only, report as a gap), R6 for the six other statuses (the
contract gives no source state for open/testing/qa/ba-review/human-signoff), N6 (dashboard output).
Run: `node --test scripts/devops-acceptance-*.test.mjs` -> tests 83, pass 1, fail 82. Failures are: missing words (comment,
hours, budget, reassign, concern, duty, closure(set), close), `devops-token.mjs` absent (13), and `refused because the word is
missing` (20, the guard working). One pass: a status read changes nothing. Lint on all my files: PASS, 0 blocking.
MCP file unchanged (10 tests, all red on the missing tools); its patch is refreshed in T2.patch.

# T, fourth pass (S24, W1 status mapping, W2 revised shapes)
- Status: new scripts/devops-acceptance-status.test.mjs (9 tests) covers every goal state through the `status` word, with
  goals moved by the board's own `moveGoal` (fixture `moveGoalTo`, new unallocated GOAL_C so `done` is reachable): backlog and
  ready open, bug backlog triaged, in_progress in-development, review testing, qa and security qa, done ba-review, report
  `to_person` human-signoff (denied/preparing/awaiting_ba back to ba-review), closed record or client signoff, blocked shows the
  status it left, unknown goal, `__proto__`, `constructor`, `toString`, '', a number, an unknown state all refused, status open to
  every caller and read-only, no goal keeps the old view. I checked them against W1's real `statusOf` (scratch copy, word
  extended): 9 of 9 pass. In the real tree they are red only until the word is wired. The report row is written by hand
  (`setReport`), as W1's own test does.
- W2's revised contract now drives the closure tests: found tree to fixed tree gives the changed paths (git), a `check` entry
  is a hand-off id (`handoff-000002`, qa-to-security) resolved on the board, a bug needs fixed-in AND a check (a repro alone is
  refused), a clear Security sign-off and the review/QA hand-offs are required (tested with `security: false`), sensitive floor
  (src/parse.js is the plain code path; scripts/ is sensitive), supplied paths must be inside the git difference. The fixture
  writes the judging teams and hand-offs as board literals (the shape W2's own tests use); a real Done chain is not replayed.
- S24 stale: test added ("a fix whose tree is no longer the goal tree ... waits for the person"): after the side branch moves
  on, the close is refused with a message naming the tree or stale. The exact message and the definition of "current tree"
  (I use the tip of the fixed branch) are my reading; W2 has not shipped it in the patch I read.
- Dropped: the reopen word and `policyClosed` (no such thing). Status tests moved out of the comments file.
- Results: acceptance files: 89 tests, 2 pass, 87 fail (words missing, devops-token.mjs missing, status still the old word in
  the real tree). MCP file: 13 tests, 1 pass, 12 fail. Lint on all: PASS.

## What I cannot test yet, and why
1. The person token path (14 tests): devops-token.mjs is not in the T worktree; `input.personToken` is my guess.
2. The role-stamp, thread and check-in shapes of `comment` until W1's patch is wired (the tests pin: role names assignee, lead, ba, qa,
   reviewer, security, orchestration; `checkin {status, needs, summary}`; `thread` input).
3. Over-budget notice to the lead (S12): W1's mechanism is unknown; the test reads unread threads of the lead.
4. The full Done chain: closure tests use hand-written hand-offs, signoffs and report rows; a real chain replay needs the
   goalDone/leadSignOff path with independent teams, which is not worth replaying here.
5. Real evidence validity beyond the hand-off record: W2 found no machine check ledger.
6. Hook and Bash-guard behaviour (stream S owns hooks tests); MCP behaviour beyond the tool list until the tools exist.
7. Dashboard output of comments and seats (N6).
8. A person path over MCP: by ruling no tool sets the level, so it is untestable there by design.
