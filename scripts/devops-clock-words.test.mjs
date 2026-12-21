// Acceptance: the /devops clock words on a seeded project.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  ORCHESTRATION, OTHER_TEAM, PERMISSION, SEAT, TEAM, call, makeProject, personCall, refuses,
} from './devops-acceptance-fixture.mjs'
import {
  CLOCK_FILE, JOINT, MAX_ADVANCE_TICKS, STALL_ORDER, indexOf, meetingId, meetingsOf,
} from './devops-clock.mjs'
import {
  boardChange, clockHoldRefusal, clockMeetingHeld, clockMeetingRefusal, clockTouch, inputFor,
  readBoard, readClock, stampClosedWork, virtualDayOf, wordInput, WORD_NAMES,
} from './devops-orchestrate.mjs'
import { ACTIVITY_WORDS } from './devops-meeting-gate.mjs'
import { markThinking } from './devops-effort.mjs'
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

const planningId = team => meetingId(1, { day: 1, tick: 5, kind: 'planning', team })
const capacityId = team => meetingId(1, { day: 1, tick: 1, kind: 'capacity', team })

test('clock shows day 1 tick 1, both capacity meetings due, and every seat with open work', () => {
  const { dest } = makeProject()
  const view = call(dest, 'clock', SEAT.coder)
  assert.deepEqual([view.sprint, view.day, view.tick], [1, 1, 1])
  assert.match(view.text, /^Sprint 1, day 1 of 10, tick 1 of 32 \(Mon 09:00-09:15\)$/)
  assert.deepEqual(view.due.map(m => m.kind), ['capacity', 'capacity'])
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
  refuses(() => call(dest, 'clock-report', SEAT.lead, { idle: true, ticks: 2 }), /meeting is due/)
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  refuses(() => call(dest, 'clock-report', SEAT.coder2, { work: work.main, ticks: 2 }),
    /not to you/)
  refuses(() => call(dest, 'clock-report', SEAT.coder, { work: work.main, points: 0.1 }),
    /multiple of 0.125/)
  const out = call(dest, 'clock-report', SEAT.coder, { work: work.main, points: 0.25 })
  assert.equal(out.recorded, 2)
  assert.deepEqual(out.item.start.clock, [1, 1])
})

test('a work item closed on the clock stores its actual ticks on the board, once', () => {
  const { dest, work } = makeProject()
  started(dest)
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 3 })
  assert.equal(readBoard(dest).assignments[work.main].actual, undefined, 'still open')
  call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 1, done: true })
  const { actual } = readBoard(dest).assignments[work.main]
  assert.equal(actual.ticks, 4)
  assert.deepEqual([actual.start, actual.end], [[1, 1], [1, 4]])
  assert.equal(actual.estimate, null, 'no budget was set: ticks only')
  stampClosedWork(dest, work.main)
  assert.deepEqual(readBoard(dest).assignments[work.main].actual, actual, 'the first close wins')
})

test('lockstep: the clock waits on every working seat; a slow seat comes back delayed', () => {
  const { dest, work } = makeProject()
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  for (const team of [TEAM, OTHER_TEAM]) {
    personCall(dest, 'clock-waive', { meeting: planningId(team), reason: 'test sprint' })
  }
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
    seat: SEAT.coder, kind: 'delayed', reason: third.delayed[0].fire.reason, order: STALL_ORDER,
  }])
  assert.equal(third.ba, SEAT.ba, 'the BA is named for the log')
  const [fired] = third.fired
  assert.equal(fired.seat, SEAT.coder, 'the loop fires the stalled seat at the lease limit')
  const log = readBoard(dest).fired[SEAT.coder]
  assert.equal(log.by, SEAT.ba, 'the firing is on the BA\'s payload')
  assert.equal(log.team, TEAM)
  assert.ok(log.handed.some(row => row.id === work.main && row.team === TEAM),
    'the BA log names what was handed off')
  assert.equal(readBoard(dest).seatRoles[fired.replacement].current, log.role)
})

test('a seat that asks or comments is not idle: its mark keeps it off the delayed list', () => {
  const { dest, work } = makeProject()
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  for (const team of [TEAM, OTHER_TEAM]) {
    personCall(dest, 'clock-waive', { meeting: planningId(team), reason: 'test sprint' })
  }
  call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 2 })
  for (const seat of WORKING.slice(1)) call(dest, 'clock-report', seat, { idle: true, ticks: 5 })
  clockTouch(dest, SEAT.coder)
  const asked = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 3 })
  assert.deepEqual(asked.stop.seats, [SEAT.coder])
  assert.deepEqual(asked.delayed, [], 'held 3 ticks, but active inside the last 3')
  for (const seat of WORKING.slice(1)) call(dest, 'clock-report', seat, { idle: true, ticks: 3 })
  const quiet = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  assert.deepEqual(quiet.delayed.map(d => d.seat), [SEAT.coder], '3 quiet ticks later it is listed')
})

test('meeting-brief is typed with an id, or a kind and a team; the word reads and writes nothing',
  () => {
  const { dest } = makeProject()
  const env = { DEVOPS_SEAT: SEAT.lead }
  const typed = words => inputFor(['meeting-brief', '--dest', dest, ...words], env).input
  assert.equal(typed(['meeting-aaaaaa']).id, 'meeting-aaaaaa')
  const named = typed(['daily', TEAM])
  assert.deepEqual([named.kind, named.team, named.sprint], ['daily', TEAM, undefined])
  const before = JSON.stringify(readBoard(dest))
  const brief = call(dest, 'meeting-brief', SEAT.coder, { kind: 'daily', team: TEAM })
  assert.deepEqual([brief.kind, brief.team, brief.over_budget], ['daily', TEAM, []])
  assert.equal(JSON.stringify(readBoard(dest)), before)
  assert.deepEqual(brief.open_blockers, [])
  const [work] = Object.entries(readBoard(dest).assignments)
    .find(([, row]) => row.team === TEAM && row.agent === SEAT.coder && row.state === 'accepted')
  call(dest, 'blocker-note', SEAT.coder, { work, reason: 'the API key is missing' })
  const next = call(dest, 'meeting-brief', SEAT.coder, { kind: 'daily', team: TEAM })
  assert.deepEqual(next.open_blockers.map(b => [b.item, b.state, b.by, b.reason]),
    [[work, 'noted', SEAT.coder, 'the API key is missing']])
  const unknown = { id: 'meeting-000000' }
  refuses(() => call(dest, 'meeting-brief', SEAT.coder, unknown), /unknown meeting/)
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
  assert.equal(marked, planningId('team-000001'))
  const due = call(dest, 'clock', SEAT.coder).due.map(m => m.id)
  assert.deepEqual(due, [capacityId('team-000001'), capacityId('team-000002')])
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
  assert.equal(first, planningId('team-000001'))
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
  assert.deepEqual(rolled.stop.meetings, [
    meetingId(2, { day: 1, tick: 1, kind: 'capacity', team: 'team-c10c06' }),
  ])
})

test('a meeting id of the form meeting-<6 hex> passes fencing whole, as does an old slot', () => {
  const fields = { id: 'meeting-3f9a21', meeting: 's1-d3t2-refinement-team-ab12cd' }
  assert.deepEqual(fenceFields(fields), fields)
  assert.notEqual(fenceFields({ id: 'meeting-3f9a2' }).id, 'meeting-3f9a2')
})

test('schedule words: the derived schedule, what a seat owes, and the two stored facts', () => {
  const { dest } = makeProject()
  started(dest)
  const rows = call(dest, 'schedule', SEAT.coder).schedule
  assert.ok(rows.length > 0 && rows.every(r => /^meeting-[0-9a-f]{6}$/.test(r.id)))
  const planning = call(dest, 'clock', SEAT.coder).due[0]
  assert.ok(Array.isArray(planning.users) && planning.users.includes(SEAT.lead))
  assert.deepEqual(call(dest, 'schedule-due', SEAT.coder).forward, [])
  const daily = rows.find(r => r.kind === 'daily' && r.day === 2)
  refuses(() => call(dest, 'schedule-forward', SEAT.lead, { meeting: planning.id }),
    /owes no forwarded note/)
  refuses(() => call(dest, 'schedule-skip', SEAT.coder, { meeting: daily.id, reason: 'x' }),
    /not an attendee/)
  const lead = daily.users[0]
  const skipped = call(dest, 'schedule-skip', lead, { meeting: daily.slot, reason: 'ill' })
  assert.equal(skipped.skipped, daily.id)
  assert.equal(readClock(dest).skipped[daily.id].reason, 'ill')
  assert.deepEqual(Object.keys(readClock(dest).skipped), [daily.id])
})

test('the lead whose BA attended another team owes a note and records it once', () => {
  const { dest } = makeProject()
  started(dest)
  boardChange(dest, board => {
    for (const team of [TEAM, OTHER_TEAM]) {
      board.meetings = { ...board.meetings, [`meeting-${team.slice(-6)}`]: {
        kind: 'planning', team, state: 'held', held_at: 'a', record: { businessAnalyst: SEAT.ba },
      } }
    }
    return { board }
  })
  const rows = call(dest, 'schedule', SEAT.coder).schedule
  const owed = rows.find(r => r.kind === 'daily' && r.day === 2 && r.forward !== undefined)
  assert.ok(owed, 'one of the two day 2 dailies owes a note')
  assert.deepEqual(owed.forward.due, [2, 32])
  const lead = owed.forward.by
  const file = path.join(dest, '.devops', 'clock.json')
  const clock = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...clock, now: 36 }))
  const idsOf = () => call(dest, 'schedule-due', lead).forward.map(r => r.id)
  assert.ok(idsOf().includes(owed.id))
  refuses(() => call(dest, 'schedule-forward', SEAT.coder, { meeting: owed.id }),
    /forwards the notes/)
  assert.equal(call(dest, 'schedule-forward', lead, { meeting: owed.slot }).forwarded, owed.id)
  assert.deepEqual(Object.keys(readClock(dest).forwarded), [owed.id])
  assert.ok(!idsOf().includes(owed.id))
})

test('the clock holds while the loop waits for the person or a deadlock is with the client', () => {
  const { dest } = makeProject()
  const loopFile = path.join(dest, '.devops', 'loop.json')
  fs.writeFileSync(loopFile, JSON.stringify({ state: 'running', pause: { reason: 'ask-client' } }))
  const paused = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 4 })
  assert.equal(paused.moved, 0)
  assert.equal(paused.stop.kind, 'paused')
  assert.match(paused.stop.detail, /the loop is paused \(ask-client\)/)
  fs.writeFileSync(loopFile, JSON.stringify({ state: 'satisfied', pause: null }))
  boardChange(dest, board => {
    board.deadlocks = { 'deadlock-000001': { id: 'deadlock-000001', state: 'with_client' } }
    return { board }
  })
  assert.match(call(dest, 'clock-advance', ORCHESTRATION, { ticks: 4 }).stop.detail,
    /1 deadlock question\(s\) for the client/)
  boardChange(dest, board => ({ board: { ...board, deadlocks: {} } }))
  assert.equal(call(dest, 'clock-advance', ORCHESTRATION, { ticks: 4 }).stop.kind, 'meeting')
})

test('capacity takes the leads only: a coder works ticks 1-4 while it is due and held', () => {
  const { dest, work } = makeProject()
  started(dest)
  assert.equal(clockMeetingRefusal(dest, SEAT.coder), undefined, 'a coder is not held by it')
  assert.match(clockMeetingRefusal(dest, SEAT.lead), /meeting is due/)
  const out = call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 8 })
  assert.equal(out.recorded, 4, 'the coder stops at planning, tick 5')
  assert.deepEqual(out.item.start.clock, [1, 1])
})

test('the clock stores who attended by hash, roster seats only; a stranger is dropped', () => {
  const { dest } = makeProject()
  started(dest)
  boardChange(dest, board => {
    board.meetings = { ...board.meetings, 'meeting-c10c20': {
      kind: 'capacity', team: TEAM, lead: SEAT.lead, state: 'held',
      attendees: [SEAT.lead, 'agent-999999'],
    } }
    return { board }
  })
  const marked = clockMeetingHeld(dest, 'meeting-c10c20')
  assert.equal(marked, capacityId(TEAM))
  assert.deepEqual(readClock(dest).held[marked].attended, [SEAT.lead])
})

test('log, then attend: a seat that has not reported holds the clock at the meeting start', () => {
  const { dest, work } = makeProject()
  started(dest)
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  for (const seat of WORKING.slice(1)) call(dest, 'clock-report', seat, { idle: true, ticks: 4 })
  call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 2 })
  const out = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 8 })
  assert.equal(out.moved, 2)
  assert.deepEqual(out.stop.seats, [SEAT.coder], 'planning cannot start until the coder logs')
})

test('the word path waits too: hours and clock-report refuse a seat a due meeting takes', () => {
  const { dest, work } = makeProject()
  started(dest)
  refuses(() => call(dest, 'hours', SEAT.lead, { work: work.main, hours: 1 }), /hours waits/)
  refuses(() => call(dest, 'clock-report', SEAT.lead, { idle: true, ticks: 1 }), /meeting is due/)
  const coder = call(dest, 'hours', SEAT.coder, { work: work.main, hours: 1 })
  assert.equal(coder.work, work.main, 'capacity does not take the coder')
})

test('a corrupt clock file fails closed: a gated word errors instead of passing', () => {
  const { dest, work } = makeProject()
  started(dest)
  fs.writeFileSync(path.join(dest, CLOCK_FILE), '{ not json')
  assert.throws(() => call(dest, 'hours', SEAT.coder, { work: work.main, hours: 1 }))
  fs.writeFileSync(path.join(dest, CLOCK_FILE), JSON.stringify({ now: 0, calendars: { 1: 9 } }))
  assert.throws(() => call(dest, 'hours', SEAT.coder, { work: work.main, hours: 1 }), /calendar/)
})

test('the activity mark never fails the word it follows, and marks seat hashes only', () => {
  const { dest } = makeProject()
  started(dest)
  const goal = Object.keys(readBoard(dest).goals)[0]
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  call(dest, 'comment', SEAT.coder, { goal, text: 'a question' })
  assert.equal(readClock(dest).agents[SEAT.coder].active, readClock(dest).now - 1)
  call(dest, 'comment', ORCHESTRATION, { goal, text: 'a note' })
  assert.equal(readClock(dest).agents[ORCHESTRATION], undefined, 'not a seat: no row')
  fs.writeFileSync(path.join(dest, CLOCK_FILE), '{ not json')
  const before = Object.keys(readBoard(dest).threads).length
  call(dest, 'comment', SEAT.coder, { goal, text: 'posted with a broken clock' })
  assert.equal(Object.keys(readBoard(dest).threads).length, before + 1)
})

const bookingAt = (goal, extra = {}) => ({
  team: TEAM, kind: 'daily', day: 6, tick: 32, users: [SEAT.lead, SEAT.coder], goal, ...extra,
})

test('S-06: a seat booked at day 6, tick 32 sees it due then and not at tick 31', () => {
  const { dest } = makeProject()
  started(dest)
  const [goal] = Object.keys(readBoard(dest).goals)
  const { booked } = call(dest, 'schedule-book', SEAT.lead, bookingAt(goal))
  assert.match(booked, /^meeting-[0-9a-f]{6}$/)
  const row = call(dest, 'schedule', SEAT.coder).schedule.find(r => r.id === booked)
  assert.deepEqual([row.kind, row.day, row.tick, row.users], ['daily', 6, 32,
    [SEAT.lead, SEAT.coder]])
  clockAt(dest, { sprint: 1, day: 6, tick: 31 })
  assert.equal(call(dest, 'schedule-due', SEAT.coder).attend.some(r => r.id === booked), false)
  clockAt(dest, { sprint: 1, day: 6, tick: 32 })
  assert.equal(call(dest, 'schedule-due', SEAT.coder).attend.some(r => r.id === booked), true)
  assert.match(clockMeetingRefusal(dest, SEAT.coder), new RegExp(booked), 'the gate holds it')
  const held = call(dest, 'schedule-hold', SEAT.lead, { meeting: booked })
  assert.equal(held.held, booked)
  assert.equal(call(dest, 'schedule-due', SEAT.coder).attend.some(r => r.id === booked), false)
})

test('S-06: double bookings, the past, a stranger and a non-lead booker are refused', () => {
  const { dest } = makeProject()
  started(dest)
  const [goal] = Object.keys(readBoard(dest).goals)
  call(dest, 'schedule-book', SEAT.lead, bookingAt(goal))
  refuses(() => call(dest, 'schedule-book', SEAT.lead, bookingAt(goal, { users: [SEAT.coder] })),
    /already in meeting-/)
  refuses(() => call(dest, 'schedule-book', SEAT.lead, bookingAt(goal, { day: 1, tick: 1 })),
    /never in the past|already in/)
  refuses(() => call(dest, 'schedule-book', SEAT.lead, bookingAt(goal, { tick: 30, ticks: 4 })),
    /ends inside its day/)
  refuses(() => call(dest, 'schedule-book', SEAT.lead,
    bookingAt(goal, { day: 7, users: ['agent-abcdef'] })), /not on the roster/)
  refuses(() => call(dest, 'schedule-book', SEAT.coder, bookingAt(goal, { day: 7 })))
  refuses(() => call(dest, 'schedule-book', SEAT.lead,
    bookingAt(undefined, { day: 7, work: 'work-ffffff' })), /not on the board/)
  clockAt(dest, { sprint: 1, day: 6, tick: 2 })
  refuses(() => call(dest, 'schedule-book', SEAT.lead, bookingAt(goal, { day: 6, tick: 1 })),
    /never in the past/)
})

test('S-06: the typed form of schedule-book reads kind, team, day, tick, subject and users', () => {
  assert.deepEqual(wordInput('schedule-book',
    ['refinement', TEAM, '7', '3', 'goal-3c9e41', `${SEAT.lead},${SEAT.coder}`, '2', 'with',
      OTHER_TEAM]), {
    kind: 'refinement', team: TEAM, day: 7, tick: 3, goal: 'goal-3c9e41',
    users: [SEAT.lead, SEAT.coder], ticks: 2, with: [OTHER_TEAM],
  })
})

/** The clock's last activity mark for `seat`, or undefined. */
const activeOf = (dest, seat) => readClock(dest).agents[seat]?.active

test('a typed word that asks or raises renews the lease like a comment', () => {
  const { dest } = makeProject()
  started(dest)
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  const [goal] = Object.keys(readBoard(dest).goals)
  assert.equal(activeOf(dest, SEAT.lead), undefined)
  call(dest, 'deadlock-raise', SEAT.lead, { goal, reason: 'the parser is stuck' })
  assert.equal(activeOf(dest, SEAT.lead), readClock(dest).now - 1)
})

/** The accepted work row of TEAM held by `seat`. */
const workOf = (dest, seat) => Object.entries(readBoard(dest).assignments)
  .find(([, row]) => row.team === TEAM && row.agent === seat && row.state === 'accepted')[0]

test('blocker-raise and pass-send renew the lease of the seat that types them', () => {
  const { dest } = makeProject()
  started(dest)
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  call(dest, 'blocker-raise', SEAT.lead, { team: TEAM })
  assert.equal(activeOf(dest, SEAT.lead), readClock(dest).now - 1)
  const work = workOf(dest, SEAT.coder)
  assert.equal(activeOf(dest, SEAT.coder), undefined)
  call(dest, 'pass-send', SEAT.coder, { work, kind: 'syn', ids: [work] })
  assert.equal(activeOf(dest, SEAT.coder), readClock(dest).now - 1)
})

test('the daily brief reaches the capacity preview through the word with no held record', () => {
  const { dest } = makeProject()
  boardChange(dest, board => {
    board.assignments[workOf(dest, SEAT.coder)].budget = { unit: 'points', amount: 2 }
    return { board }
  })
  const brief = call(dest, 'meeting-brief', SEAT.coder, { kind: 'daily', team: TEAM })
  assert.equal(typeof brief.chance_to_finish, 'number', 'the preview of the seats stands in')
})

test('every activity word is a word of the orchestrator', () => {
  const unknown = ACTIVITY_WORDS.filter(word => !WORD_NAMES.includes(word))
  assert.deepEqual(unknown, [], 'a renewal word that runs nothing never renews')
})

test('a turn that only thinks renews the lease through the stop hook', async () => {
  const { dest } = makeProject()
  started(dest)
  assert.equal(activeOf(dest, SEAT.coder), undefined)
  assert.equal(await markThinking(dest, { seat: SEAT.coder, active_ms: 0 }), false)
  assert.equal(activeOf(dest, SEAT.coder), undefined, 'no active time, no mark')
  assert.equal(await markThinking(dest, { seat: SEAT.coder, active_ms: 5000 }), true)
  assert.equal(activeOf(dest, SEAT.coder), readClock(dest).now - 1)
})

test('a delayed seat whose team file cannot be written does not fail the clock advance', () => {
  const { dest } = makeProject()
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  for (const team of [TEAM, OTHER_TEAM]) {
    personCall(dest, 'clock-waive', { meeting: planningId(team), reason: 'test sprint' })
  }
  const dir = path.join(dest, '.devops', 'teams')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${TEAM}.json`)
  const rows = [{ agent: SEAT.coder, roles: ['coder'] }]
  fs.writeFileSync(file, JSON.stringify({ team: TEAM, members: rows }))
  fs.mkdirSync(`${file}.lock`)
  for (const seat of WORKING.slice(1)) call(dest, 'clock-report', seat, { idle: true, ticks: 8 })
  const before = JSON.stringify(readBoard(dest))
  const outs = [3, 3, 3].map(ticks => call(dest, 'clock-advance', ORCHESTRATION, { ticks }))
  assert.ok(outs.some(out => out.delayed.length > 0), 'a seat was delayed')
  for (const out of outs.filter(each => each.delayed.length > 0)) {
    assert.equal(typeof out.presence_error, 'string')
    assert.deepEqual(out.fired, [])
  }
  const fired = JSON.parse(before).fired ?? {}
  assert.deepEqual(readBoard(dest).fired ?? {}, fired, 'no seat was minted')
})

test('helpers SEATS: the typed form reads the list, and the helper is not due then', () => {
  assert.deepEqual(wordInput('schedule-book', ['daily', TEAM, '6', '32', 'goal-3c9e41',
    SEAT.lead, 'helpers', SEAT.otherLead]).helpers, [SEAT.otherLead])
  const { dest } = makeProject()
  started(dest)
  const [goal] = Object.keys(readBoard(dest).goals)
  const input = bookingAt(goal, { users: [SEAT.lead], helpers: [SEAT.otherLead] })
  const { booked } = call(dest, 'schedule-book', SEAT.lead, input)
  const row = call(dest, 'schedule', SEAT.lead).schedule.find(r => r.id === booked)
  assert.deepEqual([row.users, row.required], [[SEAT.lead], [SEAT.lead]])
  clockAt(dest, { sprint: 1, day: 6, tick: 32 })
  const due = call(dest, 'schedule-due', SEAT.otherLead).attend
  assert.equal(due.some(r => r.id === booked), false, 'the helper owes no attendance')
  refuses(() => call(dest, 'schedule-hold', SEAT.otherLead, { meeting: booked }),
    /neither booked nor attends/)
  assert.equal(call(dest, 'schedule-due', SEAT.lead).attend.some(r => r.id === booked), true)
})

test('a helper from the booking team itself is refused', () => {
  const { dest } = makeProject()
  started(dest)
  const [goal] = Object.keys(readBoard(dest).goals)
  refuses(() => call(dest, 'schedule-book', SEAT.lead,
    bookingAt(goal, { users: [SEAT.lead], helpers: [SEAT.coder] })), /not a helper/)
})

test('schedule-book optional words read in every order, with and without TICKS', () => {
  const base = ['daily', TEAM, '6', '32', 'goal-3c9e41', SEAT.lead]
  const read = (...rest) => wordInput('schedule-book', [...base, ...rest])
  const pick = input => [input.ticks, input.with, input.helpers]
  const other = [OTHER_TEAM]
  const help = [SEAT.otherLead]
  assert.deepEqual(pick(read()), [undefined, undefined, undefined])
  assert.deepEqual(pick(read('2')), [2, undefined, undefined])
  assert.deepEqual(pick(read('with', OTHER_TEAM)), [undefined, other, undefined])
  assert.deepEqual(pick(read('helpers', SEAT.otherLead)), [undefined, undefined, help])
  assert.deepEqual(pick(read('with', OTHER_TEAM, 'helpers', SEAT.otherLead)),
    [undefined, other, help])
  assert.deepEqual(pick(read('2', 'with', OTHER_TEAM, 'helpers', SEAT.otherLead)),
    [2, other, help])
  assert.deepEqual(pick(read('2', 'helpers', SEAT.otherLead)), [2, undefined, help])
})

/** Puts a board meeting of TEAM on the board, or updates it. */
function boardMeeting(dest, id, more) {
  boardChange(dest, board => {
    board.meetings = { ...board.meetings, [id]: {
      kind: 'planning', team: TEAM, lead: SEAT.lead, state: 'scheduled', ...more,
    } }
    return { board }
  })
}

test('S-09: planning is held early only once each working attendee logged up to it', () => {
  const { dest, work } = makeProject()
  started(dest)
  boardMeeting(dest, 'meeting-e09001', { kind: 'capacity' })
  boardMeeting(dest, 'meeting-e09002')
  const attendees = [SEAT.lead, SEAT.coder]
  assert.equal(clockHoldRefusal(dest, 'meeting-e09001', attendees), undefined, 'it is due')
  boardMeeting(dest, 'meeting-e09001', { kind: 'capacity', state: 'held' })
  clockMeetingHeld(dest, 'meeting-e09001')
  const early = clockHoldRefusal(dest, 'meeting-e09002', attendees)
  assert.match(early, new RegExp(`${SEAT.coder} log work up to it first`))
  assert.ok(!early.includes(SEAT.lead), 'capacity covers the lead for ticks 1-4')
  call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 4 })
  assert.equal(clockHoldRefusal(dest, 'meeting-e09002', attendees), undefined, 'no deadlock')
})

test('S-13: a second refinement in week 1 does not spend week 2, even on a late retry', () => {
  const { dest } = makeProject()
  started(dest)
  const refine = { kind: 'refinement', state: 'held', virtual_day: virtualDayOf(dest) }
  const week = day => meetingId(1, { day, tick: 2, kind: 'refinement', team: TEAM })
  boardMeeting(dest, 'meeting-e13001', refine)
  boardMeeting(dest, 'meeting-e13002', refine)
  assert.equal(clockMeetingHeld(dest, 'meeting-e13001'), week(3))
  assert.equal(clockMeetingHeld(dest, 'meeting-e13002'), undefined)
  clockAt(dest, { sprint: 1, day: 8, tick: 1 })
  assert.equal(clockMeetingHeld(dest, 'meeting-e13002'), undefined, 'held in week 1')
  boardMeeting(dest, 'meeting-e13003', { ...refine, virtual_day: virtualDayOf(dest) })
  assert.equal(clockMeetingHeld(dest, 'meeting-e13003'), week(8))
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
