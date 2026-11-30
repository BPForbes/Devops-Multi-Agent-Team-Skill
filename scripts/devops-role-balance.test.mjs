import assert from 'node:assert/strict'
import test from 'node:test'

import {
  acceptWork, addGoal, assignWork, completeWork, emptyBoard, moveGoal,
} from './devops-board.mjs'
import { demandedRole, roleBalance } from './devops-duty.mjs'

const AT = '2026-11-30T10:00:00Z'
const BUILT = 'goal-0000b1'
const JUDGED = 'goal-0000b2'
const CODER = 'agent-0000c1'
const OUTSIDER = 'agent-0000c9'
const SEARCHER = 'agent-0000c2'
const THIRD = 'team-0000a3'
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

/** SEARCHER finishes research on BUILT for TEAM, with demand deciding its next role. */
function research(board, known = []) {
  const made = assignWork(board, {
    goal: BUILT, job: 'researcher', agent: SEARCHER, team: TEAM, description: 'w', by: ORCH,
    at: AT, mint,
  })
  const accepted = acceptWork(made.board, { id: made.id, agent: SEARCHER, at: AT })
  const nextRole = (after, done) => demandedRole(after, { ...done, known })
  const done = completeWork(accepted, { id: made.id, agent: SEARCHER, at: AT, nextRole })
  return { id: made.id, role: done.seatRoles[SEARCHER] }
}

test('a reviewer-short team pulls a finished seat into reviewer when it is independent', () => {
  const { id, role } = research(coding(allocated()).board)
  assert.equal(role.current, 'reviewer', 'demand wins over NEXT_JOB (coder)')
  assert.deepEqual(role.history.at(-1),
    { from: 'researcher', to: 'reviewer', goal: BUILT, work: id, at: AT, reason: 'demand' })
})

test('demand never makes a seat judge a goal it coded', () => {
  const board = coding(allocated()).board
  board.goals[JUDGED].author_agents = [SEARCHER]
  const { role } = research(board)
  assert.equal(role.current, 'coder')
  assert.equal(role.history.at(-1).reason, 'next')
})

test('demand never makes a seat judge a goal its own team authored', () => {
  const board = coding(allocated()).board
  board.goals[JUDGED].authors = [AUTHORS, TEAM]
  assert.equal(research(board).role.history.at(-1).reason, 'next')
})

test('demand never crosses teams', () => {
  const board = coding(allocated()).board
  board.allocations['sprint-0000aa'].teams[0].review_goals = []
  board.allocations['sprint-0000aa'].teams.push({ team: THIRD, review_goals: [JUDGED] })
  assert.equal(research(board).role.history.at(-1).reason, 'next')
})

test('demand stops at the ceiling of seats per role on a team', () => {
  const board = coding(allocated()).board
  const more = ['goal-0000b3', 'goal-0000b4', 'goal-0000b5']
  let full = more.reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }), board)
  for (const goal of more) {
    full = ['ready', 'in_progress', 'review']
      .reduce((acc, state) => moveGoal(acc, { goal, state, at: AT }), full)
    full.goals[goal].authors = [AUTHORS]
  }
  full.allocations['sprint-0000aa'].teams[0].review_goals.push(...more)
  const reviewers = ['agent-0000d1', 'agent-0000d2', 'agent-0000d3']
    .map(agent => ({ agent, team: TEAM, teams: [TEAM], roles: ['reviewer'], lead: false }))
  assert.equal(research(full, reviewers).role.history.at(-1).reason, 'next')
  assert.equal(research(full).role.history.at(-1).reason, 'demand', 'below the ceiling it moves')
})

test('demand leaves a loaned seat and a non-standard role to NEXT_JOB', () => {
  const board = coding(allocated()).board
  const row = { goal: BUILT, job: 'researcher', team: TEAM }
  const known = [{ agent: SEARCHER, team: TEAM, teams: [TEAM], roles: ['researcher'] }]
  const ask = given => demandedRole(board, { agent: SEARCHER, row: given, known })
  board.seatRoles[SEARCHER] = { primary: 'coder', current: 'researcher', history: [] }
  assert.equal(ask(row), 'reviewer')
  assert.equal(ask({ ...row, job: 'designer' }), undefined)
  board.seatRoles[SEARCHER].temporary = { job: 'researcher', goal: BUILT, work: 'work-000001' }
  assert.equal(ask(row), undefined)
})
