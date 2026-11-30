# Wiring for S (identity hardening): lines the Orchestrator adds to shared files

The hook side is in patches/S.patch. It sends `--person-token TOKEN` (before `--dest`) ONLY on the composer-origin path:
to devops-orchestrate.mjs for every person-typed word, and to devops-chain.mjs for approve, deny, bug, load and pushed.
A seat's typed `--person-token` and `--as` are dropped. A seat never gets a token.
NOTE: patches/S.patch is `git diff HEAD`, so hooks/register.ts and register.test.ts also carry the uncommitted `--as` fix.

## 1. scripts/devops-orchestrate.mjs

    import { TOKEN_FLAG, personProof, requireProof, requiresPerson } from './devops-token.mjs'

`inputFor`: add TOKEN_FLAG to the two flag lists that drop `--dest --as --input --meeting` (typed filter), then:

    const person = personProof(argv, dest)          // spends the token; false when absent or wrong
    input.person = person                           // P's authorize reads input.person
    input.caller = callerOf(argOf(argv, '--as'), env.DEVOPS_SEAT, person)
    // before returning: for a word that sets state as the person
    requireProof(person || !requiresPerson(word, input), word)

`callerOf(as, bound, person)` (P's fail-closed version): an unbound caller with `--as` is accepted only when `person`
is true; an unbound caller without `--as` and without the token is refused for every role-checked verb.
`input.person`, `input.caller`, `input.loopBa` from an `--input FILE` are discarded (as `caller` already is).
`requiresPerson(word, input)` is exported by devops-token.mjs: always for vision, answer, satisfied, continue,
messages, publish-approve; only when an argument is given for publication (branch), push-scope (scope),
documents (request), closure (level).
`governanceInput` (W2): `case 'closure': return { level: first }`.

## 2. scripts/devops-chain.mjs (what the chain CLI must check, replacing P's `person: !process.env.DEVOPS_SEAT`)

    import { personProof } from './devops-token.mjs'
    const valued = new Set([..., '--person-token'])      // in parse(): else the token is read as a report id
    // in main(), before updateJson:
    const person = personProof(argv, root)                // true only for the live, unspent token
    ... decide(normalizeBoard(current), { person, command, ... })

Absence of DEVOPS_SEAT is never proof of the person. The tokened commands: approve, deny, bug, load, pushed.
`waiting`, `merged` and the seat words (merge-ok, merge-deny, done, raise) stay without a token. If P decides `merged`
is the person's, add it to the hook's `personChain` call (hooks/register.ts) too.
Spend order: `personProof` is evaluated once per command line (it consumes the token).

## 3. mcp/server.mjs
MCP callers have no token: `input.person` stays false there, so person-only words are not reachable over MCP.
No change from S. (P's wiring owns the `BOUND_SEAT ?? 'orchestration'` decision.)

## 4. package.json `files` (after "scripts/devops-ring.mjs", next to the other new scripts):

    "scripts/devops-token.mjs",

## 5. Hook word sets (done in patches/S.patch, listed for the parity tests)
- PERSON_WORDS: + `closure` (HUMAN_ONLY_WORDS: NOT; bare `closure` is open). `isPersonOnly`: `closure` with any
  argument is person-only (same shape as `config` with CONFIG_WRITES).
- ORCHESTRATION_WORDS: + comment, hours, budget, reassign, status, concern, close, duty, open.
- `status` with an argument routes to the orchestrator word; bare `/devops status` stays the skill status card.
  R's MCP_ONLY list has `status`; since the hook now routes `status GOAL` as well, remove `status` from MCP_ONLY or
  allow a word in both (R decides in its test).
- `open` (decision from the coordinator) is in ORCHESTRATION_WORDS.
- devops-words.test.mjs "every word the hook routes ... runs something" stays RED until WORDS has: comment, hours,
  budget, reassign, concern, close, duty, closure (ran in this worktree: exactly those 8 are missing).
- hooks/modes.ts help lines from BA.md are added.

## 6. Who may run what (identity layer, S)
| thing | seat | orchestrator | person |
|-------|------|--------------|--------|
| person words (vision, answer, satisfied, continue, messages, publish-approve, push-ok ...) | refused by hook | refused by hook (not composer) | yes, with token |
| `closure` bare | yes | yes | yes |
| `closure LEVEL`, `publication X`, `push-scope X`, `documents request` | refused | refused | yes, with token |
| role-checked words (comment, hours, ...) | yes, as the seat from DEVOPS_SEAT | yes | yes, `--as` with token |
| Bash: node scripts/devops-{orchestrate,chain,token}.mjs, git config devops.* | refused (bound seat) | allowed | allowed |

## 7. Tests covering these
scripts/devops-token.test.mjs (9), hooks/guard.test.ts (seatSealDenial x2), hooks/register.test.ts (token to person
word only, closure show/set, role words without `--as`, chain token, sealed Bash for seat/orchestration/unbound).

## 8. Revision after the review (round 2b)
- Checked against wt/INT scripts/devops-orchestrate.mjs `inputFor` (lines 748-758): it matches section 1 (token flag in the
  dropped flags, `personProof(argv, dest)`, `callerOf(..., person)`, `requireProof(person || !requiresPerson(word, input), word)`).
  devops-chain.mjs in wt/INT still has `person: !process.env.DEVOPS_SEAT` (line 273): section 2 is still to be applied.
- `requiresPerson` no longer keeps its own table: it is `VERBS[verbOf(word, input)].who` equal to `['client']`
  (scripts/devops-permissions.mjs). devops-token.mjs now imports that file, so S depends on P. No `needsPerson` export was
  needed; if P adds one, replace the body of `requiresPerson` with it.
- BUG IN P (found by scripts/devops-token.test.mjs "every setting form the table names is a row of the table"):
  `verbOf('documents', { request: true })` returns `documents.set`, but VERBS has `documents.request`. Fix in P: rename the
  VERBS key `'documents.request'` to `'documents.set'` (and TOOL_OF if it names it). Until then `documents request` is refused
  for everyone and that one test is red.
- Parity test: hooks PERSON_WORDS must equal the client-only words of VERBS (chain.* excluded, `.set`/`.request` stripped), and
  each is whole-word person-only in HUMAN_ONLY_WORDS except `closure` (bare `closure` shows). It fails when they disagree.
- Gate-file protection (advisory): for a bound seat, `Write`, `Edit`, `MultiEdit`, `NotebookEdit` (`file_path` or
  `notebook_path`) and Bash redirects, `tee`, `cp`, `mv`, `rm`, `dd of=`, `sed -i` are refused for `.git/config`,
  `.git/info/exclude`, `.devops/`, `devops-skill/kit/` and `devops-skill/thoughts/**/*.json` (board, token, loop, draft,
  catalog). DEVIATION from the ruling: the rest of `devops-skill/thoughts/` (the .md notes: qa-*.md, security-*.md,
  side-*.md, hand-offs) is NOT protected, because every seat writes its notes there and the QA and Security gate reads them.
  Protecting the whole folder would stop the process. Say if you want it anyway.
- Fail closed: the seat is read with `printenv DEVOPS_SEAT` in a child of the hook. Exit 1 with empty output means unset
  (person or orchestrator). A failed spawn, any other exit code, or any other value is treated as a bound seat, so sealed
  commands and file writes are refused. The cost: if the host's child never sees DEVOPS_SEAT but a person is at the keyboard,
  nothing breaks (printenv exits 1); if printenv itself is missing the person's sealed commands are refused.
- The token proves "typed through the hook", not "is the person". Document in references/board.md (BA stream): argv and
  the token file are readable by the same OS user; `issue` can be run by anyone who can run node.

## 9. Revision 3 (after the second review)
- Protected files are now NAMED, not whole folders. For a bound seat (advisory, same-user processes can still write):
  `.git/config`, `.git/info/exclude`, `.git/hooks/`, `.claude/settings*.json`, `.devops/standards.json`,
  `.devops/languages.local.json`, `.devops/catalogs.json`, `.devops/loop.json`, `.devops/autopilot.json`, `.devops/teams/`,
  `devops-skill/kit/`, and in `devops-skill/thoughts/non-final/`: board.json, person-token.json, messages.json,
  recent-log.json, version.json. NOT protected: the Coder's push-agent-*.json, review-*.md, qa-*.md, security-*.md, side-*.md,
  `.devops/stories/`, `.devops/project.md`. Tests: guard.test.ts and register.test.ts (a Coder writes push-agent-0a0a0a.json and a
  review note, cannot write the board), and scripts/devops-whoami.test.mjs (every sealed file whoami lists is refused by
  `isProtectedPath` in hooks/guard.ts: it imports guard.ts, so it ties the two lists).
- Fail closed on an unrecognised write call: for a bound seat, Write/Edit/MultiEdit/NotebookEdit with no `file_path`,
  `notebook_path` or `path` field is refused.
- `/devops identity` prints a WARNING line: unbound can also mean the hook child cannot see the seat's environment; run it once
  inside a seat session to confirm.
- Chain CLI: wt/INT2 scripts/devops-chain.mjs already imports `TOKEN_FLAG, personProof`, adds the flag to the valued set and
  passes `person: person || personProof(argv, root)`: this matches section 2. Nothing more from S.
- KNOWN RESIDUAL for references/board.md (BA): the QA and Security notes the push gate reads (`devops-skill/thoughts/**/*.md`:
  qa-<id>.md "Publish gate: PASS", security-<id>.md "Security: CLEAR") are NOT protected. A seat can write a forged PASS note,
  and a rule on them would block the QA and Security seats' own notes. Signing those notes with the token mechanism is the
  later fix. The gates that are enforced are: push-ok, the chain signatures and the closure level, not the notes.

## 10. Revision 4: a bound seat never proves the person (ruling)
`personProof(argv, dest, env = process.env)` returns false, and spends nothing, for ANY non-empty DEVOPS_SEAT, `orchestration`
included. Person words are the unbound terminal's; the orchestrator never types them. (This replaces the `orchestration` exception
in section 9's earlier draft and reports/S3.md.) Test: a seat bound as `orchestration` with a live token is refused and the token
stays live. INT2's `!env.DEVOPS_SEAT &&` before both callers stays. Hook note: a person typing in a session whose hook child env has
DEVOPS_SEAT=orchestration would now be refused person words; the person must use the unbound terminal.

## 11. Revision 5 (review-S3 rulings R1-R6)
- R1 `issue` refuses (exit 2, nothing printed) when DEVOPS_SEAT is set, orchestration included; `issueToken(dest, { env })` throws.
- R2 The token is bound to a WORD. Hook: `devops-token.mjs issue --word WORD` (the typed word for orchestrator words; the chain
  command name `approve|deny|bug|load|pushed` for chain calls). Script: `personProof(argv, dest)` verifies for `argv[0]` (the word
  or chain command being run), so no change to INT2's callers. A miss does not spend the token.
  ACTION FOR T: scripts/devops-acceptance-cli.test.mjs `issue(dest)` must pass `--word <the word under test>`. Against INT2 plus
  these changes 5 of its 19 tests fail only for this reason (tests 3, 4, 9, 15, 19); patched in a scratch copy (one helper
  argument and 7 call sites) 18 pass, 1 fails (hours `logged: 0`, W1's).
- R3 The token file is created 0600 from the first byte (`openSync(tmp, 'wx', 0o600)` then rename), no chmod after; test runs
  with umask 0.
- R4 Tests: lifetime pinned at 60 s (one second inside accepted, one second past refused, exactly at the limit accepted);
  a token differing only in its last character is refused and not spent.
- R5 scripts/devops-store.mjs `withLock(file, fn, { staleMs })`: opt-in. A lock older than `staleMs` whose recorded pid is not alive
  is moved aside and retaken (the token module uses 5 s). Default behaviour unchanged. devops-store.mjs is on the profile's
  sensitive-path list: full gate. Residual: two takers racing on the same stale lock can in theory remove a fresh one.
- R6 The hook redacts the token from anything it returns (`[token]`); tested with a script that echoes its argv.
- `requiresPerson` is now a re-export of P's `needsPerson` (devops-permissions.mjs), no second table. INT2 may import
  `needsPerson` directly and drop the alias.
