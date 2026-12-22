import assert from 'node:assert/strict'
import test from 'node:test'

import {
  clashIndexed, dueIndexed, forwardIndexed, indexFor, scheduleIndex,
} from './devops-schedule-index.mjs'
import { dueFor } from './devops-schedule-load.mjs'

const SEATS = ['agent-000001', 'agent-000002', 'agent-000003', 'agent-000004', 'agent-000005']
const SPRINT_TICKS = 320
const BOOKINGS = 600

/** The answer of dueIndexed by scanning every row. */
const dueScan = (rows, seat, now) => rows
  .filter(row => ['due', 'upcoming'].includes(row.status) && row.start <= now
    && (row.users ?? []).includes(seat))
  .sort((a, b) => a.start - b.start)

/** The answer of clashIndexed by scanning every row. */
const clashScan = (rows, seat, { start, ticks }) => rows
  .filter(row => row.status !== 'waived' && (row.users ?? []).includes(seat))
  .sort((a, b) => a.start - b.start)
  .find(row => row.start < start + ticks && start < row.start + row.ticks)

/** A seeded generator, so a failure repeats. */
function random(seed) {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}

const pick = (next, list) => list[Math.floor(next() * list.length)]

/** A random booking: 1 to 3 attendees, 1 to 16 ticks, inside the sprint. */
function bookingOf(next, n) {
  const ticks = 1 + Math.floor(next() * 16)
  const start = Math.floor(next() * (SPRINT_TICKS - ticks))
  const users = [...new Set([pick(next, SEATS), pick(next, SEATS), pick(next, SEATS)])]
    .slice(0, 1 + Math.floor(next() * 3))
  return { id: `meeting-${String(n).padStart(6, '0')}`, start, ticks, users, status: 'upcoming' }
}

test('S-08: on 600 random bookings the index accepts and refuses exactly as the scan does', () => {
  const next = random(7)
  let rows = []
  let refused = 0
  for (let n = 0; n < BOOKINGS; n += 1) {
    const booking = bookingOf(next, n)
    const index = scheduleIndex(rows, 0)
    const fast = booking.users.map(seat => clashIndexed(index, seat, booking) !== undefined)
    const slow = booking.users.map(seat => clashScan(rows, seat, booking) !== undefined)
    assert.deepEqual(fast, slow, `booking ${n}`)
    if (fast.some(Boolean)) refused += 1
    else rows = [...rows, booking]
  }
  assert.ok(refused > 0 && refused < BOOKINGS, 'the run both accepts and refuses')
})

test('S-08: the index finds the due meetings the scan finds, at every tick', () => {
  const next = random(11)
  const rows = Array.from({ length: 80 }, (_, n) => ({
    ...bookingOf(next, n), status: pick(next, ['upcoming', 'upcoming', 'held', 'waived']),
  }))
  for (const now of [0, 40, 160, 319]) {
    const index = scheduleIndex(rows.map(row => ({
      ...row, status: row.status === 'upcoming' && row.start <= now ? 'due' : row.status,
    })), now)
    for (const seat of SEATS) {
      const fast = dueIndexed(index, seat).map(row => row.id).sort()
      const slow = dueScan(rows.map(row => ({ ...row,
        status: row.status === 'upcoming' && row.start <= now ? 'due' : row.status })), seat, now)
        .map(row => row.id).sort()
      assert.deepEqual(fast, slow, `${seat} at ${now}`)
    }
  }
})

test('S-08: a meeting ending as another starts does not clash; a waived one takes no time',
  () => {
  const rows = [{ id: 'm1', start: 10, ticks: 4, users: [SEATS[0]], status: 'upcoming' },
    { id: 'm2', start: 20, ticks: 4, users: [SEATS[0]], status: 'waived' }]
  const index = scheduleIndex(rows, 0)
  assert.equal(clashIndexed(index, SEATS[0], { start: 14, ticks: 2 }), undefined)
  assert.equal(clashIndexed(index, SEATS[0], { start: 13, ticks: 1 })?.id, 'm1')
  assert.equal(clashIndexed(index, SEATS[0], { start: 20, ticks: 4 }), undefined)
  assert.equal(clashIndexed(index, SEATS[1], { start: 10, ticks: 4 }), undefined)
})

test('S-08: the index is built once per rows and tick, and dueFor answers from it', () => {
  const next = random(11)
  const rows = Array.from({ length: BOOKINGS }, (_, n) => bookingOf(next, n))
  rows[0].forward = { by: SEATS[0], status: 'pending' }
  rows[1].forward = { by: SEATS[0], status: 'sent' }
  const now = 160
  const index = indexFor(rows, now)
  assert.equal(indexFor(rows, now), index, 'the same rows and tick reuse the index')
  assert.notEqual(indexFor(rows, now + 1), index, 'a new tick builds a new one')
  for (const seat of SEATS) {
    const due = dueFor(rows, seat, now + 1)
    assert.deepEqual(due.attend, dueScan(rows, seat, now + 1))
    assert.deepEqual(due.forward, rows.filter(row => row.forward?.by === seat
      && row.forward.status !== 'sent' && row.status !== 'waived'))
  }
  assert.deepEqual(forwardIndexed(indexFor(rows, now + 1), SEATS[0]), [rows[0]])
})
