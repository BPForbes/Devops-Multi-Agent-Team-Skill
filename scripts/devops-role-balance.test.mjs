import assert from 'node:assert/strict'
import test from 'node:test'

import { acceptWork, addGoal, assignWork, emptyBoard, moveGoal } from './devops-board.mjs'
import { roleBalance } from './devops-duty.mjs'

const AT = '2026-11-30T10:00:00Z'
const BUILT = 'goal-0000b1'
const JUDGED = 'goal-0000b2'
const CODER = 'agent-0000c1'
const OUTSIDER = 'agent-0000c9'
const TEAM = 'team-0000a1'
const AUTHORS = 'team-0000a2'
const ORCH = 'orchestration'
let counter = 0
const mint = () => (counter += 1).toString(16).padStart(6, '0')

/** TEAM codes BUILT and reviews JUDGED, which AUTHORS wrote and which waits in review. */
function allocated() {
  let board = [BUILT, JUDGED].reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }),
    emptyBoard())
  const walk = (acc, goal, states) => states
    .reduce((each, state) => moveGoal(each, { goal, state, at: AT }), acc)
  board = walk(walk(board, JUDGED, ['ready', 'in_progress', 'review']), BUILT,
    ['ready', 'in_progress'])
  board.goals[JUDGED].authors = [AUTHORS]
  board.allocations['sprint-0000aa'] = {
    teams: [
      { team: TEAM, goals: [BUILT], review_goals: [JUDGED] },
      { team: AUTHORS, goals: [JUDGED] },
    ],
  }
  return board
}

const coding = board => {
  const made = assignWork(board, {
    goal: BUILT, job: 'coder', agent: CODER, team: TEAM, description: 'w', by: ORCH, at: AT, mint,
  })
  return { id: made.id, board: acceptWork(made.board, { id: made.id, agent: CODER, at: AT }) }
}

const rowOf = (balance, team, role) => balance.find(e => e.team === team && e.role === role)

test('role balance counts open work and unheld needs as demand, acting seats as supply', () => {
  const { board } = coding(allocated())
  const known = [{ agent: OUTSIDER, team: TEAM, teams: [TEAM], roles: ['qa'], lead: false }]
  const balance = roleBalance(board, { known })
  assert.deepEqual(rowOf(balance, TEAM, 'reviewer'),
    { team: TEAM, role: 'reviewer', demand: 1, supply: 0, gap: 1 })
  assert.deepEqual(rowOf(balance, TEAM, 'coder'),
    { team: TEAM, role: 'coder', demand: 1, supply: 1, gap: 0 })
  assert.deepEqual(rowOf(balance, TEAM, 'qa'),
    { team: TEAM, role: 'qa', demand: 0, supply: 1, gap: -1 })
  assert.deepEqual(balance[0], rowOf(balance, TEAM, 'reviewer'), 'most short-handed first')
})

test('role balance leaves out leads and refuses a known list of bare hashes', () => {
  const lead = [{ agent: OUTSIDER, team: TEAM, teams: [TEAM], roles: ['lead'], lead: true }]
  assert.equal(roleBalance(allocated(), { known: lead }).some(e => e.supply > 0), false)
  assert.throws(() => roleBalance(allocated(), { known: [OUTSIDER] }), /seat records/)
})
