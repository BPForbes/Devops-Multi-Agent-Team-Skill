# Report S: identity hardening (Security acting as Coder)

## Built (worktree wt/S; nothing committed or pushed)
- scripts/devops-token.mjs (+test): `issueToken`, `consumeToken`, `personProof(argv, dest)`, `requireProof`,
  `requiresPerson(word, input)`, CLI `issue|verify`. One live token per project in
  devops-skill/thoughts/non-final/person-token.json: SHA-256 only, mode 0600, 60 s, spent on first use, a new token
  voids the old one, timing-safe compare. Docstring states the limit: a same-user shell can read the file and the
  argument, so it stops a seat that types commands, not a determined one.
- hooks/guard.ts `seatSealDenial(command)`: refuses `git config devops.*` writes (set, --add, --unset, --replace-all,
  `-c devops.x=y`, `config -e`; reads such as `git config devops.closure` and `--get/--list` pass) and direct runs of
  devops-orchestrate/chain/token.mjs (direct exec, or an interpreter handed the name, through env/sudo wrappers,
  `bash -c`, `node -e import()`). Reading, grepping, `node --test scripts/devops-chain.test.mjs` pass.
- hooks/register.ts: `boundSeat($)` (asks `printenv DEVOPS_SEAT` through $.process only when the text rule fires: the
  hook has no `process` global, found when `process.env` threw in the test runtime); the Bash handler denies for a
  bound seat other than `orchestration`; `personProof` + `wordRun(…, human)` append the token for composer words only;
  `personChain` does the same for chain approve/deny/bug/load/pushed; `--person-token` is dropped from typed args;
  `closure` set is person-only via `isPersonOnly`; ORCHESTRATION_WORDS + comment hours budget reassign status concern
  close duty open; bare `status` stays the skill card.
- hooks/modes.ts: help lines from BA.md.

## Results (exact)
- `node --test scripts/devops-token.test.mjs`: 9 pass, 0 fail.
- `claude plugin test .` in the worktree: 103 pass, 0 fail (4 files).
- `node scripts/devops-lint.mjs check --staged`: PASS, 0 blocking, 0 non-blocking.
- `node --test scripts/*.test.mjs`: one failure, devops-words.test.mjs "every word the hook routes ... runs something
  there": the 8 words comment, hours, budget, reassign, concern, close, duty, closure are not in WORDS yet. Expected;
  it goes green with the Orchestrator's WORDS wiring. Not run: mcp-smoke, the full npm test sequence, any run against
  the real host (UNVERIFIED: `origin.kind` semantics, that `printenv` in the hook child sees the seat's env).

## Negative cases from round 1, and where each landed
1 shell publish-approve, 2 `env -u` + ba-pass, 3 chain approve --risk, 4 continue/satisfied: hook side tested
(guard.test.ts, register.test.ts); the script side (refuse without token) is the Orchestrator's wiring (section 1, 2).
5 closure: show open / set person-only tested; storage in git config + Bash guard tested; `$.state` mirror NOT built
(D4 stores in git config; the guard now blocks seats writing it). 13 Bash/script deny tested. 6-12, 14: not hook
tests (role/transition/hours/comment logic is P, W1, W2). 15 person path works: tested (composer word gets a token).
Not done: Write/Edit tool deny on board paths (no tool.call hook for them existed; adding one needs the host's tool
names: UNVERIFIED), hash-chained board writes, role re-check at gate read, spin-up binding (all outside S's files).

## Open questions
- Residual: a bound seat's Bash can still `node -e "require('fs')..."` write board.json, or read the token file. Real
  separation needs a separate OS user (the person's decision); document in references/board.md.
- `status GOAL` now routes in the hook; the skill-status `status` word is unchanged when bare.
- Chain `pushed` is hook-run after a person grant, so it carries a token; confirm with P that it is person-only.
- Each guarded Bash call costs one `printenv` spawn only when the text rule already matched.

## Revision 2 (after review-S.md)
Done: (1) `requiresPerson` derives from VERBS/verbOf (one table) and a parity test fails when the hook sets and the table
disagree. (2) `seatIsBound` fails closed (spawn error, odd exit code or unexpected value = bound); tests: undetermined seat
refuses a sealed script and a Write to `.git/config`, still allows `git status`. (3) File-tool and shell deny for gate files
(advisory), see wiring/S.md section 8 for the one deviation (the .md notes stay writable). (4) wiring checked against wt/INT
`inputFor`: matches; chain CLI still to be wired. (5) Limit stated in the token header and wiring. Also: R2 `wordRun` split
into `personWord`/`seatWord` (no flag argument), R3 two statements, R4 no lint suppression, R5 positive assertions on the 8
words, R6 token-issue failure refuses the word (tests for a person word and push-ok), R7 two person words each get a token,
R8 help text, R1 a test table of known bypasses that are NOT caught.
Results: `claude plugin test .` 109 pass, 0 fail. lint --staged PASS. `node --test scripts/*.test.mjs`: 475 pass, 2 fail:
(a) devops-words (8 words not in WORDS yet, expected) and (b) the new table test, red because of P's `documents.set` /
`documents.request` mismatch (fix in wiring/S.md section 8). To run the token tests I copied P's devops-permissions.mjs from
wt/INT into wt/S; it is NOT in patches/S.patch.
Could not verify against the real host: that the hook's child process sees the seat's DEVOPS_SEAT (fail-closed now covers a
miss, but a seat whose variable is invisible is read as unbound only if printenv exits 1); the name of the file field in a
Write/Edit/NotebookEdit call (`file_path`, `notebook_path` assumed from the tool schemas, not from the host); that the hook
`on('tool.call', { tool: 'Write' })` matcher fires for those tools. No startup self-check was built.

## Revision 3 (after review-S2.md)
Done: (1) protection named by file (see wiring/S.md section 9), Push JSON and notes writable, tested both ways; `.devops/`
protected only for its settings and state files, `.devops/stories/` and project.md stay editable. (2) `.claude/settings*.json`
and `.git/hooks/` protected. (3) an unrecognised write-call path field is refused for a bound seat (tested). (4) the QA and
Security notes the push gate reads are a plain RESIDUAL: a seat can forge a PASS note; no rule is applied because it would block
the QA and Security seats' own notes. (5) the identity word shows a loud warning that "unbound" may mean an invisible seat
variable (tested); `printenv` exit 1 is still read as unset. (6) the chain CLI in INT2 matches wiring section 2.
Results: `claude plugin test .` 112 pass, 0 fail; lint --staged PASS; `node --test` whoami 9 pass; token 9 with the 1 known
failure (P's `documents.set`). patches/S.patch is complete and patches/S2.patch is now identical to it (apply one).
Still UNVERIFIED on the real host: that the hook child sees DEVOPS_SEAT; that the `tool.call` matcher fires for Write, Edit,
MultiEdit and NotebookEdit; the field names (file_path, notebook_path) of those calls; one session run of /devops identity inside
a seat proves the first.

## Revision 5 (after review-S3.md)
R1-R6 done, see wiring/S.md section 11. Results: `claude plugin test .` 113 pass, 0 fail (wt/S and wt/S-run = INT2 + my files);
lint --staged PASS; in the INT2 copy: token, whoami, store, words suites 52 pass; permissions suite 3 fail, all known test
problems in P's contract table and scraper (not S). T's acceptance CLI needs `--word` in its token helper (5 failures, shown to be
that cause; 1 remaining fail is W1's `logged`). wt/S carries a copy of INT2's devops-permissions.mjs as scaffolding for the
tests; it is not in the patch. Not run: mcp-smoke; the real host.
