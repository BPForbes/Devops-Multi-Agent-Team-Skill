// Acceptance: hours, budget and reassignment, tested through runWord only.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  GOAL, ORCHESTRATION, SEAT, call, makeProject, readBoard, refuses, stall,
} from './devops-acceptance-fixture.mjs'

const LATE = 'late'
const reassignAs = (dest, work, agents) => call(dest, 'reassign', SEAT.lead, {
  work, agents,
})
const NOT_LEAD = ['coder', 'coder2', 'ba', 'qa', 'reviewer', 'security', 'outsider', 'otherLead']
const MAX_NOTE = 500
const BAD_HOURS = [0, -1, -0.5, 24.01, 100000, 1e308, Infinity, NaN, '2', null, [2], {}]

function overBudget(project) {
  const { dest, work } = project
  call(dest, 'budget', SEAT.lead, { work: work.main, amount: 3, unit: 'hours' })
  call(dest, 'hours', SEAT.coder, { work: work.main, hours: 4 })
}

test('the assignee logs hours and sees the total, the budget and the verdict', () => {
  const { dest, work } = makeProject()
  call(dest, 'budget', SEAT.lead, { work: work.main, amount: 3, unit: 'hours' })
  const first = call(dest, 'hours', SEAT.coder, { work: work.main, hours: 2, note: 'parser' })
  assert.equal(first.work, work.main)
  assert.equal(first.logged, 2)
  assert.equal(first.over, false)
  const second = call(dest, 'hours', SEAT.coder, { work: work.main, hours: 0.5 })
  assert.equal(second.logged, 2.5)
  assert.match(JSON.stringify(readBoard(dest).assignments[work.main]), /parser/)
})

test('over budget means strictly more than the budget', () => {
  const { dest, work } = makeProject()
  call(dest, 'budget', SEAT.lead, { work: work.main, amount: 3, unit: 'hours' })
  assert.equal(call(dest, 'hours', SEAT.coder, { work: work.main, hours: 3 }).over, false)
  assert.equal(call(dest, 'hours', SEAT.coder, { work: work.main, hours: 0.25 }).over, true)
})

test('small amounts add without drift', () => {
  const { dest, work } = makeProject()
  call(dest, 'hours', SEAT.coder, { work: work.main, hours: 0.1 })
  const out = call(dest, 'hours', SEAT.coder, { work: work.main, hours: 0.2 })
  assert.ok(Math.abs(out.logged - 0.3) < 1e-9)
})

test('only the assignee of that work logs hours', () => {
  const { dest, work } = makeProject()
  const input = { work: work.main, hours: 1 }
  for (const who of ['lead', 'coder2', 'ba', 'qa', 'reviewer', 'outsider']) {
    refuses(() => call(dest, 'hours', SEAT[who], input), undefined)
  }
  refuses(() => call(dest, 'hours', ORCHESTRATION, input))
  refuses(() => call(dest, 'hours', undefined, input))
})

test('bad hours are refused and change nothing', () => {
  const { dest, work } = makeProject()
  const before = JSON.stringify(readBoard(dest).assignments)
  for (const hours of BAD_HOURS) {
    refuses(() => call(dest, 'hours', SEAT.coder, { work: work.main, hours }))
  }
  assert.equal(JSON.stringify(readBoard(dest).assignments), before)
})

test('the largest entry is 24 hours and the total only grows', () => {
  const { dest, work } = makeProject()
  assert.equal(call(dest, 'hours', SEAT.coder, { work: work.main, hours: 24 }).logged, 24)
  refuses(() => call(dest, 'hours', SEAT.coder, { work: work.main, hours: -24 }))
  assert.equal(call(dest, 'hours', SEAT.coder, { work: work.main, hours: 1 }).logged, 25)
})

test('hours on unknown work or another seat work are refused', () => {
  const { dest, work } = makeProject()
  refuses(() => call(dest, 'hours', SEAT.coder, { work: 'work-ffffff', hours: 1 }))
  refuses(() => call(dest, 'hours', SEAT.coder, { work: work.second, hours: 1 }))
})

test('the lead or orchestration sets a budget; nobody else does', () => {
  const { dest, work } = makeProject()
  const input = { work: work.main, amount: 8 }
  assert.deepEqual(call(dest, 'budget', SEAT.lead, input).work, work.main)
  assert.ok(call(dest, 'budget', ORCHESTRATION, { ...input, unit: 'hours' }).budget)
  for (const who of NOT_LEAD) refuses(() => call(dest, 'budget', SEAT[who], input))
  refuses(() => call(dest, 'budget', undefined, input))
})

test('the default budget unit is points; bad units and amounts are refused', () => {
  const { dest, work } = makeProject()
  const out = call(dest, 'budget', SEAT.lead, { work: work.main, amount: 5 })
  assert.match(JSON.stringify(out.budget), /points/)
  refuses(() => call(dest, 'budget', SEAT.lead, { work: work.main, amount: 5, unit: 'days' }))
  for (const amount of [0, -3, NaN, Infinity, '5']) {
    refuses(() => call(dest, 'budget', SEAT.lead, { work: work.main, amount }))
  }
})

test('points are logged and judged against a points budget', () => {
  const { dest, work } = makeProject()
  call(dest, 'budget', SEAT.lead, { work: work.main, amount: 2 })
  assert.equal(call(dest, 'hours', SEAT.coder, { work: work.main, points: 2 }).over, false)
  assert.equal(call(dest, 'hours', SEAT.coder, { work: work.main, points: 1 }).over, true)
})

test('the lead reassigns over-budget work to several seats, and the old seat is out', () => {
  const project = makeProject()
  overBudget(project)
  const { dest, work } = project
  const out = call(dest, 'reassign', SEAT.lead, {
    work: work.main, agents: [SEAT.coder2, SEAT.coder3],
  })
  assert.deepEqual(out.released, [work.main])
  assert.equal(out.assigned.length, 2)
  const board = readBoard(dest)
  assert.equal(board.assignments[work.main].state, 'released')
  const fresh = Object.values(board.assignments)
    .filter(row => row.state !== 'released' && [SEAT.coder2, SEAT.coder3].includes(row.agent)
      && row.goal === GOAL && row.job === 'coder' && row.team === 'team-000001')
  assert.equal(fresh.length >= 2, true)
  refuses(() => call(dest, 'hours', SEAT.coder, { work: work.main, hours: 1 }))
})

test('a given reassign reason is kept on the released row', () => {
  const project = makeProject()
  overBudget(project)
  const { dest, work } = project
  call(dest, 'reassign', SEAT.lead, { work: work.main, agents: [SEAT.coder2], reason: LATE })
  assert.match(JSON.stringify(readBoard(dest).assignments[work.main]), /late/)
})

test('the reassign reason is optional', () => {
  const project = makeProject()
  overBudget(project)
  const { dest, work } = project
  const out = call(dest, 'reassign', SEAT.lead, { work: work.main, agents: [SEAT.coder2] })
  assert.deepEqual(out.released, [work.main])
})

test('reassigning work that is on budget and not stalled is refused', () => {
  const { dest, work } = makeProject()
  call(dest, 'budget', SEAT.lead, { work: work.main, amount: 10, unit: 'hours' })
  refuses(() => reassignAs(dest, work.main, [SEAT.coder2]),
    /budget|stalled/)
})

test('work with no budget set is never over budget, so it is not reassigned', () => {
  const { dest, work } = makeProject()
  refuses(() => reassignAs(dest, work.main, [SEAT.coder2]),
    /budget|stalled/)
})

test('a stalled goal may be reassigned even when its work is on budget', () => {
  const { dest, work } = makeProject()
  stall(dest, GOAL)
  const out = reassignAs(dest, work.main, [SEAT.coder3])
  assert.equal(out.assigned.length, 1)
})

test('only the lead of the work team reassigns', () => {
  const project = makeProject()
  overBudget(project)
  const { dest, work } = project
  const input = { work: work.main, agents: [SEAT.coder2] }
  for (const who of NOT_LEAD) refuses(() => call(dest, 'reassign', SEAT[who], input))
  refuses(() => call(dest, 'reassign', undefined, input))
})

test('a reassign needs real seats and refuses a duplicate agent', () => {
  const project = makeProject()
  overBudget(project)
  const { dest, work } = project
  refuses(() => reassignAs(dest, work.main, []))
  refuses(() => reassignAs(dest, work.main, ['nobody']))
  refuses(() => call(dest, 'reassign', SEAT.lead, {
    work: work.main, agents: [SEAT.coder2, SEAT.coder2],
  }), /listed twice/)
  assert.equal(readBoard(dest).assignments[work.main].state, 'accepted', 'nothing was released')
})

test('a note is text of at most 500 characters; neither hours nor points is refused', () => {
  const { dest, work } = makeProject()
  const note = 'n'.repeat(MAX_NOTE)
  assert.equal(call(dest, 'hours', SEAT.coder, { work: work.main, hours: 1, note }).logged, 1)
  refuses(() => call(dest, 'hours', SEAT.coder, {
    work: work.main, hours: 1, note: 'n'.repeat(MAX_NOTE + 1),
  }))
  for (const note of [5, ['a'], { a: 1 }]) {
    refuses(() => call(dest, 'hours', SEAT.coder, { work: work.main, hours: 1, note }))
  }
  refuses(() => call(dest, 'hours', SEAT.coder, { work: work.main, note: 'none' }))
})
