# Wiring for stream P (the Orchestrator adds these lines; P may not edit the shared files)
Apply order: patches/P.patch, then patches/P2.patch (signatures). P needs W1's `teamLead(board, team)` exported from
scripts/devops-board.mjs (newest allocation, findLast): scripts/devops-roster.mjs imports it. P's worktree carried a
temporary copy of it that is NOT in the patches.

## 1. runWord (scripts/devops-orchestrate.mjs)
`guard(board, name, input, trusted)`: `trusted` is a separate argument and is never read from `input`:
```js
import { guard } from './devops-permissions.mjs'
import { mayJudge } from './devops-duty.mjs'
// in runWord, after `need(run !== undefined, ...)`:
const role = guard(readBoard(dest), word, input, { person: options.person, loopBa: analystOf(dest), mayJudge })
// pass `role` to commentOn (the comment word)
```
- `options.person` comes from the command line only, after S's token check (`personProof`); false by default; MCP never sets it.
  Do NOT spread `input` after it. `input.person`, `input.loopBa`, `input.mayJudge`, `input.team` (for goal or work
  verbs) are ignored by design (tested).
- Rename: the orchestrate helper `analystOf(dest)` (loop BA) keeps its name; the roster one is `analystFor(board, team, {loopBa, sprint})`.
- Replace `teamLeadOf(board, team)` in orchestrate.mjs by `leadOf` from devops-roster.mjs / devops-permissions.mjs (it is
  W1's `teamLead`). devops-teams.mjs `isLead` stays (team-board rows hold the same person, set at spin-up).
- Word to verb: `verbOf(word, input)` splits show and set forms (`closure` / `closure.set`, `publication`, `push-scope`,
  `documents` (`documents.set` when `request` is given), `messages` (action not `show`), `config_set` (apply)).
- Tests that call `runWord(dest, 'publication', { branch })` with no caller fail by design: pass `{ caller: 'orchestration' }`
  for orch rows or `person` via options for client rows.
- S: use `needsPerson(word, input)` (true when the row is client-only) instead of its own list.
- Name clash to resolve in the Orchestrator's word: Addendum B `status { goal }` and the existing `status` (both `anyone`).

## 2. MCP dispatcher (mcp/server.mjs), next to refuseForeignSeat (~line 155)
For every tool that is not `readOnlyHint: true` (this includes `config_set`, which has no annotations):
```js
import { guard } from '../scripts/devops-permissions.mjs'
if (!tool.annotations?.readOnlyHint) {
  const args = message.params?.arguments ?? {}
  guard(orch.readBoard(projectDir(args)), tool.name,
    { ...args, caller: BOUND_SEAT ?? 'orchestration' },
    { loopBa: orch.analystOf(projectDir(args)), mayJudge })
}
```
- `caller` is stamped AFTER the spread: an unbound server is Orchestration; a bound one is its seat. `args.caller` and
  `args.agent` are not trusted for identity (the server already refuses a foreign one when bound). `person` is never passed:
  person-only tools (`config_set` with apply, anything client-only) are unreachable over MCP.
- `board_move_goal`, `board_add_goal`, `board_create_sprint` are orchestration only; their schemas need no `caller`.
- Remove the per-tool `if (BOUND_SEAT) throw` lines that duplicate an `orch` row (work_assign, board_spin_up,
  report_prepare, report_forward, board_allow_same_team, autopilot_draft, loop_advance, catalog_finalize): the row is the check.
- Write tools are orchestration only (ruling): install_devops_team, ensure_gitignore, add_language, mindmap_build,
  tag_create, tag_pr, release_version, ghas_plan. `mindmap_note`, `story_new`, `story_link` are `researcher` + orchestration
  (ruling): a researcher is a seat acting in that job now and not on loan, or holding open research work. Reads stay open:
  tag_history, version_check, cleanup_scan, story_guidance.

## 3. devops-chain (in the patch)
`decide` asserts `chain.<command>` with `person` from options. `main(argv, { person })` is exported; the CLI entry passes none,
so every client-only chain word (approve, deny, bug, load) is refused from the command line until S replaces it with
`personProof(argv, root)` (wiring/S.md section 2). Absence of DEVOPS_SEAT is never proof of the person. `actor()` no longer
defaults to `orchestration`: `pushed` and `merged` need DEVOPS_SEAT=orchestration (hook: run the chain script with that env)
or the person's token. `chain.pushed` and `chain.merged` allow orch and client only (a seat never records a push).

## 4. Who may run each new word
comment: assignee, lead, BA, qa, reviewer, security, orchestration, the person | hours: assignee of that work | budget: lead of the work's
team, orch | reassign: lead of the work's team (the over-budget-or-stalled condition is W1's `reassignWork`) | status, identity, closure
(show), config_set (show): anyone | concern, close, duty: orch | closure.set, config_set.set: person only.
Hook word sets (S): add comment, hours, budget, reassign, status, concern, closure, close, duty.

## 5. Judging roles and publish-sign
`holdsRole` (devops-permissions.mjs, re-exported by devops-signatures.mjs): reviewer, qa, security need the seat's current,
non-temporary role plus D's `mayJudge`. orchestrate.mjs `publish-sign` / `publish-deny` must pass `mayJudge` to
`signChain` / `denyChain`; until then those roles cannot sign (fail closed).

## 6. package.json `files`
Add `scripts/devops-permissions.mjs` and `scripts/devops-roster.mjs` (package-files.test.mjs fails without them).

## 7. Delegations done in the patch / left
Done: devops-scrum.mjs `sprintAnalyst`, `teamAnalyst` call `analystFor`; `checkReportLead` calls `leadOf` (newest lead, no
longer the report sprint's). Left for others: `teamLeadOf` and `analystOf(dest)` bodies in orchestrate.mjs; `isLead` in teams.mjs.
The scrum import line sits next to W2's import hunk; merge by hand if the patches collide there.

## 8. Hand-offs: kind-aware send, party-only ack and close (red-team D1)
- `verbOf('handoff_send', input)` returns `handoff_send.judge` when `input.payload.kind` is coder-to-review, review-to-qa,
  qa-to-security, security-signoff, review-send-back, security-send-back, research-send-back or triage. Its row needs the role
  `sender`: the seat holds the job the kind names (`HANDOFF_KINDS[kind].from`) on the payload's goal, in the team the payload
  claims as `from.team` (the seat's work row on that goal: the board's own record, not the payload's claim), and a judging job
  (reviewer, qa, security) also needs `mayJudge` and a current, non-loaned role. An item that already has hand-offs keeps its
  goal: a payload naming another goal gets no sender role. research-to-coder stays an ordinary seat row.
- `handoff_ack` and `handoff_close` need `party` (the hand-off's `from.agent` or `to.agent`, read from `board.handoffs[input.id]`);
  `handoff_route` stays orchestration only.
- Dispatcher: pass the whole tool input to `guard` (it needs `payload` and `id`), as in section 2. `sendHandoff` itself is
  unchanged: the check is the table, in front of it, so every route to `sendHandoff` must go through `guard` (MCP tool, any word).
- From stream D: nothing new beyond `mayJudge`. The sender's team is the work row's team; a seat with no row on the goal has no
  team the board knows, so it cannot send judging hand-offs at all. If a team-board fallback is wanted (a member with no row yet),
  D would export a pure `seatTeams(board, agent)`; I did not add it.
- Closure side: `devops-closure.mjs` `resolvedCheck` still accepts any `qa-to-security` hand-off on the goal; with this table
  only the QA job holder can have sent it. W2 may also record `by` and check it against the goal's qa row.
