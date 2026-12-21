// The calculus on one estimate (S-13, S-16): which end of a range to narrow,
// what a point more buys, the best budget at a price, and who holds a buffer.
import { Estimator } from './estimator.mjs'
import { boxOf, zLine, zScore } from './box.mjs'
import { density, phi, zOf } from './normal.mjs'
import { DEFAULT_CONFIDENCE, PERT_WEIGHT, budgetAt, checkPositive, pert } from './range.mjs'

/**
 * The partial derivatives of Z at budget `x`: how much Z moves for one point
 * more of low, likely or high. All zero for a range with no width.
 */
export function sensitivityOf({ low, likely, high }, x) {
  const span = high - low
  if (!(span > 0)) return { low: 0, likely: 0, high: 0 }
  const z = zScore(x, low, likely, high)
  return { low: (z - 1) / span, likely: -PERT_WEIGHT / span, high: -(1 + z) / span }
}

/**
 * What refinement buys on one range at budget `x` (its budget at the default
 * confidence when not given): the Z gained by halving the way from high down
 * to likely, and from likely down to low, and the end that gains more.
 */
export function refineGain(range, x = budgetAt(range, DEFAULT_CONFIDENCE)) {
  const { low, likely, high } = range
  if (!(high > low)) return { cut_high: 0, cut_likely: 0, first: null }
  const now = zScore(x, low, likely, high)
  const halfHigh = (likely + high) / 2
  const cutHigh = halfHigh > low ? zScore(x, low, likely, halfHigh) - now : 0
  const cutLikely = zScore(x, low, (low + likely) / 2, high) - now
  return {
    cut_high: cutHigh, cut_likely: cutLikely, first: cutHigh >= cutLikely ? 'high' : 'likely',
  }
}

/** The confidence `step` more points buy at budget `x` over a box: the exact difference. */
export function gainOf(x, box, step = 1) {
  const { a, s } = zLine(box)
  return phi(a + s * (x + step)) - phi(a + s * x)
}

/**
 * The budget that makes value * confidence - cost * budget largest, where a
 * point costs `cost` and the finished work is worth `value`. Its budget is
 * null when a point costs more than the most it can buy.
 */
export function bestBudget({ value, cost }, box) {
  checkPositive(value, 'value')
  checkPositive(cost, 'cost')
  const { a, s } = zLine(box)
  const level = cost / (value * s)
  if (level >= density(0)) return { budget: null, confidence: null, net: null }
  const z = Math.sqrt(-2 * Math.log(level / density(0)))
  const [confidence, budget] = [phi(z), (z - a) / s]
  return { budget, confidence, net: value * confidence - cost * budget }
}

/**
 * The buffer of work done in series at confidence `p`, shared out by each
 * item's part of the variance. `items` are ranges with an `id`; the parts
 * add up to the total.
 */
export function splitBuffer(items, p = DEFAULT_CONFIDENCE) {
  const parts = items.map(({ id, low, likely, high }) => ({ id, ...pert(low, likely, high) }))
  const sigma = Math.sqrt(parts.reduce((sum, part) => sum + part.sigma ** 2, 0))
  const z = zOf(p)
  const rows = parts.map(({ id, te, sigma: own }) => {
    const buffer = sigma > 0 ? z * own ** 2 / sigma : 0
    return { id, buffer, budget: te + buffer }
  })
  return { total: rows.reduce((sum, row) => sum + row.budget, 0), items: rows }
}

/** One range: which end to narrow first and what that buys. */
export class Refinement extends Estimator {
  constructor(range) {
    super('refinement')
    this.range = range
  }

  estimate() {
    return refineGain(this.range)
  }

  gainOf(x, step = 1) {
    return gainOf(x, boxOf(this.range), step)
  }
}
