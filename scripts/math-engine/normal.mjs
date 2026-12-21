import { need } from '../devops-board.mjs'

// Abramowitz and Stegun 7.1.26: erf to about 1.5e-7.
const ERF_P = 0.3275911
const ERF_A5 = 1.061405429
const ERF_A4 = -1.453152027
const ERF_A3 = 1.421413741
const ERF_A2 = -0.284496736
const ERF_A1 = 0.254829592
const ERF_COEFFICIENTS = Object.freeze([ERF_A5, ERF_A4, ERF_A3, ERF_A2, ERF_A1])
const HALF = 0.5
export const Z_LIMIT = 8
const BISECTION_STEPS = 60
export const TWO_PI = 2 * Math.PI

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

/** Bell-curve height at z. */
export const density = z => Math.exp(-z * z / 2) / Math.sqrt(TWO_PI)
