import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_SPRINT_LIMIT, STALL_SPRINTS, addReport, clientDecision, limitsOf, nextStep, nextTasks,
  pauseLoop, publicationReady, recordAllocation, redChecks, setLimits, signReport, sprintReport,
  startLoop,
} from './devops-loop.mjs'

const BA = 'agent-0b0b0b'
const AT = '2026-11-27T00:00:00Z'
const DONE = 'goal-0000a1'
const LEFT = 'goal-0000a2'
const NEW = 'goal-0000a3'

const SPRINT = 'sprint-000001'
const goal = extra => ({ title: 'g', history: [], ...extra })
const meeting = (kind, record) => ({ sprint: SPRINT, kind, state: 'held', record })
const returned = [{ event: 'returned', from: SPRINT }]
const half = {
  title: 'Half done', state: 'backlog', sprint: '', objective: 'Safe slugs', priority: 2,
}

/** A board whose sprint closed with one goal done and approved, one returned, one new from review. */
function closedBoard() {
  const signoffs = [{ step: 'client' }]
  return {
    sprints: { [SPRINT]: { name: 'Sprint 1', status: 'closed', closed: AT, goals: [DONE] } },
    goals: {
      [DONE]: goal({ state: 'done', sprint: SPRINT, signoffs }),
      [LEFT]: goal({ ...half, history: returned }),
      [NEW]: goal({ title: 'From feedback', state: 'backlog', sprint: '' }),
    },
    meetings: {
      'meeting-000001': meeting('review', { feedback: ['faster please'], newGoals: [NEW] }),
      'meeting-000002': meeting('retro', { actions: ['pair more'] }),
    },
  }
}

const running = (limit) => recordAllocation(startLoop({ ba: BA, limit, at: AT }), {
  sprint: 'sprint-000001', carry: {}, scopes: { [LEFT]: { modules: ['core'] } }, deferred: [],
})

test('the Orchestrator\'s report on a closed sprint lists what happened and what is next', () => {
  const report = sprintReport(closedBoard(), { sprint: 'sprint-000001', at: AT })
  assert.deepEqual(report.done, [DONE])
  assert.deepEqual(report.approved, [DONE])
  assert.deepEqual(report.unfinished, [LEFT])
  assert.deepEqual(report.feedback, ['faster please'])
  assert.deepEqual(report.newGoals, [NEW])
  assert.deepEqual(report.actions, ['pair more'])
  assert.equal(report.backlog, 2)
})

test('the loop waits for the BA\'s signature, then drafts the next sprint from the backlog', () => {
  const board = closedBoard()
  let loop = running()
  assert.equal(nextStep(loop, board).reason, 'sprint-running')
  loop = addReport(loop, sprintReport(board, { sprint: 'sprint-000001', at: AT }))
  assert.equal(nextStep(loop, board).reason, 'ba-signature')
  assert.throws(() => signReport(loop, { sprint: 'sprint-000001', by: 'agent-0c0c0c', at: AT }),
    /only the Business Analyst/)
  loop = signReport(loop, { sprint: 'sprint-000001', by: BA, notes: 'on track', at: AT })
  const step = nextStep(loop, board)
  assert.equal(step.action, 'draft')
  assert.equal(step.title, 'Sprint 2')
  const half = step.tasks.find(task => task.goal === LEFT)
  assert.deepEqual(half.scope, { modules: ['core'] }, 'a goal keeps the scope it had')
  assert.equal(half.objective, 'Safe slugs')
  assert.ok(step.tasks.some(task => task.goal === NEW))
})

test('a missing tool stops the loop with tools-missing, the tool and its install line', () => {
  const board = closedBoard()
  let loop = addReport(running(), sprintReport(board, { sprint: 'sprint-000001', at: AT }))
  loop = signReport(loop, { sprint: 'sprint-000001', by: BA, notes: 'on track', at: AT })
  const tools = [{ id: 'rust', reason: 'cargo not found on PATH', install: ['rustup-init'] }]
  const step = nextStep(loop, board, { tools })
  assert.deepEqual([step.action, step.reason], ['wait', 'tools-missing'])
  assert.deepEqual(step.tools, tools)
  assert.equal(nextStep(loop, board, { tools: [] }).action, 'draft')
  const done = clientDecision(loop, { decision: 'satisfied', at: AT })
  assert.equal(nextStep(done, board, { tools }).action, 'none')
})

const LEDGER = [
  'time (UTC) | check | where | exit/conclusion | attempt | class | first failing line | status',
  '2026-12-15T10:00:00Z | npm test | local | non-zero | 1 | unclassified | see output | open',
  '2026-12-15T10:01:00Z | npm run lint | local | non-zero | 1 | unclassified | see output | open',
  '2026-12-15T10:05:00Z | npm run lint | local | 0 | 1 | - | - | verified',
].join('\n')

test('a check is red while its latest ledger row is a failure; no row is not red', () => {
  assert.deepEqual(redChecks(LEDGER), [{ check: 'npm test', attempt: 1, status: 'open' }])
  const fixed = `${LEDGER}\n2026-12-15T10:09:00Z | npm test | local | 0 | 1 | - | - | verified`
  assert.deepEqual(redChecks(fixed), [])
  assert.deepEqual(redChecks(''), [])
  assert.deepEqual(redChecks(), [])
})

test('a red check holds the reported sprint, shows on the report and blocks publication', () => {
  const board = closedBoard()
  const checks = redChecks(LEDGER)
  const report = sprintReport(board, { sprint: 'sprint-000001', at: AT, checks })
  assert.deepEqual(report.checks, checks)
  let loop = addReport(running(), report)
  loop = signReport(loop, { sprint: 'sprint-000001', by: BA, notes: 'on track', at: AT })
  const step = nextStep(loop, board, { checks })
  assert.deepEqual([step.action, step.reason], ['wait', 'checks-red'])
  assert.deepEqual(step.checks, checks)
  assert.equal(nextStep(loop, board, { checks: [] }).action, 'draft')
  const satisfied = { ...loop, state: 'satisfied' }
  const cleared = { goals: {}, assignments: {} }
  assert.deepEqual(publicationReady(satisfied, cleared, { checks }),
    { ready: false, blockers: ['the check "npm test" is failing (open)'] })
  assert.equal(publicationReady(satisfied, cleared).ready, true)
})

test('a question for the client pauses the loop until the client continues', () => {
  const board = closedBoard()
  let loop = addReport(running(), sprintReport(board, { sprint: 'sprint-000001', at: AT }))
  loop = signReport(loop, {
    sprint: 'sprint-000001', by: BA, askClient: 'Keep the old API?', at: AT,
  })
  assert.equal(nextStep(loop, board).reason, 'ask-client')
  loop = clientDecision(loop, { decision: 'continue', note: 'yes, keep it', at: AT })
  assert.equal(loop.reports['sprint-000001'].client.note, 'yes, keep it')
  assert.equal(nextStep(loop, board).action, 'draft')
})

test('the client being satisfied ends the loop', () => {
  const board = closedBoard()
  let loop = addReport(running(), sprintReport(board, { sprint: 'sprint-000001', at: AT }))
  loop = clientDecision(loop, { decision: 'satisfied', at: AT })
  assert.equal(loop.state, 'satisfied')
  assert.equal(nextStep(loop, board).action, 'none')
  assert.throws(() => clientDecision(loop, { decision: 'continue', at: AT }), /already satisfied/)
  const more = () => recordAllocation(loop, { sprint: 'sprint-000002', carry: {}, deferred: [] })
  assert.throws(more, /no new sprint is allocated/)
})

test('the loop pauses at the sprint limit, and continue allows more sprints', () => {
  const board = closedBoard()
  let loop = addReport(running(1), sprintReport(board, { sprint: 'sprint-000001', at: AT }))
  loop = signReport(loop, { sprint: 'sprint-000001', by: BA, at: AT })
  assert.deepEqual(nextStep(loop, board), { action: 'pause', reason: 'limit' })
  loop = clientDecision(pauseLoop(loop, 'limit'), { decision: 'continue', at: AT })
  assert.equal(loop.limit, 1 + DEFAULT_SPRINT_LIMIT)
  assert.equal(nextStep(loop, board).action, 'draft')
})

test('with nothing left to do, the loop pauses for the client', () => {
  const board = closedBoard()
  for (const id of [LEFT, NEW]) board.goals[id].state = 'done'
  let loop = addReport(running(), sprintReport(board, { sprint: 'sprint-000001', at: AT }))
  loop = signReport(loop, { sprint: 'sprint-000001', by: BA, at: AT })
  assert.deepEqual(nextStep(loop, board), { action: 'pause', reason: 'nothing-left' })
  assert.deepEqual(nextTasks(board, loop), [])
})

test('publication waits for the board to clear and the client to sign off', () => {
  const satisfied = { ...startLoop({ ba: BA, at: AT }), state: 'satisfied' }
  const cleared = { goals: {}, assignments: {} }
  assert.deepEqual(publicationReady(satisfied, cleared), { ready: true, blockers: [] })
  const unsigned = publicationReady(startLoop({ ba: BA, at: AT }), cleared)
  assert.match(unsigned.blockers[0], /not signed off/)
  const open = {
    goals: {},
    assignments: { 'work-1': { state: 'accepted' }, 'work-2': { state: 'done' } },
  }
  assert.deepEqual(publicationReady(satisfied, open).blockers, ['1 work item(s) still open'])
  const backlog = { goals: { [LEFT]: { state: 'backlog' } }, assignments: {} }
  assert.deepEqual(publicationReady(satisfied, backlog).blockers, ['1 backlog goal(s) left'])
})

test('a waiting loop carries the idle seats it was given', () => {
  const loop = running()
  assert.deepEqual(nextStep(loop, closedBoard(), { idle: ['agent-00000a'] }).idle, ['agent-00000a'])
  assert.deepEqual(nextStep(loop, closedBoard()).idle, [])
})

test('a loop carries its rework limit: 3 by default, its own from 1 to 10', () => {
  assert.equal(startLoop({ ba: BA, at: AT }).reworkLimit, 3)
  assert.equal(startLoop({ ba: BA, reworkLimit: 5, at: AT }).reworkLimit, 5)
  assert.throws(() => startLoop({ ba: BA, reworkLimit: 0, at: AT }), /rework limit/)
  assert.throws(() => startLoop({ ba: BA, reworkLimit: 11, at: AT }), /rework limit/)
})

test('the client sets the sprint and rework limits; bad values are refused', () => {
  const loop = startLoop({ ba: BA, at: AT })
  assert.deepEqual(limitsOf(loop), { sprints: 'none', rework: 3, sprintsRun: 0 })
  const next = setLimits(loop, { sprints: 25, rework: 5 })
  assert.deepEqual(limitsOf(next), { sprints: 25, rework: 5, sprintsRun: 0 })
  assert.equal(setLimits(next, { rework: 2 }).limit, 25, 'a limit not named is kept')
  assert.equal(setLimits(next, { sprints: null }).limit, null, 'none removes the cap')
  assert.throws(() => setLimits(loop, {}), /name a limit/)
  assert.throws(() => setLimits(loop, { sprints: 0 }), /sprint limit is 1 to 100/)
  assert.throws(() => setLimits(loop, { rework: 11 }), /rework limit/)
})

test('raising the sprint limit lifts a limit pause; other pauses stay', () => {
  const ran = { ...startLoop({ ba: BA, limit: 1, at: AT }), sprints: [SPRINT] }
  const paused = pauseLoop(ran, 'limit')
  assert.equal(setLimits(paused, { sprints: 1 }).pause.reason, 'limit')
  assert.equal(setLimits(paused, { sprints: 2 }).pause, null)
  assert.equal(setLimits(paused, { sprints: null }).pause, null)
  assert.equal(setLimits(pauseLoop(ran, 'ask-client'), { sprints: 2 }).pause.reason, 'ask-client')
})

test('a loop with no sprint recorded yet waits instead of failing', () => {
  const fresh = startLoop({ ba: BA, at: AT })
  assert.deepEqual(nextStep(fresh, { goals: {}, sprints: {}, allocations: {} }),
    { action: 'wait', reason: 'no-sprint', idle: [] })
})

/** A loop whose `count` sprints all closed and were signed, each finishing the goals in `done`. */
function signedSprints(count, done, limit) {
  let loop = startLoop({ ba: BA, limit, at: AT })
  for (let n = 1; n <= count; n += 1) {
    const sprint = `sprint-00000${n}`
    loop = recordAllocation(loop, { sprint, carry: {}, scopes: {}, deferred: [] })
    loop = addReport(loop, { sprint, done, ba: null, client: null })
    loop = signReport(loop, { sprint, by: BA, at: AT })
  }
  return loop
}

test('with no limit set, the loop runs on until the requested work is done', () => {
  const board = closedBoard()
  const loop = signedSprints(30, [DONE])
  assert.equal(loop.limit, null)
  assert.equal(nextStep(loop, board).action, 'draft')
  assert.throws(() => startLoop({ ba: BA, limit: 0, at: AT }), /1 to 100, or none/)
})

test('sprints that finish nothing in a row pause the loop until the client continues', () => {
  const board = closedBoard()
  let loop = signedSprints(STALL_SPRINTS, [])
  assert.deepEqual(nextStep(loop, board), { action: 'pause', reason: 'no-progress' })
  assert.equal(nextStep(signedSprints(STALL_SPRINTS - 1, []), board).action, 'draft')
  loop = clientDecision(pauseLoop(loop, 'no-progress'), { decision: 'continue', at: AT })
  assert.equal(nextStep(loop, board).action, 'draft')
  assert.equal(loop.limit, null, 'continuing a stall sets no limit')
})

test('at high sprints strictness the loop pauses after every sprint for the person', () => {
  const board = closedBoard()
  let loop = signedSprints(1, [DONE])
  const strict = { continueEachSprint: true }
  assert.deepEqual(nextStep(loop, board, strict), { action: 'pause', reason: 'sprint-end' })
  loop = clientDecision(pauseLoop(loop, 'sprint-end'), { decision: 'continue', at: AT })
  assert.equal(nextStep(loop, board, strict).action, 'draft')
})

test('more sprints named on a continue cap a loop that had no limit', () => {
  const loop = clientDecision(signedSprints(2, [DONE]), { decision: 'continue', more: 3, at: AT })
  assert.equal(loop.limit, 5)
})

test('a sprint past its shared budget pauses with the figures; continue accepts it once', () => {
  const board = closedBoard()
  board.meetings['meeting-000003'] = meeting('planning',
    { commit: { budgets: [{ goal: DONE, ticks: 40 }] } })
  board.assignments = { 'work-000001': { goal: DONE, actual: { ticks: 55 } } }
  let loop = addReport(running(), sprintReport(board, { sprint: SPRINT, at: AT }))
  loop = signReport(loop, { sprint: SPRINT, by: BA, at: AT })
  const step = nextStep(loop, board)
  assert.deepEqual([step.action, step.reason], ['pause', 'budget'])
  assert.deepEqual(step.detail, { sprint: SPRINT, budget: 40, spent: 55, over: true })
  loop = pauseLoop(loop, step.reason, step.detail)
  assert.equal(loop.pause.detail.spent, 55)
  loop = clientDecision(loop, { decision: 'continue', at: AT })
  assert.equal(nextStep(loop, board).action, 'draft')
})

test('S-44: a red check refuses both sign-offs and is not reported as done', () => {
  const board = closedBoard()
  const checks = redChecks(LEDGER)
  const report = sprintReport(board, { sprint: SPRINT, at: AT, checks })
  const loop = addReport(running(), report)
  const signature = { sprint: SPRINT, by: BA, at: AT }
  assert.throws(() => signReport(loop, { ...signature, checks }), /check is failing: "npm test"/)
  const signed = signReport(loop, { ...signature, checks: [] })
  const sign = extra => clientDecision(signed, { decision: 'satisfied', at: AT, ...extra })
  assert.throws(() => sign({ checks }), /does not end while a check is failing/)
  assert.equal(clientDecision(signed, { decision: 'continue', checks, at: AT }).state, 'running')
  const done = sign({})
  const step = nextStep(done, board, { checks })
  assert.deepEqual([step.action, step.reason, step.checks], ['wait', 'checks-red', checks])
  assert.equal(nextStep(done, board).action, 'none')
})
