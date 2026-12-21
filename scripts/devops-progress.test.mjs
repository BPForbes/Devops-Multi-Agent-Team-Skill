import assert from 'node:assert/strict'
import test from 'node:test'

import { addGoal, emptyBoard } from './devops-board.mjs'
import { loopDone } from './devops-presence.mjs'
import { isSigned, loopProgress, progressOf } from './devops-progress.mjs'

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
