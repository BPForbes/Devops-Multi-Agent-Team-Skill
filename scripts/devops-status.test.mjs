import assert from 'node:assert/strict'
import test from 'node:test'

import { heldByPerson, knownStatusOf, statusOf } from './devops-status.mjs'
import { emptyBoard, addGoal } from './devops-board.mjs'

const AT = '2026-11-24T10:00:00Z'
const GOAL = 'goal-111111'
const PENDING = 'closed-pending-on-human-check'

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

/** Adds hand-offs of `kinds` for GOAL, in order; a review request comes lead-approved. */
const handOff = (board, kinds, more = {}) => {
  for (const kind of kinds) {
    const id = `handoff-${String(Object.keys(board.handoffs).length).padStart(6, '0')}`
    const approved = kind === 'coder-to-review' ? { lead_ok: { by: 'agent-0000a1', at: AT } } : {}
    board.handoffs[id] = { state: 'sent', payload: { goal: GOAL, kind, ...more }, ...approved }
  }
  return board
}
const FORWARD = ['coder-to-review', 'review-to-qa']

test('a QA or Security send-back shows in-development until the goal is back in QA', () => {
  for (const back of ['triage', 'security-send-back']) {
    const board = handOff(boardIn('security'), [...FORWARD, 'qa-to-security', back])
    assert.equal(statusOf(board, GOAL), 'in-development', back)
    handOff(board, ['coder-to-review'])
    assert.equal(statusOf(board, GOAL), 'testing', back)
    handOff(board, ['review-to-qa'])
    assert.equal(statusOf(board, GOAL), 'ready-to-test', back)
    handOff(board, ['qa-to-security'])
    assert.equal(statusOf(board, GOAL), 'qa', back)
  }
})

test('a goal shows pending the person once QA and Security both approve', () => {
  const board = handOff(boardIn('security'), [...FORWARD, 'qa-to-security'])
  handOff(board, ['security-signoff'], { result: 'blocked' })
  assert.equal(statusOf(board, GOAL), 'qa')
  handOff(board, ['security-signoff'], { result: 'clear' })
  assert.equal(statusOf(board, GOAL), PENDING)
  handOff(board, ['security-send-back'])
  assert.equal(statusOf(board, GOAL), 'in-development')
  const early = handOff(boardIn('qa'), [...FORWARD, 'security-signoff'], { result: 'clear' })
  assert.equal(statusOf(early, GOAL), 'ready-to-test')
})

test('a newer review request not decided or not reviewed holds the goal in testing', () => {
  const board = handOff(boardIn('security'), [...FORWARD, 'qa-to-security'])
  handOff(board, ['security-signoff'], { result: 'clear' })
  assert.equal(statusOf(board, GOAL), PENDING)
  handOff(board, ['coder-to-review'])
  delete Object.values(board.handoffs).at(-1).lead_ok
  assert.equal(statusOf(board, GOAL), 'testing', 'a new request after the clear')
  handOff(board, ['qa-to-security'])
  handOff(board, ['security-signoff'], { result: 'clear' })
  assert.equal(statusOf(board, GOAL), 'testing', 'undecided request')
  const request = Object.values(board.handoffs).at(-3)
  request.lead_ok = { by: 'agent-0000a1', at: AT }
  assert.equal(statusOf(board, GOAL), 'testing', 'decided, not reviewed')
  handOff(board, ['review-to-qa', 'qa-to-security'])
  handOff(board, ['security-signoff'], { result: 'clear' })
  assert.equal(statusOf(board, GOAL), PENDING)
})

test('a newer request the lead sent back shows in-development, also past QA and at done', () => {
  for (const state of ['security', 'done']) {
    const board = handOff(boardIn(state), [...FORWARD, 'qa-to-security'])
    handOff(board, ['security-signoff'], { result: 'clear' })
    assert.equal(statusOf(board, GOAL), PENDING, state)
    handOff(board, ['coder-to-review'])
    const request = Object.values(board.handoffs).at(-1)
    delete request.lead_ok
    assert.equal(statusOf(board, GOAL), 'testing', `${state}: undecided`)
    request.lead_ok = { by: 'agent-0000a1', at: AT }
    assert.equal(statusOf(board, GOAL), 'testing', `${state}: not reviewed`)
    delete request.lead_ok
    request.state = 'sent_back'
    assert.equal(statusOf(board, GOAL), 'in-development', `${state}: sent back`)
  }
})

test('hand-offs before the goal was reopened do not count', () => {
  const board = handOff(boardIn('qa'), [...FORWARD, 'qa-to-security', 'triage'])
  board.goals[GOAL].judged_from = Object.keys(board.handoffs).length
  assert.equal(statusOf(board, GOAL), 'ready-to-test')
  handOff(board, ['review-to-qa', 'qa-to-security'])
  assert.equal(statusOf(board, GOAL), 'qa')
})

test('only a bug goal in the backlog is triaged', () => {
  assert.equal(statusOf(boardIn('backlog', { kind: 'bug' }), GOAL), 'triaged')
  assert.equal(statusOf(boardIn('backlog', { kind: 'feature' }), GOAL), 'open')
  assert.equal(statusOf(boardIn('in_progress', { kind: 'bug' }), GOAL), 'in-development')
})

test('a done goal waits for the person; only a report with the person is held', () => {
  for (const report of [undefined, 'preparing', 'to_person', 'denied']) {
    const board = boardIn('done')
    if (report !== undefined) withReport(board, report)
    assert.equal(statusOf(board, GOAL), PENDING, report)
    assert.equal(heldByPerson(board, GOAL), report === 'to_person', report)
  }
  assert.equal(heldByPerson(withReport(boardIn('security'), 'to_person'), GOAL), false)
  const closed = withReport(boardIn('done', { closed: { by: 'client' } }), 'to_person')
  assert.equal(heldByPerson(closed, GOAL), false)
  assert.equal(heldByPerson(closed, 'goal-999999'), false)
})

test('closed is the client\'s record or signature, never done alone', () => {
  assert.equal(statusOf(boardIn('done', { closed: { by: 'client' } }), GOAL), 'closed')
  assert.equal(statusOf(boardIn('done', { signoffs: [{ step: 'client' }] }), GOAL), 'closed')
  assert.equal(statusOf(boardIn('done', { signoffs: [{ step: 'lead' }] }), GOAL), PENDING)
})

test('a policy close waits on the client until the push-ok', () => {
  const policy = { closed: { by: 'policy' } }
  assert.equal(statusOf(withReport(boardIn('done', policy), 'to_person'), GOAL), PENDING)
  assert.equal(statusOf(boardIn('done', policy), GOAL), PENDING)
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
  assert.throws(() => statusOf(boardIn('odd'), GOAL), /unknown state: odd/)
  const left = boardIn('blocked', { blocked_from: 'odd' })
  assert.throws(() => statusOf(left, GOAL), /unknown state: odd/)
})

test('a goal blocked after a send-back shows in-development', () => {
  for (const from of ['qa', 'security']) {
    const board = handOff(boardIn('blocked', { blocked_from: from }),
      [...FORWARD, 'qa-to-security', 'security-send-back'])
    assert.equal(statusOf(board, GOAL), 'in-development', from)
  }
})

test('a review request the lead sends back counts as a send-back', () => {
  const board = handOff(boardIn('security'), [...FORWARD, 'qa-to-security', 'triage'])
  handOff(board, ['coder-to-review'])
  assert.equal(statusOf(board, GOAL), 'testing')
  Object.values(board.handoffs).at(-1).state = 'sent_back'
  assert.equal(statusOf(board, GOAL), 'in-development')
  handOff(board, FORWARD)
  assert.equal(statusOf(board, GOAL), 'ready-to-test')
})

test('knownStatusOf answers undefined for an unknown state and refuses an unknown goal', () => {
  assert.equal(knownStatusOf(boardIn('odd'), GOAL), undefined)
  assert.equal(knownStatusOf(boardIn('blocked', { blocked_from: 'odd' }), GOAL), undefined)
  assert.equal(knownStatusOf(boardIn('review'), GOAL), 'testing')
  assert.throws(() => knownStatusOf(boardIn('review'), 'goal-999999'), /not on the board/)
})
