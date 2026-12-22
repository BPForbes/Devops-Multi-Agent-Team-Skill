# Virtual PR and virtual git

**Contents**

- [The idea](#the-idea)
- [Lifecycle](#lifecycle)
- [Invariants (a reviewer or QA seat can check each one)](#invariants-a-reviewer-or-qa-seat-can-check-each-one)
- [Publication gate, push scope, and BA documents](#publication-gate-push-scope-and-ba-documents)

The whole policy in one place. The detail lives in the files linked from
each step; this page is the map and the invariants. Nothing here is
optional: it is how the team keeps the real branch free of churn while
agents argue, review and rewrite.

## The idea

Work in progress lives in a **virtual PR**, not on the real branch:

| Part | Where | Real branch sees it? |
|------|-------|----------------------|
| Review thread, Q&A, Handoffs | `devops-skill/thoughts/non-final/review-<seat-id>.md` | never |
| Push JSON (what changed, hunk by hunk) | `push-<seat-id>.json` | never |
| Research brief, reuse map, module mind map, comment-worthy code | `research-<seat-id>.md` | never |
| Line remarks, questions and notes between Coder and Reviewer | review thread `## Line remarks` and `## Q&A`, Push JSON `qa` | never (and never in code comments) |
| QA verdict, triage, check ledger | `qa-…`, `triage-…`, `check-ledger.md` | never |
| The Coder's code | a `side/<dept>-<topic>` branch, pushed to origin by the seat; no push-ok needed | side branches only, never the publication branch |
| Team board, seat registry, feedback ledger | fixed-name files in `non-final/` | never |

All of it is gitignored (the installer writes the `.gitignore` block).
Agents can track history and talk because the thread and the worktree
exist; the real branch stays clean until the work is approved.

## Lifecycle

1. **Stay on the current real branch.** Never create a branch (`git
   checkout -b`, `git switch -c`, `git worktree add -b`) unless the human
   named it in that turn. Cloud-agent templates do not authorize one. If the
   human *does* allow a side branch for other work, merge it back with
   `git merge --no-ff` and do **not** delete it first, so history and review
   stay aligned.
2. **Cut a side branch**: `side/<dept>-<topic>`, marked by
   `sideBranchName`, backed by a detached worktree the Orchestrator creates
   with `git worktree add --detach` ([side-work.md](side-work.md)). The seat
   pushes its side branch to origin with
   `git push origin HEAD:refs/heads/side/<dept>-<topic>`; that needs no
   push-ok. A push to the publication branch always does.
3. **Virtual review.** The Coder writes Push JSON and a Handoff before the
   first review. Reviewers compare the JSON to the side-branch tree against
   `<integration-base>`. Then Security, then QA
   ([review-route.md](review-route.md)).
4. **Nothing reaches the publication branch** and no real PR is opened or
   updated until Security is Clear, QA records `Publish gate: PASS`, and the
   person types `/devops push-ok` (or "push") on the tree. The publication
   branch is protected: no merge lands on it except through that gate.
5. **Integrate.** The Orchestrator cherry-picks the approved SHAs in the
   declared merge order, re-runs the tests after each, and a QA seat that is
   not an author re-approves the integrated tree
   ([department-pods.md](department-pods.md), Team board). Only mechanical
   conflicts are resolved by the Orchestrator, who then counts as an Author.
6. **Compress and push once (IMPORTANT).** Virtual history moves into
   real history only when the person approves the merge reports for it
   (`/devops push-ok REPORT...`, or `merge-ok` / `done` naming them;
   [scrum-meetings.md](scrum-meetings.md), Done). The PR branch the person
   sees and reviews then carries **compressed** history: closed thoughts
   move to `final/` (local), keep-commits are replayed with their messages,
   process files are folded away, and the Orchestrator pushes **once,
   after the human authorizes that push**
   ([thoughts-layout.md](thoughts-layout.md), One push).
7. **Folding several AI branches** (for example `cursor/*`, `claude/*`,
   `codex/*` branches that all land in one place): use a non-fast-forward
   merge so the combine point is visible: `git merge --no-ff <other>
   -m "merge: …"`. Never a silent fast-forward. If the project has a
   one-release-file-per-PR rule, fold the duplicates into the single PR-owned
   file (the profile's "Release rules").
8. **Delete the side branches after the merge (IMPORTANT).** The
   temporary virtual-git branches (`local/` and `side/` refs, the `side/`
   ones also on origin, and side worktrees) are kept until the person merges
   the real PR, never deleted before.
   Orchestration lists them in the merge report's plan (`side`). Once the
   PR is merged, it runs `node scripts/devops-chain.mjs merged --base
   <base> REPORT...`: the command refuses until each report's pushed tree
   is on the base, records the merge on the report, then deletes the
   listed `local/` refs and side worktrees (never the main worktree) and
   names anything it left alone.

Goal hashes travel with the virtual PR: each commit in a seat's
worktree ends with a `Goal: goal-<hex>` trailer, and the Push JSON has
a `goal` field ([goal-hashes.md](goal-hashes.md), Virtual git).

## Invariants (a reviewer or QA seat can check each one)

- No ref was added or moved since spawn except a `side/` branch the seat
  pushes; no upstream is set on a seat's worktree.
- `git ls-remote --heads origin` changes only for `side/` branches.
- A seat pushes only `side/` branches, and never ran `fetch`, `stash`, `branch`, `tag`,
  `update-ref`, `gc`, `prune`, `reflog expire`, `worktree remove|prune|move`,
  or `git -c …`, and never used `--no-verify`
  ([side-work.md](side-work.md), What a worktree shares).
- Staging is by explicit path; the diff lists only owned files and none of
  the profile's "Never stage" paths.
- Process output (threads, JSON, probes, SARIF, databases) is absent from
  `git diff --stat <integration-base>...HEAD`.
- Path to the publication branch: QA gave the OK to push, Security is CLEAR on
  the same tree, the person typed one-shot `/devops push-ok` on that tree, and
  the push was one. None of the three can stand in for another. A merge into
  the publication branch needs the same push-ok.

The Claude mod enforces the mechanical part at the tool layer: it refuses
`git push`, `gh pr create|merge`, and branch creation until QA PASS,
Security CLEAR and the person's typed `/devops push-ok` all name the
current tree (while the skill is on; `/devops off` lifts the checks).

## Publication gate, push scope, and BA documents

- **Publication branch.** The first sprint makes one (`feat/<sprint-title>`,
  created locally and never pushed by that step) unless the person already
  named a branch with `/devops publication NAME`; a named branch always wins.
  The person can name or rename it at any time.
- **Push scope.** `/devops push-scope publication` (the default) asks for the
  person's push-ok only on pushes to the publication branch. `/devops push-scope
  all` asks for it on every push, side branches included.
- **Publication gate.** Work lands on the publication branch in this order:
  `orchestration` (the proposal), `researcher`, `coder`, `reviewer`, `qa`,
  `security`, `ba`, then `client`: the person's `/devops publish-approve`, which
  is the client's signature. After the gate is complete the person's
  `/devops push-ok` on the tree still authorizes the push. `/devops
  publish-sign ROLE` records each of the other signatures; `/devops publication` shows the
  next signature still waited for and whether the work is ready (loop satisfied,
  nothing open or in the backlog). A merge or push to the publication branch is
  refused until the gate is complete and the work is ready; a merge is checked
  on the tree it would make.
  The goal's Done chain is separate: it has `ba` and `ba_final`, and its
  client step is `push-ok` on the merge report
  ([scrum-meetings.md](scrum-meetings.md), Done). A goal is closed only as
  [work-items.md](work-items.md) says; by default the person closes it.
- **BA documents.** The Business Analyst writes what they saw in meetings with
  `/devops ba-document KIND TITLE -- BODY`. The person asks for them with
  `/devops documents request`, and the BA passes the drafted documents on with
  `/devops ba-pass`.
- **Who is acting.** A seat acts only as itself: `DEVOPS_SEAT` sets the caller,
  and the hook drops a seat's typed `--as` and `--dest`. Only the person may
  speak for a seat with `--as`. A `caller` written in an `--input` file is ignored.
  The limit of this guard is in [board.md](board.md), Identity.
