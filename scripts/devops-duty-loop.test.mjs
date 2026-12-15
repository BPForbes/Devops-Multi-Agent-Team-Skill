import assert from 'node:assert/strict'
import test from 'node:test'

import {
  acceptWork, addGoal, assignWork, completeWork, emptyBoard, moveGoal,
} from './devops-board.mjs'
import { MAX_LOANS_PER_ADVANCE, idleSeats, lendIdle } from './devops-duty.mjs'

const AT = '2026-11-28T10:00:00Z'
const [G1, G2, G3] = ['goal-000001', 'goal-000002', 'goal-000003']
const QA = 'agent-0000a1'
const CODER = 'agent-0000c1'
const TEAM_QA = 'team-0000a1'
const TEAM_DEV = 'team-0000c1'
let counter = 0
const mint = () => (counter += 1).toString(16).padStart(6, '0')

const PATH = ['ready', 'in_progress', 'review', 'qa']

function moveTo(board, goal, state) {
  return PATH.slice(0, PATH.indexOf(state) + 1)
    .reduce((acc, step) => moveGoal(acc, { goal, state: step, at: AT }), board)
}

function startBoard() {
  const empty = emptyBoard()
  const board = [G1, G2, G3]
    .reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }), empty)
  board.sprints['sprint-0000aa'] = { status: 'active', goals: [G1, G2, G3] }
  return moveTo(moveTo(board, G1, 'review'), G2, 'qa')
}

function qaSeatBoard() {
  const base = startBoard()
  const made = assignWork(base, {
    goal: G3, job: 'qa', agent: QA, team: TEAM_QA, description: 'earlier',
    by: 'orchestration', at: AT,
  })
  const accepted = acceptWork(made.board, { id: made.id, agent: QA, at: AT })
  const done = completeWork(accepted, { id: made.id, agent: QA, at: AT })
  done.seatRoles[QA].current = 'qa'
  return codedBy(done, CODER)
}

function codedBy(board, agent) {
  const made = assignWork(board, {
    goal: G1, job: 'coder', agent, team: TEAM_DEV, description: 'code',
    by: 'orchestration', at: AT,
  })
  const busy = acceptWork(made.board, { id: made.id, agent, at: AT })
  busy.goals[G1].authors = [TEAM_DEV]
  return busy
}

const openRows = board => Object.values(board.assignments)
  .filter(row => row.agent === QA && ['assigned', 'accepted'].includes(row.state))

function work(board, at) {
  const [id] = Object.entries(board.assignments)
    .find(([, row]) => row.agent === QA && row.state === 'assigned')
  const accepted = acceptWork(board, { id, agent: QA, at })
  return completeWork(accepted, { id, agent: QA, at })
}

test('an idle QA seat is lent, works, returns and is lent again, one loan at a time', () => {
  const idle = qaSeatBoard()
  assert.deepEqual(idleSeats(idle), [QA])
  const first = lendIdle(idle, { at: AT, mint })
  assert.deepEqual(first.log.map(line => line.note), [`seat ${QA} lent to qa on goal ${G2}`])
  assert.equal(openRows(first.board).length, 1)
  assert.equal(lendIdle(first.board, { at: AT, mint }).assigned.length, 0)

  const second = lendIdle(work(first.board, AT), { at: AT, mint })
  assert.deepEqual(second.returned.map(({ seat, to }) => `${seat} ${to}`), [`${QA} qa`])
  assert.equal(second.board.seatRoles[QA].temporary.goal, G1)
  assert.equal(openRows(second.board).length, 1)
  assert.equal(second.assigned.length, 1)
  assert.deepEqual(second.log.map(line => line.note),
    [`seat ${QA} returned to qa`, `seat ${QA} lent to reviewer on goal ${G1}`])
})

test('the next open work is taken when it is not the seat\'s own goal', () => {
  const board = qaSeatBoard()
  board.goals[G2].state = 'review'
  board.goals[G2].authors = [TEAM_QA]
  board.goals[G1].state = 'qa'
  const lent = lendIdle(board, { at: AT, mint })
  assert.equal(lent.assigned.length, 1)
  assert.deepEqual(lent.log.map(line => line.note), [`seat ${QA} lent to qa on goal ${G1}`])
})

test('lendIdle leaves the board it was given unchanged', () => {
  const board = qaSeatBoard()
  const before = structuredClone(board)
  lendIdle(board, { at: AT, mint })
  assert.deepEqual(board, before)
})

test('a fifth idle seat waits for the next advance', () => {
  let board = emptyBoard()
  const goals = Array.from({ length: 5 }, (_, i) => `goal-00001${i}`)
  const seats = Array.from({ length: 5 }, (_, i) => `agent-00001${i}`)
  goals.forEach((goal, i) => {
    board = addGoal(board, { goal, title: goal, at: AT })
    const made = assignWork(board, {
      goal, job: 'researcher', agent: seats[i], team: `team-00001${i}`, description: 'r',
      by: 'orchestration', at: AT,
    })
    board = completeWork(acceptWork(made.board, { id: made.id, agent: seats[i], at: AT }),
      { id: made.id, agent: seats[i], at: AT })
  })
  board.sprints['sprint-0000aa'] = { status: 'active', goals }
  const first = lendIdle(board, { at: AT, mint })
  assert.equal(first.assigned.length, MAX_LOANS_PER_ADVANCE)
  assert.deepEqual(idleSeats(first.board), [seats[4]], 'the last seat in order waits')
  assert.deepEqual(first.skipped, [])
})

test('a backlog goal costs an idle seat one advance, then the cross-role loan', () => {
  const board = qaSeatBoard()
  board.goals[G2].state = 'done'
  board.goals['goal-000004'] = { state: 'backlog', title: 'refine me' }
  const first = lendIdle(board, { at: AT, mint })
  assert.equal(first.assigned.length, 0, 'no loan in the pass that claims the item')
  assert.equal(first.board.sideClaims['goal-000004'].seat, QA)
  assert.deepEqual(first.log.map(line => line.note),
    [`seat ${QA} took refinement goal-000004 (side-work)`])
  const second = lendIdle(first.board, { at: AT, mint })
  assert.deepEqual(second.log.map(line => line.note), [`seat ${QA} lent to reviewer on goal ${G1}`])
  assert.equal(second.board.sideClaims['goal-000004'].seat, QA, 'the claim is kept')
})
