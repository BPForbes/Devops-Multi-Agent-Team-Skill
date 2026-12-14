import { CLOCK_CONFIG } from './devops-clock.mjs'
import { need } from './devops-board.mjs'

export const COLD_LOW = 0.7
export const COLD_HIGH = 1.75
export const DEFAULT_CONFIDENCE = 0.85
export const CONFIDENCE_UNITS = Object.freeze(['points', 'hours'])

// Abramowitz and Stegun 7.1.26: erf to about 1.5e-7.
const ERF_P = 0.3275911
const ERF_A5 = 1.061405429
const ERF_A4 = -1.453152027
const ERF_A3 = 1.421413741
const ERF_A2 = -0.284496736
const ERF_A1 = 0.254829592
const ERF_COEFFICIENTS = Object.freeze([ERF_A5, ERF_A4, ERF_A3, ERF_A2, ERF_A1])
const HALF = 0.5
const Z_LIMIT = 8
const BISECTION_STEPS = 60
const PERT_WEIGHT = 4
const PERT_DIVISOR = 6
const PERCENT = 100
const SCALE = 100
const ROUND_UP_TOLERANCE = 1e-9
const MINUTES_PER_HOUR = 60

const roundTo = value => Math.round(value * SCALE) / SCALE
const ceilTo = value => Math.ceil(value * SCALE - ROUND_UP_TOLERANCE) / SCALE

/** The error function. */
export function erf(x) {
  const t = 1 / (1 + ERF_P * Math.abs(x))
  const poly = ERF_COEFFICIENTS.reduce((acc, coefficient) => acc * t + coefficient, 0) * t
  return Math.sign(x) * (1 - poly * Math.exp(-x * x))
}

/** The standard normal distribution function. */
export const phi = z => HALF * (1 + erf(z / Math.SQRT2))

/** The z at which phi(z) = `p`, for `p` between 0 and 1; found by bisection on phi. */
export function zOf(p) {
  need(Number.isFinite(p) && p > 0 && p < 1, 'a confidence is between 0 and 1')
  let [low, high] = [-Z_LIMIT, Z_LIMIT]
  for (let step = 0; step < BISECTION_STEPS; step += 1) {
    const middle = (low + high) / 2
    if (phi(middle) < p) low = middle
    else high = middle
  }
  return (low + high) / 2
}

/** Expected time and spread of an item: low (O), likely (M), high (P). */
export const pert = (low, likely, high) => ({
  te: (low + PERT_WEIGHT * likely + high) / PERT_DIVISOR,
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
const ticksOf = (amount, unit) => Math.ceil(
  (unit === 'hours' ? amount * ticksPerHour() : amount * CLOCK_CONFIG.ticksPerPoint)
    - ROUND_UP_TOLERANCE,
)

/** The same amount as story points, rounded up to hundredths. */
const pointsOf = (amount, unit) => (unit === 'hours'
  ? ceilTo(amount * ticksPerHour() / CLOCK_CONFIG.ticksPerPoint) : amount)

/** A suggested budget for a likely value, with the cold start when no range is given. */
export function suggest(args, multipliers) {
  const { likely, low, high, confidence = DEFAULT_CONFIDENCE, unit = 'points' } = args
  need(CONFIDENCE_UNITS.includes(unit), `a budget is counted in ${CONFIDENCE_UNITS.join(' or ')}`)
  const range = rangeOf({ low, likely, high }, multipliers)
  const amount = ceilTo(budgetAt(range, confidence))
  return {
    unit, amount, points: pointsOf(amount, unit), ticks: ticksOf(amount, unit),
    percent: roundTo(confidence * PERCENT), ...range, confidence,
  }
}
