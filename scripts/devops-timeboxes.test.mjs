import assert from 'node:assert/strict'
import test from 'node:test'

import { timebox } from './devops-scrum.mjs'

const HOUR = 60
const MONTH_WEEKS = 4

test('the timeboxes make the Scrum Guide 2020 maximums over a one-month sprint', () => {
  assert.equal(timebox('planning', MONTH_WEEKS), 8 * HOUR)
  assert.equal(timebox('review', MONTH_WEEKS), 4 * HOUR)
  assert.equal(timebox('retro', MONTH_WEEKS), 3 * HOUR)
})

test('a shorter sprint gets a shorter box, and the daily scrum stays 15 minutes', () => {
  for (const kind of ['planning', 'review', 'retro']) {
    assert.ok(timebox(kind, 2) < timebox(kind, MONTH_WEEKS), kind)
  }
  assert.equal(timebox('daily', 1), 15)
  assert.equal(timebox('daily', MONTH_WEEKS), 15)
})
