# Review of stream W2 (concerns, closure, shared setting helper)   Reviewer: P seat on temporary loan (not the author)
Inputs: patches/W2.patch, reports/W2.md, wiring/W2.md. Run by me: W2.patch applied to a copy of the P worktree
(scratchpad/rv), probes in t2.mjs. Lint gate and W2's own tests: not re-run by me (W2 reports PASS; UNVERIFIED by me).
Verdict: REQUEST-CHANGES (3 blockers).

## Blockers
1. devops-closure.mjs:policyCheck / riskGaps (paths): the sensitive-path guard trusts a list the caller supplies, and
   the matching is lexical and narrow. Verified at level `all-but-risky` with a goal at ba_final, a fixed-in commit and
   a passing check: `paths: []`, `['./hooks/guard.ts']`, `['docs/../hooks/guard.ts']`,
   `['scripts/devops-orchestrate.mjs']`, `['package.json']`, `['scripts/devops-board.mjs']` all CLOSE BY POLICY.
   Causes: (a) an empty list passes (Array.isArray only); (b) no normalisation (`./`, `..`, absolute, backslash);
   (c) SENSITIVE_PATHS (closure.mjs:20-24) omits the word table (devops-orchestrate), the board and scrum rules,
   store, lint rules, package.json and .claude settings, devops-duty, devops-concerns; (d) wiring/W2.md has the
   `close` word take `input.paths` from the caller. Fix: the server derives paths from git (side branch vs base),
   never from input; normalise with path.posix.normalize and refuse absolute or `..`; refuse an empty list at every
   relaxed level; make `scripts/**` and root config sensitive by default (allowlist docs, not a denylist of
   guards). Add a test per bypass above.
2. devops-closure.mjs:supplied: evidence is self-asserted. A `{type:'check', ref:'x', result:'pass'}` supplied by the
   caller is accepted with no look at any check record (W2.md "Not done" admits it). D4 asks for entries "the
   orchestrator can check". A closure policy that closes on a string the closer typed is not fail closed. Fix:
   accept a `check` only when `ref` names a line the server reads itself (the lint/check ledger, or the Push JSON
   result recorded on the goal), and store what it read; keep `repro` as note-only evidence that is never enough
   alone for non-bug goals (it is: evidenceGaps accepts repro OR check for bugs; require fixed-in AND check, with
   repro additional).
3. devops-closure.mjs:riskGaps (security): "closure never skips the security sign-off" is argued in a report
   sentence ("ba_final implies security"), not enforced or tested. It holds only through verdictGaps/risks written at
   the lead step (scrum.mjs:checkVerdicts, waiveVerdicts) and `peer/lead` requiring goal.state `security`, which
   `board_move_goal` can reach with no security hand-off. The closure test sets `risks:['r']` by hand; no test builds a
   goal whose security verdict is missing and shows the refusal. Fix: in closeGoal require an explicit security
   clear (a `security-signoff` hand-off with `clear` on the goal, or goal.signoffs/reviews entry for it) and add a
   test from a real `clientSignOff(goals:[..], risk)` waiver and from a goal with no security hand-off.

## Requests
- devops-publication.mjs:placeAt duplicates `treeOf` (`rev-parse HEAD^{tree}`): extend `treeOf(dest, ref='HEAD')` and
  call it from placeAt (project rule: no two functions doing the same thing). `commitOf` is fine.
- scrum.mjs fileDone/recordPush/recordMerged (diff lines for `writeConcern(...)`): the audit `by` is never passed, so
  concerns.log records `by: 'orchestration'` for a lead's sign-off, the pusher or the merger. Pass `by`.
- devops-concerns.mjs:checkedPlace validates the SHAPE of branch/commit/tree only; nothing checks the commit exists
  or that `fixed` is a merged commit. A policy close can rest on the lead's claimed commit at the lead step (before any
  push). Require `fixed` to come from recordPush/recordMerged for a policy close, or verify with `git cat-file -e`.
- Closing by policy leaves the live merge report in `to_person`; a later client approve (approveOne) signs a closed
  goal and `closed.by` stays `policy`. Either retire the report on close or refuse the client step after a policy close
  and say which the person wants.
- devops-publication.mjs:choiceOf behavior change (unknown stored push scope now reads `publication`) has no test; the
  W2 test only checks set refusal. Add: write an unknown value, expect `publication`.
- No test for `leadSignOff -> fixed` (fileDone param). W2 says too heavy; at least call `fileDone` path through a
  minimal board or export a small test seam. Today a typo in that hunk is invisible.
- devops-closure.mjs:closeGoal takes `level` from its caller; a caller can pass `all-but-risky` directly. Read the level
  inside the word only (wiring does), and rename the param or make closeGoal take `dest` free `levelOf` so the board
  function cannot be handed a looser level than git config.
- Hook/word split: `closure` shows to anyone and sets for the person; P's table has `closure` and `closure.set`
  verbs (verbOf picks by the `level` input). wiring/W2.md should say the hook marks only the set form person-only.

## Nits
- concerns.mjs:HASH `{7,64}` uses bare 7 and 64 in a regex: name them.
- devops-closure.test.mjs `placeAt(tmpdir())` (concerns test) is environment dependent if the temp dir sits inside a git
  repo.
- Detached HEAD records `branch: 'HEAD'` from `rev-parse --abbrev-ref`; refuse or store the commit only.
- Comment on `commitOf` doc is over the 80-column comment limit in publication.mjs (line starting "The commit `ref`"); lint
  passed per W2, so check that the limit is applied to JSDoc.

## Checked and fine
- Shared helper: `choiceOf`/`setChoice` are one function pair used by pushScopeOf, setPushScope, closureOf, setClosure.
  No second copy. Unknown/missing/unreadable config falls back (fail closed): closureOf returns `all`.
- closeGoal writes only `closed` (test asserts rest of goal, reports, signatures unchanged): no push grant, no
  signature. Level `all` and unknown level refuse (test).
- reportedBugs exported and reused rather than copied.
- Overrides and risks (signoff.override/risk, goal.risks) and open bugs refuse.
