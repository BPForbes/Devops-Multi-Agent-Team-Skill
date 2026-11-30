# MCP server wiring (W2, in the INT2 tree)

Base: INT2 at HEAD 7e8d3b9 with `mcp/server.mjs` and `mcp/server.test.mjs` unmodified and `mcp/server-work-items.test.mjs` as staged
(copy kept at /tmp/swi.base.mjs). patches/MCP.patch = `git diff HEAD -- mcp/server.mjs mcp/server.test.mjs` + a `diff -u` of the work-items
test against that staged copy. patches/MCP-permissions.patch is a separate 7-line `TOOL_VERB` hunk in scripts/devops-permissions.mjs
(NOT one of my three files: drop it if the Orchestrator already added the lines; without it every new tool is refused as an unknown verb).

## Built (mcp/server.mjs)
1. Nine tools: work_comment, work_hours, work_budget, work_reassign, goal_status, goal_concern, closure_show, goal_close, duty_run. Closed
   schemas, no `caller`/`role`/`as`/`person` property; they run `orch.runWord(dir, word, { ...args, caller: seatCaller() })` where
   `seatCaller()` = `BOUND_SEAT ?? 'orchestration'`. Corrections applied: `work_reassign.reason` optional; `work_comment` needs `text` OR `checkin`
   (`anyOf`, not `oneOf`, because a check-in with its own text is legal); `work_hours` exactly one of hours or points (`oneOf`, `multipleOf 0.01`,
   caps 24 and 1000; Ajv `multipleOfPrecision: 2`); goal_concern hashes are full 40/64 hex; goal_close `evidence` items are `{type: check|repro, ref|note}`.
2. `onlyOrchestration(what)` replaces the eight `if (BOUND_SEAT) throw` copies. It admits a server bound to `orchestration` and an unbound one,
   refuses any other bound seat. Test: DEVOPS_SEAT=orchestration works, a seat is refused.
3. Dispatcher guard `authorizeCall` in `callTool`: for every tool without `readOnlyHint: true` it calls the REVISED
   `guard(board, name, input, trusted)` with `trusted = { person: false, loopBa: orch.analystOf(dir), mayJudge }` (never from args; person is never reachable over MCP) and
   returns the granted role to `tool.run(args, { role })`. New tools: caller is `seatCaller()`. Old tools: `BOUND_SEAT ?? args.caller ?? args.agent ?? 'orchestration'`
   (`agent` ignored on a tool whose row lists Orchestration alone, where it is a target, e.g. work_assign). RESIDUAL (stated, as asked): on an UNBOUND server the
   caller of an old tool is only a claim, so any process that can reach that server can name any seat. Real identity needs a bound server per seat. For tools that run
   a word (`autopilot_*`, `goal_vision`, `deadlock_*`, `loop_*`) the same claimed caller is passed to `runWord` (its own guard needs one).
   Refusals on tools whose row is Orchestration-only read `only Orchestration may use <tool> (<reason>)`.
4. `thread_open` / `thread_reply`: `kind` enum added, `item` optional, no `role`; both go through W1's `commentOn` with the role from the guard result and the
   caller from the bound seat (unbound: the claimed `agent`); `titledThread` keeps the `topic` and `item` the caller named on the new thread.
5. Argument validation in `callTool` with Ajv 2020 (`strict: false`), refusing unknown properties and bad values with `<tool>: <field> <problem>`.
6. W2 call sites: `bug_issue` passes `found: placeAt(dirOf(args))`. Per the ruling there is NO `fixed` at the lead sign-off. `work_assign` calls `mayJudge` for
   reviewer, qa and security (refuses `<agent> cannot judge <goal>`).
7. Tool count 96 -> 105 in mcp/server.test.mjs; `TOOL_VERB` additions for the seven non-read-only new tools are in MCP-permissions.patch (`goal_status`, `closure_show` are read-only).
Also: server-work-items.test.mjs now names the tools explicitly (the generic name forms matched the setup tool `status`), lists status and closure as read-only, logs
`points` in the acting-as-seat test (an hours entry on a points-budget row logs 0 points: W1's rule), and has two new tests (onlyOrchestration; a stranger cannot open a thread).

## Validation: what it broke
Validation found ONE genuinely wrong existing argument: `goal_vision` with `source: 'client'` (schema enum is `ba`, `lead`); fixed in server.test.mjs (`'ba'`). Nothing else
failed on schema grounds, so all tools are validated (no fallback to the nine).

## Results
- `node --test mcp/server-work-items.test.mjs`: 12 tests, 12 pass.
- `node --test mcp/server.test.mjs` (before the last lint-only edits): 34 tests, 28 pass, 6 fail (list below). Full final runs are in the section "Final runs".
- Lint on my files (`check --staged`): PASS, 0 blocking.

## The six remaining failures in mcp/server.test.mjs: semantics, not arguments (I did not weaken any rule)
- 14 `config_set ... apply:true`: P's table makes `config_set.set` client-only; over MCP there is no person token, so applying is unreachable. Either the test must stop applying through MCP or the
  person path must exist for it (decision for the person: today config_set apply is exactly what the lint-gate protection should forbid to a seat).
- 17 `thread_open` by a seat that has no work on the goal: now refused (D8: assignees, lead, BA, QA, reviewer, security). The test needs the QA seat to hold a row first.
- 23 and 29 team-board tools (`team_board_open`, `team_item_*`, `needs_attention`, `catalog_decide`): P's rows look the lead up in the sprint allocation, and the tests use non-hash seat ids
  (`agent-lead`, `agent-dev`) on a separate team-board store. The table must give those tools identity-only rows (`seat`) or the team board's own role check stays authoritative.
- 24 `meeting_hold` row is `row('none','lead')`: with scope `none` no team is looked up, so no lead is ever recognised. Needs `row('team','lead')` and `contextOf` taking the team from `board.meetings[id]`
  (I already pass `team` from the meeting into the guard input; the row scope is P's file).
- 33 the test runs `devops-orchestrate.mjs satisfied ...` as a CLI without the person token; the Orchestrator's/S's token rule refuses it (status 2).

## Final runs (exact)
- `node --test mcp/server.test.mjs` (after my last functional edit, before only lint wrapping): see `# tests 34 / pass 28 / fail 6` (the six above). `node --test mcp/server-work-items.test.mjs`: 12 pass, 0 fail.
- `node --test mcp/*.test.mjs` therefore: 46 tests, 40 pass, 6 fail (the six semantic conflicts above).
- `node --test scripts/*.test.mjs mcp/*.test.mjs` was started in INT2 but had not finished when I handed back (the mcp subtests are slow, about three minutes, the scripts suite
  has 500+ tests); its first 46 results showed exactly the same six failures and no new ones. NOT a complete result: UNVERIFIED for the rest of scripts/*.
- The Orchestrator is editing devops-orchestrate.mjs/devops-chain.mjs in the same tree; results above are against its state at the time.
