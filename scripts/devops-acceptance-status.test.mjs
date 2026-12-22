// Acceptance: the derived goal status for every goal state.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  GOAL, GOAL_C, ORCHESTRATION, PERSON, SEAT, call, clientSigns, closableGoal, makeProject,
  moveGoalTo, patchGoal, readBoard, refuses, setReport,
} from './devops-acceptance-fixture.mjs'

const CODE = ['src/parse.test.js']

const WALK = [
  ['ready', 'open'], ['in_progress', 'in-development'], ['review', 'testing'],
  ['qa', 'ready-to-test'],
  ['security', 'qa'], ['done', 'closed-pending-on-human-check'],
]

const statusOf = (dest, goal) => call(dest, 'status', PERSON, { goal }).status

test('a fresh goal in the backlog is open', () => {
  const { dest } = makeProject()
  assert.equal(statusOf(dest, GOAL), 'open')
  assert.equal(statusOf(dest, GOAL_C), 'open')
})

test('status follows the goal along the board states one step at a time', () => {
  const { dest } = makeProject()
  for (const [state, status] of WALK) {
    moveGoalTo(dest, GOAL_C, [state])
    assert.equal(statusOf(dest, GOAL_C), status, state)
  }
})

test('only a bug goal in the backlog is triaged', () => {
  const { dest } = makeProject()
  patchGoal(dest, GOAL_C, { kind: 'bug' })
  assert.equal(statusOf(dest, GOAL_C), 'triaged')
  moveGoalTo(dest, GOAL_C, ['ready', 'in_progress'])
  assert.equal(statusOf(dest, GOAL_C), 'in-development')
  patchGoal(dest, GOAL, { kind: 'feature' })
  assert.equal(statusOf(dest, GOAL), 'open')
})

test('a done goal waits for the person whatever its report state', () => {
  const { dest } = makeProject()
  moveGoalTo(dest, GOAL_C, ['ready', 'in_progress', 'review', 'qa', 'security', 'done'])
  for (const state of ['awaiting_ba', 'preparing', 'to_person', 'denied']) {
    setReport(dest, GOAL_C, state)
    assert.equal(statusOf(dest, GOAL_C), 'closed-pending-on-human-check', state)
  }
})

test('only the client closes: a policy close waits on the human check', () => {
  const { dest } = makeProject()
  moveGoalTo(dest, GOAL_C, ['ready', 'in_progress', 'review', 'qa', 'security', 'done'])
  assert.notEqual(statusOf(dest, GOAL_C), 'closed')
  patchGoal(dest, GOAL_C, { closed: { by: 'policy', level: 'bugs-evidenced', at: 1 } })
  assert.equal(statusOf(dest, GOAL_C), 'closed-pending-on-human-check')
  closableGoal(dest, GOAL, { kind: 'feature', files: CODE })
  clientSigns(dest, GOAL)
  assert.equal(statusOf(dest, GOAL), 'closed')
})

test('a blocked goal shows the status it left, and shows it again after unblocking', () => {
  const { dest } = makeProject()
  moveGoalTo(dest, GOAL_C, ['ready', 'in_progress', 'review'])
  moveGoalTo(dest, GOAL_C, ['blocked'])
  assert.equal(statusOf(dest, GOAL_C), 'testing')
  moveGoalTo(dest, GOAL_C, ['review'])
  assert.equal(statusOf(dest, GOAL_C), 'testing')
})

test('an unknown goal, a malformed goal id and an unknown state are refused', () => {
  const { dest } = makeProject()
  for (const goal of ['goal-ffffff', '__proto__', 'constructor', 'toString', '', 5]) {
    refuses(() => call(dest, 'status', PERSON, { goal }), /not on the board|unknown|goal/i)
  }
  patchGoal(dest, GOAL_C, { state: 'odd' })
  refuses(() => call(dest, 'status', PERSON, { goal: GOAL_C }), /unknown state/)
})

test('status is open to every caller and changes nothing', () => {
  const { dest } = makeProject()
  const before = JSON.stringify(readBoard(dest))
  for (const who of [SEAT.outsider, SEAT.coder, SEAT.reviewer, PERSON, ORCHESTRATION]) {
    const out = call(dest, 'status', who, { goal: GOAL })
    assert.deepEqual([out.goal, out.status], [GOAL, 'open'])
  }
  assert.equal(JSON.stringify(readBoard(dest)), before)
})

test('status without a goal keeps the old autopilot view', () => {
  const { dest } = makeProject()
  assert.ok('state' in call(dest, 'status', PERSON, {}))
})
