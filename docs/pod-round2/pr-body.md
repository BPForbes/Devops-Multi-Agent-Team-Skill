## Summary

The client asked for the board to behave like a tracker with roles: only certain roles may run certain
words, a work item gets comments, hours and a budget, a status, "found in / fixed in" fields, and closing an
item needs the person unless they choose a lower bar, in levels. They also asked whether role-specific words
would close the known gap that a typed `--as` is trusted.

This PR adds that, in plain terms:
- One table says who may run each word, and every entry point (script, hook, MCP) reads it.
- A work item is a goal. Seats comment on it, log hours or points on their assignment row, and the lead sets
  a budget and reassigns late work.
- Status is derived from the goal's state, not stored.
- Orchestration records where a bug was found and fixed.
- A goal closes only with the person's sign-off by default. A closure level can relax that for evidenced bugs
  and docs-only changes, set only by the person.
- Idle seats are lent temporary work in another role.

## What changed, by area

Permissions and identity
- `scripts/devops-permissions.mjs`: one verb-to-role table (`VERBS`), `authorize`, `guard`; fails closed on an
  unbound caller. `scripts/devops-roster.mjs`: one `leadOf` and one `analystFor`.
- `scripts/devops-token.mjs` and the hook: a one-use, 60-second token proves a person word was typed through
  the hook. A seat's typed `--as`, `--dest` and token are dropped. The Bash guard seals direct runs of the
  orchestrator, chain and token scripts and writes to `git config devops.*`, plus an advisory deny on named
  state files.
- `/devops identity` prints what the script sees. Details and the generated table:
  `references/permissions.md`, `references/board.md` (Identity).

Work items (`references/work-items.md`)
- Comments and check-ins extend board threads: kind, server-stamped role, per-role kind limits, structured
  `checkin {status, needs, summary}`, text up to 10000.
- Hours and budget on the assignment row (points by default, hours if the lead sets them); over budget is
  derived and judged in the budget's unit; one overrun check-in to the lead; `reassign` only when over budget
  or stalled; `released` is an array; duplicates refused.
- `status` maps goal state to the client's words; the dashboard shows it and the hours table.

Found in / fixed in
- `goal.concerns.found` and `.fixed` `{ branch, commit, tree }`, written by orchestration and by hook-derived
  call sites (issue filed, push consumed); a bounded log keeps the last 20 overwrites.

Closure levels (default `all`: every goal needs the person)
- `bugs-evidenced`, `basic-evidenced`, `all-but-risky`; level read from local git config, set only by the person.
- A policy close needs git-derived paths inside an allowlist, review, QA and clear Security, `ba_final`, evidence
  hand-offs for the fixed tree, and no risk, override or open bug. It grants no push and skips no sign-off.

Idle seats, temporary loans and the loop
- `duty` lists idle seats and lends temporary work, only from `loop-advance`, at most 4 per advance. A loan ends
  with a return to the previous role, never a promotion; a seat never judges a goal it coded.

Already there, unchanged in shape: the publication chain (`CHAIN` in `devops-signatures.mjs`, LRU per sprint,
the client signs with `publish-approve`) and the Done chain with `ba` and `ba_final`. The "BA's second
signature" is `ba_final` on the goal chain; no new step was added.

## Reuse search

Looked at: devops-items, devops-board (threads, assignments, seatRoles, `NEXT_JOB`), devops-scrum (sign-offs,
`verdictGaps`, `reportedBugs`, `stalledGoals`), devops-meetings (`checkCheckIn`), devops-publication, devops-ring,
devops-lru, devops-identity, devops-ids, the hook guard.

Reused or extended
- Board threads (`openThread`, `replyThread`) take a kind and a stamped role; no second comment system.
- `checkCheckIn` (devops-meetings) is the check-in vocabulary.
- Assignment rows hold budget and log; `assignWork`, `releaseWork`, `completeWork`, `workInbox` serve reassign and loans.
- `RingBuffer` (devops-ring) is the concerns log; `choiceOf`/`setChoice` were extracted from `pushScopeOf`/`setPushScope`
  and now also serve the closure level.
- `reportedBugs`, `verdictGaps`, `treeOf`/`placeAt` and one `isBranchName` serve closure and concerns.
- `holdsRole` (signatures) and `roleMayUse` (identity) feed the one guard; `independenceOk` serves `mayJudge`.
- The hook's existing word sets and `wordRun` carry the token; the publication chain is unchanged.

Duplicates removed or avoided
- One lead lookup (`teamLead`/`leadOf`): `teamLeadOf`, `teamOfGoal` and the scrum lead/analyst helpers now delegate.
- One role gate (`guard`) instead of per-word checks; one open-work state set; one tree/commit reader.
- `status` extends the existing word (goal present means goal status) rather than adding a twin.

## Testing

Filled in by the Orchestrator from the final run.
- `npm test` sequence (check-languages, `sync-rules --check`, `node --test scripts/*.test.mjs mcp/*.test.mjs`,
  `claude plugin validate .`, `claude plugin test .`): __ tests, __ pass, __ fail
- The generated `references/permissions.md` is current (`node scripts/devops-permissions-doc.mjs --check`): __
- `node scripts/mcp-smoke.mjs`: __
- `node scripts/devops-lint.mjs check --staged`: __
- Acceptance tests (stream T) and backward-compatibility tests (old board fixture): __ pass, __ fail
- Red-team tests (forged hand-off, publish role, closure config): __
- Not run by the authors: the real host, `claude plugin` flows, mcp-smoke on the integrated tree.

## Release

No version bump in this PR: this repo releases in a separate commit (`Version X.Y.Z: ...` touching
`.claude-plugin/plugin.json`, `package.json`, `package-lock.json`, then an annotated `vX.Y.Z` tag). A minor
release (0.4.0) is recommended after merge so installed 0.3.0 copies see the change (`claude plugin update`
compares version strings only). The Push JSON `docs` rows: board.md, virtual-git.md, orchestrator-design.md,
README.md, SKILL.md, work-items.md (new), permissions.md (generated).

## Known limits

- A same-user shell is not a boundary: it can edit the board, the token file and git config, and run `issue`.
  Real separation needs a separate OS user for the seats (the person's decision).
- The token proves a command was typed through the hook, not that a human typed it. A seat bound as
  `orchestration` never proves the person.
- The QA and Security notes the push gate reads can be forged by a seat. Enforced today: push-ok, the chain
  signatures and the closure level, not those notes.
- Unverified on the real host: that the hook child sees `DEVOPS_SEAT`, the tool matcher and field names. Run
  `/devops identity` once inside a seat session to confirm.
- Relaxed closure levels cannot close anything until hand-offs carry a `tree`; until then every goal needs
  the person. The sensitive-path floor and allowlist are conservative by design.
- Reviewer and security seats that comment depend on `mayJudge`; a seat with no recorded team gets no judging loan.

## Decisions taken by default (the person may override)

D1 budget `{unit, amount}`, points default, hours by the lead; log entries append-only. D2 work item is the goal.
D3 closed is a stored `closed` record; `done` is the lead step. D4 four closure levels, default `all`. D5 status is
derived. D6 found/fixed named keys with an overwrite log. D7 lead reassigns only over budget or stalled.
D8 comments extend threads with role limits. D9 fail closed on identity; person words need the token; residual
documented. D10 no seat idle: temporary work, return, promotion only on a seat's own stage work.
Later rulings: `reassign` reason optional (default is the condition); backlog is `triaged` only for a bug goal;
the closure level and `devops.*` config are local-config only; no MCP tool sets the closure level and new MCP
tools take no `caller` (the server's binding decides); lending only on `loop-advance`; the token is never proof
for a bound seat; policy close leaves the merge report live.

## How the team worked

Seats ran in parallel and independently in separate worktrees, each delivering a patch, not a commit. Idle seats
took temporary roles (the BA wrote docs, a researcher became a reviewer, QA wrote acceptance tests first). A
reviewer who had not authored a patch reviewed it. The independent reviews raised roughly 40 blocking findings
across the patch sets (counted from the review headings). Examples: a policy close that trusted a caller-supplied
path list and self-asserted evidence; floating-point sums in hours; a role derived inside the comment word instead
of from the guard; a person token that a bound seat could spend; whole folders denied instead of named files;
acceptance tests that accepted almost any outcome. A red-team pass on the integrated tree then found three real
defects (forged judging hand-offs, `publish-sign` broken by an overwritten role, the closure level read from every
git config source), each with a failing test, and documented the rest as residuals.
