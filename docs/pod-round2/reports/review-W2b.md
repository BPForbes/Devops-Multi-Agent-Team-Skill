# Review of stream W2, revision 2b/2c (patches/W2.patch 960 lines, wiring/W2.md, reports/W2.md rounds 2b and 2c), reviewer seat R

Read: W2.patch, W2.md, W2 wiring, review-W2.md (P's first review), base code (`git()` in devops-publication.mjs, handoff payloads, `verdictGaps`).
I ran nothing; W2 reports 20/20, then 21 tests, lint PASS, and one failing module test that needs the package.json lines. `W2:N` = line of the patch;
`closure:N` / `concerns:N` / `pub:N` = line inside that file's hunk. No dependence on the orphan cluster.

## P's three blockers: really fixed?

1 Paths: FIXED in structure, one test gap. `closeFor` (closure:256-265) reads the level and calls `derivedPaths`, which returns `derived` from
  `changedPaths(dest, found.commit ?? 'main', fixed.tree)` (`git diff --name-only --no-renames -z`), never the caller's list; a supplied list must be a subset
  (`need(known.has(normalPath(given)))`). An empty diff or git error gives undefined and `checkedPaths` refuses. `--no-renames` shows both sides of a rename;
  `-z` keeps spaces, quotes and newlines intact. Mutations: (a) make `derivedPaths` return `supplied` -> the closeFor test (`withPaths(['hooks/guard.ts'])` expects
  /not in the goal/) goes red (message differs). (b) make it return `supplied ?? derived` AFTER the subset check, or drop only the subset check: stays GREEN, because the
  only changed file in the test repo is `docs/a.md`, and the caller's narrowing list is identical to the real change. No test has a real diff containing a sensitive file
  while the caller names only a harmless one. Add: repo whose side commit changes `hooks/x.ts` AND `docs/a.md`, `paths: ['docs/a.md']` -> must refuse (sensitive from git).
  Mutation (c): drop `normalPath` -> the `bad` table test goes red. (d) drop `--no-renames`: no test (rename of `hooks/a.ts` to `docs/a.md` would show only the docs path
  with default rename detection on `--name-only`: confirm by test).
2 Evidence from the board: FIXED. `resolvedCheck` (closure:115-120) reads `board.handoffs[entry.ref].payload`, requires the goal to match and the kind to be `qa-to-security` or
  a `security-signoff` whose `payload.result === 'clear'` (the field exists: devops-handoff.mjs:66,112). Mutation: trust `entry.result` -> the test "a check entry is read from
  the board record" (claim `{ref:'x', result:'pass'}`, `/no check record/`) goes red. `__proto__`/`constructor` refs resolve to nothing (`payload` undefined). Good. Residual (R3).
3 Security sign-off: FIXED by `checkGaps` -> `verdictGaps` (exported) inside `riskGaps`: review, QA and a clear Security hand-off, independent seats, since the last send-back; a missing
  allocation refuses; any throw becomes a reason (fail closed). Mutation: drop `...checkGaps(...)` from `riskGaps` -> "without the security sign-off nothing closes by policy" goes red
  at all three levels. Good.
4 Stale tree (round 2c): FIXED and tested. `staleGaps` refuses when the fix branch's current tree differs from `concerns.fixed.tree`, or cannot be read. Mutation: drop `...staleGaps` ->
  the stale test goes red at each level. `closeGoal` takes `current` from the caller, but `closeFor` is the only word-level path and computes it.

## Blockers (new)

B1 The change under review is not the goal's change when the lead's `fixed` is the checked-out HEAD. W2.md call site 8: `lead_sign_off` passes `fixed: placeAt(dirOf(args))`, i.e. the branch and tree of
   whatever the shared checkout has at that moment. A policy close derives its paths from `fixed.tree`, and its staleness check compares `treeOf(fixed.branch)` with it. Any seat that can run `git checkout`
   in the shared directory (or a lead signing from a different branch) makes `fixed` point at an innocent branch: the diff is clean, the evidence is "fresh" (the same branch, same tree), and the real work
   on a side branch is never inspected. Same for `found` from `placeAt(dirOf(args))` at `bug_issue` time (commit recorded when the issue is made, not when the bug was found; a late issue shrinks the diff base).
   Fix: the recorded `fixed` for a policy close must be the goal's own side branch (`side/<dept>-<topic>`, `sideBranchName`) read from the goal/work, or the tree the person's push-ok pushed (`recordPush` is hook-derived
   and trustworthy). My round-1 request ("require `fixed` to come from recordPush/recordMerged for a policy close") stands; W2 argued the lead step; if the lead step stays, the wiring must pass the side branch
   explicitly, not HEAD, and `checkedPlace` must refuse a branch that is not the goal's.
B2 `checkedPlace` (concerns:~15-21) accepts any non-empty branch string; T's tests require refusal of `bad..name`, `-x`, `a b`, `a\nb`, `--upload-pack=x`. A value starting with `-` is later passed to git as an argument
   (`rev-parse --abbrev-ref <ref>` in `placeAt`; `rev-parse <ref>^{tree}` in `treeOf` from `closeFor`): `--help` as a branch can launch a pager. Reuse the existing validator (`check-ref-format --branch`, as in
   `setPublication`, pub:~35-44), do not write a second one. Add `--` or refuse a leading `-`.
B3 The level is read with `git config --get devops.closure` (pub:`choiceOf`), which merges system, global and local config. A seat can write `~/.gitconfig` or `$XDG_CONFIG_HOME/git/config` (S protects only the project's
   `.git/config`), or `.git/config.worktree` where `extensions.worktreeConfig` is on, and set `all-but-risky` without any protected path being touched. Read it with `--local` (and say so), so only the repo's own
   `.git/config` counts, which S protects. Same for `devops.pushScope`. Test: a global value does not change the level (set `GIT_CONFIG_GLOBAL` in the test env).
B4 `profileSensitive` (closure:61-76) compiles caller-controlled regex source from `.devops/project.md` with no limit, and runs it on every changed path inside `boardChange` (the board lock is held while `closeFor`
   runs git and regexes). A catastrophic pattern (`(a+)+$`, `^(a|aa)+$`) against a long path blocks the orchestrator synchronously and holds the lock; the catch only handles syntax errors. Anyone who can edit the profile
   (S's guard is advisory and `.devops/project.md` is meant to be edited) can stall every writer. Bound it: cap pattern length (200) and path length (255), refuse nested quantifiers, or match with a linear engine
   (`re2`-style) / escape to a literal prefix list; and test with `(a+)+$` that `close` returns promptly and refuses.

## Requested changes

R1 Floor is still a denylist (closure:27-31). At `all-but-risky` ("everything except sensitive") these CLOSE: `languages.json`, `services.json`, `.gitmodules`, `.gitattributes`, `.gitignore`, `Dockerfile`/compose files,
   `Makefile`, `.nvmrc`, `LICENSE`, `.husky/`, root source outside `scripts/`/`hooks/`/`mcp/`, and every `*.md` outside the listed folders (DOCS_PATH `\.md$`, closure:32). `skills/**` is classed docs: `skills/devops-multi-agent-team/SKILL.md`
   and `references/*.md` ARE the rules every seat follows (independence, comment standards), so a "docs-only" policy close (basic-evidenced) can relax the process. Add `skills/` and `.gitmodules`/`.gitattributes` and the language/service
   manifests to the floor, keep `README.md`/`docs/` as docs, and prefer an allowlist for code paths (docs, tests, named app dirs from the profile) over the denylist at `all-but-risky`.
R2 Test files are exempt from the scripts floor (`scripts/(?!.*\.test\.mjs$)`). Weakening `scripts/devops-permissions.test.mjs` is then closeable by policy while its module is not. Treat tests of floor modules as sensitive (match the
   module name), or state that tests are intentionally exempt.
R3 `check` evidence is not tied to the fix: any `qa-to-security` hand-off of the goal satisfies it; nothing compares it with `fixed.tree`. QA can pass tree T1, a coder pushes T2, the lead signs (fixed T2), and the policy sees "fresh" QA
   evidence through `verdictGaps` (it only looks since the last send-back). If the hand-off payload names a tree/commit, require equality with `concerns.fixed`; if it does not, record the tree in the handoff payload and require it.
R4 `INTEGRATION_BASE = 'main'` is a constant (closure:36). The project profile names the integration base (this repo: `main`; others `develop`); a missing `main` makes `changedPaths` fail and every policy close refuse for such repos, silently.
   Read the base from the profile/config (one place) and test a repo without `main` (refuses with a reason that names the base).
R5 `recordMerged` stores `{branch: base, commit: baseTip, tree: row.pushed_tree}` (scrum hunk, `recordMerged`): the commit is the base tip but the tree is the PUSHED tree; after a non-fast-forward merge they differ, so the stored triple is internally
   inconsistent and `staleGaps` compares `treeOf(main)` (moving) with a pushed tree. Store the merge commit's own tree, or do not overwrite `fixed` at merge.
R6 Detached HEAD: `placeAt` stores `branch: 'HEAD'` (pub:`--abbrev-ref`), and `closeFor` then reads `treeOf(dest, 'HEAD')` = the checkout's current tree; "fresh" means "the checkout has not moved". Refuse a detached HEAD (store commit only and require
   a named branch for a policy close). Test: `git checkout --detach` then `placeAt`.
R7 Missing tests for the git-derived path logic you asked about: a path with spaces and quotes and a unicode name (`docs/a "b".md`), a rename out of a sensitive directory, an empty diff (`found.commit` equals the fixed commit), a missing base ref (no `main`),
   `found.commit` ahead of the fix, a symlink added under `docs/`, a mode-only change to `hooks/x.ts`, a goal with `concerns` but no `fixed.tree`. The derivations are right on reading (`-z`, `--no-renames`, failure -> undefined -> refuse), but nothing pins them.
R8 `riskGaps` does not look at the NUMBER or size of changed paths: a policy close on a goal that touches 500 files at `all-but-risky` is allowed if none is on the floor. Consider a cap (the person's call).
R9 `closed.evidence` carries `by: payload.from?.agent` (an agent id) and `ref`; fine. But `closed.report` leaves the merge report `to_person` (P's request answered): `status` then says `closed` while the push-ok is pending. Make `statusOf` show
   `human-signoff` while a closed goal has `closed.awaits_push_ok` and its report is `to_person`, or say why `closed` is right (docs/work-items.md).
R10 `closeGoal` is exported with `level` and `current` parameters (closure:233) used by tests; any other importer can hand it `all-but-risky`. Keep the export but name it `closeGoalAt` or move the tests to `closeFor`; the review rule "the board function cannot be handed a looser level" is met only by convention.

## closeFor reading git config
- Falls back to `all` for a missing, unreadable or unknown value (`choiceOf` try/catch + `choices.includes`) and for case/whitespace variants: fail closed. Fine. `--get` returns the LAST value of a multi-valued key: `--local` plus `--get-all` and
  "any extra value means `all`" would close the `git config --add` trick if S's text rule is bypassed (B3).
- The `git()` helper is `execFileSync` with an argument list (no shell). It inherits the orchestrator's environment (`GIT_DIR`, `GIT_CONFIG_*`): fine, those belong to the person's process.
- `closeFor` runs several git subprocesses and regex loops while `boardChange` holds the board lock: acceptable, but see B4 for the unbounded part.

## `.devops/project.md` parsing
- The FIRST line containing "sensitive paths" (case-insensitive) is used (`PROFILE_LINE`, closure:38,68). In this repo the line also begins with a backticked file name (`qa-publish-policy.md`), which becomes an extra (harmless) pattern; a
  project that lists patterns on several lines or in a table gets only one line read, silently. Read all backticked patterns under a heading, or require a marker (`sensitive-paths:`), and test a two-line profile.
- A bad pattern becomes `/./` (everything sensitive): correct fail-closed. Profile patterns only add; they cannot remove floor entries: correct.
- Flag `i` applied to profile patterns: correct on case-insensitive filesystems.
- Hostile pattern: see B4. A pattern such as `.*` or `^` makes everything sensitive (safe, but then policy closes never happen: visible).

## Nits
N1 pub:`commitOf` doc comment is a single line over the 80-column comment limit ("The commit `ref` ... what people look up"); JSDoc lines count.
N2 `CHECK_RECORDS` maps kinds to predicates with `() => true`; name the first (`always`) or inline.
N3 closure:195-196 JSDoc wraps awkwardly ("(`sensitive` adds profile patterns). No\n paths, or a bad one..."); rewrite.
N4 `currentTreeOf` is defined after `closeFor` which uses it (function declarations hoist; reorder for reading).
N5 `HASH` allows 7-64 hex for tree and commit; trees and commits are 40 (sha1) or 64 (sha256): accept exactly those, not abbreviated ids (an abbreviated id can become ambiguous later and make `git diff` fail: refuses, safe, but surprising).
N6 `closed.level` stores the fallback `all` for a client close made while the level was unreadable: fine; say so in docs.

## Verdict
Request-changes. P's three blockers and the stale-tree ruling are fixed and the mutations turn tests red, except the subset-versus-derived case (R7 first row). New blockers: B1 (the recorded `fixed` is whatever HEAD was), B2 (branch not validated, arg injection),
B3 (level read from global git config), B4 (unbounded profile regex while holding the lock).
