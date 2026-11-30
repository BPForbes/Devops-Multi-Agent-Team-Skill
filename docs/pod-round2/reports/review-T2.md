# Review of T2 (patches/T2.patch: mcp/server-work-items.test.mjs, 215 lines), reviewer seat R

Read: T2.patch, reports/T2.md, wiring/MCP-tools.md (the tool definitions the Orchestrator will paste), base mcp/server.mjs (`callTool`, `refuseForeignSeat`,
the `if (BOUND_SEAT) throw` tools), mcp/server.test.mjs. `T2:N` = patch line. All 10 tests are red today (no tools); I could not run them past the lookup, so I checked
each against the wiring file and the server code. No dependence on the orphan cluster.

## Blockers (the test and the wiring cannot both be right)

B1 T2:28 `NAME_FORMS` finds `word`, `work_word`, `goal_word` or `devops_word`. wiring/MCP-tools.md names the tools `work_comment`, `work_hours`, `work_budget`,
   `work_reassign`, `goal_status`, `goal_concern`, `closure_show`, `goal_close`, `duty_run`. `closure_show` and `duty_run` match none of the four forms, so
   `toolFor(tools, 'closure')` and `toolFor(tools, 'duty')` fail even after the wiring lands (T2:75-79, used at :95, :170, :187). Pin the names from the wiring (a
   `TOOL = { comment: 'work_comment', ... }` table) instead of accepting four conventions: a test that accepts any naming does not test the contract.
B2 T2:107-118 asserts `readOnlyHint === (word === 'status')`, i.e. `closure` must NOT be read-only. The wiring defines `closure_show` read-only (and there is no tool that
   sets the level). Decide with the Orchestrator: if the level can be set only by the person's word (S), then no MCP tool sets it and `closure_show` is read-only; update the
   test. T2:183-195 ("the closure level cannot be set through a seat-bound server") then passes for the wrong reason: it sends `level` to a tool whose schema has no
   `level`; the server does not validate arguments (see B3), so the call would simply SHOW the level and return `isError: false`, and the assertion `set.isError === true` FAILS
   for a different reason. Rewrite it as: the tool list has no tool that writes the level, and `closure_show` ignores a `level` argument.
B3 The server never validates arguments against `inputSchema` (mcp/server.mjs `callTool`:2515-2527 passes `params.arguments` straight to `tool.run`). T2:197-209
   ("an argument outside the schema is refused": extra `role`, `hours: -1`) and the closed-schema checks (T2:91-105) assume validation that does not exist. `hours: -1` is
   refused only by the word's own check (W1 `logAmounts`), the extra `role` field is not refused by anything: `runWord` ignores unknown keys, so the call succeeds and the test is
   red for a design reason. Either add one schema validation step in `callTool` (a shared-file change: Orchestrator; it would also make every other tool stricter, so check
   mcp/server.test.mjs) or drop the test and test the words' own refusals. The schema-literal tests (closed object, no `role|as|personToken|seat`) check text in the tool list,
   not behaviour; keep them but do not claim they prove refusal.
B4 T2:147-161 and :135-145 contradict the wiring on who supplies `caller`. wiring/MCP-tools.md marks `caller` `required` and passes `args` (including a typed `caller`) to
   `runWord`; T2 expects (a) a bound server to accept a call WITHOUT `caller` (T2:152) and (b) an unbound server to refuse a typed `caller`. Neither holds with that wiring:
   `refuseForeignSeat` (server.mjs:154-166) only refuses a caller that differs from `BOUND_SEAT`; an omitted caller is `undefined`, so `input.caller` is undefined and the word sees
   an unbound caller. The wiring must set `caller` from `BOUND_SEAT` (and `'orchestration'` for orchestration-only tools) and ignore `args.caller` on an unbound server; then drop
   `caller` from the schemas. T2's expectations are the right ones (Addendum A); fix the wiring file, not the test.
B5 T2:163-181 uses `DEVOPS_SEAT: 'orchestration'` as the orchestrator's identity. In today's server every orchestration-only tool starts with `if (BOUND_SEAT) throw new Error('only
   Orchestration ...')` (server.mjs:1230, 1449, 1611, 1636, 1670, 1980, 2199, 2237): with `DEVOPS_SEAT=orchestration` those eight tools REFUSE the orchestrator. Addendum A defines
   `orchestration` as a bound value, so either those eight checks must become `BOUND_SEAT && BOUND_SEAT !== 'orchestration'` (or go through P's guard), or the orchestrator runs
   with the variable unset. T2 covers only the new `concern` tool, so the break would go unnoticed; add one assertion per existing orchestration-only tool for a server bound to
   `orchestration` (a loop over the eight names).

## Requested changes

R1 T2:20 and :81-89 hard-code the tool count (96 + 9 = 105). The same count is already asserted in mcp/server.test.mjs line 71; two tests for one fact, and both break on the next tool. Remove the
   count test here and update server.test.mjs once; assert the presence of each named tool instead. If a count test stays, derive it from the wiring list (9 tools, the wiring
   file itself says "nine new tools").
R2 T2:120-133 pins limits too loosely: `comment.text.maxLength <= 10000` passes for the wiring's `MAX_TASK_TEXT` (4000), but the ruling is up to 10000: assert `=== 10000`. Add
   `hours.note.maxLength === 500`, `kind` enum equals the five kinds exactly, `unit` enum exactly `points|hours`, `concern.kind` exactly `found|fixed`, `commit` pattern (full hex).
R3 T2:98 the "no spoofable field" list is `role, as, personToken, seat`; add the fields the reviews found dangerous: `person`, `loopBa`, `mayJudge`, `by`, `agent`, `team` (on tools that
   derive the team from the work) and `token`.
R4 T2:135-145 unbound server: asserts only `isError === true`; any error passes (bad `dest`, bad JSON). Assert the message names the refusal ("unbound" or "needs a bound seat"). Same for
   T2:173 (seat on an orchestration-only tool: assert the "only Orchestration" reason) and T2:156-157 (good, it matches `cannot act as`).
R5 No test that every non-read-only tool is guarded (R1 of review-P): call each of the nine tools as a stranger bound seat and assert a refusal for the role-checked ones, and a status read for
   `status`. T2 covers hours, concern, closure and status; comment, budget, reassign, close and duty are only schema-checked. Add a table-driven call per tool x role denial.
R6 Server-side `status`: T2:211-221 uses a seat that has no role on the goal (`SEAT.outsider`): good (status is open). Add the unknown-goal refusal and a `__proto__` goal.
R7 Robustness of the client helper (T2:30-67): no timeout on `rpc`; if the server dies before `initialize` replies the test hangs until the runner's global timeout. A `JSON.parse` of a
   non-JSON stdout line throws inside the stream handler and kills the runner. Add a per-request timeout (reject after a few seconds) and a try/catch around the parse. `stdio: 'inherit'` for stderr
   prints server noise into the test output; use a pipe and show it only on failure.
R8 T2:44 the child gets only `PATH` plus the test env: good (no leaked `DEVOPS_SEAT` from the runner). Keep it, and add `HOME` if git needs it for the fixture's `git commit` (the fixture runs in
   the parent, so fine).
R9 `listed()` (T2:69-73) opens a server per test and closes it in `finally`, but the `makeProject()` temp dirs are never removed (see review-T N1).

## Nits

N1 T2:7 header "Red until the server lists them." is a status note, stale once the tools land; delete.
N2 T2:84-85 the assertion message names a line in another file ("mcp/server.test.mjs line 71 ... must become 105"): a pointer that rots; move it to the report.
N3 T2:25 `SHA = 'a'.repeat(40)`; use a constant shared with the fixture tests.

## Mutation notes
- Remove `refuseForeignSeat`'s caller comparison: T2:155-157 fails ("cannot act as"). Good.
- Let an unbound server trust `args.caller`: T2:135-145 fails (isError false). Good.
- Allow a bound seat on `goal_concern`: T2:173 fails. Good.
- Drop `additionalProperties:false` from a schema literal: T2:97 fails; but the server would accept extra args anyway (B3), so the literal test guards documentation, not behaviour.
- Make `goal_status` write (readOnlyHint false): T2:113 fails only for `status`; other tools are not checked for being read-only by behaviour.

## Verdict
Request-changes: B1-B5. Tests T2:147-181 are right in intent; the wiring file and the test file must be reconciled (names, `caller`, `closure`, validation) before the Orchestrator pastes either.
