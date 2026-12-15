import assert from 'node:assert/strict'
import test from 'node:test'

import {
  blockersFor, clearBlocker, emptyBlockers, noteBlocker, openBlockerOn, raisedOnGoal,
  raiseBlockers,
} from './devops-blockers.mjs'
import { counterMint } from './devops-test-tmp.mjs'

const SEAT = 'agent-0a0a0a'
const OTHER = 'agent-0b0b0b'
const AT = '2026-12-14T10:00:00Z'
const mint = counterMint()
const noted = (state = emptyBlockers(), item = 'work-000001') =>
  noteBlocker(state, { item, by: SEAT, reason: 'the API key is missing', at: AT, mint })

test('a noted blocker is seen by its own seat only', () => {
  const { state, id } = noted()
  assert.equal(state.blockers[id].state, 'noted')
  assert.deepEqual(blockersFor(state, SEAT).map(b => b.id), [id])
  assert.deepEqual(blockersFor(state, OTHER), [])
})

test('an item holds one open blocker, and a blocker says what stops the work', () => {
  const { state } = noted()
  assert.throws(() => noted(state), /already has an open blocker/)
  assert.throws(() => noteBlocker(emptyBlockers(), { item: 'work-000001', by: SEAT, reason: ' ',
    at: AT }),
    /says what stops the work/)
})

test('a blocker that clears before it is raised is removed and leaves no trace', () => {
  const { state, id } = noted()
  const out = clearBlocker(state, { id, at: AT })
  assert.equal(out.removed, true)
  assert.deepEqual(out.state, emptyBlockers())
  assert.deepEqual(raiseBlockers(out.state, { items: ['work-000001'], at: AT }).raised, [])
})

test('the daily raises the noted blockers of the team\'s items, and only those', () => {
  const first = noted()
  const second = noted(first.state, 'work-000002')
  const out = raiseBlockers(second.state, { items: ['work-000001'],
    meeting: 'meeting-s1-d2t1-daily-team-1a2b3c', at: AT })
  assert.deepEqual(out.raised.map(b => b.item), ['work-000001'])
  assert.equal(out.state.blockers[first.id].state, 'raised')
  assert.equal(out.state.blockers[second.id].state, 'noted')
  assert.deepEqual(blockersFor(out.state, OTHER).map(b => b.id), [first.id])
})

test('a raised blocker that clears is kept as cleared, with how', () => {
  const { state, id } = noted()
  const raised = raiseBlockers(state, { items: ['work-000001'], at: AT }).state
  const out = clearBlocker(raised, { id, how: 'the key was added', at: AT })
  assert.equal(out.removed, false)
  assert.equal(out.state.blockers[id].state, 'cleared')
  assert.equal(out.state.blockers[id].how, 'the key was added')
  assert.equal(openBlockerOn(out.state, 'work-000001'), undefined)
  assert.throws(() => clearBlocker(out.state, { id, at: AT }), /no open blocker/)
})

test('goal status lists the raised blockers of the goal and of its assignments', () => {
  const board = { assignments: {
    'work-000001': { goal: 'goal-a' }, 'work-000002': { goal: 'goal-b' },
  } }
  const first = noted()
  const second = noted(first.state, 'work-000002')
  assert.deepEqual(raisedOnGoal(second.state, board, 'goal-a'), [])
  const items = ['work-000001', 'work-000002']
  const raised = raiseBlockers(second.state, { items, at: AT }).state
  assert.deepEqual(raisedOnGoal(raised, board, 'goal-a').map(b => b.item), ['work-000001'])
  assert.deepEqual(raisedOnGoal(raised, board, 'goal-c'), [])
})
