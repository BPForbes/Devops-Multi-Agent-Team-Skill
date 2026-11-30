# Round 2: decisions, streams and rules

Read this with: requirements.md, pod-rules.md (round 1 rules still apply: cite file:function, no duplicate functions, no
bias toward another seat's conclusions), and the round 1 reports in ../round1/ (researcher-a.md and researcher-b.md are the
design inputs; qa.md, reviewer.md, security.md, ba.md are the checks your work will be held to).

## Decisions taken by default (the person did not answer; they may override any of them)

D1  Budget unit: a budget is `{ unit: 'points' | 'hours', amount }` on the assignment row. The default unit is points
    (docs/orchestrator-design.md says points only); the lead may set hours for a row, because the person asked for hours
    logging. A log entry is `{ at, by, hours?, points?, note }` (hours 0 < h <= 24; append-only). Over budget is derived,
    never stored: the sum of the logged amounts in the row's unit exceeds the amount. Only the lead or orchestration sets a
    budget; an assignee only appends its own log entries.
D2  "Work item" = the GOAL. The assignment row is its per-seat child. Team-board items stay as they are.
D3  "Closed" = a stored `closed` record on the goal, set at the client signature or by the closure policy. `goal.state ===
    'done'` is the lead step and is NOT closed.
D4  Closure levels (stored in git config `devops.closure`, set only by the person's word; an unknown or missing value is
    `all`): `all` (default: every goal needs the person), `bugs-evidenced` (a bug goal with evidence may close without the
    person), `basic-evidenced` (bug and docs-only goals with evidence), `all-but-risky` (everything except goals touching
    sensitive paths, overrides or the setting itself). Evidence is a list of entries the orchestrator can check (a passing
    check ledger line, a reproduction note, a fixed-in tree). Auto-close never grants a push or publish and never skips the
    security sign-off. Auto-close is recorded as `closed.by = 'policy'` with the level and the evidence.
D5  Status is DERIVED: `statusOf(goal)` maps existing state and sign-offs to the client's words (triaged, open,
    in-development, testing, qa, ba-review, human-signoff, closed). No new stored state machine.
D6  Found-in / fixed-in: `goal.concerns = { found: { branch, commit, tree }, fixed: { branch, commit, tree } }`, named keys,
    each overwritten as needed; only orchestration writes them; every overwrite is also appended to a bounded ring
    (RingBuffer, scripts/devops-ring.mjs) `concerns.log` so the audit trail survives the overwrite. A `commitOf(dest)` helper
    is needed; the repo keys on trees, so a commit is stored beside the tree.
D7  Lead reassignment: allowed only when the row is over budget or the goal is stalled (stalledGoals). Several seats may be
    assigned to one goal.
D8  Comments extend board threads (openThread/replyThread): item becomes optional, a `kind` (discussion, checkin, bug,
    repro, review) and a server-stamped `role`. Writers: assignees, the lead, the BA and QA; reviewers and security may
    comment but not change anything else. One role check in front of both functions.
D9  Identity: fail closed on an unbound caller for any role-checked verb; person-only words are unreachable from the CLI
    without the person token; the Bash guard denies `git config devops.*` and direct runs of the orchestrator and chain
    scripts for seats; document the residual (a same-user shell can still edit files) in references/board.md.
D10 Idle seats: no seat sits idle. A seat with no open work is given TEMPORARY work in another role; when that work is
    done it is returned to its previous role or promoted along the chain (researcher -> coder -> reviewer -> qa -> security),
    and the board records primary, current and the temporary role.

## Streams (each seat works in its OWN worktree and delivers a PATCH, not a commit)

Worktrees: /tmp/claude-0/-home-user/4d0d6ca4-97d8-5924-bc8b-8f809cd92acd/scratchpad/wt/<stream>/ (a detached worktree of the
repo with the current working-tree changes applied; node_modules is linked). Work ONLY inside your worktree. Never touch
/home/user/Devops-Multi-Agent-Team-Skill. Never push, fetch, create a branch, or commit. You may `git add` inside your
worktree so the lint gate can run (`node scripts/devops-lint.mjs check --staged`).

| stream | seat (new role) | owns (new files unless noted) | existing files it may edit |
|--------|-----------------|-------------------------------|----------------------------|
| P  | Researcher A -> Coder | scripts/devops-permissions.mjs (+test): verb-to-role table, `authorize`, one `leadOf`, one `analystOf`, fail closed | scripts/devops-identity.mjs (roleMayUse), scripts/devops-chain.mjs (`decide` calls authorize) |
| W1 | Researcher B -> Coder | scripts/devops-status.mjs (+test): `statusOf`; hours and budget; check-in comments | scripts/devops-board.mjs (assignment row: budget, log, over-budget), scripts/devops-scrum.mjs (`commentOn` role gate in front of openThread/replyThread only) |
| W2 | new Coder | scripts/devops-concerns.mjs (+test): found/fixed + ring log; scripts/devops-closure.mjs (+test): levels, evidence, auto-close | scripts/devops-scrum.mjs (bugIssue, fileDone, recordPush, recordMerged call sites only) |
| S  | Security -> Coder | scripts/devops-token.mjs (+test): the person token | hooks/guard.ts, hooks/guard.test.ts, hooks/register.ts, hooks/register.test.ts, hooks/modes.ts |
| D  | new Coder | scripts/devops-duty.mjs (+test): idle seats, temporary assignment, return/promotion, `dutyView` | scripts/devops-board.mjs seatRoles only (coordinate through P/W1: add a `temporary` field to the seat role record) |
| T  | QA -> Coder (temporary) | scripts/devops-acceptance-*.test.mjs: tests written FROM qa.md BEFORE the code, importing the contract; red until the coders land | none |
| R  | Reviewer -> Researcher (temporary) | read-only research notes; the contract check; later the review of P, S, W1 diffs (it is not their author) | none |
| BA | BA -> Communicator (temporary) | docs: skills/devops-multi-agent-team/references/*.md (board.md, virtual-git.md, a new work-items.md), docs/orchestrator-design.md note on hours | hooks/modes.ts help text goes to S as wiring |

SHARED FILES nobody but the Orchestrator edits: scripts/devops-orchestrate.mjs, mcp/server.mjs, package.json,
package-lock.json. If you need a word, a tool or a package entry, write it in your wiring file (below) with the exact lines.
hooks/*.ts belong to stream S only; other streams list the hook word-set entries they need in their wiring file and S adds them.

## Deliverables (all into /tmp/claude-0/-home-user/4d0d6ca4-97d8-5924-bc8b-8f809cd92acd/scratchpad/pod/round2/)

- patches/<stream>.patch: `git -C <worktree> add -N .` then `git -C <worktree> diff HEAD` (include new files). It must apply
  with `git apply` onto the base commit plus the working-tree changes you started from.
- wiring/<stream>.md: the exact lines the Orchestrator must add to the shared files (WORDS entries, imports, MCP tools, the
  package.json `files` entries, hook word sets), the new words with their who-may-run table, and the tests that cover them.
- reports/<stream>.md: what you built, what you did not, the test and lint results (paste the summary lines), and open
  questions. Be exact about what you ran and what you did not run.
- duty.md (append one line): `<time> <seat> finished <stream>; idle; could take: <what you see needs doing>`. The
  Orchestrator reads it to give you the next task. Do not wait idle.

## Rules for everyone

- Project profile and rules: .devops/project.md, .devops/standards.json (line 100 code / 80 comments, functions 30 lines, no
  flag arguments, comments say why), references/comment-standards.md. The lint gate must pass on your files.
- Never two functions that do the same thing. Extend what exists. Cite file:function.
- Tests: node --test on your own test files must pass; claude plugin test and mcp-smoke are run by the Orchestrator.
- Independence: you may read other streams' patches only when told to. Authors do not review their own work.
- When something in these decisions is wrong, say so in your report with the evidence; do not silently deviate.

## Addendum A: identity values (D9b)

The caller of a word is one of: an AGENT HASH (a bound seat, from DEVOPS_SEAT), the string `orchestration` (the orchestrator,
DEVOPS_SEAT=orchestration), or UNBOUND (DEVOPS_SEAT unset: the person at a terminal). A role-checked verb refuses an unbound
caller unless the person typed `--as` with the person token (stream S, devops-token.mjs). Person-only words need the token.
The hook never lets a seat's typed `--as` through (already done). Document the residual: a same-user shell can still edit
files; real separation needs a separate OS user (the person's decision).

## Addendum B: the public words (the contract the acceptance tests use)

Every word below is run as `runWord(dest, word, input, roots)` with `input.caller` set by the caller rules above. The owning
stream builds the module; the Orchestrator adds the WORDS entries from the wiring files. Inputs are JSON objects.

| word | input | who may run it | result |
|------|-------|----------------|--------|
| comment   | `{ goal, text, kind? }` kind in discussion, checkin, bug, repro, review (default discussion) | assignees of the goal, its team lead, the BA, QA; reviewer and security comment only | `{ thread, message }` with the role stamped by the server |
| hours     | `{ work, hours?, points?, note? }` | the assignee of that work only | `{ work, logged, budget, over }` |
| budget    | `{ work, amount, unit? }` unit points (default) or hours | the lead of the work's team, or orchestration | `{ work, budget }` |
| reassign  | `{ work, agents: [..], reason? }` | the lead of the work's team; refused unless the row is over budget or its goal is stalled | `{ released, assigned }` |
| status    | `{ goal }` | anyone | `{ goal, status }` status in triaged, open, in-development, testing, qa, ba-review, human-signoff, closed |
| concern   | `{ goal, kind: 'found'\|'fixed', branch, commit, tree? }` | orchestration only | `{ goal, concerns }` |
| closure   | `{ level? }` without a level it shows the level and the ladder | showing: anyone; setting: the person only | `{ level, levels }` |
| close     | `{ goal }` | orchestration (proposal); closes only if the level allows it or the person has signed | `{ goal, closed, by, level, evidence }` |
| duty      | `{ assign?: true }` | orchestration only | `{ idle: [seat..], assigned: [{seat, work, temporary: true}] }` |
