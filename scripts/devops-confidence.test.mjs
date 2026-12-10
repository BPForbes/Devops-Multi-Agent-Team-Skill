import assert from 'node:assert/strict'
import test from 'node:test'

import {
  COLD_HIGH, COLD_LOW, DEFAULT_CONFIDENCE, budgetAt, erf, pert, phi, suggest, zOf,
} from './devops-confidence.mjs'

const NEAR = 1e-3
const TIGHT = 1e-5
const Z_85 = 1.036
const PHI_AT_Z_85 = 0.85
const RANGE_START = -3
const RANGE_END = 3
const RANGE_STEP = 0.5

const near = (actual, expected, tolerance = NEAR) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not near ${expected}`)

test('erf: odd, zero at zero, and the known value erf(1)', () => {
  assert.equal(erf(0), 0)
  near(erf(1), 0.8427007929, 2e-7)
  near(erf(-1), -erf(1), TIGHT)
})

test('phi: 0.5 at zero and 85% at 1.036', () => {
  near(phi(0), 0.5, TIGHT)
  near(phi(Z_85), PHI_AT_Z_85)
})

test('zOf inverts phi: 1.036 for 85%, and the round trip holds from -3 to 3', () => {
  near(zOf(PHI_AT_Z_85), Z_85)
  for (let x = RANGE_START; x <= RANGE_END; x += RANGE_STEP) near(zOf(phi(x)), x, TIGHT)
})

test('zOf refuses a probability outside (0, 1)', () => {
  for (const bad of [0, 1, -0.1, 1.2, Number.NaN]) assert.throws(() => zOf(bad), /between 0 and 1/)
})

test('pert: TE (O+4M+P)/6 and sigma (P-O)/6', () => {
  const { te, sigma } = pert(2.8, 4, 7)
  near(te, 4.3, TIGHT)
  near(sigma, 0.7, TIGHT)
})

test('budgetAt: the 4-point example gives 5.025 at 85%', () => {
  near(budgetAt({ low: 2.8, likely: 4, high: 7 }, PHI_AT_Z_85), 5.025)
})

test('budgetAt grows with confidence and equals TE at 50%', () => {
  const range = { low: 2, likely: 4, high: 9 }
  const levels = [0.5, 0.7, 0.85, 0.95].map(level => budgetAt(range, level))
  near(levels[0], pert(2, 4, 9).te, TIGHT)
  for (let i = 1; i < levels.length; i += 1) assert.ok(levels[i] > levels[i - 1])
})

test('suggest with only a likely value uses the cold start and 85%', () => {
  const out = suggest({ likely: 4 })
  assert.deepEqual([out.low, out.high], [4 * COLD_LOW, 4 * COLD_HIGH])
  assert.equal(out.confidence, DEFAULT_CONFIDENCE)
  assert.equal(out.cold, true)
  assert.equal(out.percent, 85)
})

test('suggest rounds a budget up: 5.025 points is 5.03 and 41 ticks, not 40', () => {
  const out = suggest({ likely: 4 })
  assert.equal(out.points, 5.03)
  assert.equal(out.ticks, 41)
})

test('suggest with a given range is not cold and keeps the confidence', () => {
  const out = suggest({ likely: 4, low: 3, high: 9, confidence: 0.7 })
  assert.equal(out.cold, false)
  assert.equal(out.percent, 70)
  assert.ok(out.points > pert(3, 4, 9).te)
})

test('suggest counts hours at four ticks an hour and reports points as well', () => {
  const out = suggest({ likely: 4, unit: 'hours' })
  assert.equal(out.unit, 'hours')
  assert.equal(out.ticks, Math.ceil(out.amount * 4))
  near(out.points, out.amount / 2, 0.01)
})

test('suggest refuses a bad range, a bad confidence and an unknown unit', () => {
  assert.throws(() => suggest({ likely: 4, low: 5, high: 9 }), /low is at most likely/)
  assert.throws(() => suggest({ likely: 4, low: 3, high: 3.5 }), /likely is at most high/)
  assert.throws(() => suggest({ likely: 4, low: 3 }), /low and high come together/)
  assert.throws(() => suggest({ likely: 4, confidence: 1 }), /between 0 and 1/)
  assert.throws(() => suggest({ likely: 4, confidence: 0 }), /between 0 and 1/)
  assert.throws(() => suggest({ likely: 0 }), /above zero/)
  assert.throws(() => suggest({ likely: 4, unit: 'days' }), /points or hours/)
  assert.throws(() => suggest({}), /likely/)
})
