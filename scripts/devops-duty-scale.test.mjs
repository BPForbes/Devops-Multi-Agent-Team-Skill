import assert from 'node:assert/strict'
import test from 'node:test'

import { emptyBoard } from './devops-board.mjs'
import {
  MAX_LOANS_PER_ADVANCE, applyDuty, dutyPlan, dutyView, idleSeats, lendIdle, mayJudge,
} from './devops-duty.mjs'

const AT = '2026-11-29T10:00:00Z'
const LIMIT_MS = 1500
const SEATS = 200
const GOALS = 500
const TEAMS = 40
const STATES = ['backlog', 'ready', 'in_progress', 'review', 'qa', 'security']
const JOBS = ['researcher', 'coder', 'reviewer', 'qa', 'security']
const hex = (prefix, n) => `${prefix}-${n.toString(16).padStart(6, '0')}`
const seatId = n => hex('agent', n + 1)
const teamId = n => hex('team', n + 1)
const goalId = n => hex('goal', n + 1)
let counter = 0x700000
const mint = () => (counter += 1).toString(16).padStart(6, '0')

function bigBoard() {
  const board = { ...emptyBoard(), seatRoles: {} }
  for (let g = 0; g < GOALS; g += 1) {
    const state = STATES[g % STATES.length]
    board.goals[goalId(g)] = {
      title: 'g', state, sprint: '', history: [],
      authors: [teamId(g % TEAMS), teamId((g + 7) % TEAMS)],
      author_agents: [seatId(g % SEATS)],
    }
  }
  for (let s = 0; s < SEATS; s += 1) {
    const job = JOBS[s % JOBS.length]
    board.seatRoles[seatId(s)] = { primary: job, current: job, history: [], doing: null }
    const busy = s % 2 === 0
    board.assignments[hex('work', s + 1)] = {
      goal: goalId(s), job, agent: seatId(s), team: teamId(s % TEAMS), description: 'w',
      state: busy ? 'accepted' : 'done', assigned_by: 'orchestration', assigned_at: AT,
    }
  }
  return board
}

function timed(run) {
  const start = performance.now()
  const value = run()
  return { value, ms: performance.now() - start }
}

test('the planner, the lending step and the idle list stay fast on a large board', () => {
  const board = bigBoard()
  const before = structuredClone(board)
  const idle = timed(() => idleSeats(board))
  const plan = timed(() => dutyPlan(board))
  const lend = timed(() => lendIdle(board, { at: AT, mint }))
  console.log(`scale ms: idleSeats ${idle.ms.toFixed(0)}, dutyPlan ${plan.ms.toFixed(0)}, `
    + `lendIdle ${lend.ms.toFixed(0)} (idle ${idle.value.length}, plan ${plan.value.length})`)
  assert.equal(idle.value.length, SEATS / 2)
  for (const { ms } of [idle, plan, lend]) assert.ok(ms < LIMIT_MS, `took ${ms} ms`)
  assert.deepEqual(board, before, 'the board is not mutated')
  assert.ok(lend.value.assigned.length <= MAX_LOANS_PER_ADVANCE)
})

test('a second advance does not lend a seat that already has a loan', () => {
  const board = bigBoard()
  const first = lendIdle(board, { at: AT, mint })
  const second = lendIdle(first.board, { at: AT, mint })
  const lent = new Set(first.assigned.map(entry => entry.seat))
  assert.ok(first.assigned.length > 0)
  assert.equal(second.assigned.some(entry => lent.has(entry.seat)), false)
  assert.ok(second.assigned.length <= MAX_LOANS_PER_ADVANCE)
})

function hostileBoard() {
  const board = bigBoard()
  delete board.goals[goalId(3)].authors
  board.goals[goalId(4)].author_agents = ['not-a-seat', seatId(5)]
  board.goals[goalId(6)].authors = 'team-000001'
  board.goals[goalId(7)].author_agents = 'agent-000001'
  const row = (goal, job, agent, team) => ({
    goal, job, agent, team, description: 'x', state: 'done', assigned_by: 'orchestration',
    assigned_at: AT,
  })
  board.assignments[hex('work', 900)] = row('goal-ffffff', 'coder', seatId(1), teamId(2))
  board.assignments[hex('work', 901)] = row(goalId(8), 'qa', seatId(1), teamId(3))
  board.handoffs[hex('handoff', 1)] = { payload: { goal: goalId(9), kind: 'review-to-qa' } }
  board.handoffs[hex('handoff', 2)] = {}
  board.seatRoles[seatId(1)].temporary = { job: 'coder', goal: goalId(1), work: hex('work', 999) }
  return board
}

test('a hostile board never throws: missing teams, two teams, deleted goals, bad rows', () => {
  const board = hostileBoard()
  const before = structuredClone(board)
  assert.doesNotThrow(() => dutyPlan(board))
  assert.doesNotThrow(() => dutyView(board))
  assert.doesNotThrow(() => idleSeats(board))
  for (const goal of ['goal-ffffff', goalId(3), goalId(4), goalId(6), goalId(7), goalId(9)]) {
    assert.doesNotThrow(() => mayJudge(board, seatId(1), goal))
  }
  const out = lendIdle(board, { at: AT, mint })
  assert.ok(Array.isArray(out.skipped))
  assert.deepEqual(board, before)
})

test('a plan entry for a deleted goal is skipped with a reason and the others go on', () => {
  const board = hostileBoard()
  const idle = idleSeats(board)
  const plan = [
    { seat: idle[0], goal: 'goal-ffffff', job: 'researcher', description: 'x' },
    { seat: idle[1], goal: goalId(0), job: 'researcher', description: 'x' },
  ]
  const out = applyDuty(board, plan, { at: AT, mint })
  assert.equal(out.skipped.length, 1)
  assert.equal(out.skipped[0].seat, idle[0])
  assert.match(out.skipped[0].reason, /not on the board/)
  assert.equal(out.assigned.length, 1)
})
