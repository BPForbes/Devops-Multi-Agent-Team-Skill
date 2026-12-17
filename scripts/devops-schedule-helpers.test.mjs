import assert from 'node:assert/strict'
import test from 'node:test'

import { initialClock } from './devops-clock.mjs'
import { bookMeeting, requiredOf, scheduleView } from './devops-schedule.mjs'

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
  assert.deepEqual(row.users, [LEAD, MATE, HELPER])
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
