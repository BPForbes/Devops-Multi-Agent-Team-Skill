// Acceptance: identity, notices, logs and closure edges.
import assert from 'node:assert/strict'
import test from 'node:test'

import { unreadThreads } from './devops-board.mjs'
import {
  CHECK_REF, GOAL, ORCHESTRATION, PERSON, SEAT, call, clientSigns, closableGoal, makeProject,
  personCall, readBoard, readLog, refuses,
} from './devops-acceptance-fixture.mjs'

const SHA = 'a'.repeat(40)
const CHECK = [{ type: 'check', ref: CHECK_REF }]
const ROLE_CHECKED = [
  ['comment', { goal: GOAL, text: 'x' }],
  ['hours', { hours: 1 }],
  ['budget', { amount: 3 }],
  ['reassign', { agents: [SEAT.coder2] }],
  ['concern', { goal: GOAL, kind: 'found', branch: 'b', commit: SHA }],
  ['close', { goal: GOAL }],
  ['duty', { assign: true }],
]
const WORK_WORDS = new Set(['hours', 'budget', 'reassign'])

function inputFor(word, input, work) {
  return WORK_WORDS.has(word) ? { ...input, work } : input
}

test('an unbound caller is refused on every role-checked word', () => {
  const { dest, work } = makeProject()
  for (const [word, input] of ROLE_CHECKED) {
    refuses(() => call(dest, word, PERSON, inputFor(word, input, work.main)), undefined)
  }
})

test('an unbound caller with a wrong or empty token is refused', () => {
  const { dest, work } = makeProject()
  const input = { work: work.main, amount: 3 }
  refuses(() => call(dest, 'budget', PERSON, { ...input, personToken: 'nope' }))
  refuses(() => call(dest, 'budget', PERSON, { ...input, personToken: '' }))
})

test('a person token works once', () => {
  const { dest } = makeProject()
  const first = personCall(dest, 'closure', { level: 'bugs-evidenced' })
  assert.equal(first.level, 'bugs-evidenced')
  refuses(() => call(dest, 'closure', PERSON, { level: 'all' }))
})

test('a seat cannot use a person token as itself either', () => {
  const { dest } = makeProject()
  refuses(() => call(dest, 'closure', SEAT.lead, { level: 'all', personToken: 'x' }))
})

test('a typed caller or role inside the input is ignored', () => {
  const { dest, work } = makeProject()
  refuses(() => call(dest, 'budget', SEAT.coder, {
    work: work.main, amount: 3, caller: SEAT.lead, as: SEAT.lead, role: 'lead',
  }))
})

test('the BA and QA are refused hours, budget, reassign and concern', () => {
  const { dest, work } = makeProject()
  for (const who of ['ba', 'qa']) {
    refuses(() => call(dest, 'hours', SEAT[who], { work: work.main, hours: 1 }))
    refuses(() => call(dest, 'budget', SEAT[who], { work: work.main, amount: 3 }))
    refuses(() => call(dest, 'reassign', SEAT[who], {
      work: work.main, agents: [SEAT.coder2],
    }))
    refuses(() => call(dest, 'concern', SEAT[who], {
      goal: GOAL, kind: 'found', branch: 'b', commit: SHA,
    }))
  }
})

test('a refusal is logged with the word, the caller and the reason', () => {
  const { dest, work } = makeProject()
  refuses(() => call(dest, 'budget', SEAT.coder, { work: work.main, amount: 3 }))
  const last = readLog(dest).at(-1)
  assert.equal(last.word, 'budget')
  assert.equal(last.caller, SEAT.coder)
  assert.equal(last.ok, false)
  assert.ok(last.error)
})

test('the log keeps a trail of the words run, in order, with the caller', () => {
  const { dest, work } = makeProject()
  call(dest, 'budget', SEAT.lead, { work: work.main, amount: 3, unit: 'hours' })
  call(dest, 'hours', SEAT.coder, { work: work.main, hours: 1 })
  call(dest, 'comment', SEAT.ba, { goal: GOAL, text: 'hi' })
  const trail = readLog(dest).filter(e => e.ok).map(e => `${e.word}:${e.caller}`)
  assert.deepEqual(trail.slice(-3), [
    `budget:${SEAT.lead}`, `hours:${SEAT.coder}`, `comment:${SEAT.ba}`,
  ])
})

test('a comment is unread for the assignees and not for its author', () => {
  const { dest } = makeProject()
  const out = call(dest, 'comment', SEAT.lead, {
    goal: GOAL, kind: 'checkin', checkin: { status: 'ok', needs: 'seat', summary: 'nudge' },
  })
  const board = readBoard(dest)
  assert.ok(unreadThreads(board, SEAT.coder).some(t => t.thread === out.thread
    || t.id === out.thread), 'the assignee has it unread')
  assert.ok(!unreadThreads(board, SEAT.lead).some(t => t.thread === out.thread
    || t.id === out.thread), 'the author has it read')
  assert.equal(unreadThreads(board, SEAT.outsider).length, 0)
})

test('the lead is told when hours put the work over budget', () => {
  const { dest, work } = makeProject()
  call(dest, 'budget', SEAT.lead, { work: work.main, amount: 1, unit: 'hours' })
  call(dest, 'hours', SEAT.coder, { work: work.main, hours: 2 })
  const told = unreadThreads(readBoard(dest), SEAT.lead)
  assert.match(JSON.stringify(told), /over budget/i)
})

test('with no budget, work is never over budget', () => {
  const { dest, work } = makeProject()
  const out = call(dest, 'hours', SEAT.coder, { work: work.main, hours: 24 })
  assert.equal(out.over, false)
  assert.equal(out.budget ?? null, null)
})

test('after a reassign the old hours stay on the old row and new rows start empty', () => {
  const { dest, work } = makeProject()
  call(dest, 'budget', SEAT.lead, { work: work.main, amount: 1, unit: 'hours' })
  call(dest, 'hours', SEAT.coder, { work: work.main, hours: 4, note: 'old' })
  call(dest, 'reassign', SEAT.lead, {
    work: work.main, agents: [SEAT.coder3],
  })
  const board = readBoard(dest)
  assert.match(JSON.stringify(board.assignments[work.main]), /"hours":4/)
  const [fresh] = Object.entries(board.assignments)
    .filter(([id, w]) => w.goal === GOAL && w.agent === SEAT.coder3 && id !== work.other)
  assert.ok(fresh, 'the new seat has a row on the goal')
  assert.equal(call(dest, 'hours', SEAT.coder3, { work: fresh[0], hours: 1 }).logged, 1)
})


test('a level change is logged and applies only to later closes', () => {
  const { dest } = makeProject()
  closableGoal(dest, GOAL, { kind: 'bug', files: ['src/parse.test.js'] })
  refuses(() => call(dest, 'close', ORCHESTRATION, { goal: GOAL, evidence: CHECK }), /person/)
  personCall(dest, 'closure', { level: 'bugs-evidenced' })
  assert.equal(readBoard(dest).goals[GOAL].closed, undefined, 'no retroactive close')
  assert.ok(readLog(dest).some(e => e.word === 'closure' && e.ok), 'the change is logged')
  assert.equal(call(dest, 'close', ORCHESTRATION, { goal: GOAL, evidence: CHECK }).by, 'policy')
})

test('a goal the client signed before this change reads as closed', () => {
  const { dest } = makeProject()
  closableGoal(dest, GOAL, { kind: 'feature', files: ['src/parse.test.js'] })
  clientSigns(dest, GOAL)
  assert.equal(call(dest, 'status', PERSON, { goal: GOAL }).status, 'closed')
})
