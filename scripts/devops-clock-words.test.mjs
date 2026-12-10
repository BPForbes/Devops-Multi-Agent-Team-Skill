// Acceptance: the /devops clock words on a seeded project.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ORCHESTRATION, PERMISSION, SEAT, TEAM, call, makeProject, personCall, refuses,
} from './devops-acceptance-fixture.mjs'
import { JOINT, meetingId } from './devops-clock.mjs'
import { boardChange, clockMeetingHeld, clockMeetingRefusal } from './devops-orchestrate.mjs'
import { fenceFields } from './devops-untrusted.mjs'

const WORKING = [SEAT.coder, SEAT.coder2, SEAT.coder3, SEAT.qa, SEAT.reviewer, SEAT.security]

test('clock shows day 1 tick 1, both plannings due, and every seat with open work', () => {
  const { dest } = makeProject()
  const view = call(dest, 'clock', SEAT.coder)
  assert.deepEqual([view.sprint, view.day, view.tick], [1, 1, 1])
  assert.match(view.text, /^Sprint 1, day 1 of 10, tick 1 of 32 \(Mon 09:00-09:15\)$/)
  assert.deepEqual(view.due.map(m => m.kind), ['planning', 'planning'])
  assert.deepEqual(view.waiting_on, [...WORKING].sort())
  assert.ok(!view.waiting_on.includes(SEAT.idle), 'a seat with only finished work is idle')
})

test('only Orchestration moves the clock, and it stops at a due meeting', () => {
  const { dest } = makeProject()
  refuses(() => call(dest, 'clock-advance', SEAT.coder), PERMISSION)
  refuses(() => call(dest, 'clock-advance', SEAT.lead), PERMISSION)
  const out = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 4 })
  assert.equal(out.moved, 0)
  assert.equal(out.stop.kind, 'meeting')
  assert.equal(out.stop.meetings.length, 2)
})

test('a seat reports only on its own work, and not while a meeting is due', () => {
  const { dest, work } = makeProject()
  refuses(() => call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 2 }),
    /meeting is due/)
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  refuses(() => call(dest, 'clock-report', SEAT.coder2, { work: work.main, ticks: 2 }),
    /not to you/)
  refuses(() => call(dest, 'clock-report', SEAT.coder, { work: work.main, points: 0.1 }),
    /multiple of 0.125/)
  const out = call(dest, 'clock-report', SEAT.coder, { work: work.main, points: 0.25 })
  assert.equal(out.recorded, 2)
  assert.deepEqual(out.item.start.clock, [1, 1])
})

test('lockstep: the clock waits on every working seat; a slow seat comes back delayed', () => {
  const { dest, work } = makeProject()
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  for (const seat of WORKING.slice(1)) call(dest, 'clock-report', seat, { idle: true, ticks: 3 })
  call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 2 })
  const held = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 3 })
  assert.equal(held.moved, 2, 'the coder finished two ticks')
  assert.deepEqual(held.stop.seats, [SEAT.coder])
  call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  const third = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  assert.deepEqual(third.delayed.map(d => d.fire), [{
    seat: SEAT.coder, kind: 'delayed', reason: third.delayed[0].fire.reason,
  }])
  assert.equal(third.ba, SEAT.ba, 'the BA is named to send the fire')
})

test('the person waives, joins and leaves; these words are theirs alone', () => {
  const { dest } = makeProject()
  refuses(() => call(dest, 'clock-waive', SEAT.lead, { meeting: 'due', reason: 'x' }), PERMISSION)
  refuses(() => call(dest, 'clock-waive', ORCHESTRATION, { meeting: 'due', reason: 'x' }),
    PERMISSION)
  const first = call(dest, 'clock', SEAT.coder).due[0].id
  const joined = personCall(dest, 'clock-join', { meeting: first })
  assert.equal(joined.joined, first)
  assert.equal(call(dest, 'clock', SEAT.coder).person_in, first)
  personCall(dest, 'clock-leave')
  assert.equal(call(dest, 'clock', SEAT.coder).person_in, null)
})

test('a lead holding the board meeting marks the clock meeting held', () => {
  const { dest } = makeProject()
  boardChange(dest, board => {
    board.meetings = { ...board.meetings, 'meeting-c10c00': {
      kind: 'planning', team: TEAM, lead: SEAT.lead, state: 'held',
    } }
    return { board }
  })
  const marked = clockMeetingHeld(dest, 'meeting-c10c00')
  assert.equal(marked, 's1-d1t1-planning-team-000001')
  const due = call(dest, 'clock', SEAT.coder).due.map(m => m.id)
  assert.deepEqual(due, ['s1-d1t1-planning-team-000002'])
  assert.equal(clockMeetingHeld(dest, 'meeting-unknown'), undefined)
})

test('new work waits for a due meeting only once the clock has been started', () => {
  const { dest } = makeProject()
  assert.equal(clockMeetingRefusal(dest), undefined, 'a project without a clock is not gated')
  call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  assert.match(clockMeetingRefusal(dest), /meeting is due .*clock-waive due REASON/)
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  assert.equal(clockMeetingRefusal(dest), undefined)
})

test('meeting ids pass through fenced output whole, so a seat can join or waive by id', () => {
  const ids = [meetingId(1, { day: 3, tick: 2, kind: 'refinement', team: 'team-ab12cd' }),
    meetingId(2, { day: 10, tick: 4, kind: 'review', team: JOINT })]
  for (const id of ids) assert.deepEqual(fenceFields({ id, meeting: id }), { id, meeting: id })
  assert.notEqual(fenceFields({ id: 's1-d3t2-party-team-ab12cd' }).id, 's1-d3t2-party-team-ab12cd')
})
