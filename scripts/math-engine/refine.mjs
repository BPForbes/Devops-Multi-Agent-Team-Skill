// The calculus on one estimate (S-13, S-16): which end of a range to narrow
// first, and who holds a buffer.
import { zScore } from './box.mjs'
import { zOf } from './normal.mjs'
import { DEFAULT_CONFIDENCE, PERT_WEIGHT, RangeEstimate, pert } from './range.mjs'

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
export class Refinement extends RangeEstimate {
  constructor(range) {
    super(range, undefined, 'refinement')
  }

  /**
   * What refinement buys at budget `x` (the budget at the default confidence
   * when not given): the Z gained by halving the way from high down to
   * likely, and from likely down to low, and the end that gains more.
   */
  estimate(x = this.budgetAt(DEFAULT_CONFIDENCE)) {
    const { low, likely, high } = this.range
    if (!(high > low)) return { cut_high: 0, cut_likely: 0, first: null }
    const now = zScore(x, low, likely, high)
    const halfHigh = (likely + high) / 2
    const cutHigh = halfHigh > low ? zScore(x, low, likely, halfHigh) - now : 0
    const cutLikely = zScore(x, low, (low + likely) / 2, high) - now
    return {
      cut_high: cutHigh, cut_likely: cutLikely, first: cutHigh >= cutLikely ? 'high' : 'likely',
    }
  }

  /**
   * The partial derivatives of Z at budget `x`: how much Z moves for one point
   * more of low, likely or high. All zero for a range with no width.
   */
  sensitivityAt(x) {
    const { low, likely, high } = this.range
    const span = high - low
    if (!(span > 0)) return { low: 0, likely: 0, high: 0 }
    const z = zScore(x, low, likely, high)
    return { low: (z - 1) / span, likely: -PERT_WEIGHT / span, high: -(1 + z) / span }
  }
}
