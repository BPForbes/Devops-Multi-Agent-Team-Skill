# Re-review of stream S (revision 2: patches/S.patch 895 lines, wiring/S.md section 8, reports/S.md "Revision 2"), reviewer seat R

Method: re-read the patch; for each earlier blocker (review-S.md B1-B4, R1-R9) say fixed or not, mutate where the code is readable (the question
is: does a test go red?), then look for new defects. `S:N` = line of the current S.patch. I ran nothing (S reports `claude plugin test` 109/109,
lint PASS, `node --test scripts/*.test.mjs` 475 pass / 2 fail: devops-words for the 8 unwired words, and the new parity test, red on P's `documents.set` vs
`documents.request`).

## Earlier blockers

B1 (identity visible in the hook child): PARTLY fixed. `seatIsBound` (S:589-599 region, `register.ts`) now fails closed: spawn error, exit code other than 0/1, or
   an unexpected value = bound. Mutation: make it return false on a spawn error -> the new test "an undetermined seat is treated as bound" goes red (it sets the
   fake `printenv` to fail). Good. NOT fixed, only moved: when the host's child process does not see the seat's variable, `printenv` exits 1 with empty output,
   which the code reads as "unset" (person or orchestrator): the seal, the protected-file deny and the Bash script seal are all off for exactly the seat the
   revision is about. The code cannot tell "variable unset" from "variable invisible". S says so and built no startup self-check. Still merge-blocking until
   someone proves on the real host that the child sees `DEVOPS_SEAT` (one real seat session). A cheap check the code can do: the MCP server of a bound seat knows its
   own `BOUND_SEAT`; have the hook compare with the seat the session reports (`$.session` / the hook event) and refuse to run in "unknown" mode if they disagree.
B2 (closure level only protected by a text rule): PARTLY fixed. A deny exists for Write/Edit/MultiEdit/NotebookEdit and for Bash redirects/tee/cp/mv/rm/dd/`sed -i`
   against `.git/config`, `.git/info/exclude`, `.devops/`, `devops-skill/kit/` and `devops-skill/thoughts/**/*.json` (S:~118-130 `PROTECTED_PATH`; register.ts
   `PROTECTED_WRITE_TOOLS` handlers). Mutation: delete `.git/config` from `PROTECTED_PATH` -> the guard.test.ts rows `echo x >> .git/config` and the file-tool
   test go red. Good. But see N1 below: the `.json` rule breaks the Coder's own handoff file, and the rest of the ruling (the whole of `devops-skill/`) is
   deviated from with a reason that is only half right.
B3 (duplicate person-only tables): FIXED. `requiresPerson` is now `VERBS[verbOf(word, input)].who` equal to `['client']` (devops-token.mjs), and the parity test
   compares the hook's PERSON_WORDS with the client-only rows of VERBS and requires each (but `closure`) in HUMAN_ONLY_WORDS. Mutation: add a client-only row
   to VERBS with no hook entry -> the parity test goes red. Good. Residual: the table lives in P's file, so devops-token.mjs now imports devops-permissions.mjs
   (a script dependency, fine) and the test is red until P renames `documents.request` to `documents.set`: S's finding, P must fix before integration.
B4 (token never enforced): NOT fixed here and cannot be: the script side is the Orchestrator's wiring (S.md sections 1-2). The wiring text is now accurate
   (`inputFor` with `personProof`, chain `personProof` instead of `!process.env.DEVOPS_SEAT`), but section 8 itself says wt/INT's devops-chain.mjs still has
   `person: !process.env.DEVOPS_SEAT` (line 273). Integration check (blocking): an acceptance test that runs each person word and each chain person command
   (`approve`, `deny`, `bug`, `load`, `pushed`) through the real CLI with and without the token. None exists in S.

## Earlier requests

R1 bypass table: done (guard.test.ts "accepted limits", S:~215-228). Fine. It pins uncaught cases: if the rule improves, the test must change on purpose.
R2 flag argument: fixed (`personWord` / `seatWord`, S:~505-517). R3 two statements: fixed (S:~745). R4 lint suppression removed: fixed (`mode % 0o100`, the constant
   `GROUP_AND_OTHER_BITS = 0o100` is a modulus, not a bit mask: rename `LOW_SIX_BITS` or use `& 0o077` through a helper; nit).
R5 positive assertions: fixed (`loopRuns(...)` equals the eight words, S:~373). R6 token failure refuses: fixed and tested ("with no token the person word is not run",
   S:~415-424): mutation: make `personProof` return `[]` on failure -> red. Good. R7 two tokens in a row: tested. R8 help text: fixed. R9 comments: not rechecked.

## New defects and open items

N1 BLOCKER (process breaks): `PROTECTED_PATH` includes `devops-skill/thoughts/[^\s]*\.json`. The Coder's handoff file is `push-agent-<hex>.json` in
   `devops-skill/thoughts/non-final/` (references/push-json.md:15-20, thoughts-layout.md:22: "Coder writes `push-<seat-id>.json` before the first review"). Every
   Coder seat is now refused when it writes or updates its Push JSON with Write/Edit or `echo >`, and the review gate cannot start. Same for any seat that keeps
   JSON notes there. S tested only a `.md` note as allowed (guard.test.ts "echo note > ...qa-sec-0a0a0a.md"). Narrow the rule to the files that carry state:
   `board.json`, `person-token.json`, `loop.json`, `draft.json`, `catalog.json`, `messages.json`, `autopilot.json`, `*-registry.md`? (name them or list from the
   constants in the scripts: BOARD_FILE, TOKEN_FILE, LOOP_FILE, AUTOPILOT_FILE, CATALOG_FILE, MESSAGES_FILE), not `*.json`. Add a test that a Coder may write
   `push-agent-0a0a0a.json`.
N2 `.devops/` is protected whole (and `.devops/standards.json`, `.devops/loop.json`). `.devops/stories/*.md` and `.devops/project.md` are edited by seats working a story or
   the profile ("Edit it freely and commit it", project.md); a blanket deny blocks that work. Protect the state and gate files (`standards.json`, `loop.json`,
   `*.json`), or accept it explicitly. The reason S gave for the .md deviation (seats write notes there) applies to `.devops/` too.
N3 Fails open on an unknown tool-call shape: `fileTargetOf` (register.ts) reads `file_path ?? notebook_path ?? path`; if the host names the field otherwise (S says
   UNVERIFIED) the target is `undefined`, `guarded` is false and the write passes. For a bound seat, a Write/Edit/MultiEdit/NotebookEdit call with no recognised
   path field should be refused (fail closed) or at least logged. Add the test. Same for the matcher `on('tool.call', { tool })`: UNVERIFIED that it fires for those
   tool names; one real session proves it.
N4 What is still unprotected and decides the gates: `.claude/settings.json` and `.claude/settings.local.json` (hooks and plugin enablement; `/devops off` is
   person-only but the file edit is not), `.git/hooks/*`, `.gitattributes`/`.git/config.worktree`, the QA and Security notes (`devops-skill/thoughts/**/*.md`, which the
   push gate reads: a seat can write its own `qa-<id>.md` with "PASS"), and the plugin files when the project holds them. The `.md` exemption therefore leaves the
   push gate forgeable by a seat. Say so in board.md (BA) as a residual; do not claim the gates are protected. Decision for the Orchestrator: protect `.claude/settings*.json`
   and `.git/hooks/` now (cheap), and sign the QA/Security notes with the token mechanism later.
N5 Text-rule gaps beyond the pinned table (R1 list): relative paths after `cd` (`cd .git && echo x > config`, `cd devops-skill/thoughts/non-final && sed -i s/a/b/ board.json`),
   `python -c "open('.git/config','w')"` (quotes are stripped so the path loses its leading slash/start and does not match), `git clean -fdx` (removes the excluded board
   and token files), `git checkout --`/`git restore` on tracked `.devops` files. Add the first three to the accepted-limits table so they are known.
N6 `seatIsBound` runs `printenv`: not available on Windows hosts; every sealed command and protected write is then refused to everyone, the person included (the
   fail-closed cost S names). Say which platforms are supported or use a hook-side API to read the environment.
N7 Cost: `seatIsBound` spawns only when the text rule or protected path fired: fine. But the protected-write handlers register FOUR `on('tool.call', { tool })` handlers; check they
   call `next(e)` in the same order as the Bash handler so the lint-on-commit and monitor hooks still see the call.
N8 `PROTECTED_REASON` is declared after `seatSealDenial` that uses it (guard.ts end), works through hoisting of `const`? No: `const` is not hoisted for use before its
   declaration at module evaluation, but the function body runs later, so it works; reorder anyway.
N9 Token header comment is now one statement of the limit (good); `TOKEN_TTL_MS` literals in tests `START = 1000` fine.

## Verdict
Request-changes. N1 is a new blocker (breaks every Coder), B1 stays open until a real-host run, B4 depends on wiring. B2/B3 and R1-R8 are done and tested. Do not merge S with
the `.json` rule as written.
