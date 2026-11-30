# Wiring for stream D (devops-duty.mjs)

## scripts/devops-orchestrate.mjs

Import (beside the other imports):

    import { applyDuty, dutyPlan, dutyView, idleSeats } from './devops-duty.mjs'

WORDS entry (the word `duty`; the who-may-run table (stream P) refuses any caller but orchestration, so there is no inline check; `assign: true` applies
the plan; `now` is the same clock helper the other entries use):

    duty({ dest, input }) {
      if (input.assign !== true) {
        const board = readBoard(dest)
        return { plan: dutyPlan(board), assigned: [], ...dutyView(board) }
      }
      return boardChange(dest, board => {
        const { board: next, assigned } = applyDuty(board, dutyPlan(board), { at: now() })
        return { board: next, idle: idleSeats(board), assigned }
      })
    },

Result shape matches Addendum B: `{ idle: [seat..], assigned: [{seat, work, temporary: true}] }`
(dry run returns `idle`, `plan`, `assigned: []` and the dashboard `line`; an assign run also returns `skipped`).

Dashboard: the line is `dutyView(board).line` ("duty: N idle, M on temporary work").

## mcp/server.mjs (tool, same pattern as `work_assign`; BOUND_SEAT refuses a seat)

    {
      name: 'duty',
      description: 'Orchestration only: list idle seats; assign:true gives each temporary work.',
      inputSchema: { type: 'object', properties: { dest, assign: { type: 'boolean' } },
        additionalProperties: false },
      annotations: { readOnlyHint: false, destructiveHint: false },
      run: args => {
        if (BOUND_SEAT) throw new Error('only Orchestration may run duty')
        return runWord(args, 'duty', { caller: 'orchestration', assign: args.assign })
      },
    },

(use whatever runWord helper the other word-backed tools use.)

## package.json `files` (after "scripts/devops-ring.mjs"):

    "scripts/devops-duty.mjs",

## hooks (stream S): add `duty` to the orchestration-only / person-or-orchestration word set; no seat may
run it. `finishTemporary` / `releaseTemporary` / `temporaryWork` are library calls the orchestrator and the
release / complete paths use; no extra word.

## Integration: where `mayJudge(board, agent, goal)` (devops-duty.mjs) is called

1. Stream P `authorize` (devops-permissions.mjs): for the judging roles reviewer, qa, security, deny when
   `mayJudge(board, caller, goal)` is false.
2. The orchestrator's assign path, before `assignWork` (the `work_assign` tool in mcp/server.mjs and any word that
   assigns): for job reviewer/qa/security, `need(mayJudge(board, args.agent, args.goal), ...)`.
3. `temporaryWork` already calls it for judging loans.

`finishTemporary` returns the board with the seat back in `from` (ruling: no auto-promotion on a stint).

## Dashboard (D2)
No wiring: devops-dashboard.mjs imports devops-duty.mjs; devops-duty.mjs is already in the package.json `files` entry above.

## Tests covering them

scripts/devops-duty.test.mjs (15 tests: the ten "must never happen" cases, plan, apply, view). Add an
acceptance test for the word through runWord at integration.

## After review (P's review of D)
- `mayJudge` counts every work row of the seat on the goal in any state (assigned, accepted, held, done, released,
  carried) and every handoff naming it author or judge (kinds as in board.mjs). A seat that finished `reviewer` on G
  is refused `qa` on G. The two jobs lists: `JUDGES` takes `JUDGING_JOBS` from devops-board.mjs when the Orchestrator
  exports it (read through a namespace import, so it works before the export), else `LOCAL_JUDGING_JOBS`; a test
  keeps them equal. Once exported, delete `LOCAL_JUDGING_JOBS` and the fallback.
- `assignWork` (board.mjs) still checks only the team: the assign path (work_assign / word) and P's authorize MUST
  call `mayJudge` for reviewer, qa, security. Handles are not on the board, so independence is by hash and teams only.
- A loan is refused when the seat has no role record (nothing to return to).
