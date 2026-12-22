import assert from 'node:assert/strict'
import test from 'node:test'

import {
  blockersFor, clearBlocker, emptyBlockers, noteBlocker, openBlockerOn, pairBlocker,
  passBlocker, raisedOnGoal, raiseBlockers, markClientConcern, parkBlocker, answerParked,
  isDemanding, sameDayRaise, teamBlockers,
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

test('the lead pairs two seats from those on the raised blocker\'s item', () => {
  const board = { assignments: {
    'work-000001': { goal: 'goal-a', agent: SEAT },
    'work-000009': { goal: 'goal-a', agent: OTHER },
    'work-000008': { goal: 'goal-b', agent: 'agent-0c0c0c' },
  } }
  const first = noted()
  const pair = { id: first.id, seats: [SEAT, OTHER], board, at: AT }
  assert.throws(() => pairBlocker(first.state, pair), /not raised/)
  const raised = raiseBlockers(first.state, { items: ['work-000001'], at: AT }).state
  const paired = pairBlocker(raised, pair)
  assert.deepEqual(paired.blockers[first.id].pair, [SEAT, OTHER])
  assert.throws(() => pairBlocker(raised, { id: first.id, seats: [SEAT, 'agent-0c0c0c'], board,
    at: AT }), /from the seats on the item/)
  assert.throws(() => pairBlocker(raised, { id: first.id, seats: [SEAT, SEAT], board, at: AT }),
    /two different seats/)
})

test('only a severe blocker is passed before the daily', () => {
  const plain = noted()
  assert.throws(() => passBlocker(plain.state, { id: plain.id, at: AT }), /only a severe/)
  const severe = noteBlocker(emptyBlockers(), { item: 'work-000002', by: SEAT,
    reason: 'production is down', severe: true, at: AT, mint })
  const out = passBlocker(severe.state, { id: severe.id, at: AT })
  assert.equal(out.blockers[severe.id].state, 'raised')
  assert.equal(out.blockers[severe.id].passed, true)
})

const BA = 'agent-0d0d0d'
const parkable = (id = 'work-000001') => {
  const first = noted(emptyBlockers(), id)
  const marked = markClientConcern(first.state, { id: first.id, by: BA, ba: BA, at: AT })
  return { id: first.id, state: marked }
}

test('only the BA marks a blocker, and only a marked one is parked for the client', () => {
  const first = noted()
  assert.throws(() => markClientConcern(first.state, { id: first.id, by: SEAT, ba: BA, at: AT }),
    /only the Business Analyst/)
  assert.throws(() => parkBlocker(first.state, { id: first.id, sprint: 's1', question: 'ok?',
    allowed: 3, at: AT }), /marked as the client's/)
  const { id, state } = parkable()
  const out = parkBlocker(state, { id, sprint: 's1', question: 'ship it?', allowed: 3, at: AT })
  assert.equal(out.blockers[id].state, 'parked')
  assert.ok(blockersFor(out, OTHER).some(b => b.id === id))
  const back = answerParked(out, { id, answer: 'yes, ship', at: AT })
  assert.equal(back.blockers[id].state, 'raised')
  assert.equal(back.blockers[id].answer.text, 'yes, ship')
})

test('the asks in a sprint stop at the level\'s allowance; another sprint starts again', () => {
  let held = emptyBlockers()
  const ids = []
  for (const item of ['work-000001', 'work-000002']) {
    const made = noted(held, item)
    held = markClientConcern(made.state, { id: made.id, by: BA, ba: BA, at: AT })
    ids.push(made.id)
  }
  held = parkBlocker(held, { id: ids[0], sprint: 's1', question: 'a?', allowed: 1, at: AT })
  assert.throws(() => parkBlocker(held, { id: ids[1], sprint: 's1', question: 'b?', allowed: 1,
    at: AT }), /used its 1 client asks/)
  assert.doesNotThrow(() => parkBlocker(held, { id: ids[1], sprint: 's2', question: 'b?',
    allowed: 1, at: AT }))
  assert.throws(() => parkBlocker(held, { id: ids[0], sprint: 's2', question: 'again?',
    allowed: 3, at: AT }), /already parked/)
})

test('with a free seat a noted blocker is raised the same day, not a demanding one', () => {
  const board = { goals: { 'goal-a': { priority: 1 }, 'goal-b': { priority: 2 } },
    assignments: { 'work-000001': { goal: 'goal-a' }, 'work-000002': { goal: 'goal-b' } } }
  const first = noted()
  const both = noted(first.state, 'work-000002')
  const none = sameDayRaise(both.state, { board, idle: [], at: AT })
  assert.deepEqual(none.raised, [])
  const out = sameDayRaise(both.state, { board, idle: [OTHER], at: AT })
  assert.deepEqual(out.raised.map(b => b.item), ['work-000002'])
  assert.equal(out.raised[0].same_day, true)
  assert.equal(out.state.blockers[first.id].state, 'noted')
  assert.equal(isDemanding(board, 'work-000001'), true)
  const alone = sameDayRaise(both.state, { board, idle: [SEAT], at: AT })
  assert.deepEqual(alone.raised, [], 'the blocked seat itself is not the free seat')
})

test('a blocker names a work, goal or item id; a team sees its own open blockers', () => {
  assert.throws(() => noted(emptyBlockers(), 'the parser'), /work, goal or item id/)
  const board = { goals: {}, assignments: {
    'work-000001': { goal: 'goal-00000a', team: 'team-00000a' },
    'work-000002': { goal: 'goal-00000b', team: 'team-00000b' } } }
  const first = noted()
  const both = noted(first.state, 'work-000002')
  const mine = teamBlockers(both.state, board, 'team-00000a')
  assert.deepEqual(mine.map(b => [b.item, b.goal, b.state]),
    [['work-000001', 'goal-00000a', 'noted']])
  const cleared = clearBlocker(both.state, { id: first.id, how: 'key added', at: AT })
  assert.deepEqual(teamBlockers(cleared.state, board, 'team-00000a'), [])
})
