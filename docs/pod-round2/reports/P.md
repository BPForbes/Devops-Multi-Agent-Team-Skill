# Report P (permissions and identity), Coder, round 2 fixes

## Built (patches/P.patch, then P2.patch)
- scripts/devops-permissions.mjs: `VERBS` (every WORDS key, Addendum B word, `chain.*` word, every tool that is not
  `readOnlyHint: true`, including `config_set`), `verbOf`, `checkRow`, `authorize`, `assertAllowed`,
  `guard(board, name, input, trusted)` (returns the matching role), `contextOf`, `needsPerson`, `rolesFor`, `holdsRole`.
- scripts/devops-roster.mjs: `leadOf` (= devops-board.mjs `teamLead`, newest allocation) and `analystFor` (latest held planning,
  optional sprint, loop BA fallback). devops-scrum.mjs `sprintAnalyst`, `teamAnalyst`, `checkReportLead` delegate to them.
- scripts/devops-chain.mjs: `decide` asserts `chain.<command>`; `main(argv, { person })` exported; unbound is no longer
  `orchestration`. P2.patch: signatures.mjs uses the shared `holdsRole` (+`mayJudge`).

## Review blockers and decisions
- B1: `checkRow(verb, roles, entry)` exposes the manager rule; tests: (a) contract test pins every row's roles (a widened or
  missing row fails), (b) table-driven test runs every verb against 10 callers (unbound, client, orch, stranger, assignee, lead,
  ba, qa, reviewer, security), (c) `roleMayUse` refuses a lead on approve/push/gate verbs. I reran 10 mutations; each turns at least
  one test red (fail counts): roleMayUse removed 1, chain.pushed anyone 2, publish-sign anyone 2, person from input 1, team from
  input 1, mayJudge default-allow 2, unknown verb allowed 1, unbound treated as orch 3, temporary ignored 1, leadOf first allocation 1.
- B2: `person`, `loopBa`, `mayJudge` come only from the `trusted` argument; test passes `person: true`, `loopBa`, `mayJudge`, `team`
  in input and is refused. `team` comes from the board (work row, goal allocation, deadlock, report); input.team is used only for
  verbs scoped to a team (the named team is the subject; the caller must still lead it). Test: lead of A has no lead role on B's work.
- B3: `leadOf` is the newest allocation; two-sprint test (old lead refused, new lead allowed); `analystFor` newest planning, tested.
- R1 `config_set` has rows (`config_set` anyone, `config_set.set` person); the coverage test uses "not readOnlyHint: true".
- R2 write tools are orchestration only; R3 `chain.pushed` is orch and client; chain tests changed (seat pusher refused).
- R4 unbound is neither orch nor person; chain CLI cannot produce `person` until S wires the token (wiring section 3).
- R5 lead/BA lookups delegated in scrum.mjs; orchestrate.mjs and teams.mjs left (listed in wiring section 7).
- R6 not dead: `jobRoles` holds a finished judging row (state `done`), so a reviewer/qa/security seat with no open row can still
  comment; the table keeps those roles on `comment`/thread rows only. R7 noted: `seat`-only rows (merge-ok, done, handoff_send,
  team_item_*, catalog_*) accept any well-formed agent hash; each function checks the rest. Say so in references/board.md.
- Added: orchestration may comment (ruling); `analystFor` rename; `needsPerson` export; `closure.set`/`concern`/`close` map to the
  manager-denied `gate` tool.

## Ran (P worktree)
- `node scripts/devops-lint.mjs check --staged` -> `staged: PASS, 0 blocking, 0 non-blocking`.
- `node --test scripts/devops-permissions.test.mjs` -> 11 tests, pass 11. chain tests 9 pass. scrum+board tests 86 pass.
- `node --test scripts/*.test.mjs` -> tests 479, pass 478, fail 1: package-files.test.mjs (needs the two package.json lines).
- The worktree carries a temporary `teamLead` in devops-board.mjs (W1's function); it is not in the patches.
- Not run: mcp tests, hook tests, claude plugin test.

## Known loosenings
- Seat-only rows (above). `chain.pushed` no longer allows a seat. The chain CLI refuses person words until S's token is wired.
- Resolved by ruling: researchers keep mindmap_note, story_new and story_link (role `researcher`).
- The bare `analystOf(dest)` name in orchestrate.mjs is unchanged; only the roster function is `analystFor`.

## Late fix (S's finding)
`verbOf('documents', { request: true })` returned `documents.set` but the row was `documents.request`, so the word was refused for
everyone. The row is now `documents.set` (like `publication.set`, `push-scope.set`). New test "every setting form verbOf can name
is a row of the table" reads the SETTERS data and checks `<word>` and `<word>.set` both have rows. Results after the fix: permissions
tests 12 pass; lint PASS; full run 479 tests, 478 pass, 1 fail (package-files, needs the two package.json lines); P.patch refreshed.

## Researcher role and comment order (coordinator rulings, later)
- Added role `researcher` (acting in that job now and not on loan, or holding open research work); `mindmap_note`, `story_new`,
  `story_link` are `researcher` + `orch`. Test: a researcher passes, a coder, a stranger and a loaned researcher are refused; a
  coder holding an open research row passes.
- COMMENTERS now lists the most specific role first (lead, ba, qa, reviewer, security, assignee, orch), because `guard` returns
  the first role the caller holds and W1's `commentOn` picks the thread kinds from it. Before, a QA seat with an open row came back
  as `assignee` and could not write `review` comments. Test added. 14 permissions tests pass; lint PASS.

## Table additions (coordinator, after P3)
- `client` is a commenter (the person may write all five kinds; `guard` returns `client`, listed last so a person speaking for a
  seat still gets the seat's role). `identity` (S's read-only diagnostic word) has a row: anyone. The contract test and the
  generated permissions page are updated; 14 permissions + 3 page tests pass, lint PASS, full run 485 tests / 484 pass / 1
  known (package-files). Patches apply in order P, P2, P3 onto the base; P.patch no longer exports `SETTERS` (P3 does).

## Red-team D1 fix: forged judging hand-offs
- `handoff_send` is kind-aware: the eight kinds above map to `handoff_send.judge`, whose row needs `sender` (job held on the payload's
  goal, in the claimed team, `mayJudge` for judging jobs, an item keeps its goal). `handoff_ack`/`handoff_close` need `party`.
- Tests: scripts/devops-permissions-handoff.test.mjs (6) including the red-team case through `guard`; the contract and table-driven
  tests cover the new rows and roles; a copy of the red-team test is in redteam-tests/ (now passes, uses `guard`). Five mutations
  (drop team check, drop mayJudge, drop item-goal check, everyone a party, drop kind routing) each turn at least one test red.
- QA note answered: a QA seat with an open QA row comes back as `qa` when mayJudge is true and as `assignee` when it is false
  (test "a QA seat with an open QA row comes back as qa").
- Results: lint PASS; permissions tests (4 files) 23 pass; full run 491 tests, 490 pass, 1 known (package-files). P.patch, P2.patch,
  P3.patch re-cut and apply in order. The red-team test in the integration tree that calls `sendHandoff` directly must be changed to
  call `guard` (the board function is intentionally unchanged).
