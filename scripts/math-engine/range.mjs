import { Estimator } from './estimator.mjs'
import { CLOCK_CONFIG } from '../devops-clock.mjs'
import { need } from '../devops-board.mjs'
import { zOf } from './normal.mjs'

export const COLD_LOW = 0.7
export const COLD_HIGH = 1.75
export const DEFAULT_CONFIDENCE = 0.85
export const CONFIDENCE_UNITS = Object.freeze(['points', 'hours'])

export const PERT_WEIGHT = 4
const PERT_DIVISOR = 6
const PERCENT = 100
const SCALE = 100
export const ROUND_UP_TOLERANCE = 1e-9
const MINUTES_PER_HOUR = 60

/** `value` rounded to hundredths. */
export const roundTo = value => Math.round(value * SCALE) / SCALE
const ceilTo = value => Math.ceil(value * SCALE - ROUND_UP_TOLERANCE) / SCALE

/** Expected time and spread of an item: low (O), likely (M), high (P). */
export const pert = (low, likely, high) => ({
  te: low === likely && likely === high
    ? likely : (low + PERT_WEIGHT * likely + high) / PERT_DIVISOR,
  sigma: (high - low) / PERT_DIVISOR,
})

/** The budget that suffices with probability `confidence`: TE + z * sigma. */
export function budgetAt({ low, likely, high }, confidence) {
  const { te, sigma } = pert(low, likely, high)
  return te + zOf(confidence) * sigma
}

/** `value` is a number above zero. */
export const checkPositive = (value, what) =>
  need(Number.isFinite(value) && value > 0, `${what} is a number above zero`)

/** The refusals for a low, likely, high triple; high and low come together. */
export function checkRange({ low, likely, high }) {
  checkPositive(likely, 'likely')
  need((low === undefined) === (high === undefined), 'low and high come together')
  if (low === undefined) return
  checkPositive(low, 'low')
  checkPositive(high, 'high')
  need(low <= likely, 'low is at most likely')
  need(likely <= high, 'likely is at most high')
}

/** The name the stories use for the range check of one item (S-15). */
export const checkItem = checkRange

const COLD = Object.freeze({ low: COLD_LOW, high: COLD_HIGH })

/**
 * The range given, or the cold-start range around `likely` with `cold: true`.
 * `multipliers` ({ low, high }) are the measured ones once enough items have
 * closed, else the placeholders.
 */
export function rangeOf({ low, likely, high }, multipliers = COLD) {
  checkRange({ low, likely, high })
  if (low !== undefined) return { low, likely, high, cold: false }
  const floor = 1 / SCALE
  return {
    low: Math.max(floor, roundTo(likely * multipliers.low)), likely,
    high: Math.max(likely, roundTo(likely * multipliers.high)), cold: true,
  }
}

const ticksPerHour = () => MINUTES_PER_HOUR / CLOCK_CONFIG.tickMinutes

/** Whole ticks, rounded up, for `amount` of `unit`. */
export const ticksOf = (amount, unit) => Math.ceil(
  (unit === 'hours' ? amount * ticksPerHour() : amount * CLOCK_CONFIG.ticksPerPoint)
    - ROUND_UP_TOLERANCE,
)

/** The same amount as story points, rounded up to hundredths. */
export const pointsOf = (amount, unit) => (unit === 'hours'
  ? ceilTo(amount * ticksPerHour() / CLOCK_CONFIG.ticksPerPoint) : amount)

/** A suggested budget for a likely value, with the cold start when no range is given. */
export function suggest(args, multipliers) {
  const { likely, low, high, confidence = DEFAULT_CONFIDENCE, unit = 'points' } = args
  need(CONFIDENCE_UNITS.includes(unit), `a budget is counted in ${CONFIDENCE_UNITS.join(' or ')}`)
  const range = rangeOf({ low, likely, high }, multipliers)
  const amount = ceilTo(budgetAt(range, confidence))
  // `confidence` stays the one asked for, which work_budget can store.
  const reached = range.low === range.high ? 1 : confidence
  return {
    unit, amount, points: pointsOf(amount, unit), ticks: ticksOf(amount, unit),
    percent: roundTo(reached * PERCENT), ...range, confidence,
  }
}

/** A low, likely, high range: its TE and sigma, and the budget at a confidence. */
export class RangeEstimate extends Estimator {
  constructor(input, multipliers) {
    super('range-estimate')
    this.range = rangeOf(input, multipliers)
  }

  estimate() {
    const { low, likely, high } = this.range
    return pert(low, likely, high)
  }

  budgetAt(confidence) {
    return budgetAt(this.range, confidence)
  }
}
