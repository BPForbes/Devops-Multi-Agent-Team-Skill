# Review of stream S (W2 as temporary Reviewer; W2 did not write S)

Method: applied patches/S.patch to HEAD's register.* (the patch is `git diff HEAD`) in `scratchpad/rvS`; `claude plugin test .`
103 pass; `node --test scripts/devops-token.test.mjs` pass. 14 mutations, 38 bypass probes of `seatSealDenial`.
Reviewed: hooks/guard.ts seatSealDenial (S:66-142), register.ts token passing/word sets (S:327-493), modes.ts, scripts/devops-token.mjs and test.

## Verdict: request-change (1 blocker, several requests); the tests are good.

## Mutations (every one turned a test red)
| mutation | red? |
|---|---|
| drop `bash` from INTERPRETERS / drop `node` | yes (guard test; node also the register test) |
| drop the `git -c devops.x=` rule / the `config -e` rule | yes |
| drop devops-token.mjs from SEAT_SCRIPTS | yes |
| seat's typed `--person-token` let through (PERSON_DROPPED / OTHER_DROPPED without TOKEN_FLAG) | yes (register test) |
| token also given to a seat's word | yes (3 tests) |
| `boundSeat` always undefined / seal switched off | yes |
| `closure LEVEL` no longer person-only | yes |
| token expiry removed | yes (token test) |
| token reusable (not spent) | yes (2 tests) |
| timing-safe compare replaced by `true` | yes (4 tests) |
So the tests can fail for what they name. Gap: no test for a failing `printenv` (see B1).

## Blocker
B1  register.ts S:432-438 `boundSeat` and S:488-489. The seal applies only when `printenv DEVOPS_SEAT` run through `$.process`
    returns a seat. Two fail-open paths: (a) `.catch(() => undefined)` (S:435): if the spawn fails or times out the caller is
    treated as unbound = person, so the seal is off exactly when the hook cannot tell; (b) `$.process` is a child of the HOOK host:
    UNVERIFIED that it sees the seat's environment. If seats are subagents of one Claude process and DEVOPS_SEAT is set only on
    a per-seat MCP server (mcp/server.mjs:106 reads it there), the hook sees nothing and the seal never applies. I could not
    verify either (no host here; the test uses a stub). Fix: fail closed on a spawn error when the text rule fired (deny, say why),
    add a test for it, and ask the person/host owner to confirm in a real session which environment `$.process` sees.
    Until then the sealed-Bash claim in wiring/S.md section 6 must be marked UNVERIFIED.

## Requests
R1  S:88 `commandWords` / S:82 `PREFIX_VALUE_FLAGS`, S:316 `WRAPPERS`: `timeout 5 node scripts/devops-chain.mjs approve r` is ALLOWED
    (probe). `timeout`, `xargs`, `setsid`, `stdbuf`, `ionice`, `chroot` are not wrappers. Fix: for a non-git command, treat a
    sealed script name anywhere in the segment's words as a hit when the command is not a reader (cat, grep, rg, head, tail,
    less, wc, ls, diff, sed -n) rather than relying on the wrapper list.
R2  Probes ALLOWED by design of a text rule (the report says "friction, not a boundary"; record them): symlink or copy
    (`ln -s ...; node /tmp/o.mjs`), glob (`devops-orch*.mjs`), `$(echo ...)`, a variable (`S=...; node $S`), string concatenation in
    `node -e`, `python3 -c subprocess`, `cat file | node`. Not fixable by text; the honest limit is a separate OS user.
    `node ./scripts/../scripts/devops-orchestrate.mjs` and `node scripts/devops-"orche"strate.mjs` ARE denied (path text and
    quote stripping).
R3  Config seal: `git config --get devops.closure none`, `git config devops.closure=none` are allowed (harmless: no write). But
    `sed -i ... .git/config`, `echo '[devops]...' >> .git/config`, and `GIT_CONFIG_*` env give a write path the rule does not
    name; at least deny any Bash redirect or `sed -i` whose target is `.git/config` (`git config` file, `$GIT_DIR/config`) and
    `git config --file/-f` is denied only when a `devops.` key follows (S probe: denied). The residual is the same as R2.
R4  S:567-569 token passing: the token goes on the command line of the next script, so `ps`/`/proc/<pid>/cmdline` shows it for the
    process's lifetime (ms), and the stored file holds only the hash (reading the file gives nothing to replay; verified in the
    code: S:538-545). Pass it on stdin or an environment variable instead of argv; keeps a polling seat from catching it.
R5  The token has no effect until the Orchestrator wires inputFor and chain `main` (wiring/S.md 1-2). Until then the hook sends a
    flag nobody checks: the word still runs for a typed `--as` from an unbound shell. State in the report that the identity gain
    is zero before the wiring lands, and make the Orchestrator's wiring test (a person word without the token is refused by the
    script) part of the acceptance list.
R6  S:419-421 `personChain` also tokens `pushed` (hook's consumeGrant): the token is minted after the person's push-ok, minutes
    later; it is spent at once, fine. But `personProof` issues a token even when the issue call returns an empty `out`:
    `issued.ok && issued.out !== undefined ? [...] : []` -> a missing token means the script refuses (fail closed), good; add
    a test.
R7  S:462 `status` with a rest now routes to the orchestrator word; any text after `/devops status` (e.g. a stray word) changes
    meaning from the skill card to a word run. Make it `status GOAL` only when `rest` is a goal id.
R8  PERSON_WORDS now has `closure` (S:345) and `isPersonOnly` S:359 treats any argument as person-only: `closure show` (a word)
    would be refused to seats. Accept `show` (or only the bare form) as the read.

## Nits
N1  S:84 `baseName` strips directories, so `./node` and `/usr/bin/env` pass; fine. N2 S:96 `endsWith(name)` misses
    `devops-orchestrate.mjs ` with a trailing dot or `.MJS` on case-insensitive filesystems. N3 modes.ts help lines are accurate
    to BA.md; `concern GOAL found|fixed BRANCH COMMIT` should match the W2 input fields (branch, commit, tree).

## Where a seat's identity is read (what I could and could not verify)
- Hook: only `printenv DEVOPS_SEAT` through `$.process.run` (S:433). UNVERIFIED whose environment this is (see B1).
- MCP: mcp/server.mjs:106 `BOUND_SEAT = process.env.DEVOPS_SEAT` of the MCP server process (seen in code); that is set per seat server.
- Script: devops-orchestrate.mjs:callerOf reads `env.DEVOPS_SEAT` and a typed `--as` (seen in code).
- Chain: devops-chain.mjs:actor reads `process.env.DEVOPS_SEAT`.
These are three different processes; nothing guarantees they agree. The token makes the person's proof explicit, which is the only
real improvement; the seat's identity itself is still an unauthenticated environment variable.
