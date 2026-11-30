# W1c: QA's acceptance tests run against W1 (wired in a scratch copy)

Setup: wt/W1-run = wt/W1 without .git, node_modules linked. In its scripts/devops-orchestrate.mjs I added the
`status`, `comment`, `hours`, `budget`, `reassign` WORDS exactly as in wiring/W1.md and the guard call
`guard(readBoard(dest), word, input, { person: false, loopBa, mayJudge })` with `{ ...input, role }` passed to the word.
Copied in read-only: P's devops-permissions.mjs (wt/P, the fixed comment-row order; wt/INT2's copy still lists
`assignee` first), INT2's devops-roster.mjs and devops-identity.mjs, T's fixture and the comments, hours, status and
stories tests (the cli and closure/duty files were not requested). Other streams' words (`concern`, `close`, `duty`,
`closure`) and devops-token.mjs are NOT in the scratch copy.

## Runs (exact)
1. First run, nothing adjusted: `# tests 51  # pass 30  # fail 21`.
2. After my code fixes (below) and scratch-only test corrections (listed): `# tests 51  # pass 42  # fail 9`; with the
   check-in/kind correction to test 7 the comments file is `# pass 8  # fail 3` (3, 6, 10 only). The 9 left are not W1.
3. wt/W1 itself after the fixes: `node --test scripts/*.test.mjs` `# tests 519 # pass 518 # fail 1` (package-files:
   devops-budget.mjs not in package.json yet); lint only `devops-duty.mjs:306 lendIdle` (stream D).

## Table (test = number in the run, then name)
| test | verdict | action |
|------|---------|--------|
| 1, 2 comments by qa/reviewer/security | fixture: they have no judging row on the goal, and P's guard needs a held judging row plus `mayJudge` (fail closed) | fixture should give each a judging row (done in scratch: passes) |
| 3 reviewer/security change nothing | words `concern`, `close`, `duty`, `closure` not wired in the scratch copy; hours/budget/reassign are refused ("needs assignee", "needs lead or orch", "needs lead") | none for W1; re-run when the other streams land |
| 6 server stamps the role | QA seat gets `assignee` from the guard in my scratch (judge role needs `mayJudge` true, which the fixture does not arrange); with P's current table order a real judge returns `qa` | fixture/P; W1 stamps whatever the guard returns. Test also expects `'orchestration'` as the stamped role: the guard's name is `orch` (message `agent` is `orchestration`); the test should assert `'orch'` |
| 7 kind, huge text, each kind | TEST WRONG twice: a `checkin` needs the structured body (ruling 4), and BA writes only discussion/checkin (ROLE_KINDS, ruling 2) | test should pass `checkin: {status, needs, summary}` and use `lead` (all kinds) for the five-kind loop; confirmed passing in scratch |
| 8 check-in thread | TEST WRONG: values `on-track`/`nothing` are not the vocabulary (ok/blocked/failed/done; none/seat/manager/orchestrator/human), and the extra key must be refused | test should use the vocabulary; extra-key refusal was CODE WRONG (extras were ignored): fixed, tested |
| 9 unknown/malformed goal | CODE WRONG: `__proto__` passed the existence check (inherited property) and the message for a missing goal said `undefined` | FIXED: `hasOwn` lookups, "a comment names a goal or a thread", "no such goal"; tests added |
| 10 inert text | INTENDED: control characters (ESC) are stripped on store (review R5); the text is otherwise kept verbatim and nothing runs | test should compare against the text with control characters removed |
| 16, 17, 20, 27, 28 bad hours/budget/seats/note | TEST HELPER too narrow: `refuses` only accepts permission words, but these are validation refusals ("hours is a number above zero", "counted in points or hours", "at most 500 characters"); the refusals are right | widen DENIAL (done in scratch) or pin `reason` per call |
| 28 note not text | CODE WRONG: a number/array/object note was coerced with `String()` | FIXED: `cleanText` requires a string; applies to comment text too; tests added |
| 25, 49 reassign without reason | CODE WRONG: Addendum B says `reason?` is optional; I required it | FIXED: default reason is the gate (`over budget` / `stalled`); test added |
| 27 duplicate agent | message mismatch: test expects "duplicate/twice/once" | FIXED message ("an agent is listed twice") |
| 46 comment unread for assignees | TEST WRONG: `kind: 'checkin'` without the structured body (ruling 4) | test should pass `checkin`; passes in scratch |
| 38, 41, 43 (part), 50, 40 | other streams: words `concern`/`close`/`duty`/`closure` and devops-token.mjs absent in the scratch copy | none for W1; hours/budget/reassign parts of 43 verified refused for BA and QA |
| all other tests (status 9, hours 21, comments 7, stories 6) | pass | none |

## Code changes made in wt/W1 (patches/W1.patch refreshed; applies to clean HEAD)
`cleanText` string-only; `commentOn` `hasOwn` lookups and clear message; check-in extra keys refused; `reassignWork`
optional reason, "listed twice"; tests for each in devops-budget.test.mjs.

## For the person/Orchestrator
- Fix in T's files before they can pass: check-in bodies (vocabulary), role names (`orch`), five-kind loop with `lead`,
  control-character expectation, DENIAL regex (or pin reasons), fixture judging rows.
- Real question for P: a judge whose `mayJudge` is false but who has an open judging row is resolved as `assignee` and
  may comment with the assignee kinds; acceptable, but then QA `review` comments depend on `mayJudge`.

## Update after T's refreshed files (fixture/tests at 23:04, T.patch 23:05) and W1 revision 5
Re-run in wt/W1-run with my current code, P's current devops-permissions.mjs, T's five files: `# tests 52  # pass 45
# fail 7`. Previously red and now green: 1, 2 (judging rows in the fixture), 7, 8, 10, 16, 17, 20, 25, 27, 28/29, 46, 49
(T used the check-in vocabulary, role names, control-character expectation and a wider/pinned refusal reason; my message
rewording closed the last three: "must be text", "is not on the board", "needs a goal or a thread").
Still red, and why:
| test | why | owner |
|------|-----|-------|
| 6 server stamps the role | a QA/reviewer/security seat that HOLDS a judging row gets role `assignee`, never `qa`: `jobRoles` (P) requires `mayJudge(board, seat, goal)`, and D's `mayJudge` returns false for a seat that already has a judging row on the goal (`stakesOn` counts its own row as `judged`). So no seat holding a judging row can ever be a judge for `comment`, and QA `review` comments are unreachable. Verified with `mayJudge` on the fixture board: qa, reviewer, security all false. | D and P: the role check must not count the seat's own current row (for example ask `mayJudge` only for seats not already holding the row, or give `jobRoles` a "holds the job on this goal and is independent of the authors" test) |
| 3, 44 (hours/budget/reassign parts pass) | words `concern`, `close`, `duty`, `closure` not in the scratch copy | other streams |
| 39 | same words | other streams |
| 41, 42 | devops-token.mjs and `closure` not in the scratch copy | stream S / closure |
| 51 | word `concern` missing | W2 |
No red test points at W1 code. Rerun after the other streams land.
