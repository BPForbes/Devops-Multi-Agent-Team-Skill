# Review of stream S: the person token (scripts/devops-token.mjs + test, S.patch and S3.patch), reviewer: stream D

Not the author. Read: S3.patch (the two token files; S.patch carries the identical files, `diff` is empty). Ran: the
module's own tests in a scratch copy (11 of 12 pass; the 12th, `every setting form the table names is a row`, fails
with `documents.set has a row`: it needs P's table revision, not a token defect), 12 mutants, a 10-process race x 5,
a stale-lock run, a bound-seat `issue` run. Line numbers are lines of `scripts/devops-token.mjs` as S3.patch creates it
(`T:N`) and of the test file (`TT:N`). Hook side (hooks/register.ts) was not reviewed here.

Verdict: APPROVE with requests. No blocker in the module. The one real limit (below, R1) is a design limit the file
header already admits.

## Your questions

| question | answer | evidence |
|----------|--------|----------|
| single-use | yes | `consumeToken` (T:43-57) writes `null` on accept and keeps the entry on refusal; a second use finds `null` and returns false at T:46 without a write. Mutant M1 (keep the entry after accept) is killed by `a token works once` and the CLI test |
| short-lived | yes, 60 s | `TOKEN_TTL_MS = 60000` (T:17), checked `now <= expires` inside the lock (T:52). Mutant M2 (no expiry) killed. Mutant M8 (TTL one day) SURVIVED: see R4 |
| stored as a hash only | yes | sha256 of 24 random bytes (T:18, 30, 35, 37); file has `{hash, expires}` only (I read it). Mutant M3 (also store the token) killed by `only the hash is stored`. Mutant M11 (hash only the first 8 characters) SURVIVED: see R5 |
| mode 0600 after every write, refused token too | yes, with a short window | `issueToken` chmods (T:38), `consumeToken` chmods after every `updateJson` including a refused one (T:55). Mutants M4, M5, M12 killed. The file is written by `writeAtomic` (devops-store.mjs) with the default mode (usually 0644) and renamed BEFORE the chmod, so for a moment the hash is group- or world-readable: R3. Early `return false` paths write nothing, so nothing to chmod |
| never printed | mostly | `verify` prints nothing and no error text carries the token (the lock error names the path only, I read it). `issue` prints the token on purpose (T:79) for the hook to capture; the token is also an argv element of every person word (`ps` shows it to the same user: header T:4-5 says so). R6 asks S to confirm the hook does not echo the rewritten command into the transcript |
| bound to the project | yes, not to the word | the file is `projectPath(dest, TOKEN_FILE)` (T:31), so a token issued for project A is useless on B. It is not bound to the word typed: any person word within 60 s spends it (R2) |
| spent only for an unbound caller | yes, by environment | `personProof` (T:64-67) returns false before touching the file when `DEVOPS_SEAT` is non-empty, `orchestration` included. Mutants M6 (no guard) and M9 (spend first, then check) killed by `a bound seat is never the person...`. But the check trusts the process environment: see R1 |
| replay | no | after accept the file holds `null` (readJson gives null, T:46). A refused guess rewrites the same entry; a replay of a spent token is false. Re-issuing voids the earlier token (tested) |
| race: two processes verifying at once | safe | `updateJson` holds the store's exclusive lock file across read, compare and write (devops-store.mjs `withLock`, `tryCreate` uses `wx`). I ran 10 simultaneous `verify` processes with the same live token, 5 rounds: exactly 1 exit code 0 each round, 9 exit 2, file mode 600 each time. The decision is made inside the lock (T:48-54) |
| crash while holding the lock | fails closed, blocks | a leftover `person-token.json.lock` makes every verify and issue wait 5 s and then fail with the lock path (exit 2, I ran it): the person's words stop until someone removes the lock. Safe, but see R7 |

## Blockers
None.

## Requests
- R1 `issue` is open to a bound seat (T:78-80): `DEVOPS_SEAT=agent-0a0b0c node devops-token.mjs issue --dest D` mints and
  prints a token (I ran it: 48 characters printed, file written). Together with `env -u DEVOPS_SEAT` a seat can then
  pass `personProof`. S says in the header and the hook (SEAT_SCRIPTS deny, `person-token.json` path deny) that this is
  friction, not a boundary, which is honest; but the module itself can cheaply refuse the casual case: in `main`,
  `issue` returns 2 when `process.env.DEVOPS_SEAT` is non-empty (same rule as `personProof`). Test: spawn `issue` with
  the variable set, expect exit 2 and no file. State in references/board.md that the real boundary is a separate OS
  user (Addendum A).
- R2 Bind the token to the word: `issue --word W` stores `hash(token + W)` (or the word beside the hash) and
  `personProof` checks the word of the command line (`argv[0]`), so a token minted for `vision` cannot spend on
  `publish-approve` inside its 60 s. The hook issues one token per person word already (S tests `two person words in a
  row each get their own token`), so this costs nothing. Test: a token issued for one word is refused for another.
- R3 Create the file owner-only from the start instead of chmod after rename: pass a mode to `writeAtomic`
  (`fs.writeFileSync(tmp, text, { mode: 0o600 })`; devops-store.mjs is shared, so an optional third argument) and keep the
  chmod as a belt. Today the 0644 window is short and holds only a hash of 192 random bits (harmless), hence request, not
  blocker. Test: stat the temp file's mode via a spy, or set `umask(0o022)` and check no read by other during write is
  hard; at least assert the final mode after `issue` under `umask 0`.
- R4 Pin the lifetime: `TT:38-42` uses `TOKEN_TTL_MS` itself, so a one-day TTL (mutant M8) passes. Add
  `assert.ok(TOKEN_TTL_MS <= 60000)` (or the literal) and a test that a token is still valid 59 s after issue and not at 61 s.
- R5 Test that a token differing only in its LAST character is refused (mutant M11 hashed only 8 characters and passed
  every test; `token.slice(1)` changes the first characters). Also assert two different tokens give different stored hashes.
- R6 Ask S to confirm in hooks/register.ts that the token is passed through `updatedInput` (rewritten command) and does
  not appear in the transcript text or in the denial notes, and that the hook runs `issue` with `DEVOPS_SEAT` unset.
- R7 A stale lock after a crash blocks every person word until a manual `rm`: the message is right (names the lock). Consider
  having the hook's "no token" note (`NO_TOKEN`, register.ts) point at that file when the issue failed for a lock.

## Nits
- T:46 `readJson(file, null) === null` runs outside the lock: harmless (the decision is re-made inside), and it spares a
  lock for the common no-token case; say so in a one-line comment, or drop it.
- T:48-54 a refused token (wrong, expired) rewrites the unchanged entry and runs a chmod each time: every wrong guess is a
  disk write. With 192 bits there is no guessing risk; avoiding the write needs a read-only compare before the lock.
- T:44 `typeof token !== 'string'`: an `argOf` that returns the next flag (`--person-token --dest`) hashes `--dest`: correct
  (refused), no change needed.
- `requiresPerson` (T:25-28) answers false for an unknown word: fine (unknown words are refused elsewhere), but say so.
- TT:111-119 the CLI test runs three child processes; fine. TT:99 `hookSet` reads hooks/register.ts by regex: it breaks if the
  set is renamed; the failure message says which set.
- The failing test `every setting form the table names...` (TT:83) depends on P's `documents.set` row: not a token defect.

## Mutation table (token module, 12 mutants)
M1 keep token after accept: killed. M2 no expiry: killed. M3 store token too: killed. M4 no chmod after issue: killed.
M5 no chmod after consume: killed. M6 no seat guard: killed. M7 refused token spends the live one: killed.
M8 TTL one day: SURVIVED (R4). M9 spend before the seat check: killed. M10 accept any token: killed.
M11 hash 8 characters only: SURVIVED (R5). M12 mode 0644: killed.
