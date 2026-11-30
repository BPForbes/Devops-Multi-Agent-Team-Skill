# Review of BA3 (patches/BA3.patch: scripts/devops-compat.test.mjs 135 lines + scripts/fixtures/old-board.json), reviewer seat R

Method: for each test I read the code it should exercise (W1, W2, D, P patches and the base) and asked which one-line breakage leaves it green.
`T:N` = line in the test file as numbered in the patch minus the 6-line hunk header (I cite the patch line: `P:N` = patch file line).
BA3.md says 2 of 13 tests pass and 11 fail only because the words are not wired; I could not run them, so behaviour assertions are UNVERIFIED.
No dependence on the orphan cluster.

## Blockers

B1 P:94-97 (comment on an old goal) calls `comment` with `kind: 'checkin'` and text only. The ruling and W1 require `checkin: {status, needs, summary}` for a
   check-in; without it `commentOn` throws ("a check-in carries status, needs and summary") and, since the call is not wrapped by `loads()`, the test fails
   for the wrong reason. Pass the structured body (or `kind: 'discussion'`), and assert the stamped role is `ba`.
B2 P:68-74 status test accepts any of seven words for the open goal (`words.includes(open.status)`). `statusOf` gives exactly `open` for a backlog goal with no
   `kind` (W1 status.mjs:552-553). A bug in the mapping that returns `triaged` or `qa` stays green. Assert `open`, and add a bug-kind old goal -> `triaged` once
   the field is settled. The `closed` assertion for the client-signed goal is right and is the one that proves old boards read as closed.
B3 P:113-117 closure: `Array.isArray(out.levels) || typeof out.levels === 'object'` is true for arrays, plain objects and `null`; it cannot fail on a wrong shape.
   Assert the four level names (`all`, `bugs-evidenced`, `basic-evidenced`, `all-but-risky`) are present.
B4 P:119-122 and 124-127 (close): `assert.ok(out.closed || out.refused)` accepts any refusal text, including an unrelated one; the second test passes for
   `{refused}` of any reason. The contract for an old client-signed goal is settled by W2 (`clientSigned` -> closed by `client`): assert `closed === true` and
   `by === 'client'`; for the open goal assert `closed === false` or a refusal that names "level" or "done". As written both tests survive a bug that closes
   the wrong goal by refusing everything.

## Requested changes

R1 Fixture realism. `old-board.json` has sign-offs with `sig: 'sig-peer'...` ids (P:250-280) but `signatures: {}` (P:212): a real old board has the matching
   `chain.signature` envelopes (`recordSignature`, scrum.mjs). The lead, peer, BA and BA-final signers are all `agent-100001` (the lead), which the
   independence rules would reject on a real board; harmless for loading, wrong as a model of old data. Generate the signed goal through `goalVerdict`/`sign`
   at the base commit (the throwaway generator already ran from board functions; extend it to the chain), or say in the file that the sign-offs are hand-written.
   Also no old-board variants for: a goal with `signoffs` ending at `ba` (not signed), a report in `to_person`, a thread without `item`, an assignment in
   `done`/`released`, `seatRoles` present with the old record shape (`primary, current, history, doing, since`, no `temporary`), a `held` row, and a goal with
   `author_agents`. Those are the old shapes the new code reads (`jobRoles`, `statusOf` reports, `dutyView`, `commentRole`, `mayJudge`).
R2 `loads()` (P:43-51) treats a message matching `/cannot read|undefined|is not iterable|is not a function/i` as a crash. `undefined` also appears in legitimate refusals
   (W1 `needManager` prints `(${lead})`, which is "undefined" when no lead exists, P `missingRole`). Match error CLASS (`TypeError`, `RangeError`) only and keep
   the message check to the first three patterns.
R3 P:84-89 budget test wraps `budget` in `loads()` and discards the result; if the budget call was refused for a legitimate reason (identity), the next `hours`
   assertion fails with a confusing `over` mismatch. Call `budget` directly and assert its result, then log.
R4 P:134-141 write-back test compares only sign-offs, one thread length and the assignee. Make it stronger: after a new word writes, `deepEqual` the whole old
   board minus the fields the word is allowed to add (`assignments[work].log`, `.budget`), so a normalizer that drops or renames any old key is caught (old
   `reads`, `allocations`, `exceptions`, `meetings`, `history` arrays).
R5 No test that a NEW board and the OLD board give the same `status` for equal state (BA3.md open item). Add: build the same goal state through board
   functions and through the fixture and compare `statusOf`.
R6 P:129-132 duty: the old board has no `seatRoles`; the test asserts only `Array.isArray(out.idle)`. The old coder with an accepted row must NOT be idle and the
   assignment must not be altered; assert `out.idle` excludes `agent-100002` and that `assign: true` on this board does not give work to a seat that has an open row.
R7 Identity: the tests pass `caller` straight into `runWord` (T's fixture does the same). The person-only `closure` show uses `undefined` caller; after S/P the
   unbound caller is refused for role-checked words, so make clear which words are open to the unbound caller (status, closure show) and add one test that an unbound
   caller is refused `hours` on the old board.
R8 Test names promise more than they check: P:99 "refused for budget or stall, not for a missing field" is checked by `loads` + regex (good); P:124 "waits for the person
   at the default level" asserts only "not closed by policy". Rename or strengthen (B4).

## Nits

N1 P:54-59 the "no new field" test searches substrings of the JSON text: `'"kind"'` matches a legitimate `"kind"` in a future old-board field; use key walks. Also `'budget'`,
   `'concerns'` etc. would match inside description text.
N2 `mkdtemp` directories never removed (also `git init` per test; 13 tests). Add an `after` cleanup.
N3 `oldProject()` (P:30-38) duplicates T's `makeProject()` skeleton (git init, loop.json); share one helper if T's fixture can take a ready board.
N4 `OLD.work`, `OLD.sprint`, `OLD.thread` are fixture keys beside `board` and `loop` (P:294-296): fine; the `sprint` key is unused in the tests.

## Mutation notes (read-only reasoning)
- Remove the "no budget means never over" guard in `budgetOf`: `row.budget !== undefined &&` removed -> `undefined.amount` TypeError -> P:76-82 fails. Good.
- Make `statusOf` read `row.closed.by` without optional chaining: the old signed goal has no `closed` -> TypeError -> P:68-74 fails. Good.
- Drop the `item === undefined ||` clause in `openThread`: not caught here (the old thread HAS an item); T's comment tests catch it.
- Make `reassignWork` ignore the missing `log`/`budget` and release the row: P:99-103 catches (asserts a budget/stalled refusal).
- Break `normalizeBoard` defaults for `seatRoles`: P:129-132 would crash in `dutyView` -> caught.
- A `concern` write that replaces `goal.concerns` instead of merging: not caught (the old goal has none); add a goal with a prior `found` and write `fixed`.

## Verdict
Request-changes: B1-B4 (wrong input, accept-anything assertions). The fixture shape is otherwise a good idea (generated from board functions at the base).
