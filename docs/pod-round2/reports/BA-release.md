# BA-release: this repo's own release and versioning conventions

Scope note: the `.ver`, `develop`, `GM`, `DEV_VERSION` and `version/locked/` rules belong to a DIFFERENT repository's
CLAUDE.md and do not apply here. Nothing in pod/round2/pr-body.md used them (grep for `.ver`, `develop`, `GM=` is empty);
I re-checked the text against this repo (below). Read only; no worktree touched.

## 1. What this repo does (evidence)
- Version lives in three files that must agree: `package.json` ("version": "0.3.0"), `.claude-plugin/plugin.json`
  (0.3.0) and `package-lock.json` (two places). The MCP server reads package.json for its version.
  Source: git show 7e8d3b9 (the 0.3.0 commit touches exactly these three, 4 lines), skills/devops-multi-agent-team/
  references/versioning.md ("A release is a version in the plugin manifest and package.json ... plus a tag").
- A release is its OWN commit, titled `Version X.Y.Z: <what it brings>`, with a body saying why: installed copies say the
  old version, so `claude plugin update` (which compares version strings only) would not see the change. 0.2.0 (3f9f8df)
  and 0.3.0 (7e8d3b9) both follow this. A feature commit does not bump: `.devops/project.md` "Release rules": "the version ...
  must match the release tag; a feature change does not bump it".
- Tags: annotated, named `vX.Y.Z` (v0.2.0, v0.3.0; tag message "Release vX.Y.Z (minor, after ...)" plus a summary) and PR
  tags `pr-N` (`tag_pr`). `tag_create` with `release` is refused until the commit carries that version. Pushing a tag
  needs the human's go like any push (versioning.md).
- No CHANGELOG file exists (`ls CHANGELOG*`: none). Release notes live in the tag message and the Version commit body;
  README has only the tool table row for `tag_pr`/`release_version`/`version_check`. `tag_history` derives history from tags.
- Release tooling: `release_version` (plugin packages only), `tag_plan` (suggests the bump from commit messages),
  `tag_create`, `version_check` (tells agents once when the plugin version is newer).
- CI (`.github/workflows/ci.yml`): Tests (check-languages, `sync-rules --check`, `node --test scripts/*.test.mjs
  mcp/*.test.mjs`), MCP install and smoke test (`node scripts/mcp-smoke.mjs`), Lint gate on the PR lines added, Claude Code
  plugin job (validate, plugin test). `npm test` runs the same sequence locally.

## 2. What a merge-ready PR here must contain
- All four CI jobs green: unit tests, mcp-smoke, lint gate (comment and code rules, 100 code / 80 comment columns,
  functions 30 lines), plugin validate and test. `rules/*.md` must match their references (`sync-rules --check`).
- The reuse search recorded in the PR description (CLAUDE.md-style rule in the project profile and
  `references/research-and-reuse.md`); pr-body.md has it.
- Push JSON `docs` rows for every doc edit, new doc files only for a new system (work-items.md, permissions.md).
- Every new module a published command imports listed in package.json `files` (devops-modules / package-files tests).
- Shared files (`scripts/devops-orchestrate.mjs`, `hooks/register.ts`, `mcp/server.mjs`, `package.json`, `package-lock.json`)
  edited by one hand only (project.md "Shared files").
- QA PASS and Security CLEAR before the push, then the human's push-ok (qa-publish-policy.md); never stage `.claude/`,
  `devops-skill/`, or `.devops/` files other than `standards.json`.
- No version bump in the feature PR (project.md).

## 3. Does this change need a version bump, and which?
Yes, as a SEPARATE release commit after the feature merges, because installed 0.3.0 copies will not update without a new
version string and this PR adds user-visible words, MCP tools, hooks behaviour and a new identity layer. Recommend MINOR:
0.4.0. Reason: it is additive features (new words, tools, config setting, docs) matching the earlier minor steps (0.1.0 to
0.2.0 and 0.2.0 to 0.3.0 were both features); it is not a patch. There is one behaviour change that could be called
breaking for an existing install (below, risk 4: unbound callers are refused role-checked words and person words need the
hook's token), but in 0.x the project has treated such steps as minor. If the person prefers to flag it, note it in the tag
message, not the number. Not applied; not done in any worktree.

Release steps (for the person or Orchestrator, in order): merge the PR; commit `Version 0.4.0: work items, permissions and
identity, closure levels, idle-seat loans` changing `.claude-plugin/plugin.json`, `package.json`, `package-lock.json`;
`tag_create` annotated `v0.4.0` ("Release v0.4.0 (minor, after 0.3.0)" plus the summary below); push needs the human's go.

## 4. CHANGELOG
The repo keeps none. Do not add one in this PR (a new file for a new system only). The tag message and the Version commit body
are the release notes. Draft for those:

    Release v0.4.0 (minor, after 0.3.0)

    Permissions and identity: one table of who may run each word (references/permissions.md); a one-use hook token proves
    person words; the Bash guard seals direct script runs and named state files (advisory). Work items: comments and check-ins
    on goals, hours and budget on assignment rows, reassign when late, derived status. Found-in and fixed-in on goals.
    Closure levels (default all: every goal needs the person). Idle seats are lent temporary work on the loop's advance.
    Known limits: same-user shell, the token proves the hook only, QA and Security notes can be forged.

## 5. pr-body.md re-read against this repo
No `.ver`, `develop`, `GM`, `DEV_VERSION` or `version/locked` text was present. Corrections made: the Testing section now names
the real `npm test` sequence (check-languages, sync-rules --check, node --test, plugin validate and test) and the
permissions.md check; added a "Release" section (no bump in this PR, a separate 0.4.0 release recommended, the Push JSON
`docs` rows). "Not run by the authors: the real host, mcp-smoke" stays and is true (reports S.md, W2.md).

## 6. MERGE-RISK list (this repo only)
1. New modules missing from package.json `files`: devops-permissions, devops-roster, devops-budget, devops-status,
   devops-concerns, devops-closure, devops-token, devops-duty, devops-seats (and devops-meetings must stay). The package-files and
   modules tests fail until added. Evidence: wiring/W1.md, W2.md, S.md, D.md, D4.md; reports/W2.md "tests 485, pass 484, fail 1".
2. Shared-file wiring is hand work: WORDS entries, imports, MCP tools, guard call in runWord, hook word sets, `TOOL_VERB`.
   Seven streams edit the same four files (project.md Shared files). Evidence: wiring/*.md, wiring/MCP-tools.md,
   reports/INT-failures.md (first integration run: 41 of 640 failed; causes a-d). Current integrated state: UNVERIFIED.
3. Not run on the integrated tree: mcp-smoke, `claude plugin test`/validate, the hook tests as a whole, the full `npm test`.
   Evidence: reports/S.md, W1.md, W2.md "Not run". UNVERIFIED until the Orchestrator runs it.
4. Behaviour change for existing installs: an unbound caller is refused any role-checked word; person words need the hook token
   and are unreachable over MCP; existing callers and tests without `caller` fail by design. Evidence: wiring/P.md section 1,
   reports/P.md, INT-failures.md cause (a). Announce in the release notes.
5. Red-team defects D1 (forged judging hand-offs), D2 (`publish-sign`/`publish-deny` broken by an overwritten `role`), D3 (closure
   level read from every git config source) with failing tests. D3 is addressed in W2 (local config only); D1 and D2 status
   UNVERIFIED. Evidence: reports/redteam.md section 7, redteam-tests/.
6. Relaxed closure levels cannot close anything until hand-offs carry a `tree` (needs devops-handoff.mjs and the `handoff_send`
   tool to accept it). Safe (everything needs the person) but the feature is inert. Evidence: wiring/W2.md NOTE.
7. Host assumptions unverified: DEVOPS_SEAT visible to the hook child, tool matcher and field names; `/devops identity` is the
   check. A wrong assumption means seats read as unbound (refused) or the guard does not fire. Evidence: wiring/S.md section 9.
8. Old boards: nested fields have no defaults in `normalizeBoard`; compat tests (BA3, 14 tests) are red until the words are wired;
   `thread_open` requires `item` and is `additionalProperties:false` until changed. Evidence: reports/BA-compat.md, BA3.md.
9. Behaviour change in publication.mjs: an unknown stored push scope now reads `publication` (was returned raw); settings read
   from local git config only (a global value is ignored). Evidence: reports/W2.md.
10. The generated references/permissions.md must be regenerated after any VERBS change, or its test fails. Evidence: wiring/P3.md.
11. Forgeable QA and Security notes remain (the push gate reads them). Evidence: wiring/S.md section 9. Documented, not fixed.
12. The installed copies keep 0.3.0 until a separate release commit; the PR alone changes nothing for `claude plugin update`.
