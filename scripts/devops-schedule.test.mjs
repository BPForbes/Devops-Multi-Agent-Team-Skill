import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CLOCK_CONFIG, JOINT, factFor, indexOf, initialClock, isMeeting, join, markHeld, meetingId,
  meetingSlot, meetingsOf, migratedKey, normalizeClock, sprintCalendar, waive,
} from './devops-clock.mjs'
import { MEETING_RULES } from './devops-meeting-rules.mjs'
import {
  recordForward, recordSkip, rosterOf, scheduleView,
} from './devops-schedule.mjs'

const TEAMS = ['team-aaaaaa', 'team-bbbbbb']
const THREE = [...TEAMS, 'team-cccccc']
const SHARED = { ba: 'agent-ba0001', qa: 'agent-qa0001' }

/** One BA and one QA for every team; a lead each. */
const sharedRoster = teams => ({
  lead: Object.fromEntries(teams.map((t, i) => [t, `agent-lead0${i}`])),
  ba: Object.fromEntries(teams.map(t => [t, SHARED.ba])),
  qa: Object.fromEntries(teams.map(t => [t, SHARED.qa])),
})
const view = (teams, state = initialClock()) =>
  scheduleView(state, { teams, roster: sharedRoster(teams) })
const rowIn = (rows, kind, team, day) =>
  rows.find(r => r.kind === kind && r.team === team && r.day === day)

test('ids are meeting- and 6 hex of the slot, stable and unique; the slot is the old id', () => {
  const rows = meetingsOf(initialClock(), THREE)
  const ids = rows.map(r => r.id)
  assert.ok(ids.every(id => /^meeting-[0-9a-f]{6}$/.test(id)))
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(meetingsOf(initialClock(), THREE).map(r => r.id), ids)
  const row = rowIn(rows, 'refinement', TEAMS[0], 3)
  assert.equal(row.slot, `s1-d3t2-refinement-${TEAMS[0]}`)
  assert.equal(row.slot, meetingSlot(1, row))
  assert.equal(row.id, meetingId(1, row))
})

test('a slot with meeting- in front names its row and finds its stored fact', () => {
  const state = initialClock()
  const row = rowIn(meetingsOf(state, THREE), 'refinement', TEAMS[0], 3)
  const migrated = migratedKey(row.slot)
  assert.equal(migrated, `meeting-s1-d3t2-refinement-${TEAMS[0]}`)
  assert.ok(isMeeting(row, migrated) && isMeeting(row, row.slot) && isMeeting(row, row.id))
  assert.ok(!isMeeting(row, 'meeting-s1-d3t2-refinement-team-000000'))
  const fact = { by: 'lead', at: 't', clock: 0 }
  assert.deepEqual(factFor({ [migrated]: fact }, row), fact)
  const held = meetingsOf({ ...state, held: { [migrated]: fact } }, THREE)
  assert.equal(held.find(r => r.id === row.id).status, 'held')
})

test('the rule table places every kind; nothing in the calendar is outside it', () => {
  const rows = sprintCalendar(TEAMS)
  assert.deepEqual([...new Set(rows.map(r => r.kind))].sort(), Object.keys(MEETING_RULES).sort())
  assert.equal(rows.filter(r => r.kind === 'review').length, 1)
  assert.equal(rows.filter(r => r.kind === 'daily').length, 10 * TEAMS.length)
})

const LEGACY_CLOCK = JSON.stringify({
  version: 1, now: 20, agents: {}, items: {}, human: null, carried: [], log: [],
  held: {
    's1-d1t1-planning-team-aaaaaa': { by: 'lead', at: 't', clock: 0 },
    's1-d1t17-daily-team-aaaaaa': { by: 'lead', at: 't', clock: 17 },
  },
  waived: { 's1-d1t1-planning-team-bbbbbb': { by: 'client', reason: 'r', at: 't' } },
})

test('a sprint 1 clock.json with slot keys still reads as held and waived', () => {
  const state = normalizeClock(JSON.parse(LEGACY_CLOCK))
  assert.deepEqual([state.skipped, state.forwarded], [{}, {}])
  const status = Object.fromEntries(meetingsOf(state, TEAMS).map(m => [m.slot, m.status]))
  assert.equal(status['s1-d1t1-planning-team-aaaaaa'], 'held')
  assert.equal(status['s1-d1t17-daily-team-aaaaaa'], 'held')
  assert.equal(status['s1-d1t1-planning-team-bbbbbb'], 'waived')
  assert.equal(status['s1-d1t17-daily-team-bbbbbb'], 'due')
})

test('hold, waive and join take either key and write the id; both keys count once', () => {
  const state = normalizeClock(JSON.parse(LEGACY_CLOCK))
  const daily = rowIn(meetingsOf(state, TEAMS), 'daily', TEAMS[1], 1)
  const bySlot = waive(state, { teams: TEAMS, meeting: daily.slot, reason: 'r', at: 't' })
  assert.deepEqual(bySlot.waived, [daily.id])
  assert.ok(daily.id in bySlot.state.waived && !(daily.slot in bySlot.state.waived))
  assert.equal(join(state, { teams: TEAMS, meeting: daily.id, at: 't' }).state.human.meeting,
    daily.id)
  assert.equal(join(state, { teams: TEAMS, meeting: daily.slot, at: 't' }).state.human.meeting,
    daily.id)
  const held = markHeld(state, { teams: TEAMS, kind: 'daily', team: TEAMS[1], by: 'l', at: 't' })
  assert.equal(held.meeting, daily.id)
  const both = { ...held.state, held: { ...held.state.held, [daily.slot]: { by: 'x', at: 't' } } }
  const rows = meetingsOf(both, TEAMS).filter(m => m.status === 'held')
  assert.equal(rows.filter(m => m.id === daily.id).length, 1)
})

/** Every (seat, window) pair a schedule books, to look for overlaps. */
function bookings(rows) {
  return rows.flatMap(row => row.users.map(seat => ({ seat, row })))
}

for (const teams of [TEAMS, THREE]) {
  test(`${teams.length} teams: the BA and QA are never double booked in a sprint`, () => {
    const booked = bookings(view(teams)).filter(b => Object.values(SHARED).includes(b.seat))
    for (const a of booked) {
      for (const b of booked) {
        if (a === b || a.seat !== b.seat || a.row.day !== b.row.day) continue
        const clash = a.row.tick < b.row.tick + b.row.ticks && b.row.tick < a.row.tick + a.row.ticks
        assert.equal(clash, false, `${a.seat}: ${a.row.slot} overlaps ${b.row.slot}`)
      }
    }
  })
}

test('one team per window gets the BA; the others owe a note due by tick 32', () => {
  const rows = view(TEAMS)
  const first = rowIn(rows, 'daily', TEAMS[0], 1)
  const second = rowIn(rows, 'daily', TEAMS[1], 1)
  assert.ok(first.users.includes(SHARED.ba) && first.forward === undefined)
  assert.ok(!second.users.includes(SHARED.ba))
  assert.deepEqual(second.forward, {
    by: 'agent-lead01', to: [SHARED.ba, SHARED.qa], due: [1, 32], status: 'pending',
  })
  const dayTwo = rows.filter(r => r.kind === 'daily' && r.day === 2)
  assert.deepEqual(dayTwo.map(r => r.users.includes(SHARED.ba)), [false, true])
  assert.deepEqual(rows.filter(r => r.kind === 'daily' && r.day === 3)
    .map(r => r.users.includes(SHARED.ba)), [true, false])
})

test('dailies of every team share tick 1 from day 2; QA attends one and the rest forward', () => {
  const rows = view(THREE).filter(r => r.kind === 'daily' && r.day > 1)
  assert.ok(rows.every(r => r.tick === 1))
  for (let day = 2; day <= 10; day += 1) {
    const today = rows.filter(r => r.day === day)
    assert.equal(today.filter(r => r.users.includes(SHARED.qa)).length, 1)
    assert.equal(today.filter(r => r.forward !== undefined).length, THREE.length - 1)
  }
})

test('the joint review has both seats and owes no note', () => {
  const review = view(THREE).find(r => r.kind === 'review')
  assert.equal(review.team, JOINT)
  assert.ok(review.users.includes(SHARED.ba) && review.users.includes(SHARED.qa))
  assert.equal(review.forward, undefined)
  assert.deepEqual(review.teams, THREE)
})

test('separate BAs and QAs per team conflict with nobody: no notes are owed', () => {
  const roster = sharedRoster(TEAMS)
  roster.ba = { [TEAMS[0]]: 'agent-ba0001', [TEAMS[1]]: 'agent-ba0002' }
  roster.qa = { [TEAMS[0]]: 'agent-qa0001', [TEAMS[1]]: 'agent-qa0002' }
  const rows = scheduleView(initialClock(), { teams: TEAMS, roster })
  assert.ok(rows.every(r => r.forward === undefined))
})

test('a forwarded note is stored once, by the lead, and clears the overdue flag', () => {
  let state = initialClock()
  const second = rowIn(view(TEAMS, state), 'daily', TEAMS[1], 1)
  assert.throws(() => recordForward(state, {
    rows: view(TEAMS, state), meeting: second.slot, by: 'agent-lead00', at: 't',
  }), /only agent-lead01/)
  state = { ...state, now: 33 }
  assert.equal(rowIn(view(TEAMS, state), 'daily', TEAMS[1], 1).forward.status, 'overdue')
  const sent = recordForward(state, {
    rows: view(TEAMS, state), meeting: second.slot, by: 'agent-lead01', at: 't',
  })
  assert.equal(sent.meeting, second.id)
  assert.deepEqual(sent.state.forwarded[second.id],
    { by: 'agent-lead01', to: [SHARED.ba, SHARED.qa], day: 2, tick: 2, at: 't' })
  assert.equal(rowIn(view(TEAMS, sent.state), 'daily', TEAMS[1], 1).forward.status, 'sent')
  assert.throws(() => recordForward(state, {
    rows: view(TEAMS, state), meeting: rowIn(view(TEAMS), 'daily', TEAMS[0], 1).id,
    by: 'agent-lead00', at: 't',
  }), /owes no forwarded note/)
})

test('a skip is stored with its reason and drops the attendee from the row', () => {
  const state = initialClock()
  const first = rowIn(view(TEAMS, state), 'daily', TEAMS[0], 1)
  assert.throws(() => recordSkip(state, {
    rows: view(TEAMS, state), meeting: first.id, by: 'agent-stranger', reason: 'r', at: 't',
  }), /not an attendee/)
  assert.throws(() => recordSkip(state, {
    rows: view(TEAMS, state), meeting: first.id, by: SHARED.ba, reason: ' ', at: 't',
  }), /says why/)
  const out = recordSkip(state, {
    rows: view(TEAMS, state), meeting: first.id, by: SHARED.ba, reason: 'ill', at: 't',
  })
  assert.deepEqual(out.state.skipped[first.id], { by: SHARED.ba, reason: 'ill', at: 't' })
  const after = rowIn(view(TEAMS, out.state), 'daily', TEAMS[0], 1)
  assert.ok(!after.users.includes(SHARED.ba))
  assert.equal(after.skipped.reason, 'ill')
})

test('rosterOf reads leads, BA and QA from the board and the team member rows', () => {
  const board = {
    allocations: { sprint: { teams: [{ team: TEAMS[0], lead: 'agent-lead00' }] } },
    meetings: { m: {
      team: TEAMS[0], kind: 'planning', state: 'held', held_at: 'a',
      record: { businessAnalyst: 'agent-ba0001' },
    } },
  }
  const rowsOf = () => [
    { agent: 'agent-qa0001', roles: ['qa'] }, { agent: 'agent-x00001', role: 'coder' },
  ]
  assert.deepEqual(rosterOf(board, [TEAMS[0]], { rowsOf }), {
    lead: { [TEAMS[0]]: 'agent-lead00' }, ba: { [TEAMS[0]]: 'agent-ba0001' },
    qa: { [TEAMS[0]]: 'agent-qa0001' },
  })
  assert.deepEqual(CLOCK_CONFIG.daysPerSprint, 10)
})

test('planning, refinement and retro keep today\'s behaviour: no BA seat, no note', () => {
  const rows = view(THREE).filter(r => ['planning', 'refinement', 'retro'].includes(r.kind))
  assert.ok(rows.length > 0)
  assert.ok(rows.every(r => r.forward === undefined && !r.users.includes(SHARED.ba)))
  assert.deepEqual(rows.filter(r => r.kind === 'planning').map(r => r.tick), [5, 5, 5])
})

test('capacity: each lead holds its own; one BA sits in one, the other leads forward', () => {
  const rows = view(THREE).filter(r => r.kind === 'capacity')
  assert.deepEqual(rows.map(r => [r.day, r.tick, r.ticks, r.leadsOnly]),
    THREE.map(() => [1, 1, 4, true]))
  assert.ok(rows.every((r, i) => r.users.includes(`agent-lead0${i}`)))
  assert.ok(rows.every(r => !r.users.includes(SHARED.qa)), 'the QA is not wanted at capacity')
  assert.equal(rows.filter(r => r.users.includes(SHARED.ba)).length, 1)
  assert.equal(rows.filter(r => r.forward !== undefined).length, THREE.length - 1)
})

test('skipped and forwarded facts read by the old slot key too, and are written by id', () => {
  const rows = view(TEAMS)
  const daily = rowIn(rows, 'daily', TEAMS[1], 1)
  const legacy = { ...initialClock(), now: 33,
    forwarded: { [daily.slot]: { by: 'agent-lead01', to: [SHARED.ba], day: 1, tick: 20, at: 't' } },
    skipped: { [daily.slot]: { by: SHARED.qa, reason: 'r', at: 't' } } }
  const after = rowIn(view(TEAMS, legacy), 'daily', TEAMS[1], 1)
  assert.equal(after.forward.status, 'sent')
  assert.equal(after.skipped.by, SHARED.qa)
  const fresh = recordSkip(initialClock(), {
    rows, meeting: daily.slot, by: 'agent-lead01', reason: 'r', at: 't',
  })
  assert.ok(daily.id in fresh.state.skipped && !(daily.slot in fresh.state.skipped))
})

test('an in-flight human.meeting stored as a slot is read as the id', () => {
  const slot = 's1-d1t1-planning-team-aaaaaa'
  const state = normalizeClock({
    ...initialClock(), calendars: { 1: 1 }, human: { meeting: slot, since: 0, at: 't' },
  })
  const row = meetingsOf(state, TEAMS).find(m => m.slot === slot)
  assert.equal(state.human.meeting, row.id)
})

test('D1: a live sprint 1 clock.json keeps its calendar; sprint 2 opens with capacity', () => {
  const live = JSON.parse(LEGACY_CLOCK)
  const state = normalizeClock(live)
  assert.deepEqual(state.calendars, { 1: 1 })
  const rows = meetingsOf(state, TEAMS)
  assert.equal(rows.filter(m => m.kind === 'capacity').length, 0)
  assert.equal(rowIn(rows, 'planning', TEAMS[0], 1).status, 'held')
  const next = { ...state, now: indexOf({ sprint: 2, day: 1, tick: 1 }) }
  const due = meetingsOf(next, TEAMS).filter(m => m.status === 'due')
  assert.deepEqual(due.map(m => m.kind), ['capacity', 'capacity'])
  const fresh = normalizeClock({ ...live, now: 0, held: {}, waived: {} })
  assert.deepEqual(fresh.calendars, { 1: 2 }, 'a clock not yet started takes the new calendar')
  const later = normalizeClock({ ...state, now: indexOf({ sprint: 2, day: 1, tick: 1 }) })
  assert.deepEqual(later.calendars, { 1: 1, 2: 2 }, 'each sprint is stamped as it is read')
})

test('D1: clock.json calendars fail closed on anything but a known version', () => {
  for (const calendars of [[], null, 'x', { 1: 3 }, { 0: 1 }, { x: 2 }, { 1: '1' }]) {
    assert.throws(() => normalizeClock({ ...initialClock(), calendars }), /calendar/)
  }
  assert.deepEqual(normalizeClock({ ...initialClock(), calendars: { 3: 2 } }).calendars,
    { 1: 2, 3: 2 })
})

test('clock.json held fails closed: a fact is a record, attended a list of seat hashes', () => {
  const bad = [[], { m: 'x' }, { m: { attended: 'agent-aaaaaa' } }, { m: { attended: ['root'] } }]
  for (const held of bad) {
    assert.throws(() => normalizeClock({ ...initialClock(), held }), /clock.json held/)
  }
  const good = { m: { by: 'agent-aaaaaa', attended: ['agent-aaaaaa'] } }
  assert.deepEqual(normalizeClock({ ...initialClock(), held: good }).held, good)
})

test('a lead who is another team\'s BA is never in two dailies at once', () => {
  const roster = sharedRoster(TEAMS)
  roster.ba = { [TEAMS[0]]: roster.lead[TEAMS[1]], [TEAMS[1]]: roster.lead[TEAMS[1]] }
  const rows = scheduleView(initialClock(), { teams: TEAMS, roster })
  for (let day = 2; day <= 10; day += 1) {
    const today = rows.filter(r => r.kind === 'daily' && r.day === day && r.tick === 1)
    const seats = today.flatMap(r => r.users).filter(s => s === roster.lead[TEAMS[1]])
    assert.equal(seats.length, 1, `day ${day}: ${seats.length} attendances`)
  }
  const own = rows.find(r => r.kind === 'daily' && r.team === TEAMS[1] && r.day === 2)
  assert.ok(own.users.includes(roster.lead[TEAMS[1]]))
})

test('a forward is refused before its meeting has taken place', () => {
  const state = initialClock()
  const second = rowIn(view(TEAMS, state), 'daily', TEAMS[1], 1)
  assert.equal(second.status, 'upcoming')
  assert.throws(() => recordForward(state, {
    rows: view(TEAMS, state), meeting: second.id, by: 'agent-lead01', at: 't',
  }), /has not taken place yet/)
})
