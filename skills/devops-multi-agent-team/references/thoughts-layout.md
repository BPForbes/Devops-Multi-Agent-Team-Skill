# Thought-process files

Working notes are **transient** and **gitignored**. Do not commit
research dumps, review threads, `/goal` logs, `/repro` notes, role
goals, or Push JSON. Committing `non-final/` stores those blobs
in every earlier commit.

| Path | Git | When |
|------|-----|------|
| `devops-skill/thoughts/non-final/` | **Gitignored** | Open work |
| `devops-skill/thoughts/final/` | **Gitignored** | Closed work (kept locally after QA PASS) |

Both folders are created by the installer and listed in `.gitignore`. The
installer (or the MCP tool `ensure_gitignore`) writes and repairs the managed
block between `# >>> devops-multi-agent-team` and `# <<< devops-multi-agent-team`.
It leaves the committed `.devops/` folder (profile, language data, stories)
alone. Check with `git check-ignore -v <path>`. Never `git add` anything under
`devops-skill/thoughts/`. Push JSON lives in `non-final/`
([push-json.md](push-json.md)).

**non-final:** an agent's files are named `<kind>-agent-<hex>.md`
(`.json` for Push JSON), with its agent hash from
[role-identity.md](role-identity.md) (Identity hashes): `handoff-`,
`review-` (the thread, named for the Reviewer who opens it),
`security-`, `qa-`, `triage-` (named for the QA seat that opens it;
add `-<n>` for a second), `goal-`, `research-`, `push-` (add
`-<topic>` when a seat works several items). Each shared file also
carries an `Item: item-<hex>` header and a notes line, recorded in
`item-registry.md`. Also `formal-agent-<hex>/` (Lean files and
write-ups, [formal-check.md](formal-check.md); `.lake/` stays out),
`repro-<topic>.md`, `side-<dept>.md`, `cr-<topic>.md`, and the
Orchestrator's fixed-name `seat-registry.md`, `item-registry.md`,
`feedback-ledger.md` and `team-board.md` (append-only:
agent | team | item | worktree | files and build-file sections
touched | status)
([triage-template.md](triage-template.md),
[side-work.md](side-work.md)). **final** after QA PASS: move
matching files locally; do not `git add`.

If a note must survive clones, put it in `docs/` or skill
`references/`. Do **not** commit “Record Satisfied / Security /
QA” notes. Empty `git status` means nothing to commit. Redact
tokens; prefer exit codes.

## One push (after PASS)

Coders do not commit on the shared checkout. After Satisfied,
Security Clear, **and QA marks PASS** (or the review-bot path in qa-publish-policy.md):

1. Move closed thoughts to `final/` (local).
2. Squash (client policy: a real push is always squashed). The
   Orchestrator folds everything approved for one merge report into
   **one commit** on the PR branch: `git reset --soft <integration-base>`
   then one commit whose tree is the approved tree. Its message
   summarizes the change and keeps the `Goal:` trailers of the folded
   commits as its last lines. Keep-commits are no longer replayed one
   by one; they only decide what the approved tree contains: product,
   pipeline, infra, test, or durable `docs/` marked Satisfied.
3. `git log --stat <integration-base>..HEAD` and
   `git diff --stat <integration-base>...HEAD`: a path added then
   deleted still ships its blob in history. `git status --short` clean of files you created.

### Step 3a — strip a path from a keep-commit

Throwaway clone (`git clone --no-hardlinks . /tmp/scrub`),
backup a ref, `git filter-repo --force --path <path>
--invert-paths --refs <integration-base>..HEAD`. Re-run step 3.
`git diff $old HEAD` empty. Push `--force-with-lease`. A scrub
after a prior push does **not** unpublish forge blobs.

4. Push once. The Client authorizes this rewrite for this
   skill’s final publish only, by approving the merge reports it
   carries; the PR branch the Client reviews holds the compressed
   history.
5. After the Client merges the real PR, and never before, delete the
   temporary virtual-git branches with `devops-chain.mjs merged`
   ([virtual-git.md](virtual-git.md), step 8).

## Scratch files (Reviewer, Security, QA)

The rule is the **class of output**. Threads, Push JSON,
triage/repro, probes, CodeQL DBs, and SARIF never land.
Product, pipeline, infra, tests, and durable `docs/` land as
keep-commits. Prefer `/tmp/probe`. Reserved lower-case names:
`_scratch/` or `.scratch`. Undo with `git checkout -- <exact
path>` — never `git checkout -- .` / `git restore :/` / stash.
Fixed-name probes cannot take a reserved name: delete
immediately. A project's own scan scripts do not see gitignored probes.
