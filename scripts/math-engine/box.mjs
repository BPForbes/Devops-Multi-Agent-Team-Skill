import { Estimator } from './estimator.mjs'
import { Z_LIMIT, density, phi, zOf } from './normal.mjs'
import { PERT_WEIGHT, checkPositive } from './range.mjs'

// S-16: confidence over a box of ranges (the PERT confidence tab). A box is
// { o: [low, high], m: [low, high], p: [low, high] }, in points.
const PERT_SPAN = 6

/**
 * A flat box (O = M = P) is a certain size: it has no spread to divide by, so
 * each figure below answers it directly.
 */
export const isFlat = box => box.o[0] === box.p[1]

/**
 * Z at a budget `x` for one fixed (o, m, p). With p = o the time is certain,
 * so Z is Z_LIMIT from that value on and -Z_LIMIT below it.
 */
export const zScore = (x, o, m, p) => {
  if (p === o) return x >= o ? Z_LIMIT : -Z_LIMIT
  return (PERT_SPAN * x - o - PERT_WEIGHT * m - p) / (p - o)
}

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

/** A certain size fits a budget of at least that size, and no smaller one. */
function flatConfidence(x, box) {
  const fits = x >= box.m[0]
  const sure = fits ? 1 : 0
  return { zbar: fits ? Z_LIMIT : -Z_LIMIT, center: sure, low: sure, high: sure, kind: 'exact' }
}

/**
 * Z-bar is exactly linear in x: a + s * x. Two evaluations fix the line. A
 * certain time has no line (Z-bar is a step), so its slope is 0.
 */
function lineOf(box) {
  const a = averageZ(0, box)
  return { a, s: isFlat(box) ? 0 : averageZ(1, box) - a }
}

/** A single low, likely, high range as a box with no width. */
export const boxOf = ({ low, likely, high }) => ({
  o: [low, low], m: [likely, likely], p: [high, high],
})

/** Confidence over a box of ranges; `line` is its Z-bar { a, s } and `flat` a certain size. */
export class ConfidenceBox extends Estimator {
  constructor(box, name = 'confidence-box') {
    super(name)
    this.box = box
    this.flat = isFlat(box)
    this.line = lineOf(box)
  }

  estimate() {
    return this.line
  }

  /** Confidence at budget `x`: the percent, the corner floor and ceiling, and its kind. */
  at(x) {
    if (this.flat) return flatConfidence(x, this.box)
    const zbar = averageZ(x, this.box)
    const zs = cornerZs(x, this.box)
    return { zbar, center: phi(zbar), low: phi(zs[0]), high: phi(zs.at(-1)), kind: kindOf(zs) }
  }

  /** The gain of the next point as a share of the most any point can buy (0 to 1). */
  efficiencyAt(x) {
    // A certain size: no next point buys anything.
    return this.flat ? 0 : Math.exp(-(averageZ(x, this.box) ** 2) / 2)
  }

  /** The budget that reaches confidence `p`: a + s * x = zOf(p). */
  capacityFor(p) {
    const z = zOf(p)
    return this.flat ? this.box.m[0] : (z - this.line.a) / this.line.s
  }

  /** The confidence `step` more points buy at budget `x`: the exact difference. */
  gainOf(x, step = 1) {
    const { a, s } = this.line
    return phi(a + s * (x + step)) - phi(a + s * x)
  }

  /**
   * The budget that makes value * confidence - cost * budget largest, where a
   * point costs `cost` and the finished work is worth `value`. Its budget is
   * null when a point costs more than the most it can buy.
   */
  bestBudget({ value, cost }) {
    checkPositive(value, 'value')
    checkPositive(cost, 'cost')
    const { a, s } = this.line
    const level = cost / (value * s)
    if (level >= density(0)) return { budget: null, confidence: null, net: null }
    const z = Math.sqrt(-2 * Math.log(level / density(0)))
    const [confidence, budget] = [phi(z), (z - a) / s]
    return { budget, confidence, net: value * confidence - cost * budget }
  }
}
