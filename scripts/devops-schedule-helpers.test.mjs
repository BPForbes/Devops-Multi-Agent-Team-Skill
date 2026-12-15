import assert from 'node:assert/strict'
import test from 'node:test'

import { indexOf, initialClock } from './devops-clock.mjs'
import { dueFor } from './devops-schedule-load.mjs'
import { bookMeeting, holdBooked, requiredOf, scheduleView } from './devops-schedule.mjs'

const TEAMS = ['team-aaaaaa', 'team-bbbbbb']
const LEAD = 'agent-1ead00'
const MATE = 'agent-a7e000'
const HELPER = 'agent-be1900'
const roster = {
  lead: { [TEAMS[0]]: LEAD, [TEAMS[1]]: 'agent-1ead01' },
  ba: { [TEAMS[0]]: 'agent-ba0001', [TEAMS[1]]: 'agent-ba0001' },
  qa: { [TEAMS[0]]: 'agent-9a0001', [TEAMS[1]]: 'agent-9a0001' },
}
const members = new Map([[TEAMS[0], [LEAD, MATE]], [TEAMS[1], ['agent-1ead01', HELPER]]])

function book(extra = {}) {
  const state = initialClock()
  const booking = { kind: 'daily', day: 6, tick: 20, users: [LEAD, MATE], teams: [TEAMS[0]],
    subject: { goal: 'goal-aaaaaa' }, ...extra }
  const rows = scheduleView(state, { teams: TEAMS, roster })
  return bookMeeting(state, { rows, booking, by: LEAD, at: 'now', known: TEAMS, roster, members })
}

test('a lead names a helper from another team; the helper attends but is not required', () => {
  const { state, meeting } = book({ helpers: [HELPER] })
  const row = state.booked[meeting]
  assert.deepEqual(row.users, [LEAD, MATE])
  assert.deepEqual(row.helpers, [HELPER])
  assert.deepEqual(requiredOf(row), [LEAD, MATE])
})

test('a booking with no helpers requires every attendee', () => {
  const { state, meeting } = book()
  assert.equal(state.booked[meeting].helpers, undefined)
  assert.deepEqual(requiredOf(state.booked[meeting]), [LEAD, MATE])
})

test('a helper must be a seat of another team, never a stranger or a teammate', () => {
  assert.throws(() => book({ helpers: ['agent-abcdef'] }), /not a helper from another team/)
  assert.throws(() => book({ helpers: [MATE] }), /not a helper from another team/)
  assert.throws(() => book({ helpers: ['nobody'] }), /helpers are agent hashes/)
})

test('a helper cannot stand in for a named attendee', () => {
  assert.throws(() => book({ users: [LEAD, HELPER] }), /not on the roster/)
})

test('a seat on both the booking team and another team is not a helper', () => {
  const both = new Map([[TEAMS[0], [LEAD, MATE]], [TEAMS[1], ['agent-1ead01', HELPER, MATE]]])
  const state = initialClock()
  const rows = scheduleView(state, { teams: TEAMS, roster })
  const booking = { kind: 'daily', day: 6, tick: 20, users: [LEAD], teams: [TEAMS[0]],
    helpers: [MATE], subject: { goal: 'goal-aaaaaa' } }
  assert.throws(() => bookMeeting(state, { rows, booking, by: LEAD, at: 'now', known: TEAMS,
    roster, members: both }), /not a helper from another team/)
})

/** A booked meeting with a helper, made due: its state and schedule rows. */
function dueMeeting() {
  const { state, meeting } = book({ helpers: [HELPER] })
  const due = { ...state, now: indexOf({ sprint: 1, day: 6, tick: 20 }) }
  return { due, rows: scheduleView(due, { teams: TEAMS, roster }), meeting }
}

test('a helper cannot hold the meeting, and it stays due', () => {
  const { due, rows, meeting } = dueMeeting()
  assert.throws(() => holdBooked(due, { rows, meeting, by: HELPER, attended: [HELPER], at: 'x' }),
    /neither booked nor attends/)
  assert.deepEqual(due.held, {})
  assert.equal(rows.find(row => row.id === meeting).status, 'due')
})

test('an absent helper is not recorded: the hold names only the required seats', () => {
  const { due, rows, meeting } = dueMeeting()
  const held = holdBooked(due, { rows, meeting, by: MATE, attended: [LEAD, MATE], at: 'x' })
  assert.deepEqual(held.state.held[meeting].attended, [LEAD, MATE])
  assert.throws(() => holdBooked(due, { rows, meeting, by: LEAD, attended: [LEAD, HELPER],
    at: 'x' }), /not an attendee/)
})

test('a helper is never due for the meeting and never blocks a booking by a clash', () => {
  const { due, rows, meeting } = dueMeeting()
  assert.equal(dueFor(rows, HELPER, due.now).attend.some(row => row.id === meeting), false)
  assert.equal(dueFor(rows, MATE, due.now).attend.some(row => row.id === meeting), true)
  const again = { kind: 'daily', day: 6, tick: 20, users: [HELPER], teams: [TEAMS[1]],
    subject: { goal: 'goal-aaaaaa' } }
  const made = bookMeeting(due, { rows, booking: { ...again, day: 6 }, by: 'agent-1ead01',
    at: 'now', known: TEAMS, roster, members })
  assert.ok(made.meeting, 'the helper was free to be booked at the same time')
})
