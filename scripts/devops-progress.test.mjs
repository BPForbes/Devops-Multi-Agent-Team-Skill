import assert from 'node:assert/strict'
import test from 'node:test'

import { addGoal, emptyBoard, returnToCoder } from './devops-board.mjs'
import { loopDone } from './devops-presence.mjs'
import {
  allWorkDone, isSigned, loopProgress, progressOf, workLeft,
} from './devops-progress.mjs'

const AT = '2026-12-21T10:00:00Z'
const [G1, G2, G3] = ['goal-000001', 'goal-000002', 'goal-000003']

function boardWith() {
  const board = [G1, G2, G3].reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }),
    emptyBoard())
  board.allocations['sprint-0000aa'] = { teams: [
    { team: 'team-a', lead: 'agent-a', goals: [G1, G2], judged_goals: [] },
    { team: 'team-b', lead: 'agent-b', goals: [G3], judged_goals: [] },
  ] }
  return board
}

/** The client's signature on `goal`, as recordSignature files it. */
function sign(board, goal, { step = 'client', named = goal } = {}) {
  const id = `sig-${goal.slice(-6)}`
  board.signatures[id] = {
    v: 1, kind: 'chain.signature', id, signer: 'client',
    body: { goal: named, step, verdict: 'signed', at: AT },
  }
  board.goals[goal].signoffs = [{ step: 'client', sig: id }]
  return board
}

test('p_t counts only goals with a client chain.signature', () => {
  const board = boardWith()
  assert.equal(progressOf(board, 'team-a').p, 0)
  board.goals[G1].signoffs = [{ step: 'client', sig: 'sig-missing' }]
  assert.equal(isSigned(board, G1), false)
  assert.equal(isSigned(sign(board, G1, { named: G2 }), G1), false, 'another goal\'s signature')
  assert.equal(isSigned(sign(board, G1, { step: 'ba_final' }), G1), false, 'not the client\'s')
  sign(board, G1)
  assert.deepEqual(progressOf(board, 'team-a'),
    { team: 'team-a', allocated: 2, signed: 1, p: 0.5, finished: false })
})

test('the loop is done only when every team is at 1', () => {
  const board = sign(boardWith(), G3)
  assert.deepEqual(loopProgress(board).open, ['team-a'])
  assert.deepEqual(loopDone({ missingHeads: [], signed: true, teamsOpen: ['team-a'] }).blockers,
    ['team-open'])
  sign(board, G1)
  sign(board, G2)
  assert.deepEqual(loopProgress(board).open, [])
})

test('a team with nothing allocated is not finished, and it holds nothing open', () => {
  const board = boardWith()
  board.allocations['sprint-0000aa'].teams.push({ team: 'team-c', lead: 'agent-c', goals: [] })
  assert.deepEqual(progressOf(board, 'team-c'),
    { team: 'team-c', allocated: 0, signed: 0, p: null, finished: false })
  assert.deepEqual(loopProgress(board).open, ['team-a', 'team-b'])
})

/** boardWith in an open sprint, team-b judging G1 besides building G3. */
function sprintBoard() {
  const board = boardWith()
  board.sprints['sprint-0000aa'] = { status: 'active', goals: [G1, G2, G3] }
  board.allocations['sprint-0000aa'].teams[1].qa_goals = [G1]
  for (const goal of [G1, G2, G3]) board.goals[goal].sprint = 'sprint-0000aa'
  return board
}

test('a team\'s work is done when each goal it builds or judges is, signed or not', () => {
  const board = sprintBoard()
  assert.deepEqual(workLeft(board, 'team-b'), { goals: [G1, G3], rows: [] })
  board.goals[G3].state = 'done'
  for (const state of ['backlog', 'in_progress', 'review', 'qa', 'security', 'blocked']) {
    board.goals[G1].state = state
    assert.equal(allWorkDone(board, 'team-b'), false, `the goal it judges is at ${state}`)
  }
  board.goals[G1].state = 'done'
  assert.equal(allWorkDone(board, 'team-b'), true)
  assert.equal(progressOf(board, 'team-b').finished, false, 'the client has signed nothing')
  returnToCoder(board, G3, { by: 'x', stage: 'human', reason: 'fix', at: AT })
  assert.deepEqual(workLeft(board, 'team-b').goals, [G3], 'a goal sent back counts again')
})

test('open rows count, a loan\'s row does not; a goal back in the backlog is nobody\'s', () => {
  const board = sprintBoard()
  for (const goal of [G1, G2, G3]) board.goals[goal].state = 'done'
  const row = state => ({ goal: G3, team: 'team-a', agent: 'agent-1', state })
  for (const state of ['assigned', 'accepted', 'held']) {
    board.assignments = { 'work-1': row(state) }
    assert.deepEqual(workLeft(board, 'team-a').rows, ['work-1'], state)
  }
  board.seatRoles = { 'agent-1': { temporary: { work: 'work-1' } } }
  assert.equal(allWorkDone(board, 'team-a'), true, 'the loan is work for another team')
  Object.assign(board.goals[G1], { state: 'backlog', sprint: '' })
  board.sprints['sprint-0000aa'].status = 'closed'
  assert.equal(allWorkDone(board, 'team-a'), true)
  board.goals[G2].state = 'in_progress'
  assert.deepEqual(workLeft(board, 'team-a').goals, [G2], 'reopened after its sprint closed')
  assert.equal(allWorkDone(board, 'team-z'), true, 'nothing to finish')
})
