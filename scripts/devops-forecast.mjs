// What the engine adds to a meeting brief: where refinement pays, who holds
// the buffer, the simulated check on a commit, and the measured seat time.
// Pure: the board and the effort records are passed in.
import { humanMinutesFromPoints, observedRatio } from './devops-effort.mjs'
import {
  COMMIT_CONFIDENCE, ITEMS_NEEDED, budgetAt, geometricMean, pert, refineGain,
  seatSprintPoints, sensitivityOf, simulate, splitBuffer,
} from './math-engine/index.mjs'

const HUNDREDTHS = 100
const TENTHS = 10
const PERCENT = 100

/** `value` to two decimals, and a share as a percent to one. */
export const hundredths = value => Math.round(value * HUNDREDTHS) / HUNDREDTHS
export const percentOf = share => Math.round(share * PERCENT * TENTHS) / TENTHS

/** TE and sigma of a range, to two decimals. */
export function spreadFigures({ low, likely, high }) {
  const { te, sigma } = pert(low, likely, high)
  return { te: hundredths(te), sigma: hundredths(sigma) }
}

/**
 * Each sized goal ({ goal, range }) with the Z gained by narrowing either end
 * of its range, the end to narrow first and the Z that one point off each end
 * is worth (`per_point`); the widest sigma comes first.
 */
export function refineFirst(sized) {
  return sized.map(({ goal, range }) => {
    const { cut_high: high, cut_likely: likely, first } = refineGain(range)
    const slope = sensitivityOf(range, budgetAt(range, COMMIT_CONFIDENCE))
    return {
      goal, ...spreadFigures(range), gain_high: hundredths(high),
      gain_likely: hundredths(likely), narrow_first: first,
      per_point: { high: hundredths(-slope.high), likely: hundredths(-slope.likely) },
    }
  }).sort((a, b) => b.sigma - a.sigma || a.goal.localeCompare(b.goal))
}

/** The goals' total budget at the commit confidence, shared out by variance; null with none. */
export function bufferPlan(sized) {
  if (sized.length === 0) return null
  const { total, items } = splitBuffer(
    sized.map(({ goal, range }) => ({ id: goal, ...range })), COMMIT_CONFIDENCE,
  )
  return {
    total: hundredths(total),
    goals: items.map(({ id, buffer, budget }) => ({
      goal: id, buffer: hundredths(buffer), budget: hundredths(budget),
    })),
  }
}

/**
 * The simulated chance, in percent, that the sized goals fit the capacity
 * `record`, and that the longest chain of goals that wait on each other ends
 * within what one seat has in the sprint. Null with no record or no goal.
 */
export function simulatedCommit(board, record, sized) {
  if (record === null || sized.length === 0) return null
  const items = sized.map(({ goal, range }) => ({
    id: goal, range, after: board.goals[goal]?.depends_on ?? [],
  }))
  const out = simulate({
    items, capacity: record.plan_points, sigmaC: record.sigma_c ?? 0,
    span: Number.isFinite(record.f) ? record.f * seatSprintPoints() : undefined,
  })
  return {
    percent: percentOf(out.fits),
    longest_path: out.path_fits === null ? null : percentOf(out.path_fits), runs: out.runs,
  }
}

/** The milliseconds `seat` was active in turns that ended between two times. */
const activeMs = (records, { agent, accepted_at: from, done_at: to }) => records
  .filter(record => record.seat === agent
    && Date.parse(record.to) > Date.parse(from) && Date.parse(record.to) <= Date.parse(to))
  .reduce((sum, record) => sum + (record.active_ms ?? 0), 0)

/**
 * Human minutes per seat minute for each job (S-22): the geometric mean over
 * closed work with recorded seat time, labelled measured from ITEMS_NEEDED
 * items. It calibrates only: no clock or budget reads it.
 */
export function effortByJob(board, records) {
  const byJob = new Map()
  for (const row of Object.values(board.assignments)) {
    if (row.actual === undefined || !row.accepted_at || !row.done_at) continue
    const ratio = observedRatio(humanMinutesFromPoints(row.actual.points), activeMs(records, row))
    if (ratio > 0) byJob.set(row.job, [...(byJob.get(row.job) ?? []), ratio])
  }
  return Object.fromEntries([...byJob].map(([job, ratios]) => [job, {
    value: hundredths(geometricMean(ratios)), have: ratios.length, needs: ITEMS_NEEDED,
    source: ratios.length >= ITEMS_NEEDED ? 'measured' : 'placeholder',
  }]))
}
