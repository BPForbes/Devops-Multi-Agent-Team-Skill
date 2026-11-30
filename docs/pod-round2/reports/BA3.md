# BA3 (revised): backward-compatibility tests

Files: scripts/devops-compat.test.mjs (14 tests), scripts/fixtures/old-board.json. Patch: patches/BA3.patch.
Lint: `devops-lint check --staged` -> `staged: PASS, 0 blocking, 0 non-blocking`.
Run now: 14 tests, 2 pass (fixture shape, readBoard loads), 12 fail only because the words are not wired
(`unknown /devops word: hours|budget|comment|reassign|concern|closure|close|duty`; `status` returns the draft view, not a
goal status). Behaviour assertions are therefore UNVERIFIED until wiring.

Fixed after review (review-BA3.md):
- B1 comment sends a structured `checkin {status, needs, summary}` and asserts the stored message role is `ba`.
- B2 status asserts exact words: open goal `open`, bug goal `triaged`, done-not-signed `ba-review`, client-signed `closed`.
- B3 closure asserts the four level names, not a shape.
- B4 close: the client-signed goal closes with `closed === true`, `by === 'client'`; the open goal is refused with
  /needs the person/. `refusedWith` asserts a stated reason and rejects TypeError and missing-field messages.
- R1 fixture: sign-offs now have matching `chain.signature` entries in `signatures` (8), distinct signers, plus a bug goal
  (`kind: 'bug'`), a goal signed only to `ba`, and an old-shape `seatRoles` record (`doing`, `since`, no `temporary`).
  Not added: a thread without `item`, `done`/`released` rows, a held row, `author_agents`, a report in `to_person`.
- R2 the regex no longer matches the bare word `undefined`; only TypeError and "cannot read propert", "is not iterable",
  "is not a function".
- R3 budget is called directly and its result asserted. R4 write-back compares every old board key (minus the row's new
  `log`, `budget`). R6 duty: the coder with an accepted row is not idle and its row is unchanged after `assign: true`.
  R7 an unbound caller is refused `hours`. N1 key walk instead of substring search. N2 temp folders removed in `after`.
Not done: R5 (same status on a new and an old board): needs the final board functions; N3 sharing T's makeProject helper.
Assumptions to check on landing: `hours` returns `budget: null` on an old row; `closure` returns `levels` as array, object or
list of {level}; the unbound-caller refusal message is not asserted beyond "refused".
