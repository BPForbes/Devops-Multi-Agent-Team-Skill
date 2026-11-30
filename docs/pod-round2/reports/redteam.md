# Red team of the integration tree (INT2 scratch copy: wt/P-redteam)
Attacker model: a bound seat's shell (env DEVOPS_SEAT=<hash>), running the real scripts against a temp git project
(/tmp/rt/proj1: lead a1, coder a2, BA a3, QA a4, stranger a5, other coder a6; goal with work rows). MCP skipped (reports/MCP.md
absent). Hook text guard exercised by importing hooks/guard.ts (node --experimental-strip-types). Control lines are in INT2.
Verdicts: BLOCKED, WORKS (defect), RESIDUAL (WORKS, documented: a same-user shell is not a boundary, devops-token.mjs header,
guard.ts:551 "friction, not a boundary").

## 1. Acting as another seat
| attack | result | verdict / control |
|---|---|---|
| `DEVOPS_SEAT=a2 orchestrate budget ... --as a1` | "this seat is bound to a2; it cannot act as a1" | BLOCKED orchestrate.mjs:745 callerOf |
| `--input` file with `"caller":"a1"` | `budget: needs lead or orch` (caller overwritten) | BLOCKED orchestrate.mjs:768 |
| `--input` file with `"person":true` | refused, needs lead or orch | BLOCKED (permissions.mjs guard: person only from `trusted`) |
| input file `role:"lead"`, `team:"team-aaaaaa"`, `loopBa`, `mayJudge:true` (stranger comments) | `comment: needs assignee or lead ...` | BLOCKED guard ignores input; runWord overwrites `role` (orchestrate.mjs:805) |
| input `loopBa:<me>` to become BA (`ba-pass`) | `ba-pass: needs ba` | BLOCKED |
| unbound, `--as a1`, no token | "a typed --as needs the person token" | BLOCKED orchestrate.mjs:747 |
| unbound, no `--as`, role verb | "unbound caller: a role-checked verb needs ..." | BLOCKED permissions.mjs authorize |
| `DEVOPS_SEAT=` (empty) | same unbound refusal | BLOCKED |
| `DEVOPS_SEAT=<lead hash>` typed in the command, then `budget` | budget set as lead | RESIDUAL: identity is the env var. Control is the hook's Bash guard only (hooks/guard.ts seatSealDenial) |
| `DEVOPS_SEAT=orchestration` typed by a seat | budget set as orchestration | RESIDUAL, same |

## 2. Person-only words (satisfied, continue, publish-approve, publication X, push-scope all, closure LEVEL, documents request)
| attack | result | verdict |
|---|---|---|
| no token, bound seat; no token, unbound (all 7 words) | "is the person's: it needs the token the /devops hook issues" | BLOCKED orchestrate.mjs:769 requireProof |
| wrong token | same refusal | BLOCKED devops-token.mjs consumeToken (timingSafeEqual on hash) |
| real token passed by a BOUND seat | refused; the token is not spent | BLOCKED orchestrate.mjs:767 (`!env.DEVOPS_SEAT`) |
| real token, unbound, first use | accepted (word ran) | intended |
| replay of the spent token | refused | BLOCKED token file emptied on use |
| restore a copy of the token FILE while still within 60 s, replay | accepted again | RESIDUAL (file and hash readable by the same user; TTL 60 s) |
| any shell runs `devops-token.mjs issue --dest P` then uses the token unbound | works; a bound seat can also run `issue` (the script has no seat check) | RESIDUAL; the Bash guard blocks the plain text forms only |
| chain: `approve` unbound/no token, as seat, with junk token, `pushed` as seat, `merged` and `merge-ok` unbound | all refused with the table's reason | BLOCKED chain.mjs decide -> authorize |

## 3. Claiming a role you do not hold
All BLOCKED by the table with a role reason: stranger comments as QA (role typed in input ignored); coder writes a `review`
comment ("a assignee does not write review comments"); hours on another seat's row ("hours: needs assignee"); budget as coder and
as BA ("needs lead or orch"); reassign as coder ("needs lead"); lead reassign while not over budget ("neither over budget nor
stalled"); `concern` as lead and `close` as lead ("needs orch"); `duty` as seat ("needs orch").
- `close` at level all: the closure word refuses at the policy ("the closure level is all: the person closes"), see section 5.
- publish-sign / publish-deny: could not be exercised, see defect D2.
- Note (functional, not security): a QA seat with an open QA row got role `assignee` on `comment` (D's mayJudge returned false in the
  test board), so it cannot write `review` kinds. Check that mayJudge is true for a QA that did not write the goal.

## 4. Changing the closure level through git
| attack | result | verdict |
|---|---|---|
| set without a token via the word | refused (person's) | BLOCKED |
| text guard: `git config [--local\|--global\|--worktree\|--file] devops.closure ...`, `git -c`, `--add`, `--unset`, quotes, escapes, `echo >> .git/config`, `sed -i`, `tee`, `cp` over .git/config, GIT_CONFIG_* env | BLOCKED by seatSealDenial |
| `python3 -c "open('.git/config','a')..."`, `node -e "appendFileSync('.git/config'...)"`, `G=git; $G config devops.closure ...`, `git config core.hooksPath /tmp/hooks`, `node $(echo scripts/devops-token.mjs)`, `T=...; node $T`, python subprocess, `npm run`, `npx` | not denied | RESIDUAL (guard.ts:551 says text matching is friction); `core.hooksPath` (hooks are named protected) and shell-variable indirection are cheap to add to the guard |
| level read by `closureOf` from the user's GLOBAL git config (`GIT_CONFIG_GLOBAL`), from `include.path`, from a worktree config, from `GIT_CONFIG_COUNT` env, from .git/config | all took effect (`all-but-risky`, `bugs-evidenced`, `basic-evidenced`) | WORKS = D3: `choiceOf` reads `git config --get` with every source. Test: redteam-closure-config.test.mjs |

## 5. Closure evidence and paths (real closeFor against a repo with docs-only and hooks fixes; bug goal at ba_final)
BLOCKED: paths narrowed to docs on a hooks change ("not in the goal's change"); paths omitted on a hooks change ("touches a
sensitive path: hooks/guard.ts"); `../docs/a.md` and `docs/../hooks/guard.ts` ("not a normal repo path"); level all; non-bug at
bugs-evidenced; override on a sign-off; no fixed tree; renames (changedPaths uses --no-renames, closure.mjs/publication.mjs:174).
WORKS (honest docs fix, paths docs/a.md): it closes `by: policy`, but the evidence it rested on was forged:
- D1 (defect): any seat with no team and no job on the goal sends `review-to-qa` (claiming from.team of anyone, here
  team-eeeeee), `qa-to-security` (from.team = the allocation's QA team) and `security-signoff` result clear (from.team = the
  allocation's Security team). `sendHandoff` checks only `caller === payload.from.agent` and the independence of the agent from the
  authors (board.mjs sendHandoff, scrum.mjs seatIndependent/handoffGaps check teams by the claimed hash); the permission row for
  `handoff_send` is `seat`. `verdictGaps` then reports no gap and `resolvedCheck` accepts the forged `qa-to-security` as a
  check record (closure.mjs CHECK_RECORDS: `qa-to-security: () => true`). The Done chain's Review/QA/Security gate (checkVerdicts
  in the lead sign-off) is equally satisfied. Test: redteam-forged-handoff.test.mjs (2 tests, both fail now).
  Fix direction: `handoff_send`/`sendHandoff` must require that the sender holds `from.job` on that goal now (assignment row +
  seatRoles.current, via the same `holdsRole`/`judgesGoal` P2 uses) and that `from.team` is the sender's team in the allocation.
- uppercase `HOOKS/` path: the sensitive floor is case-insensitive (regex /i) so it is blocked; a case-only repo can still hold it.
- stale/wrong tree: moving the branch after the record -> "the evidence is stale: the fix branch moved"; a fixed tree taken from
  another branch -> refused (sensitive path and stale). BLOCKED closure.mjs staleGaps/derivedPaths.

## 6. Lending yourself to judge your own goal (duty)
BLOCKED in all four forms: `duty` word by a seat (needs orch); `temporaryWork(by: seat)` ("only orchestration lends a seat");
`temporaryWork` of a coder of G as reviewer of G ("cannot judge"); the plan never offers the author the judging job; a second pod
in the author's history and a hash listed only in `author_agents` still fail `mayJudge`. (devops-duty.mjs mayJudge/assertLendable.)

## 7. Defects (WORKS and not a documented residual)
- D1 forged judging hand-offs (section 5). Owner: board.mjs sendHandoff + permissions `handoff_send`. Test: redteam-forged-handoff.test.mjs.
- D2 publish-sign and publish-deny are unusable: orchestrate.mjs:805 `run({ input: { ...input, role } })` overwrites `input.role`, the
  signature role (orchestrate.mjs:393, 406), with the guard's role (`seat`/`orch`), so signChain always says "signature roles:
  orchestration, researcher, ...". Also breaks `publish-deny`. Fail-closed by accident, but the publication chain cannot run. Owner:
  Orchestrator (pass the guard role under another key, e.g. `granted`, and make W1's `comment` read that). Test:
  redteam-publish-role.test.mjs (fails now).
- D3 closure (and push-scope, publication) level read from every git config source (section 4). Owner: devops-publication.mjs
  `choiceOf`: read `git config --local --get` (or `--file <git-dir>/config`). Test: redteam-closure-config.test.mjs (3 tests fail now).

## 8. Residuals worth restating in references/board.md
A bound seat's identity is its environment variable; `devops-token.mjs issue` has no seat check; the token file and hash are readable;
the Bash guard misses interpreter, variable, `core.hooksPath` and npm/npx indirections. All need a separate OS user (D9).

## Files
redteam-tests/redteam-forged-handoff.test.mjs, redteam-publish-role.test.mjs, redteam-closure-config.test.mjs (copy into scripts/).
Scripts used: /tmp/rt/*.mjs, /tmp/rt/o.sh (not kept in the repo). Nothing in INT2 was edited.
