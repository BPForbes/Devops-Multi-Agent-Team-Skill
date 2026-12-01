import assert from 'node:assert/strict'
import test from 'node:test'

import { statusOf } from './devops-status.mjs'
import { emptyBoard, addGoal } from './devops-board.mjs'

const AT = '2026-11-24T10:00:00Z'
const GOAL = 'goal-111111'

const boardIn = (state, more = {}) => {
  const board = addGoal(emptyBoard(), { goal: GOAL, title: 'T', at: AT })
  Object.assign(board.goals[GOAL], { state, ...more })
  return board
}
const withReport = (board, state) => {
  board.reports['report-aaaaaa'] = { goal: GOAL, state }
  return board
}

test('goal states map onto the client words', () => {
  const words = [
    ['backlog', 'open'], ['ready', 'open'], ['in_progress', 'in-development'],
    ['review', 'testing'], ['security', 'qa'],
  ]
  for (const [state, word] of words) assert.equal(statusOf(boardIn(state), GOAL), word)
})

test('a goal in QA is ready to test until QA passes it to Security', () => {
  assert.equal(statusOf(boardIn('qa'), GOAL), 'ready-to-test')
  const passed = boardIn('qa')
  passed.handoffs['handoff-aaaaaa'] = {
    state: 'sent', payload: { goal: GOAL, kind: 'qa-to-security' },
  }
  assert.equal(statusOf(passed, GOAL), 'qa')
  const other = boardIn('qa')
  other.handoffs['handoff-bbbbbb'] = {
    state: 'sent', payload: { goal: 'goal-222222', kind: 'qa-to-security' },
  }
  assert.equal(statusOf(other, GOAL), 'ready-to-test')
})

test('only a bug goal in the backlog is triaged', () => {
  assert.equal(statusOf(boardIn('backlog', { kind: 'bug' }), GOAL), 'triaged')
  assert.equal(statusOf(boardIn('backlog', { kind: 'feature' }), GOAL), 'open')
  assert.equal(statusOf(boardIn('in_progress', { kind: 'bug' }), GOAL), 'in-development')
})

test('done is the lead step: BA review until the report reaches the person', () => {
  assert.equal(statusOf(boardIn('done'), GOAL), 'ba-review')
  assert.equal(statusOf(withReport(boardIn('done'), 'preparing'), GOAL), 'ba-review')
  const pending = withReport(boardIn('done'), 'to_person')
  assert.equal(statusOf(pending, GOAL), 'closed-pending-on-human-check')
  assert.equal(statusOf(withReport(boardIn('done'), 'denied'), GOAL), 'ba-review')
})

test('closed is the client\'s record or signature, never done alone', () => {
  assert.equal(statusOf(boardIn('done', { closed: { by: 'client' } }), GOAL), 'closed')
  assert.equal(statusOf(boardIn('done', { signoffs: [{ step: 'client' }] }), GOAL), 'closed')
  assert.equal(statusOf(boardIn('done', { signoffs: [{ step: 'lead' }] }), GOAL), 'ba-review')
})

test('a policy close waits on the client until the push-ok', () => {
  const policy = { closed: { by: 'policy' } }
  const pending = 'closed-pending-on-human-check'
  assert.equal(statusOf(withReport(boardIn('done', policy), 'to_person'), GOAL), pending)
  assert.equal(statusOf(boardIn('done', policy), GOAL), pending)
  const signed = boardIn('done', { ...policy, signoffs: [{ step: 'client' }] })
  assert.equal(statusOf(signed, GOAL), 'closed')
})

test('an archived goal still answers its status by id', () => {
  const archived = boardIn('done', { closed: { by: 'client' }, archived: true })
  assert.equal(statusOf(archived, GOAL), 'closed')
})

test('a blocked goal shows the status it left; an unknown goal is refused', () => {
  const blocked = boardIn('blocked', { blocked_from: 'review' })
  assert.equal(statusOf(blocked, GOAL), 'testing')
  assert.throws(() => statusOf(blocked, 'goal-999999'), /not on the board/)
  assert.throws(() => statusOf(blocked, '__proto__'), /not on the board/)
  assert.throws(() => statusOf(boardIn('odd'), GOAL), /unknown state/)
})
