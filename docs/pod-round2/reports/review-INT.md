# Review of the Orchestrator's integration code (wt/INT2: scripts/devops-orchestrate.mjs, scripts/devops-chain.mjs), reviewer seat R

Method: read `git diff HEAD` of both files; copied INT2 (no node_modules, no .git) to a scratch tree (scratchpad/r-int), committed all but the two files, staged the two
and ran `node scripts/devops-lint.mjs check --staged`; ran probes with the acceptance fixture and `runWord` (probe output quoted below). Nothing in INT2 or the repo was edited.
Line numbers are INT2 file lines. Everything below was observed, not guessed, unless marked UNVERIFIED.

## Lint (the gate is a hard DENY)
`staged: DENY, 7 blocking` on devops-orchestrate.mjs (devops-chain.mjs: clean):
- orchestrate:362 comment 89 columns (limit 80); :462 comment 99 columns; :766 comment 81 columns (`long-line`).
- orchestrate:468 code line 108 columns (the `close` word's return); :548 code line 104 columns (`loop-advance` allocated branch) (`long-code-line`, limit 100).
- orchestrate:743 `callerOf(as, bound, person = false)`: `flag-argument` (a boolean parameter). Split: `callerOf(as, bound)` and a function that applies the token (or pass the proof as
  an options value named for what it is, `{ proof }` is still a flag; better: `inputFor` decides `as` is allowed and calls `callerOf(allowedAs, bound)`).
- orchestrate:797 `runWord(dest, word, input, roots, { person })`: 5 parameters (limit 4). Group `roots` and `person` into one options object (`{ roots, person }`); the MCP callers
  that pass `allowedRoots()` change by one token each.

## Blockers

B1 Orchestration cannot comment. `runWord(dest, 'comment', { goal, text, caller: 'orchestration' })` throws `unknown comment role: orch`. Cause: the guard returns the row's
   role name (`orch`, P's COMMENTERS list) and the `comment` word passes it on as `role: input.role` (orchestrate:~423); W1's `commentOn` accepts only the ROLE_KINDS names
   (`orchestration`, `client`, ...) (`need(Object.hasOwn(ROLE_KINDS, role))`, scrum.mjs `commentOn`). The ruling says orchestration may open and reply to threads; the overrun check-in
   passes `role: 'orchestration'` directly so it works, the word does not. Two vocabularies for one role: map in ONE place (rename P's `orch` to `orchestration`, or have the word translate),
   and add the runWord test (orchestration comments; person with token comments as `client`; each role's stamped name equals the board's role).
   Related: the guard's role is the FIRST role in the row that the caller holds (`assignee` before `lead`), while `commentOn` formerly derived its own order (lead first). A seat that is both gets
   stamped by the guard's order now: confirm which order is wanted and test a lead who is also an assignee.
B2 `chain pushed` by the person records no pusher. `actor()` (chain:~244) now returns `seat || undefined` for non-seat words (was `'orchestration'`); the hook's `consumeGrant` runs `pushed` as the person
   with no DEVOPS_SEAT, so `who` is undefined: probe `decide(..., { command: 'pushed', who: undefined, person: true })` -> text `Push recorded on report-aaaaa0 by undefined`, `reports[..].pushed_by` is
   `undefined`. The audit field (who pushed) is lost for every person-granted push and the board JSON drops the key. Fix: for a proven person pass `who: 'client'` (the name P's tables and the sign-off use for the
   person), for an unbound unproven caller keep undefined (refused by `chain.pushed`). Test: `pushed_by === 'client'` after a person push; and `merged`.
B3 `loop-advance` can fail AFTER it changed the loop. `keepSeatsBusy` runs after `advanceLoop` (orchestrate:~548-551); `lendIdle` has no per-seat catch (D's review item N2 is not fixed in devops-duty.mjs: only `canTake`
   has a try). Any throw from `applyDuty` (a seat that passed the probe but fails `assertLendable`, `need(!made.held)`) makes the word throw, `runWord` logs `ok:false`, and the caller sees an error although the sprint
   was reported, paused or allocated. Lending is best-effort: wrap `keepSeatsBusy` in try/catch, return `busy: []` plus `busyError: message`, and log it (`ok: false`). Test: a board where a plan entry cannot be applied does not stop the advance.
B4 The typed forms advertised in the help (hooks/modes.ts, S's lines from BA.md) do not parse, so the words cannot be used from the keyboard as documented. Probes of `wordInput`:
   - `duty --assign` -> `{"assign":false}` (the parser wants the word `assign`, orchestrate:~681, help says `[--assign]`); only `duty assign` assigns.
   - `hours WORK 2 --points 3 --note x` -> `{hours:2, note:"--points 3 --note x"}` (no `--points`/`--note` parsing; help lists both). `hours WORK` alone -> `hours: null`... (`Number(undefined)` is NaN: refused later, OK).
   - `budget WORK 5 --unit hours` -> `unit: "--unit"` (the parser takes a positional unit; help says `--unit`).
   - `concern GOAL found BRANCH COMMIT` and `close GOAL` -> `{}` (no parser at all): the word then fails with "unknown goal: undefined". Both are advertised in the help.
   - `comment` cannot reply (no `--thread`) and cannot carry a structured check-in (`--kind checkin` -> W1 refuses without `{status, needs, summary}`), so a typed check-in always fails.
   Either implement the parsers for what the help says (flags for `--points`, `--note`, `--unit`, `--tree`, `--thread`, `--status`, `--needs`, `--summary`, `--assign`; positional goal/kind/branch/commit for `concern`; goal for `close`) or
   change the help. Add parser tests per word (the file has none for `workItemInput`).

## Requested changes

R1 `duty` dry run (orchestrate:~482-486) returns `{ plan, idle, temporary, line }` with no `assigned`; Addendum B and T's duty test expect `assigned: []` without `assign`. Add `assigned: []`.
R2 `duty assign` applies the whole plan with `applyDuty` and never settles finished loans (`settleLoans`), while `keepSeatsBusy` uses `lendIdle`. Two paths for one job (project rule). A seat whose loan row is `done` is counted idle and gets a new loan whose
   `from` is its PROMOTED role, so the original role is lost (role drift). Make `duty assign` call the same function as `keepSeatsBusy` (lendIdle without the cap, or with a `cap` option), and test two successive assigns.
R3 `keepSeatsBusy` also runs when the loop is satisfied (`action: 'none'`) or has just paused; the client is done and seats get new temporary work. Lend only when the step is `draft`/`allocated`/`wait`; skip `none`.
R4 Order: `advanceLoop` computes `nextStep(loop, board, idleSeats(...))` BEFORE lending (orchestrate:~296), so the returned `wait` step names `idle` seats the same call has just lent. D3.md put the lend before `nextStep`.
   Either lend first inside `advanceLoop` (and keep it out of `loop-sign`, which also calls `advanceLoop`) or drop `idle` from the returned step; today the output is stale by construction.
R5 Refusals before `runWord` are not logged. `callerOf` ("cannot act as", "a typed --as needs the person token") and `requireProof` ("is the person's") throw in `inputFor`, outside the `try` in `runWord`; the log therefore lacks exactly the
   impersonation attempts. Log them (word, claimed `as`, `ok:false`) or move the checks inside a function called from `runWord`. (`unknown /devops word` is also unlogged, as before.)
R6 `inputFor` with `--input FILE` accepts any JSON: `null` and strings throw `TypeError: Cannot set properties of null` / `Cannot create property 'caller' on string` (probes). Add `need(isPlainObject(input), '--input holds a JSON object')`.
   (`caller`, `role` and, via the trusted argument, `person` from the file are discarded or ignored: confirmed, a file with `person:true` is refused for `vision`; a typed `role:'ba'` on `comment` is stamped `assignee`.)
R7 `identity` word (orchestrate:~476): `whoami(process.env, dest)` describes the SERVER process, not the caller: `runWord(dest,'identity',{caller: seat})` answers `kind: 'unbound'`. A seat asking "who am I" gets
   a wrong answer from a typed word; the file's header says it is for the hook's child. Either report `input.caller`/`role` from the guard as well (`{ caller: input.caller, role: input.role, process: whoami(...) }`) or keep it a CLI
   script and remove the word. It also prints config values and file paths (home directory); harmless but note it is open to `anyone` in P's table.
R8 `reassign` (orchestrate:~436) computes `stalled` from a separate `readBoard` before `boardChange`; the board can change between the two (the lock is not held). Compute it inside the change callback from `board`.
R9 `hours`, `budget`: the word passes `input.caller` as `agent`/`by`. Fine. `budget` returns `budgetOf(readBoard(dest), input.work).budget` after the change: a second read; return it from the change callback. `reassign` passes no `mint`: fine.
R10 Doc comments: `advanceLoop`'s own JSDoc ("Moves the loop on: ...") now sits ABOVE `keepSeatsBusy`'s doc, so `advanceLoop` has none and `keepSeatsBusy` has two (orchestrate:~276-295). The same in chain: the
   JSDoc "Runs one command line. `person` is true only when..." is stacked above `placeOf`'s JSDoc and describes `main`, which is 10 lines below (chain:~260-270). Stale-comment rule: put each doc on its function.
R11 The `comment` word forwards `role: input.role` and `thread`; the typed form never supplies `thread` or `work`. Fine for `--input`; document in wiring that replies need `--input`/MCP until B4's parser exists.

## Checked and correct (no change)
- `runWord`: `person` comes only from the options argument (`{ person = false } = {}`); `guard(board, word, input, { person, loopBa, mayJudge })` takes it as the separate `trusted` argument; probe: `person:true` inside `input` is ignored (`vision` refused as unbound),
  `runWord(..., { person: true })` runs it. `role` is set AFTER `...input` (`{ ...input, role }`), so a typed role is overwritten (probe: `role:'ba'` from a coder stamped `assignee`). The guard runs inside the `try`, so a refused word is logged with `ok:false`
  and the guard's message (probe: `budget` by a coder logs `budget: needs lead or orch`). Aliases map through `wordOf` before the guard.
- `inputFor`/`callerOf`: the token is honoured only when `DEVOPS_SEAT` is empty (`!env.DEVOPS_SEAT && personProof(...)`), so a bound seat never spends it; `--as` without the token and without a bound seat is refused; a bound seat naming another is refused; `TOKEN_FLAG` is
  filtered out of the typed words; `caller` always comes from `callerOf` (a file's `caller` is overwritten). `requireProof(person || !requiresPerson(word, input), word)` covers setting forms through the shared table.
- chain `main`: `proven = person || (!process.env.DEVOPS_SEAT && personProof(argv, root))`: the token is spent only for an unbound caller and before `decide`; `person` is passed as an option into `decide`, whose `assertAllowed('chain.<command>')`
  receives it from `options.person` (not from argv). `TOKEN_FLAG` is in `valued`, so the token is not read as a report id. `placeOf`/`placeAt`: `pushed` -> HEAD of the root; `merged --base B` -> B and its tip; otherwise undefined (records nothing).
- Typed `comment`: `--kind` as the last word, or inside the text, is consumed as a flag (`use the --kind flag` -> kind `flag`, refused by ROLE_KINDS): a refusal, not an injection. NaN hours: refused ("hours is a number above zero"). Text over 10000 characters: refused
  ("a comment is at most 10000 characters").
- `WORD_NAMES` is defined after `WORDS`; every name has a `VERBS` row (probe: none missing). `teamLeadOf` now delegates to `teamLead` (one lookup in board.mjs).
- Lending happens only in the `loop-advance` word body; `loop-sign` still ends in `advanceLoop` without lending. Log lines use `word: 'loop-advance', caller: 'orchestration'`, which is the true caller (the verb is orchestration-only); `recordLog` stores the `note`.

## Not fixed upstream and visible here (for the owners, not this file)
- `concern` accepts `branch: '--upload-pack=x'` (probe): W2's branch validation (review-W2b B2) is not in INT2 yet.
- `identity` and `status` words are open to `anyone`; fine, but the typed `status` form with a goal depends on the hook routing (S).

## Nits
N1 `keepSeatsBusy` ends with `out.log.map(line => line.note)` after logging each line: fine; name the result `notes`.
N2 `workItemInput` is 30 lines (limit 30): at the limit; moving `comment` and `reassign` parsing into helpers (needed for B4 anyway) will fix it.
N3 `import { whoami }` and `TOKEN_FLAG` are placed among unrelated imports; keep imports grouped alphabetically by module as the file did.
N4 `inputFor` JSDoc says "The caller comes only from callerOf" - true; add that `person` is proven by token only.

## Verdict
Request-changes. The security-relevant wiring (person only from options, role after the spread, token only for an unbound caller, refusals logged inside runWord) is correct and I could not break it by probe. Blockers: lint DENY (7), B1 (orchestration cannot comment),
B2 (person push records no pusher), B3 (a lending error fails an advance that already happened), B4 (typed forms in the help do not parse).
