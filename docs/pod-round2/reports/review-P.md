# Review of stream P (W2 as temporary Reviewer; W2 did not write P)

Method: applied patches/P.patch to a copy of the tree (`scratchpad/rvP`), ran P's own tests (19 pass), cross-checked the
table against the code with a script (WORDS keys, every `name:` block in mcp/server.mjs), and ran 8 mutations of
devops-permissions.mjs against P's tests. Line numbers are patch lines of patches/P.patch (`P:n`) or tree lines.
Not run: hooks tests, mcp tests, claude plugin test.

## Verdict: request-change (3 blockers)

## Blockers
B1  P:329-334 / P:496-500, the manager rule and several rows are untested. Mutations that left all 19 tests green:
    (a) delete the `roleMayUse` check (P:331); (b) `chain.pushed` changed to `anyone` (P:174); (c) `publish-sign`
    changed to `anyone` (P:155). The test at P:496 passes because LEAD is not `client`, not because of the manager rule,
    and its second assertion reads the table only. These tests cannot fail for the thing they name. Needed: a test
    where a caller holds the role in the row and `roleMayUse` alone refuses (e.g. a verb listing `lead` with tool
    `push`), and one test per row class asserting the refused callers (a table-driven test over VERBS that, for
    each row, tries a stranger, an unbound caller and a wrong role and expects refusal unless `anyone`).
B2  P:353 (`person: input.person === true`) with wiring/P.md section 1 code: `guard(board, word, { ...input, loopBa, mayJudge })`.
    `person` is not overridden after the spread, and `input` comes from `--input FILE` JSON
    (scripts/devops-orchestrate.mjs:inputFor, which only forces `caller`). A seat that writes `{"person": true}` in its
    input file becomes `client` for every person-only word. The wiring prose says "strip", the code does not. Same
    shape in the MCP snippet (section 2): `...args` then caller; `args.person` passes if the tool schema allows
    extras. Fix: set `person` explicitly AFTER the spread (`person: verifiedPerson`, false by default), and add a test
    that `runWord(dest, 'vision', { person: true, caller: seat })` is refused.
B3  P:234-240 `leadOf` returns the lead from the FIRST allocation naming the team, not the latest or the goal's sprint.
    Reproduced: allocations s1 lead a1, s2 lead a2 for the same team -> `leadOf` = a1. The old check it is meant to
    replace (devops-scrum.mjs:1624 `checkReportLead`) uses `allocatedTeams(next, row.sprint)`, i.e. per sprint. After a
    lead change the old lead keeps budget/reassign/comment rights and the new one is refused: an authorization decided
    on a stale record, and D7 (lead reassignment) depends on it. Fix: take the allocation of the goal's sprint (or the
    newest) and test a lead change.

## Requests
R1  Coverage hole: `config_set` (mcp/server.mjs:812, writes .devops/standards.json, the lint gate's own config) has no
    `annotations` at all, so it is neither `readOnlyHint: true` nor `false`. P's test filters on `readOnlyHint: false`
    (P:415) and misses it; the wiring guard ("every tool that is not readOnlyHint: true") would then refuse it as an unknown
    verb. Add a row (client only; the tool says "only when the person asked") and change the test to "every tool that is
    not `readOnlyHint: true` has a row". Script check: the only tool without a row is `config_set`; everything else maps.
R2  P:200-203 gives `anyone` to mutating tools: `tag_create`, `tag_pr`, `release_version`, `install_devops_team`,
    `ensure_gitignore`, `add_language`, `mindmap_*`, `story_*`, `cleanup_scan`, `ghas_plan`, `version_check`. `anyone` lets an
    unbound or any seat run them. `tag_create` and `release_version` change tags and the plugin version: orchestration or
    client only. The "read" meaning of `anyone` and "no board effect" are being mixed; use a separate `project` class or
    list real roles, and keep `anyone` for reads.
R3  P:174 `chain.pushed` allows `seat`. `decide` then records a push (recordPush) for any approved report named by a seat
    typing `devops-chain pushed --tree X`; nothing proves a push happened. P says tests record a seat as pusher; fix the
    tests (use orchestration) and restrict to `orch`, `client` (the hook's consumeGrant runs with no seat).
R4  P:17-18 `decide` authorizes with `who.seat` for seat words but `who` (a string, `seat || 'orchestration'`,
    devops-chain.mjs:actor) for others, so an unbound terminal becomes the string `orchestration` and also `person: true`
    (P:36). Unbound = person+orchestration at once. This is the stated placeholder, but D9 says fail closed: until S's
    token exists, `chain.merged`/`chain.pushed` are reachable by anyone who unsets DEVOPS_SEAT. Say so in references/board.md
    (P's report mentions it); do not call the chain "fail closed" in the docs.
R5  "One table" holds for permissions, but lead and BA lookups are still duplicated: devops-scrum.mjs `checkReportLead`
    (:1624), `teamAnalyst` (:958), `sprintAnalyst` (:778) and devops-teams.mjs `isLead` stay, and P's `analystOf` (P:246)
    is a fourth copy of teamAnalyst's body. Project rule: never two functions that do the same thing. Make those delegate
    (W1/W2 own the scrum hunks) or move the body once and import it; wiring/P.md only lists it as a to-do.
R6  P:296-302: `jobRoles` is only reached when `goal` or `work` is known; a judging-role verb with `scope: 'none'` can never be
    held (fails closed, fine), but no row uses a judging role for `who` except through `comment` (assignee covers it).
    So qa/reviewer/security rows are effectively dead: the tests at P:467-478 test `rolesFor`, no verb requires them.
    Confirm intent (D8 says reviewer/security comment only; that is satisfied by `assignee`) and delete the dead branch or
    add the verbs that need it (qa/security sign-off words).
R7  P:282-285 `mayJudge` is called with `board, id, goal` only; the seat is checked against `held` rows, but a QA seat that
    holds a `qa` row on goal A and comments on goal B is not an assignee there and has no role: fine. A seat id that is
    well-formed but unknown to the board passes `seat` rows (P:256 `isAgentId` only). Rows with only `seat` (merge-ok, done,
    handoff_send, team_item_*, catalog_*) then rely on each function; list that in the docs.

## Nits
N1  P:266 `placeOf` is also the name of W2's exported helper in devops-concerns.mjs (unrelated: different module, not a
    conflict, but two functions with one name). W2 will rename its own to `placeFrom` if the Orchestrator prefers.
N2  P:411 the regex finds WORDS keys by two-space indent and `[a-z-]+`; a key with a digit or underscore is skipped
    silently. Assert against `Object.keys(WORDS)` by exporting WORDS (or runWord's own `unknown word` list) instead of parsing.
N3  P:136 `TOOL_OF` maps `chain.approve` and `publish-approve` to `approve` but `publication.set`/`push-scope.set` to `push`;
    add `closure.set`/`concern`/`close` -> `gate` so a manager can never hold them if a row is widened later.
N4  P:226 the `messages` special case (`'show'`) lives in `verbOf`; move it into `SETTERS` data so the function has no word-specific branch.
N5  P:44 wiring says `status` collides with Addendum B `status {goal}`; resolve in the Orchestrator's word, but then
    `status` stays `anyone`, correct.

## Checks done, passing
- Fail closed: unknown verb refused (P:324; mutation "unknown verb allowed" is caught). Unbound caller refused for every
  non-`anyone` row (P:308-310). A judging role without `mayJudge` is not held (P:283; a missing function is `false`).
- Table coverage vs code: all 27 WORDS keys have a row. All chain words (`approve deny bug load pushed merged waiting
  merge-ok merge-deny done raise`) have `chain.*` rows and `decide` asserts before running any of them (P:17-18); `decide`
  has no other path (the old `isAgentId` check is now covered by the `seat` row). MCP: of 105 `name:` blocks, every
  tool except `config_set` (R1) has a row; the 9 other unmatched names are resources/prompts, not tools.
- `decide` cannot do anything the table forbids by another route: PERSON_WORDS, `pushed`, `merged` and `seatWord` all run
  after the assertion. The risk check before it only adds refusals.
- Single decision point: `authorize` is the only function reading `VERBS`; `guard` and `assertAllowed` call it. No second table.
