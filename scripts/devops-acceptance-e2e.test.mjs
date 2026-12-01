// Acceptance: one lifecycle through the words and the board, step by step.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { completeWork, unreadThreads } from './devops-board.mjs'
import { DASHBOARD_FILE } from './devops-dashboard.mjs'
import { startLoop, recordAllocation, LOOP_FILE } from './devops-loop.mjs'
import {
  GOAL, GOAL_B, ORCHESTRATION, SEAT, call, clientSigns, closableGoal, makeProject, moveGoalTo,
  patchGoal, personCall, readBoard, readLog, refuses, setReport,
} from './devops-acceptance-fixture.mjs'
import { boardChange } from './devops-orchestrate.mjs'

const AT = '2026-02-01T00:00:00.000Z'
const CODE = ['src/parse.test.js']
const SIGNERS = ['orchestration', 'researcher', 'coder', 'reviewer', 'qa', 'security', 'ba']
const WALK = [
  [['ready'], 'open'], [['in_progress'], 'in-development'], [['review'], 'testing'],
  [['qa'], 'ready-to-test'], [['security'], 'qa'],
]

const ask = (summary, needs = 'manager') => ({ status: 'ok', needs, summary })
const statusOf = (dest, goal) => call(dest, 'status', undefined, { goal }).status

function startSprintLoop(dest) {
  const sprint = Object.keys(readBoard(dest).sprints)[0]
  const loop = recordAllocation(startLoop({ ba: SEAT.ba, at: AT }),
    { sprint, carry: {}, scopes: {}, deferred: [] })
  fs.writeFileSync(path.join(dest, LOOP_FILE), JSON.stringify(loop))
  return sprint
}

const dashboard = dest => fs.readFileSync(path.join(dest, DASHBOARD_FILE), 'utf8')

const { dest, work } = makeProject()
const sprint = startSprintLoop(dest)
let lent

test('1 advance lends the idle seat work and the dashboard shows it', () => {
  const out = call(dest, 'advance', ORCHESTRATION, {})
  assert.ok(out.busy.length > 0, `advance lent nobody: ${JSON.stringify(out)}`)
  const role = readBoard(dest).seatRoles[SEAT.idle]
  assert.ok(role.temporary, 'the idle seat holds a temporary marker')
  lent = role.temporary
  assert.match(dashboard(dest), new RegExp(SEAT.idle))
  assert.match(dashboard(dest), /temporary|on loan|Loan/i)
})

test('2 the coder goes over budget; the lead is told and reassigns a seat', () => {
  call(dest, 'budget', SEAT.lead, { work: work.main, amount: 3, unit: 'hours' })
  assert.equal(call(dest, 'hours', SEAT.coder, { work: work.main, hours: 2 }).over, false)
  const over = call(dest, 'hours', SEAT.coder, { work: work.main, hours: 2, note: 'late' })
  assert.deepEqual([over.logged, over.over], [4, true])
  assert.match(JSON.stringify(unreadThreads(readBoard(dest), SEAT.lead)), /over budget/i)
  const moved = call(dest, 'reassign', SEAT.lead, { work: work.main, agents: [SEAT.coder3] })
  assert.deepEqual(moved.released, [work.main])
  const row = readBoard(dest).assignments[work.main]
  assert.equal(row.state, 'released')
  assert.equal(row.log.reduce((sum, e) => sum + e.hours, 0), 4, 'the old hours stay on the row')
  refuses(() => call(dest, 'hours', SEAT.coder, { work: work.main, hours: 1 }))
})

test('3 the BA and QA check in and the answers share one thread', () => {
  const first = call(dest, 'comment', SEAT.ba, {
    goal: GOAL, kind: 'checkin', checkin: ask('where are we?'),
  })
  const qa = call(dest, 'comment', SEAT.qa, {
    goal: GOAL, kind: 'checkin', thread: first.thread, checkin: ask('QA waits', 'seat'),
  })
  const lead = call(dest, 'comment', SEAT.lead, {
    goal: GOAL, kind: 'checkin', thread: first.thread, checkin: ask('on track', 'none'),
  })
  const coder = call(dest, 'comment', SEAT.coder2, {
    goal: GOAL, kind: 'checkin', thread: first.thread, checkin: ask('parser done', 'none'),
  })
  assert.deepEqual([qa.thread, lead.thread, coder.thread].map(id => id === first.thread),
    [true, true, true])
  assert.equal(readBoard(dest).threads[first.thread].messages.length, 4)
  assert.ok(unreadThreads(readBoard(dest), SEAT.ba).length > 0, 'the BA has the answers unread')
})

test('4 status moves from open to ready-to-test along the board moves', () => {
  assert.equal(statusOf(dest, GOAL), 'open')
  for (const [states, status] of WALK) {
    moveGoalTo(dest, GOAL, states)
    assert.equal(statusOf(dest, GOAL), status, states.join())
  }
  patchGoal(dest, GOAL, { state: 'done' })
  assert.equal(statusOf(dest, GOAL), 'closed-pending-on-human-check')
  setReport(dest, GOAL, 'to_person')
  assert.equal(statusOf(dest, GOAL), 'closed-pending-on-human-check')
})

test('5 found-in and fixed-in are recorded; an overwrite is logged', () => {
  patchGoal(dest, GOAL_B, { kind: 'bug' })
  const base = { goal: GOAL_B, branch: 'side/one', commit: 'a'.repeat(40) }
  call(dest, 'concern', ORCHESTRATION, { ...base, kind: 'found' })
  call(dest, 'concern', ORCHESTRATION, { ...base, kind: 'fixed' })
  const second = { ...base, kind: 'fixed', branch: 'side/two', commit: 'b'.repeat(40) }
  call(dest, 'concern', ORCHESTRATION, second)
  const concerns = readBoard(dest).goals[GOAL_B].concerns
  assert.equal(concerns.fixed.branch, 'side/two')
  assert.match(JSON.stringify(concerns.log), /side\/one/)
  refuses(() => call(dest, 'concern', SEAT.lead, { ...base, kind: 'fixed' }))
})

test('6 at level all only the person closes, recorded as client', () => {
  closableGoal(dest, GOAL, { kind: 'feature', files: CODE })
  refuses(() => call(dest, 'close', ORCHESTRATION, { goal: GOAL }), /person/)
  clientSigns(dest, GOAL)
  const out = call(dest, 'close', ORCHESTRATION, { goal: GOAL })
  assert.deepEqual([out.closed, out.by, out.level], [true, 'client', 'all'])
  assert.equal(statusOf(dest, GOAL), 'closed')
})

test('7 at bugs-evidenced a bug closes by policy and the push waits', () => {
  personCall(dest, 'closure', { level: 'bugs-evidenced' })
  const { check } = closableGoal(dest, GOAL_B, { kind: 'bug', files: CODE })
  setReport(dest, GOAL_B, 'to_person')
  const evidence = [{ type: 'check', ref: check }]
  const out = call(dest, 'close', ORCHESTRATION, { goal: GOAL_B, evidence })
  assert.deepEqual([out.closed, out.by, out.level], [true, 'policy', 'bugs-evidenced'])
  const board = readBoard(dest)
  assert.equal(Object.values(board.reports).find(r => r.goal === GOAL_B).state, 'to_person')
  assert.deepEqual(board.publications, {}, 'a policy close signs nothing')
})

test('9 the lent seat returns to its role; promotion is for its stage', async () => {
  const { finishTemporary } = await import('./devops-duty.mjs')
  boardChange(dest, board => {
    board.assignments[lent.work].state = 'accepted'
    return { board: finishTemporary(board, { seat: SEAT.idle, work: lent.work, at: AT }) }
  })
  const role = readBoard(dest).seatRoles[SEAT.idle]
  assert.equal(role.temporary, undefined)
  assert.equal(role.current, lent.from, 'back in the role it came from')
  assert.equal(role.primary, 'researcher')
  assert.equal(role.history.at(-1).temporary, true)
  boardChange(dest, board => ({
    board: completeWork(board, { id: work.second, agent: SEAT.coder2, at: AT }),
  }))
  assert.equal(readBoard(dest).seatRoles[SEAT.coder2].current, 'reviewer', 'its own stage promotes')
})

test('8 the chain signs in order; a denial removes later signatures', () => {
  const sign = (role, who) => call(dest, 'publish-sign', who, { role })
  const seats = { orchestration: ORCHESTRATION, researcher: SEAT.idle, coder: SEAT.coder3,
    reviewer: SEAT.reviewer, qa: SEAT.qa, security: SEAT.security, ba: SEAT.ba }
  for (const role of SIGNERS.slice(0, 5)) assert.ok(sign(role, seats[role]).signs.length > 0, role)
  refuses(() => sign('ba', SEAT.ba), /next signature/)
  const gate = call(dest, 'publish-deny', SEAT.reviewer, { role: 'reviewer', reason: 'tests thin' })
  assert.equal(gate.next, 'reviewer')
  assert.deepEqual(gate.signs.map(s => s.role), ['orchestration', 'researcher', 'coder'])
  for (const role of SIGNERS.slice(3)) assert.ok(sign(role, seats[role]), role)
  refuses(() => call(dest, 'publish-approve', undefined, {}), /token|person/)
  const done = personCall(dest, 'publish-approve', {})
  assert.deepEqual([done.complete, done.next], [true, null])
  assert.equal(readBoard(dest).publications[sprint].denials.length, 1)
  assert.ok(readLog(dest).some(e => e.word === 'publish-deny'))
})

