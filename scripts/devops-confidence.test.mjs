import assert from 'node:assert/strict'
import test from 'node:test'

import {
  Budget, COLD_HIGH, COLD_LOW, ConfidenceBox, DEFAULT_CONFIDENCE, RangeEstimate, StopRule,
  averageZ, averageZGrid, boxOf, density, erf, pert, phi, suggest, zOf, zScore,
} from './math-engine/index.mjs'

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
  near(new RangeEstimate({ low: 2.8, likely: 4, high: 7 }).budgetAt(PHI_AT_Z_85), 5.025)
})

test('budgetAt grows with confidence and equals TE at 50%', () => {
  const range = { low: 2, likely: 4, high: 9 }
  const levels = [0.5, 0.7, 0.85, 0.95].map(level => new RangeEstimate(range).budgetAt(level))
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

// S-16: the example box of the PERT confidence tab.
const BOX = Object.freeze({ o: [14, 16], m: [18, 20], p: [30, 40] })
const BOXES = [
  BOX, { o: [2, 3], m: [4, 5], p: [8, 12] }, { o: [1, 1.5], m: [2, 2.5], p: [3, 5] },
  { o: [10, 20], m: [25, 30], p: [40, 60] },
]
const CELLS = 600
const TAB = new ConfidenceBox(BOX)
const STOP = new StopRule(BOX)

/** Averaged Z by a midpoint sum over CELLS x CELLS cells of o and p (Z is linear in m). */
function bruteAverageZ(x, box) {
  const mid = (box.m[0] + box.m[1]) / 2
  const [ow, pw] = [box.o[1] - box.o[0], box.p[1] - box.p[0]]
  let sum = 0
  for (let i = 0; i < CELLS; i += 1) {
    const o = box.o[0] + (i + 0.5) * ow / CELLS
    for (let j = 0; j < CELLS; j += 1) sum += zScore(x, o, mid, box.p[0] + (j + 0.5) * pw / CELLS)
  }
  return sum / CELLS ** 2
}

test('S-16: Phi and zOf pass the known-value table', () => {
  const table = [[0, 0.5], [1, 0.84134], [1.036, 0.85], [1.645, 0.95], [-0.29, 0.386]]
  for (const [z, p] of table) assert.ok(Math.abs(phi(z) - p) < NEAR, `phi(${z})`)
  assert.ok(Math.abs(zOf(0.85) - 1.0364) < 1e-4)
  assert.ok(Math.abs(zOf(0.95) - 1.6449) < 1e-4)
  assert.ok(Math.abs(density(0) - 0.39894) < TIGHT)
})

test('S-16: the exact averaged Z matches a brute-force sum to 1e-5 (relative) on four boxes',
  () => {
  for (const box of BOXES) {
    for (const x of [5, 12, 20, 24, 30]) {
      const brute = bruteAverageZ(x, box)
      const near = TIGHT * Math.max(1, Math.abs(brute))
      assert.ok(Math.abs(averageZ(x, box) - brute) < near, `exact at ${x}`)
      assert.ok(Math.abs(averageZGrid(x, box) - brute) < near, `grid at ${x}`)
    }
  }
})

test('S-16: the corner bounds and Jensen kind follow the tab', () => {
  const rows = [[20, 0.387, 0.252, 0.599, 'approximation'],
    [24, 0.827, 0.631, 0.968, 'upper bound'],
    [26.3, 0.950, 0.818, 0.998, 'upper bound']]
  for (const [x, center, low, high, kind] of rows) {
    const at = TAB.at(x)
    assert.deepEqual([at.center, at.low, at.high].map(v => Math.round(v * 1000) / 1000),
      [center, low, high])
    assert.equal(at.kind, kind)
  }
  const flipped = TAB.at(10)
  assert.equal(flipped.kind, 'lower bound')
})

test('S-16: capacityFor, the MVT point, efficiency and the buffer limit', () => {
  assert.ok(Math.abs(TAB.capacityFor(0.85) - 24.31) < 0.01)
  assert.ok(Math.abs(TAB.capacityFor(0.95) - 26.29) < 0.01)
  const { a, s } = TAB.line
  assert.ok(Math.abs(s - 0.3068) < 1e-4)
  assert.ok(Math.abs(a + s * 24 - averageZ(24, BOX)) < 1e-9, 'Z-bar is a line in x')
  const { c, average } = STOP.mvtPoint(20, 24)
  assert.ok(Math.abs(c - 22.45) < 0.01)
  assert.ok(Math.abs(average - (TAB.at(24).center - TAB.at(20).center) / 4) < 1e-12)
  assert.ok(Math.abs(TAB.efficiencyAt(24) - 0.64) < 0.01)
  assert.ok(Math.abs(TAB.efficiencyAt(-a / s) - 1) < 1e-12, 'efficiency peaks where Z-bar is 0')
  assert.ok(Math.abs(TAB.efficiencyAt(STOP.bufferLimit()) - 0.5) < 1e-9)
  assert.throws(() => new StopRule(BOX, 1).bufferLimit(), /between 0 and 1/)
  assert.throws(() => STOP.mvtPoint(24, 20), /ends above/)
})

test('S-16: a single range is a box with no width; its 85% budget is TE + 1.036 sigma', () => {
  const range = { low: 2.8, likely: 4, high: 7 }
  const out = new Budget(boxOf(range)).estimate()
  assert.ok(Math.abs(out.budget - new RangeEstimate(range).budgetAt(DEFAULT_CONFIDENCE)) < 1e-6)
  assert.ok(Math.abs(out.budget - 5.03) < 0.01)
  assert.equal(out.ticks, 41)
  assert.equal(out.kind, 'upper bound')
})

// S-16/S-62: low = likely = high is certain, so nothing may divide by zero.
const FLAT = Object.freeze({ low: 0.7, likely: 0.7, high: 0.7 })

test('a flat range is certain in every box function', () => {
  const box = boxOf(FLAT)
  const flat = new ConfidenceBox(box)
  const out = new Budget(box, PHI_AT_Z_85).estimate()
  assert.deepEqual(
    [out.budget, out.ticks, out.confidence, out.floor, out.ceiling, out.efficiency,
      out.buffer_limit],
    [0.7, 6, 1, 1, 1, 0, 0.7])
  assert.equal(flat.capacityFor(0.5), 0.7)
  assert.equal(new StopRule(box).bufferLimit(), 0.7)
  assert.throws(() => flat.capacityFor(1), /between 0 and 1/)
  for (const [x, chance] of [[0.5, 0], [0.7, 1], [2, 1]]) {
    const at = flat.at(x)
    assert.deepEqual([at.center, at.low, at.high], [chance, chance, chance])
    assert.equal(flat.efficiencyAt(x), 0)
    const zs = [at.zbar, averageZ(x, box), averageZGrid(x, box), zScore(x, 0.7, 0.7, 0.7)]
    assert.ok(zs.every(z => Number.isFinite(z) && Math.sign(z) === (chance === 1 ? 1 : -1)))
  }
  const { a, s } = flat.line
  assert.ok(Number.isFinite(a) && s === 0)
})

test('the MVT point of a flat range is where the chance jumps, else the nearer end', () => {
  const flat = new StopRule(boxOf(FLAT))
  assert.deepEqual(flat.mvtPoint(0.2, 1.2), { c: 0.7, roots: [0.7], average: 1 })
  assert.deepEqual(flat.mvtPoint(1, 2), { c: 1, roots: [1], average: 0 })
  assert.deepEqual(flat.mvtPoint(0.1, 0.5), { c: 0.5, roots: [0.5], average: 0 })
})

test('a flat range gets its own value as the budget, at 100%', () => {
  assert.deepEqual(pert(0.7, 0.7, 0.7), { te: 0.7, sigma: 0 })
  assert.equal(new RangeEstimate(FLAT).budgetAt(PHI_AT_Z_85), 0.7)
  const out = suggest(FLAT)
  assert.deepEqual([out.amount, out.percent, out.confidence], [0.7, 100, DEFAULT_CONFIDENCE])
})
