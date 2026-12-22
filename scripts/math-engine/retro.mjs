// How honest a sprint's estimates were (S-14, S-21, S-61): the band of each
// closed item, the bias, the share within one sigma and the commitment's
// Brier score. No file access; the board is passed in.
import { Estimator } from './estimator.mjs'
import { FAR_Z, closedItems } from './calibration.mjs'

/** z above this needs attention; below its negative the item is going well. */
const BAND_Z = 1
/** An average z past this, either way, is a bias. */
const BIAS_Z = 0.5
/** Items that land within one sigma when the ranges are right (measured by simulation). */
export const COVERAGE_TARGET = 0.61
/** Fewer scored items than this give no verdict on the ranges. */
export const COVERAGE_ITEMS = 5
/** The two-sided 95% z. */
const Z_95 = 1.96

/** The band of a closed item's z; 'no spread' when it has none (no sigma or no estimate). */
export function bandOf(z) {
  if (z === null || z === undefined) return 'no spread'
  if (z > BAND_Z) return 'needs-attention'
  return z < -BAND_Z ? 'going-well' : 'on estimate'
}

const biasVerdict = value => {
  if (value > BIAS_Z) return 'underestimating'
  return value < -BIAS_Z ? 'padding' : 'balanced'
}

/** The average z of `scores` and what it says of the estimates; null with none. */
export function biasOf(scores) {
  if (scores.length === 0) return null
  const value = scores.reduce((sum, z) => sum + z, 0) / scores.length
  return { value, items: scores.length, verdict: biasVerdict(value) }
}

/** The 95% band for the share of `n` items within one sigma of their estimate. */
export function coverageBand(n) {
  const half = Z_95 * Math.sqrt(COVERAGE_TARGET * (1 - COVERAGE_TARGET) / n)
  return { low: Math.max(0, COVERAGE_TARGET - half), high: Math.min(1, COVERAGE_TARGET + half) }
}

function coverageVerdict(within, n) {
  if (n < COVERAGE_ITEMS) return 'too few items'
  const { low, high } = coverageBand(n)
  if (within < low) return 'ranges too narrow'
  return within > high ? 'ranges too wide' : 'ranges fit'
}

/** The share of `scores` within one sigma, against the band for that many; null with none. */
export function coverageOf(scores) {
  if (scores.length === 0) return null
  const within = scores.filter(z => Math.abs(z) <= 1).length / scores.length
  return {
    within, items: scores.length, ...coverageBand(scores.length),
    verdict: coverageVerdict(within, scores.length),
  }
}

/** The Brier score of a stated chance: 0 is a perfect call, 1 the worst. */
export const brierOf = (chance, delivered) => (chance - (delivered ? 1 : 0)) ** 2

/** The team's commitment of the sprint: the chance stated and whether it was delivered. */
function commitment(board, { sprint, team }) {
  const held = Object.values(board.meetings ?? {}).find(m => m.kind === 'planning'
    && m.state === 'held' && m.sprint === sprint && m.team === team)
  const commit = held?.record?.commit
  if (!Number.isFinite(commit?.pr_fits) || !(commit.budgets?.length > 0)) return null
  const delivered = commit.budgets.every(({ goal }) =>
    board.goals[goal]?.state === 'done' && board.goals[goal].sprint === sprint)
  return {
    chance: commit.pr_fits, delivered, brier: brierOf(commit.pr_fits, delivered),
  }
}

/** The checks a retro makes on the closed items of one team in one sprint. */
export class SprintCheck extends Estimator {
  constructor(board, { sprint, team }) {
    super('sprint-check')
    Object.assign(this, { board, sprint, team })
    this.items = closedItems(board).filter(item => item.sprint === sprint && item.team === team)
  }

  /** Bias, coverage and commitment. */
  estimate() {
    const scores = this.items.map(item => item.z).filter(Number.isFinite)
    return {
      bias: biasOf(scores), coverage: coverageOf(scores),
      commitment: commitment(this.board, this),
    }
  }

  /**
   * The items with their z-scores, and those more than FAR_Z sigmas from the
   * estimate (to re-estimate at refinement).
   */
  scores() {
    const items = this.items.map(({ work, goal, points, te, z }) =>
      ({ work, goal, points, te: te ?? null, z: z ?? null }))
    const far = items.filter(item => item.z !== null && Math.abs(item.z) > FAR_Z)
      .map(item => item.work)
    return { items, far_from_estimate: far }
  }
}
