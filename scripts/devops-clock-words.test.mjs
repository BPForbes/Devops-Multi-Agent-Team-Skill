// Acceptance: the /devops clock words on a seeded project.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  ORCHESTRATION, OTHER_TEAM, PERMISSION, SEAT, TEAM, call, makeProject, personCall, refuses,
} from './devops-acceptance-fixture.mjs'
import {
  CLOCK_FILE, JOINT, MAX_ADVANCE_TICKS, indexOf, meetingId, meetingsOf,
} from './devops-clock.mjs'
import {
  boardChange, clockMeetingHeld, clockMeetingRefusal, readBoard, readClock,
} from './devops-orchestrate.mjs'
import { fenceFields } from './devops-untrusted.mjs'

/** Puts a held planning of TEAM on the board, as meeting_hold leaves it. */
function holdPlanning(dest, id) {
  boardChange(dest, board => {
    board.meetings = { ...board.meetings, [id]: {
      kind: 'planning', team: TEAM, lead: SEAT.lead, state: 'held',
    } }
    return { board }
  })
}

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

/** Starts the clock: the first clock_advance writes the clock file (it stops at planning). */
const started = dest => call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })

test('a seat reports only on its own work, and not while a meeting is due', () => {
  const { dest, work } = makeProject()
  started(dest)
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
  assert.deepEqual(held.delayed, [])
  const again = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  assert.deepEqual(again.delayed, [], 'a blocked call that moves nothing fires no one')
  for (const seat of WORKING.slice(1)) call(dest, 'clock-report', seat, { idle: true, ticks: 2 })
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
  started(dest)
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

test('a project with no clock file keeps none: meeting_hold and clock_report write nothing', () => {
  const { dest, work } = makeProject()
  const file = path.join(dest, CLOCK_FILE)
  assert.equal(call(dest, 'clock', SEAT.coder).started, false)
  holdPlanning(dest, 'meeting-c10c01')
  assert.equal(clockMeetingHeld(dest, 'meeting-c10c01'), undefined)
  const out = call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 2 })
  assert.deepEqual(out, { skipped: 'no clock' })
  assert.equal(fs.existsSync(file), false)
  assert.equal(clockMeetingRefusal(dest), undefined)
})

test('clock_advance refuses more than one sprint of ticks at the shared entry point', () => {
  const { dest } = makeProject()
  refuses(() => call(dest, 'clock-advance', ORCHESTRATION, { ticks: MAX_ADVANCE_TICKS + 1 }),
    /ticks is a whole number from 1 to/)
})

test('marking a board meeting twice marks the clock once, so a retry is safe', () => {
  const { dest } = makeProject()
  started(dest)
  holdPlanning(dest, 'meeting-c10c02')
  const first = clockMeetingHeld(dest, 'meeting-c10c02')
  assert.equal(first, 's1-d1t1-planning-team-000001')
  assert.equal(clockMeetingHeld(dest, 'meeting-c10c02'), first)
  const held = Object.keys(readClock(dest).held)
  assert.deepEqual(held, [first])
})

test('the final retro closing its sprint still marks its clock meeting', () => {
  const { dest } = makeProject()
  started(dest)
  boardChange(dest, board => {
    const sprint = Object.keys(board.allocations)[0]
    board.sprints[sprint].status = 'closed'
    board.meetings = { ...board.meetings, 'meeting-c10c03': {
      sprint, kind: 'retro', team: TEAM, lead: SEAT.lead, state: 'held',
    } }
    return { board }
  })
  const marked = clockMeetingHeld(dest, 'meeting-c10c03')
  assert.equal(marked, meetingId(1, { day: 10, tick: 10, kind: 'retro', team: TEAM }))
})

test('a sprint allocated after day 1 tick 1 waits for the next virtual sprint', () => {
  const { dest } = makeProject()
  started(dest)
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  boardChange(dest, board => {
    for (const row of Object.values(board.sprints)) row.status = 'closed'
    return { board }
  })
  for (const seat of WORKING) call(dest, 'clock-report', seat, { idle: true, ticks: 1 })
  assert.equal(call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 }).moved, 1)
  boardChange(dest, board => {
    board.sprints['sprint-c10c04'] = { status: 'open', goals: [] }
    board.allocations['sprint-c10c04'] = { teams: [{ team: 'team-c10c04' }] }
    return { board }
  })
  assert.equal(readBoard(dest).sprints['sprint-c10c04'].clock_sprint, 2)
  assert.equal(clockMeetingRefusal(dest), undefined, 'no past meeting is handed to the new team')
})

/** Puts the clock at `at` with every meeting before it waived, as a sprint that ran there. */
function clockAt(dest, at) {
  const state = readClock(dest)
  state.now = indexOf(at)
  for (const m of meetingsOf(state, [TEAM, OTHER_TEAM])) {
    if (m.start < state.now) state.waived[m.id] = { by: 'client', reason: 'test', at: 't' }
  }
  fs.writeFileSync(path.join(dest, CLOCK_FILE), JSON.stringify(state))
}

test('the retros that close a sprint keep its calendar: their ticks pass, then rollover '
  + 'hands the clock to the next sprint\'s teams', () => {
  const { dest } = makeProject()
  started(dest)
  clockAt(dest, { sprint: 1, day: 10, tick: 10 })
  boardChange(dest, board => {
    board.sprints['sprint-c10c06'] = { status: 'open', goals: [] }
    board.allocations['sprint-c10c06'] = { teams: [{ team: 'team-c10c06' }] }
    return { board }
  })
  boardChange(dest, board => {
    const sprint = Object.keys(board.allocations)[0]
    board.sprints[sprint].status = 'closed'
    for (const [id, team] of [['meeting-c10c05', TEAM], ['meeting-c10c15', OTHER_TEAM]]) {
      board.meetings[id] = { sprint, kind: 'retro', team, lead: SEAT.lead, state: 'held' }
    }
    return { board }
  })
  clockMeetingHeld(dest, 'meeting-c10c05')
  clockMeetingHeld(dest, 'meeting-c10c15')
  const retro = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 6 })
  assert.equal(retro.moved, 6, 'the held retro\'s six ticks pass without lockstep')
  const rest = indexOf({ sprint: 2, day: 1, tick: 1 }) - readClock(dest).now
  for (const seat of WORKING) call(dest, 'clock-report', seat, { idle: true, ticks: rest })
  const rolled = call(dest, 'clock-advance', ORCHESTRATION, { ticks: rest + 8 })
  assert.equal(rolled.moved, rest, 'it stops at the new sprint\'s first meeting')
  assert.equal(rolled.stop.kind, 'meeting')
  assert.deepEqual(rolled.stop.meetings, ['s2-d1t1-planning-team-c10c06'])
})

// S-04: the rollover notes every open item on the board, reported or not.
test('the rollover carries open work never reported, and none closed with no done report', () => {
  const { dest, work } = makeProject()
  started(dest)
  clockAt(dest, { sprint: 1, day: 10, tick: 32 })
  call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 1 })
  boardChange(dest, board => {
    Object.assign(board.assignments[work.main], { state: 'done' })
    return { board }
  })
  const open = Object.entries(readBoard(dest).assignments)
    .filter(([, row]) => row.state === 'assigned' || row.state === 'accepted')
  for (const seat of WORKING) call(dest, 'clock-report', seat, { idle: true, ticks: 1 })
  const out = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  assert.equal(out.moved, 1)
  assert.ok(open.length > 0)
  assert.deepEqual(out.carry.map(i => i.work).sort(), open.map(([id]) => id).sort())
  assert.ok(out.carry.every(i => i.ticks === 0 && i.seat !== undefined))
  assert.deepEqual(readClock(dest).carried[0].items, out.carry)
})
