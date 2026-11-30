# Wiring and assumptions from stream T (acceptance tests)

Nothing is added to shared files by T. The tests need these WORDS entries (decisions.md Addendum B):
comment, hours, budget, reassign, concern, closure, close, duty, and a `status` that takes `{ goal }`.

## Collision (decision needed)
`status` ALREADY exists (scripts/devops-orchestrate.mjs:345 `status({ dest })`, returns `{ state: 'none' }`, ignores input).
Addendum B says `status { goal }` returns `{ goal, status }`. Either extend the existing word (when `input.goal` is given,
return the goal status; else the old output) or rename the new one. The tests assume the extension. No other word clashes
(hasWord is false for the other eight).

## Assumptions the tests make about shapes the contract leaves open (change the test or the code, not silently)
- caller: an agent hash string, 'orchestration', or undefined (the person). How the person proves itself with the token
  (stream S) is NOT modelled: closure-set uses caller undefined. If the token needs an input field, add it in
  fixture `PERSON` handling in one place (scripts/devops-acceptance-fixture.mjs `call`).
- comment: result `message` has `text`, `kind`, `role`; kind default 'discussion'. Threads stay in `board.threads`.
- hours: result `logged` is the sum in the budget's unit (points when no budget). Log is stored on
  `board.assignments[work]` (the tests only search that row's JSON for the note text). Entry cap 24, and `hours` must be a
  finite number > 0; strings are refused. Seat must be the row's agent in state assigned or accepted.
- budget: result `budget` is JSON containing the unit ('points' default). amount > 0 finite number.
- reassign: result `released` = [work ids], `assigned` = list of new assignment ids/rows (length counts); duplicates
  collapse; unknown seat ids refused; the old seat can no longer log hours after it.
- stalled: two `returned` history events (SEND_BACKS = 2, scripts/devops-vision.mjs stalledGoals) with the goal in a team's
  allocation; over budget = strictly more than the amount.
- close: goal fields the policy reads are `goal.kind` ('bug' | 'docs' | 'feature'), `goal.evidence` (list of objects with
  non-blank `text`), `goal.sensitive` (boolean), `goal.security_blocked` (a stand-in the test uses for "security has not
  signed"), `goal.client_signed` (stand-in for the person's merge signature), and `goal.state === 'done'` as the precondition.
  These field names are MY GUESS; the closure stream may name them differently, then edit `ready()` in the closure test.
  Closed record: `goal.closed = { by: 'policy' | 'client', ... }`; `close` result `{ goal, closed, by, level, evidence }`.
  `close` returns closed:false (no throw) when the level or evidence does not allow it; throws when already closed.
- concern: `goal.concerns = { found, fixed, log }`, log an array holding overwritten values; branch rule uses the project's
  branch check (git check-ref-format style); commit is 7..40 hex (the test uses 40 and refuses 3-char and non-hex).
- closure: `levels` is an array containing all four D4 names; unknown level refused; the setting lives in git config
  `devops.closure` (the fixture folder is a git repo, so `git config` works).
- duty: result has `idle` and `assigned` (empty array without `assign`); a row `{ seat, work, temporary: true }`; the board
  seat role gets a truthy `temporary` field while the temporary work is open and loses it (falsy) after the work is done and
  duty runs again; afterwards `current` is the primary role or the next on the chain.

## Tests that cover each word
comment, status: scripts/devops-acceptance-comments.test.mjs. hours, budget, reassign:
scripts/devops-acceptance-hours.test.mjs. concern, closure, close: scripts/devops-acceptance-closure.test.mjs.
duty and hostile cases (spoofed caller, CLI --as, parallel writers): scripts/devops-acceptance-duty.test.mjs.
package.json `files`: test files are not published; the fixture is test-only and not imported by any bin, so no entry.

## Update after the BA coverage list and the Addendum A ruling
- scripts/devops-acceptance-fixture.mjs imports `./devops-token.mjs` dynamically (top-level await, no failure when absent) and
  exports `personCall(dest, word, input)`: it runs the word unbound with `input.personToken = issueToken(dest)`. The field
  name `personToken` is my guess for how the token reaches `runWord`; if S passes it another way, change `personCall` only.
  Tests that need the person fail with "devops-token.mjs is not there yet" until S lands.
- Closure level set: an unbound call without a token, or with a wrong one, must be refused (closure test, stories test).
- New guesses (scripts/devops-acceptance-stories.test.mjs): comment accepts `thread` (join an open thread); the over-budget
  notice reaches the lead as an unread thread whose JSON contains "over budget" (via `unreadThreads`, entries with `thread`
  or `id`); evidence entries may carry `tree` and are stale when HEAD^{tree} differs; a bug at bugs-evidenced needs
  `concerns.fixed`; `closure` view returns `policyClosed: [goal]`; `close {goal, reopen:true}` by the person (with token)
  removes `goal.closed`; the log (devops-log `readLog`) records refusals and the trail (word, caller, ok, error); a policy
  close adds nothing to `publications` or `signatures`; status of a goal with `client_signed` reads `closed`.
- `status` is extended (coordinator ruling); the tests stand.
- S17 (status trail): covered through the word log, since status is derived (D5). S8 "unanswered check-ins list for the
  Daily Scrum" has NO test: the contract names no word or field for it (needs a decision).
- The seat field is `temporary` (duty test already uses it).


## Update after the Reviewer's review (review-T.md) and the coordinator's rulings
- Closure state now uses W2's real shapes (wt/W2 devops-closure.mjs): `goal.kind` ('bug'|'feature'|'improvement'),
  `goal.signoffs` as `[{step:'lead'},{step:'ba'},{step:'ba_final'}]` and `{step:'client'}` last for the client's signature,
  evidence `{type:'check', ref, result:'pass'}` or `{type:'repro', note}` passed to `close` as `input.evidence`, the fixed-in
  place read from `goal.concerns.fixed` (never supplied). The invented fields (evidence on the goal, sensitive,
  security_blocked, client_signed) are gone. `signoffs` is written to the board by the fixture (`reachBaFinal`,
  `clientSigns`), as W2's own tests do; the full Done chain is not replayed.
- Ruling "paths come from git": the fixture makes a REAL side branch `side/fix` with a commit touching chosen files and
  records it with the `concern` word (branch, commit, tree). The tests assume the policy lists changed files as
  `git diff --name-only main...<concerns.fixed.commit>`, ignore any `paths` in the input (tested), and refuse an empty list
  (fixed commit = main, tested). W2 must switch from `input.paths` to this; the base ref `main` is my assumption.
- `refuses()` now fails on a TypeError or a "Cannot read / undefined" message and requires a refusal-kind message (or a given
  pattern); most role denials use the default pattern.
- Duty: the fixture gives the idle seat a finished researcher row in team-000002 so it has a team (D's `teamOf` needs one).
  The dry run is expected to return `idle` and no assignment (D's dry run returns `plan`, not `assigned`: the tests accept
  that). `finishTemporary` is imported from scripts/devops-duty.mjs inside one test (not through a word).
- Rulings applied: orchestration may comment (role 'orchestration'); check-in body `checkin: {status, needs, summary}` and
  an unknown key refused; `released` is an array of work ids and a duplicate agent is refused; backlog is `triaged` only for
  `kind: 'bug'`, else `open`; comment text 10000 ok / 10001 refused; note 500 ok / 501 refused.
- Role stamp vocabulary assumed: assignee, lead, ba, qa, reviewer, security, orchestration (R5). Pin it in Addendum B.
- Dropped: S24 stale evidence by tree (W2 has no staleness rule; Open question for the Orchestrator: should a fixed-in whose
  tree is no longer the branch tip wait for the person?). The invented `policyClosed` list and `reopen` stay in the closure
  test (S25, still a guess; W2 has neither).
- Cleanup: the fixture removes its temp dirs on process exit.
