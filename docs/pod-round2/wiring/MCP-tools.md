# MCP tool definitions for the nine work-item words (for the Orchestrator; paste into mcp/server.mjs)

Sources read: mcp/server.mjs (`goal_vision` ~2056, `loop_advance` ~2190, `autopilot_status` ~2046, `thread_open` ~1125,
`refuseForeignSeat` ~155, `dest` const ~205, `MAX_TASK_TEXT` 4000), wiring/P.md, patches/P.patch (`VERBS`, `TOOL_VERB`),
wiring/W1.md, W2.md, D.md. Nothing in the repo was edited. Not run.

## Conventions (rulings applied)
- `dest` is the shared const. The new tools take NO `caller` argument: identity is the server's binding. In each `run`:
  `caller = seatCaller()` where `const seatCaller = () => BOUND_SEAT ?? 'orchestration'` (an unbound server is the
  orchestrator), and the word is called with `{ ...args, caller: seatCaller() }`. Seat tools therefore work only on a server bound to a seat (or as orchestration, where the word's
  own role check refuses a non-seat). Orchestration-only tools (concern, close, duty) throw when `BOUND_SEAT` is set and is
  not `'orchestration'`.
- One-line call: `orch.runWord(projectDir(args), 'WORD', { ...args, caller: seatCaller() }, allowedRoots())`.
- Closed schemas (`additionalProperties: false`) are enforced by the ajv validation the server will add. No tool has a `role`,
  `by`, `agent`, `caller` or `person` property. No tool sets the closure level: `closure_show` is read-only.
- P's guard test requires every tool without `readOnlyHint` to resolve to a `VERBS` row via `TOOL_VERB[name] ?? name`. Add to
  `TOOL_VERB` in scripts/devops-permissions.mjs (P's file; Orchestrator): `work_comment: 'comment', work_hours: 'hours',
  work_budget: 'budget', work_reassign: 'reassign', goal_concern: 'concern', goal_close: 'close', duty_run: 'duty'`.
  `goal_status` and `closure_show` are read-only and exempt.
- Annotations: `{ readOnlyHint: false, destructiveHint: false }` for writes, `{ readOnlyHint: true, destructiveHint: false }` for reads.
- Define once near the top, next to `dest`: `const COMMENT_KINDS = ['discussion', 'checkin', 'bug', 'repro', 'review']`.
- Define `seatCaller` once next to `COMMENT_KINDS`.

## 1. work_comment  (word `comment`)
Who may run: assignees of the goal, its team lead, the BA, QA; reviewer and security comment only; orchestration and the person
(P: `row('goal', ...COMMENTERS)`). Enforced by `commentOn` (W1) and P's guard.
```js
{
  name: 'work_comment',
  description: 'Comment on a goal, or reply on its thread: a check-in, question or note from an assignee, the lead, the BA or QA; the server stamps your role.',
  inputSchema: {
    type: 'object',
    properties: {
      dest, goal: { type: 'string' }, thread: { type: 'string' },
      text: { type: 'string', minLength: 1, maxLength: 10000 },
      kind: { enum: COMMENT_KINDS },
      checkin: {
        type: 'object',
        properties: {
          status: { enum: ['ok', 'blocked', 'failed', 'done'] },
          needs: { enum: ['none', 'seat', 'manager', 'orchestrator', 'human'] },
          summary: { type: 'string', minLength: 1, maxLength: 10000 },
        },
        required: ['status', 'needs', 'summary'],
        additionalProperties: false,
      },
    },
    required: ['text'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
  run: args => orch.runWord(projectDir(args), 'comment', { ...args, caller: seatCaller() }, allowedRoots()),
},
```
Notes: Addendum B's input is `{ goal, text, kind? }`. W1's word also reads `thread` (reply) and `checkin` (required when `kind` is `checkin`, with the three fields); both are kept because W1's `commentOn` takes them. The per-role kind limits are enforced by the word, not the schema (the role is not an input). `goal` or `thread` must be present: the word refuses neither (a word-level check, not a schema one).
Result `{ thread, message }`.

## 2. work_hours  (word `hours`)
Who: the assignee of that work only (`row('work', 'assignee')`).
```js
{
  name: 'work_hours',
  description: 'Log your own time on work assigned to you: hours (up to 24 per entry) or points, with a short note; the total and the over-budget verdict come back.',
  inputSchema: {
    type: 'object',
    properties: {
      dest, work: { type: 'string' },
      hours: { type: 'number', exclusiveMinimum: 0, maximum: 24 },
      points: { type: 'number', exclusiveMinimum: 0, maximum: 1000 },
      note: { type: 'string', maxLength: 500 },
    },
    required: ['work'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
  run: args => orch.runWord(projectDir(args), 'hours', { ...args, caller: seatCaller() }, allowedRoots()),
},
```
Result `{ work, logged, budget, over }`. At least one of `hours`, `points` is checked by the word (D1: hours 0 < h <= 24).
The note limit (500), hours (24) and points (1000) match W1's `MAX_NOTE`, `MAX_LOG_HOURS`, `MAX_LOG_POINTS`; amounts have at most two decimals (checked by the word).

## 3. work_budget  (word `budget`)
Who: the lead of the work's team, or orchestration (`row('work', 'lead', 'orch')`).
```js
{
  name: 'work_budget',
  description: 'Set the budget of one assignment row in points (default) or hours; the lead of its team or Orchestration only.',
  inputSchema: {
    type: 'object',
    properties: {
      dest, work: { type: 'string' },
      amount: { type: 'number', exclusiveMinimum: 0, maximum: 100000 },
      unit: { enum: ['points', 'hours'] },
    },
    required: ['work', 'amount'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
  run: args => orch.runWord(projectDir(args), 'budget', { ...args, caller: seatCaller() }, allowedRoots()),
},
```
Result `{ work, budget }`.

## 4. work_reassign  (word `reassign`)
Who: the lead of the work's team; refused unless the row is over budget or its goal is stalled (checked by `reassignWork`).
```js
{
  name: 'work_reassign',
  description: 'Give work that is over budget, or whose goal is stalled, to one or several other seats; the lead of its team only.',
  inputSchema: {
    type: 'object',
    properties: {
      dest, work: { type: 'string' },
      agents: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 8, uniqueItems: true },
      reason: { type: 'string', maxLength: MAX_TASK_TEXT },
    },
    required: ['work', 'agents'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
  run: args => orch.runWord(projectDir(args), 'reassign', { ...args, caller: seatCaller() }, allowedRoots()),
},
```
`reason` is optional (W1's current `reassignWork`: without one the recorded reason is `over budget` or `stalled`; this reverses the earlier review ruling, so check). A seat listed twice is refused by the word (`uniqueItems` is also in the schema). `maxItems: 8` is my cap (the
open-work limit is 3 per seat, not per row); drop it if the person wants no cap. Result `{ released, assigned }`: `released` is an array of work ids (empty when the seat keeps the row), `assigned` the new work ids.

## 5. goal_status  (word `status`, extended: goal optional)
Who: anyone (read-only). Name clash (P.md): the word `status` is also the autopilot draft view behind `autopilot_status`.
One word serves both: with `goal` it returns `{ goal, status }`, without it the draft view. Two options, pick one:
(a) keep `autopilot_status` as is and add `goal_status` below, both calling `'status'` (two tools, one word, one function);
(b) add the optional `goal` property to `autopilot_status` only. I recommend (a): the names say what each returns.
```js
{
  name: 'goal_status',
  description: 'The status of a goal in the client\'s words: triaged, open, in-development, testing, qa, ba-review, human-signoff or closed.',
  inputSchema: {
    type: 'object',
    properties: { dest, goal: { type: 'string' } },
    required: ['goal'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, destructiveHint: false },
  run: args => orch.runWord(projectDir(args), 'status', args, allowedRoots()),
},
```

## 6. goal_concern  (word `concern`)
Who: orchestration only (`row('none', 'orch')`). No `caller` property; the run refuses a bound seat other than `'orchestration'`.
```js
{
  name: 'goal_concern',
  description: 'Orchestration only: record where a goal\'s bug was found or fixed (branch, commit, tree); each kind is overwritten and the old value is kept in the log.',
  inputSchema: {
    type: 'object',
    properties: {
      dest, goal: { type: 'string' }, kind: { enum: ['found', 'fixed'] },
      branch: { type: 'string', minLength: 1, maxLength: 200 },
      commit: { type: 'string', pattern: '^[0-9a-f]{7,64}$' },
      tree: { type: 'string', pattern: '^[0-9a-f]{7,64}$' },
    },
    required: ['goal', 'kind', 'branch', 'commit'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
  run: args => {
    if (BOUND_SEAT && BOUND_SEAT !== 'orchestration') throw new Error('only Orchestration records where a goal was found or fixed')
    return orch.runWord(projectDir(args), 'concern', { ...args, caller: seatCaller() }, allowedRoots())
  },
},
```
W2.md calls this tool `concern_set`; I use `goal_concern`. Either is fine, but `TOOL_VERB` must use the chosen name. The
branch and commit patterns must match what `setConcern` accepts: check them against scripts/devops-concerns.mjs before pasting.
Result `{ goal, concerns }`.

## 7. closure_show  (word `closure`, show form only)
Who: showing is open to anyone; SETTING IS NOT AVAILABLE THROUGH MCP. Addendum B says the person only sets it, and W2/researcher B
recommend no tool sets the level. So the schema has no `level`. The person sets it with `/devops closure LEVEL` plus the token.
```js
{
  name: 'closure_show',
  description: 'The closure level now in force and the ladder of levels (all, bugs-evidenced, basic-evidenced, all-but-risky); only the person sets it, by typing /devops closure.',
  inputSchema: { type: 'object', properties: { dest }, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false },
  run: args => orch.runWord(projectDir(args), 'closure', args, allowedRoots()),
},
```
Result `{ level, levels }`. Since the schema is closed with no `level`, an agent passing one is refused by the dispatcher.

## 8. goal_close  (word `close`)
Who: orchestration only; closes only if the level allows it or the person has signed.
```js
{
  name: 'goal_close',
  description: 'Orchestration only: propose closing a goal; it closes only when the closure level allows it with evidence, or the client has signed.',
  inputSchema: {
    type: 'object',
    properties: {
      dest, goal: { type: 'string' },
      evidence: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 500 } },
      paths: { type: 'array', maxItems: 500, items: { type: 'string', maxLength: 500 } },
    },
    required: ['goal'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
  run: args => {
    if (BOUND_SEAT && BOUND_SEAT !== 'orchestration') throw new Error('only Orchestration proposes a close')
    return orch.runWord(projectDir(args), 'close', { ...args, caller: seatCaller() }, allowedRoots())
  },
},
```
Notes: Addendum B's input is `{ goal }` only. W2.md's word also reads `evidence` and `paths`; I kept both because W2's `closeGoal`
takes them. DECISION FOR THE PERSON/ORCHESTRATOR: W2 says evidence is checked by orchestration, not supplied; if `evidence` is
supplied by the caller, an orchestration caller could pass invented entries. Safer: drop `evidence` from the schema and let the
word derive it (W2.md line ~38-40 says the fixed-in tree is never supplied). I would drop `evidence` and keep `paths`.
Result `{ goal, closed, by, level, evidence }`.

## 9. duty_run  (word `duty`)
Who: orchestration only.
```js
{
  name: 'duty_run',
  description: 'Orchestration only: list the idle seats, and with assign true give each temporary work in another role.',
  inputSchema: {
    type: 'object',
    properties: { dest, assign: { type: 'boolean' } },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false },
  run: args => {
    if (BOUND_SEAT && BOUND_SEAT !== 'orchestration') throw new Error('only Orchestration may run duty')
    return orch.runWord(projectDir(args), 'duty', { ...args, caller: seatCaller() }, allowedRoots())
  },
},
```
D.md names this tool `duty`; I use `duty_run` so the name is a verb phrase like the others. Without `assign` it only reads, but
the tool is marked non-readOnly because `assign: true` writes. Result `{ idle, assigned }`.

## 10. thread_open and thread_reply (existing tools, schema change)
From reports/BA-compat.md and W1.md section 3. In `thread_open` (~line 1125):
- add `kind: { enum: COMMENT_KINDS }` to `properties`;
- remove `'item'` from `required` (it becomes `['goal', 'topic', 'agent', 'team', 'body']`); keep `item` as an optional property;
- keep `additionalProperties: false`; do NOT add `role` (server-stamped).
In `thread_reply` (~line 1145): add `kind: { enum: COMMENT_KINDS }`; `required` unchanged.
Also `openThread` (scripts/devops-board.mjs:379) must drop its `need(isItemId(item), ...)` for an absent item (W1's patch).
Security point: both tools take `agent` as a claim. W1.md recommends routing them through `commentOn` with
`caller: seatCaller()`, never `args.agent`, otherwise the role gate is skipped on this path. I agree; without it the old open-to-any-seat
behaviour stays reachable through these two tools and defeats the comment role rule.

## 11. Checklist for the Orchestrator
1. Paste the nine entries (plus the `COMMENT_KINDS` const) into the tools array; keep `dest` as the shared const.
2. Add the seven write-tool names to `TOOL_VERB`; update mcp-smoke and any tool-list or tool-count test: nine new tools
   (work_comment, work_hours, work_budget, work_reassign, goal_status, goal_concern, closure_show, goal_close, duty_run).
3. README tool table row (BA2.patch) names the words; add the tool names to it once chosen.
4. Run `node --test mcp/*.test.mjs scripts/devops-permissions.test.mjs` and mcp-smoke. Not run by me.
