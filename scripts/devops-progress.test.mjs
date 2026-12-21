import assert from 'node:assert/strict'
import test from 'node:test'

import {
  acceptWork, addGoal, assignWork, completeWork, emptyBoard, moveGoal,
} from './devops-board.mjs'
import { settleLoans } from './devops-duty.mjs'
import { loopDone } from './devops-presence.mjs'
import {
  headcount, isSigned, lendFinished, loopProgress, progressOf, recallLent,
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

function sign(board, goal) {
  board.signatures['sig-000001'] = { v: 1, kind: 'chain.signature', id: 'sig-000001' }
  board.goals[goal].signoffs = [{ step: 'client', sig: 'sig-000001' }]
  return board
}

test('p_t counts only goals with a client chain.signature', () => {
  const board = boardWith()
  assert.equal(progressOf(board, 'team-a').p, 0)
  board.goals[G1].signoffs = [{ step: 'client', sig: 'sig-missing' }]
  assert.equal(isSigned(board, G1), false)
  sign(board, G1)
  assert.deepEqual(progressOf(board, 'team-a'),
    { team: 'team-a', allocated: 2, signed: 1, p: 0.5 })
})

test('the loop is done only when every team is at 1', () => {
  const board = sign(boardWith(), G3)
  assert.deepEqual(loopProgress(board).open, ['team-a'])
  assert.deepEqual(loopDone({ missingHeads: [], signed: true, teamsOpen: ['team-a'] }).blockers,
    ['team-open'])
  board.goals[G1].signoffs = [{ step: 'client', sig: 'sig-000001' }]
  board.goals[G2].signoffs = [{ step: 'client', sig: 'sig-000001' }]
  assert.deepEqual(loopProgress(board).open, [])
})

const QA = 'agent-0000a1'
const CODER = 'agent-0000c1'
const mint = (() => { let n = 0; return () => (n += 1).toString(16).padStart(6, '0') })()

function lendBoard() {
  let board = [G1, G2, G3].reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }),
    emptyBoard())
  board.sprints['sprint-0000aa'] = { status: 'active', goals: [G1, G2, G3] }
  for (const [goal, to] of [[G1, 'review'], [G2, 'qa']]) {
    for (const state of ['ready', 'in_progress', 'review', 'qa'].slice(0,
      ['ready', 'in_progress', 'review', 'qa'].indexOf(to) + 1)) {
      board = moveGoal(board, { goal, state, at: AT })
    }
  }
  const base = { by: 'orchestration', at: AT }
  const qa = assignWork(board, { goal: G3, job: 'qa', agent: QA, team: 'team-0000a1',
    description: 'earlier', ...base })
  board = completeWork(acceptWork(qa.board, { id: qa.id, agent: QA, at: AT }),
    { id: qa.id, agent: QA, at: AT })
  board.seatRoles[QA].current = 'qa'
  const dev = assignWork(board, { goal: G1, job: 'coder', agent: CODER, team: 'team-0000c1',
    description: 'code', ...base })
  board = acceptWork(dev.board, { id: dev.id, agent: CODER, at: AT })
  board.goals[G1].authors = ['team-0000c1']
  board.allocations['sprint-0000aa'] = { teams: [
    { team: 'team-0000a1', lead: 'agent-lead-a', goals: [G3], judged_goals: [] },
    { team: 'team-0000c1', lead: 'agent-lead-c', goals: [G1, G2], judged_goals: [] },
  ] }
  return sign(board, G3)
}

test('a finished team lends its idle seat, keeping the role, and gets it back', () => {
  const board = lendBoard()
  assert.deepEqual(loopProgress(board).open, ['team-0000c1'])
  const lent = lendFinished(board, { at: AT, mint })
  assert.equal(lent.assigned.length, 1)
  assert.equal(lent.assigned[0].seat, QA)
  assert.equal(lent.board.seatRoles[QA].primary, 'qa')
  assert.ok([G1, G2].includes(lent.plan[0].goal))
  assert.equal(lent.plan[0].from, 'team-0000a1')
  const row = lent.board.assignments[lent.assigned[0].work]
  const { work } = lent.assigned[0]
  const back = completeWork(acceptWork(lent.board, { id: work, agent: QA, at: AT }),
    { id: work, agent: QA, at: AT })
  assert.equal(row.agent, QA)
  assert.equal(settleLoans(back, AT).returned[0].seat, QA)
})

test('a team that is not finished lends nothing', () => {
  const board = lendBoard()
  board.goals[G3].signoffs = []
  assert.equal(lendFinished(board, { at: AT, mint }).plan.length, 0)
})

test('a lend ends a subagent on the sender and starts one of its role on the receiver', () => {
  const board = lendBoard()
  const lent = lendFinished(board, { at: AT, mint })
  const [move] = lent.moves
  assert.equal(move.seat, QA)
  assert.equal(move.role, 'qa')
  assert.deepEqual(move.end, { team: 'team-0000a1', seat: QA })
  assert.equal(move.start.role, 'qa')
  assert.notEqual(move.start.team, 'team-0000a1')
})

test('a lend leaves the headcount per role unchanged', () => {
  const board = lendBoard()
  const lent = lendFinished(board, { at: AT, mint })
  assert.deepEqual(headcount(lent.board), headcount(board))
  assert.equal(lent.board.seatRoles[QA].primary, 'qa')
})

test('a lent seat is recalled when its home team has unsigned work again', () => {
  const lent = lendFinished(lendBoard(), { at: AT, mint })
  assert.equal(recallLent(lent.board, { at: AT }).recalled.length, 0)
  const again = structuredClone(lent.board)
  again.goals[G3].signoffs = []
  const back = recallLent(again, { at: AT })
  assert.deepEqual(back.recalled.map(r => r.seat), [QA])
  assert.equal(back.board.seatRoles[QA].temporary, undefined)
})
