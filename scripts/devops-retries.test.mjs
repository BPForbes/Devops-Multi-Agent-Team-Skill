import assert from 'node:assert/strict'
import test from 'node:test'

import { clearRetries, countRetry, emptyRetries } from './devops-retries.mjs'

const AT = '2026-12-15T10:00:00Z'
const count = (state, limit = 2) => countRetry(state, { step: 'lint-gate', limit, at: AT })

test('each retry is counted, and the one past the limit is refused with a report', () => {
  const first = count(emptyRetries())
  assert.deepEqual([first.attempt, first.allowed], [1, true])
  const second = count(first.state)
  assert.deepEqual([second.attempt, second.allowed], [2, true])
  const third = count(second.state)
  assert.equal(third.allowed, false)
  assert.equal(third.report.attempts, 2)
  assert.match(third.report.note, /lint-gate was tried 2 times/)
})

test('a refused step stays at the limit however often it is asked again', () => {
  let held = count(count(emptyRetries()).state).state
  for (let i = 0; i < 4; i += 1) held = count(held).state
  assert.equal(held.steps['lint-gate'].attempts, 2)
})

test('a success clears the step, and a bad step or limit is refused', () => {
  const held = count(emptyRetries()).state
  assert.deepEqual(clearRetries(held, { step: 'lint-gate' }), emptyRetries())
  assert.throws(() => countRetry(held, { step: ' ', limit: 2, at: AT }), /names its step/)
  assert.throws(() => countRetry(held, { step: 'a', limit: 0, at: AT }), /at least 1/)
})
