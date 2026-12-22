import assert from 'node:assert/strict'
import test from 'node:test'

import { plannedTicks, runBudget, spentTicks } from './devops-run-budget.mjs'

const SPRINT = 'sprint-000001'
const planning = (...rows) => ({ id: 'meeting-000001', kind: 'planning', sprint: SPRINT,
  team: 'team-1a2b3c', state: 'held', record: { commit: { budgets: rows } } })
const boardOf = (assignments, meetings) => ({ goals: {}, assignments,
  meetings: Object.fromEntries(meetings.map(m => [m.id, m])) })

test('the budget is the sum of the stored goal budgets, once per goal', () => {
  const rows = [{ goal: 'goal-a', ticks: 40 }, { goal: 'goal-b', ticks: 24 }]
  const board = boardOf({}, [planning(...rows)])
  assert.deepEqual(plannedTicks(board, SPRINT), { goals: ['goal-a', 'goal-b'], ticks: 64 })
})

test('spent ticks add the closed work of every seat on those goals only', () => {
  const rows = {
    'work-000001': { goal: 'goal-a', actual: { ticks: 30 } },
    'work-000002': { goal: 'goal-a', actual: { ticks: 20 } },
    'work-000003': { goal: 'goal-x', actual: { ticks: 99 } },
    'work-000004': { goal: 'goal-a' },
  }
  assert.equal(spentTicks({ assignments: rows }, ['goal-a']), 50)
})

test('the sprint is over budget only past the stored budget; none stored means never over', () => {
  const meetings = [planning({ goal: 'goal-a', ticks: 40 })]
  const within = boardOf({ 'work-000001': { goal: 'goal-a', actual: { ticks: 40 } } }, meetings)
  assert.deepEqual(runBudget(within, SPRINT),
    { sprint: SPRINT, budget: 40, spent: 40, over: false })
  const past = boardOf({ 'work-000001': { goal: 'goal-a', actual: { ticks: 41 } } }, meetings)
  assert.equal(runBudget(past, SPRINT).over, true)
  assert.deepEqual(runBudget(boardOf({}, []), SPRINT),
    { sprint: SPRINT, budget: null, spent: 0, over: false })
})
