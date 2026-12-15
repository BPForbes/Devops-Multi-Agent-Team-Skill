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
  // `confidence` stays the one asked for, which work_budget can store.
  const reached = range.low === range.high ? 1 : confidence
  return {
    unit, amount, points: pointsOf(amount, unit), ticks: ticksOf(amount, unit),
    percent: roundTo(reached * PERCENT), ...range, confidence,
  }
}

// S-16: confidence over a box of ranges (the PERT confidence tab). A box is
// { o: [low, high], m: [low, high], p: [low, high] }, in points.

const TWO_PI = 2 * Math.PI
const PERT_SPAN = 6
/** The share of the best possible gain below which buffer stops paying (Z-bar 1.18). */
export const EFFICIENCY_FLOOR = 0.5

/** Bell-curve height at z. */
export const density = z => Math.exp(-z * z / 2) / Math.sqrt(TWO_PI)

/**
 * Z at a budget `x` for one fixed (o, m, p). With p = o the time is certain,
 * so Z is Z_LIMIT from that value on and -Z_LIMIT below it.
 */
export const zScore = (x, o, m, p) => {
  if (p === o) return x >= o ? Z_LIMIT : -Z_LIMIT
  return (PERT_SPAN * x - o - PERT_WEIGHT * m - p) / (p - o)
}

/** The one value of a box whose corners are all flat and equal, else undefined. */
const certainValue = ({ o, m, p }) =>
  ([...o, ...m, ...p].every(value => value === o[0]) ? o[0] : undefined)

// Five-point Gauss-Legendre nodes and weights on [-1, 1].
const GL_OUTER = 0.9061798459
const GL_INNER = 0.5384693101
const GL_OUTER_WEIGHT = 0.2369268851
const GL_INNER_WEIGHT = 0.4786286705
const GL_MIDDLE_WEIGHT = 0.5688888889
const GAUSS_LEGENDRE = Object.freeze([
  [-GL_OUTER, GL_OUTER_WEIGHT], [-GL_INNER, GL_INNER_WEIGHT], [0, GL_MIDDLE_WEIGHT],
  [GL_INNER, GL_INNER_WEIGHT], [GL_OUTER, GL_OUTER_WEIGHT],
])
/** The Gauss-Legendre weights over [-1, 1] squared sum to 4. */
const GL_AREA = 4

const midOf = ([low, high]) => (low + high) / 2
const nodeOf = ([low, high], a) => midOf([low, high]) + a * (high - low) / 2

/** Averaged Z over the box: m exact (Z is linear in it), o and p by Gauss-Legendre. */
export function averageZGrid(x, box) {
  const mid = midOf(box.m)
  let sum = 0
  for (const [a, wa] of GAUSS_LEGENDRE) {
    for (const [b, wb] of GAUSS_LEGENDRE) {
      sum += wa * wb * zScore(x, nodeOf(box.o, a), mid, nodeOf(box.p, b))
    }
  }
  return sum / GL_AREA
}

/** Antiderivative in p of (c - 2p) ln(p - q), with t = p - q and k = c - 2q. */
function antiderivative(p, q, c) {
  const t = p - q
  const k = c - 2 * q
  return k * (t * Math.log(t) - t) - t * t * Math.log(t) + t * t / 2
}

/**
 * The exact averaged Z over the box, no quadrature. It needs a box with area
 * and every P above every O; otherwise the grid gives it.
 */
export function averageZ(x, box) {
  const [o1, o2] = box.o
  const [p1, p2] = box.p
  const area = (o2 - o1) * (p2 - p1)
  if (!(area > 0) || !(p1 > o2)) return averageZGrid(x, box)
  const c = PERT_SPAN * x - PERT_WEIGHT * midOf(box.m)
  const at = (p, q) => antiderivative(p, q, c)
  const j = at(p2, o1) - at(p1, o1) - (at(p2, o2) - at(p1, o2)) + 2 * (o2 - o1) * (p2 - p1)
  return j / area - 1
}

/** The Z of each of the box's 8 corners, lowest first. */
function cornerZs(x, box) {
  const zs = box.o.flatMap(o => box.m.flatMap(m => box.p.map(p => zScore(x, o, m, p))))
  return zs.sort((a, b) => a - b)
}

/** What Phi(Z-bar) is, by Jensen: an upper bound when every corner is at or above zero. */
const kindOf = zs => {
  if (zs[0] >= 0) return 'upper bound'
  return zs.at(-1) <= 0 ? 'lower bound' : 'approximation'
}

/** boxConfidence of a certain time: 0 below its value and 1 from it on. */
function certainConfidence(x, value) {
  const done = x >= value
  const chance = done ? 1 : 0
  return {
    zbar: done ? Z_LIMIT : -Z_LIMIT, center: chance, low: chance, high: chance,
    kind: done ? 'upper bound' : 'lower bound',
  }
}

/** Confidence at budget `x`: the percent, the corner floor and ceiling, and its kind. */
export function boxConfidence(x, box) {
  const value = certainValue(box)
  if (value !== undefined) return certainConfidence(x, value)
  const zbar = averageZ(x, box)
  const zs = cornerZs(x, box)
  return { zbar, center: phi(zbar), low: phi(zs[0]), high: phi(zs.at(-1)), kind: kindOf(zs) }
}

/** The gain of the next point as a share of the most any point can buy (0 to 1). */
export const efficiency = (x, box) =>
  (certainValue(box) === undefined ? Math.exp(-(averageZ(x, box) ** 2) / 2) : 0)

/**
 * Z-bar is exactly linear in x: a + s * x. Two evaluations fix the line. A
 * certain time has no line (Z-bar is a step), so its slope is 0.
 */
export function zLine(box) {
  const a = averageZ(0, box)
  if (certainValue(box) !== undefined) return { a, s: 0 }
  return { a, s: averageZ(1, box) - a }
}

/** The budget that reaches confidence `p` over the box: a + s * x = zOf(p). */
export function capacityFor(p, box) {
  const z = zOf(p)
  const value = certainValue(box)
  if (value !== undefined) return value
  const { a, s } = zLine(box)
  return (z - a) / s
}

/** The budget past which each point buys less than `floor` of the best gain. */
export function bufferLimit(box, floor = EFFICIENCY_FLOOR) {
  need(floor > 0 && floor < 1, 'an efficiency floor is between 0 and 1')
  const value = certainValue(box)
  if (value !== undefined) return value
  const { a, s } = zLine(box)
  return (Math.sqrt(-2 * Math.log(floor)) - a) / s
}

/** mvtPoint of a certain time: its jump inside the window, else the nearer end. */
function certainMvt(lo, hi, value) {
  const c = Math.min(hi, Math.max(lo, value))
  const average = lo < value && value <= hi ? 1 / (hi - lo) : 0
  return { c, roots: [c], average }
}

/** The MVT point: the c in [lo, hi] where the instant gain equals the average gain. */
export function mvtPoint(lo, hi, box) {
  need(hi > lo, 'the window ends above where it starts')
  const value = certainValue(box)
  if (value !== undefined) return certainMvt(lo, hi, value)
  const { a, s } = zLine(box)
  const average = (phi(a + s * hi) - phi(a + s * lo)) / (hi - lo)
  const z = Math.sqrt(-2 * Math.log(average * Math.sqrt(TWO_PI) / s))
  const roots = [(z - a) / s, (-z - a) / s].filter(c => c >= lo && c <= hi).sort((u, v) => u - v)
  return { c: roots[0], roots, average }
}

/** A single low, likely, high range as a box with no width. */
export const boxOf = ({ low, likely, high }) => ({
  o: [low, low], m: [likely, likely], p: [high, high],
})

/**
 * The budget at `confidence` over a box, with what it buys: its percent, the
 * corner floor and ceiling, and the efficiency of the next point.
 */
export function boxBudget(box, confidence = DEFAULT_CONFIDENCE) {
  const budget = capacityFor(confidence, box)
  const at = boxConfidence(budget, box)
  return {
    budget, ticks: Math.ceil(budget * CLOCK_CONFIG.ticksPerPoint - ROUND_UP_TOLERANCE),
    confidence: certainValue(box) === undefined ? confidence : 1,
    floor: at.low, ceiling: at.high, kind: at.kind,
    efficiency: efficiency(budget, box), buffer_limit: bufferLimit(box),
  }
}
