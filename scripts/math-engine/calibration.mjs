// Pure measurement of closed work (stage 4): each closed item's actual ticks
// beside its estimate, and the figures a retro measures from them. No file
// access; the board is passed in.
import { Estimator } from './estimator.mjs'
import {
  FOCUS_PLACEHOLDER, SIGMA_C_SHARE, SPLIT_CUTOFF, VELOCITY_SPRINTS, capacityRecord,
  deliveredPoints, sharedGoals, teamIn, velocityOf,
} from './capacity.mjs'
import { CLOCK_CONFIG, chargedTicks } from '../devops-clock.mjs'
import { COLD_HIGH, COLD_LOW, RangeEstimate, pert, rangeOf } from './range.mjs'

const MINUTES_PER_HOUR = 60
/** Hours of one story point: 8 ticks of 15 minutes. */
const HOURS_PER_POINT = CLOCK_CONFIG.ticksPerPoint * CLOCK_CONFIG.tickMinutes / MINUTES_PER_HOUR
/** Closed items the range multipliers and the split cutoff need. */
export const ITEMS_NEEDED = 8
/** Closed sprints the correlation needs. */
export const RHO_SPRINTS = 3
/** Placeholder correlation between the items of one sprint. */
export const RHO_PLACEHOLDER = 0.3
const RHO_MAX = 0.95
/** The measured split cutoff is never below this. */
export const CUTOFF_FLOOR = 0.25
const LOW_PERCENTILE = 0.1
const HIGH_PERCENTILE = 0.9
const CUTOFF_PERCENTILE = 0.75
/** A measured focus factor stays inside these bounds. */
const FOCUS_MIN = 0.05
const FOCUS_MAX = 1
/** An item this many sigmas from its estimate is listed for the retro. */
export const FAR_Z = 2
/** The newest closed items read; older ones no longer describe the team. */
export const MAX_CLOSED = 200

const PLACEHOLDER = 'placeholder'
const MEASURED = 'measured'

/**
 * A work row's estimate in points: low, likely and high. An hours budget is
 * converted at 2 hours a point. A budget stored with no range (an old call)
 * takes its amount as likely with the cold-start range, marked `cold`; that
 * range uses `multipliers` (measured ones, else the placeholders). Null when
 * the row has no budget.
 */
export function estimateOf(row, multipliers) {
  const budget = row?.budget
  if (budget === undefined) return null
  const scale = budget.unit === 'hours' ? 1 / HOURS_PER_POINT : 1
  const likely = budget.likely ?? budget.amount
  const range = rangeOf({ low: budget.low, likely, high: budget.high }, multipliers)
  return {
    unit: budget.unit, low: range.low * scale, likely: range.likely * scale,
    high: range.high * scale, cold: range.cold || budget.cold === true,
  }
}

/** The newest range a held refinement or planning gave `goal`, if any. */
function givenRange(board, goal) {
  // Only a planning that stored a commit had its estimates checked.
  const rowsOf = ({ kind, record }) => (kind === 'refinement'
    ? record?.items ?? [] : (record?.commit && record.estimates) ?? [])
  const last = Object.values(board.meetings ?? {}).filter(m => m.state === 'held')
    .sort((a, b) => String(a.held_at).localeCompare(String(b.held_at)))
    .flatMap(rowsOf)
    .findLast(row => row.goal === goal && (row.likely ?? row.points) > 0)
  return last && { low: last.low, likely: last.likely ?? last.points, high: last.high }
}

/**
 * The range each of `goals` is planned with: the one in `estimates`, else the
 * low and high its refinement gave while its points still stand. A goal with
 * neither is left out: it takes the cold start around its points.
 */
export function refinedRanges(board, goals, estimates = []) {
  const given = new Map(estimates.map(row => [row.goal, row]))
  return goals.flatMap(goal => {
    if (given.has(goal)) return [given.get(goal)]
    const range = givenRange(board, goal)
    const stands = range?.low !== undefined && range.likely === board.goals?.[goal]?.points
    return stands ? [{ goal, ...range }] : []
  })
}

/** The range an idea was raised with, else its goal's: how wide a spike on it is. */
function ideaRange(board, id) {
  const idea = board.ideas?.[id]
  if (idea === undefined) return undefined
  const points = board.goals?.[idea.goal]?.points
  return idea.estimate ?? givenRange(board, idea.goal)
    ?? (points > 0 ? { likely: points } : undefined)
}

/** True for a stamped actual that nothing may replace. */
export const isFinal = actual => actual !== undefined && actual.provisional !== true

/**
 * Stores a closed clock item's actual ticks on its work row, beside the
 * estimate in force. The board is what the retro and the briefs read, and
 * the clock file can be absent, so the board keeps its own copy. The first
 * close wins: a second call changes nothing, unless the first was provisional
 * (closed by completion); then the ticks refresh and the estimate stays.
 */
export function stampActual(board, { work, item, goalSpans = [] }) {
  const row = board.assignments?.[work]
  if (row === undefined || item?.end === undefined || isFinal(row.actual)) return board
  const estimate = row.actual === undefined
    ? estimateOf(row, new Calibration(board).multipliers) : row.actual.estimate
  const next = structuredClone(board)
  next.assignments[work].actual = {
    ticks: item.ticks, points: item.points, start: item.start.clock, end: item.end.clock,
    clock_sprint: item.end.sprint, sprint: board.goals?.[row.goal]?.sprint ?? '',
    estimate, goal_charged_ticks: chargedTicks(goalSpans),
    ...(item.provisional ? { provisional: true } : {}),
    ...(item.spans === undefined ? {} : { spans: item.spans }),
  }
  return next
}

/** TE, sigma, z, the actual over likely ratio and the spread of one closed item. */
function scoreOf(actual) {
  const estimate = actual.estimate
  if (estimate === null || estimate === undefined) return {}
  const { te, sigma } = pert(estimate.low, estimate.likely, estimate.high)
  return {
    te, sigma, z: sigma > 0 ? (actual.points - te) / sigma : null,
    ratio: actual.points / estimate.likely, spread: sigma / te, cold: estimate.cold,
  }
}

/**
 * The closed items: work rows that carry `actual`, oldest first, each with
 * its estimate and z-score when it had a budget. Only the newest MAX_CLOSED
 * are returned.
 */
export function closedItems(board) {
  return Object.entries(board.assignments ?? {})
    .filter(([, row]) => row.actual !== undefined)
    .sort(([, a], [, b]) => closeOrder(a.actual, b.actual))
    .map(([work, row]) => ({
      work, goal: row.goal, team: row.team, sprint: row.actual.sprint,
      ticks: row.actual.ticks, points: row.actual.points, estimate: row.actual.estimate,
      ...scoreOf(row.actual),
    }))
    .slice(-MAX_CLOSED)
}

/** Orders two stamped actuals by the clock position where each closed. */
function closeOrder(a, b) {
  const at = actual => [actual.clock_sprint ?? 0, actual.end?.[0] ?? 0, actual.end?.[1] ?? 0]
  const [x, y] = [at(a), at(b)]
  return (x[0] - y[0]) || (x[1] - y[1]) || (x[2] - y[2])
}

/** Done work rows that cannot be measured: no actual ticks, or no estimate. */
export const unmeasuredCount = board => Object.values(board.assignments ?? {})
  .filter(row => row.state === 'done' && (row.actual === undefined || row.actual.estimate === null))
  .length

/** The value at fraction `p` of `values` by linear interpolation (R-7). */
export function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b)
  if (sorted.length === 0) return undefined
  const at = (sorted.length - 1) * p
  const below = Math.floor(at)
  const above = Math.min(sorted.length - 1, below + 1)
  return sorted[below] + (sorted[above] - sorted[below]) * (at - below)
}

const sourced = ({ have, needs, ...rest }) => ({
  source: have >= needs ? MEASURED : PLACEHOLDER, needs, have, ...rest,
})
const labelled = (value, have) => ({ value, ...sourced(have) })

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

/** The record of the capacity meeting `team` held in `sprint`, if any. */
function capacityOf(board, sprint, team) {
  return Object.values(board.meetings ?? {}).find(m => m.kind === 'capacity'
    && m.state === 'held' && m.sprint === sprint && m.team === team)?.record
}

/** The sprints `team` can measure f on: closed ones, and `current` (its retro runs). */
function focusSprints(board, team, current) {
  return Object.entries(board.sprints ?? {})
    .filter(([id, row]) => (row.status === 'closed' || id === current)
      && capacityOf(board, id, team)?.raw_points > 0)
    .map(([id]) => id).slice(-VELOCITY_SPRINTS)
}

/** True when every goal `team` finished in `sprint` has points: its delivery can be counted. */
function sized(board, sprint, team) {
  return (teamIn(board, { sprint, team })?.goals ?? []).map(goal => board.goals[goal])
    .filter(goal => goal?.state === 'done' && goal.sprint === sprint)
    .every(goal => goal.points !== undefined)
}

/**
 * The focus factor f of `team`: delivered points over raw points R, the mean
 * of its last three sprints with a capacity record (one is enough). The plan
 * text divides by capacity points, which already hold f; raw points are used.
 * A sprint with a done goal that was never sized is left out and counted in
 * `unsized_sprints`: its delivery would read as too low.
 */
export function focusFactor(board, { team, sprint }) {
  const all = focusSprints(board, team, sprint)
  const sprints = all.filter(id => sized(board, id, team))
  const have = { have: sprints.length, needs: 1, unsized_sprints: all.length - sprints.length }
  if (sprints.length === 0) return labelled(FOCUS_PLACEHOLDER, have)
  const shares = sprints.map(id =>
    deliveredPoints(board, id, team) / capacityOf(board, id, team).raw_points)
  const mean = shares.reduce((sum, share) => sum + share, 0) / shares.length
  return labelled(clamp(mean, FOCUS_MIN, FOCUS_MAX), have)
}

/**
 * The capacity spread sigma_C of `team`: the sample deviation of its last
 * three velocities, else the placeholder share of `capacity` (null when no
 * capacity is known). Velocities count closed sprints only, so a sprint whose
 * retro is running joins at the next one.
 */
export function capacitySpread(board, { team, capacity }) {
  const velocity = velocityOf(board, team)
  const have = { have: velocity === null ? 0 : VELOCITY_SPRINTS, needs: VELOCITY_SPRINTS }
  const share = capacity === undefined ? null : SIGMA_C_SHARE * capacity
  return labelled(velocity === null ? share : velocity.sd, have)
}

/** The z-scores of the closed items of each sprint with two or more of them. */
function sprintScores(items) {
  const bySprint = new Map()
  for (const item of items) {
    if (item.z === null || item.z === undefined) continue
    bySprint.set(item.sprint, [...(bySprint.get(item.sprint) ?? []), item.z])
  }
  return [...bySprint.values()].filter(scores => scores.length >= 2)
}

/**
 * The correlation rho between the items of one sprint:
 * sum(S^2 - n) / sum n(n - 1), where S is a sprint's summed z-scores and n
 * its item count. Kept between 0 and RHO_MAX.
 */
export function correlation(items) {
  const sprints = sprintScores(items)
  const have = { have: sprints.length, needs: RHO_SPRINTS }
  if (sprints.length < RHO_SPRINTS) return labelled(RHO_PLACEHOLDER, have)
  let top = 0
  let bottom = 0
  for (const scores of sprints) {
    const sum = scores.reduce((total, z) => total + z, 0)
    top += sum ** 2 - scores.length
    bottom += scores.length * (scores.length - 1)
  }
  return labelled(clamp(top / bottom, 0, RHO_MAX), have)
}

/**
 * The cold-start multipliers of likely: the 10th and 90th percentile of
 * actual over likely. A measured pair that does not straddle 1 is rejected
 * and the placeholders stay.
 */
export function rangeMultipliers(items) {
  const ratios = items.filter(item => item.ratio !== undefined).map(item => item.ratio)
  const have = { have: ratios.length, needs: ITEMS_NEEDED }
  const cold = { low: COLD_LOW, high: COLD_HIGH }
  if (ratios.length < ITEMS_NEEDED) return { ...cold, ...sourced(have) }
  const low = percentile(ratios, LOW_PERCENTILE)
  const high = percentile(ratios, HIGH_PERCENTILE)
  if (!(low > 0 && low < 1 && high > 1)) {
    return { ...cold, ...sourced(have), source: PLACEHOLDER, rejected: { low, high } }
  }
  return { low, high, ...sourced(have) }
}

/**
 * The split-or-spike cutoff: the 75th percentile of sigma/TE over closed
 * items with a given range, never below CUTOFF_FLOOR. Cold-start ranges all
 * share one spread, so they are left out.
 */
export function splitCutoff(items) {
  const spreads = items.filter(item => item.spread !== undefined && item.cold !== true)
    .map(item => item.spread)
  const have = { have: spreads.length, needs: ITEMS_NEEDED }
  if (spreads.length < ITEMS_NEEDED) return labelled(SPLIT_CUTOFF, have)
  return labelled(Math.max(CUTOFF_FLOOR, percentile(spreads, CUTOFF_PERCENTILE)), have)
}

/** The geometric mean of positive `values`; undefined when there are none. */
export function geometricMean(values) {
  const positive = values.filter(value => value > 0)
  if (positive.length === 0) return undefined
  return Math.exp(positive.reduce((sum, value) => sum + Math.log(value), 0) / positive.length)
}

/**
 * The geometric mean of actual over likely for each job type of the closed
 * items, labelled measured once a job has ITEMS_NEEDED of them. A ratio is
 * multiplicative, so the geometric mean treats 2x and 0.5x as opposites.
 */
export function ratioByJob(board) {
  const byJob = new Map()
  for (const item of closedItems(board)) {
    const job = board.assignments[item.work]?.job
    if (job === undefined || !(item.ratio > 0)) continue
    byJob.set(job, [...(byJob.get(job) ?? []), item.ratio])
  }
  return Object.fromEntries([...byJob].map(([job, ratios]) => [
    job, labelled(geometricMean(ratios), { have: ratios.length, needs: ITEMS_NEEDED }),
  ]))
}

/**
 * The goals whose points sit more than FAR_Z deviations from their peers, on
 * the log scale (points grow by ratio). `sized` is [{ goal, points }]; each
 * goal is judged against the others and only when they number ITEMS_NEEDED.
 */
export function farFromPeers(sized) {
  const logs = sized.filter(row => row.points > 0)
    .map(row => [row.goal, Math.log(row.points), row.points])
  return logs.flatMap(([goal, value, points]) => {
    const peers = logs.filter(([other]) => other !== goal).map(([, log]) => log)
    if (peers.length < ITEMS_NEEDED) return []
    const mean = peers.reduce((sum, log) => sum + log, 0) / peers.length
    const squares = peers.reduce((sum, log) => sum + (log - mean) ** 2, 0)
    const sd = Math.sqrt(squares / (peers.length - 1))
    const z = sd > 0 ? (value - mean) / sd : Math.sign(value - mean) * Infinity
    return Math.abs(z) > FAR_Z ? [{ goal, points, z: Number.isFinite(z) ? z : null }] : []
  })
}

/**
 * The figures measured from a board's closed work, read once on first use.
 * `team` and `sprint` scope the ones that belong to a team; `sprint` may be
 * one still open whose retro is running. Nothing is stored on the board.
 */
export class Calibration extends Estimator {
  #items
  #multipliers

  constructor(board, { team, sprint } = {}) {
    super('calibration')
    Object.assign(this, { board, team, sprint })
  }

  get items() {
    this.#items ??= closedItems(this.board)
    return this.#items
  }

  get multipliers() {
    this.#multipliers ??= rangeMultipliers(this.items)
    return this.#multipliers
  }

  get splitCutoff() {
    return splitCutoff(this.items)
  }

  /** The correlation; undefined while it is only the placeholder (no correlation). */
  get measuredRho() {
    const rho = correlation(this.items)
    return rho.source === MEASURED ? rho.value : undefined
  }

  /** Every measured figure with its label: f and sigma_C of the team, the rest of the project. */
  estimate() {
    const { board, team, sprint, items } = this
    const capacity = capacityOf(board, sprint, team)?.capacity_points
    return {
      f: focusFactor(board, { team, sprint }),
      sigma_c: capacitySpread(board, { team, capacity }),
      rho: correlation(items),
      multipliers: this.multipliers,
      split_cutoff: this.splitCutoff,
      ratio_by_job: ratioByJob(board),
      items: items.length,
      unmeasured: unmeasuredCount(board),
    }
  }

  /** The team's capacity record for `seats` in the sprint; f counts closed sprints only. */
  capacityRecord(seats) {
    const { board, team, sprint } = this
    return capacityRecord({
      seats, focus: focusFactor(board, { team }), velocity: velocityOf(board, team),
      shared: sharedGoals(board, sprint, team),
      ceiling: board.project?.budgets?.perSeat ?? undefined,
    })
  }

  /**
   * TE and sigma of an item in points: a work row's budget, else a goal's
   * newest given range, else the cold start around its points. An idea takes
   * the range it was raised with, else its goal's. Null with no estimate.
   */
  itemEstimate(id) {
    const { board, multipliers } = this
    const rows = board.assignments ?? {}
    const row = rows[id] ?? Object.values(rows).find(entry => entry.item === id)
    const points = board.goals?.[id]?.points
    const given = ideaRange(board, id) ?? givenRange(board, id)
      ?? (points > 0 ? { likely: points } : undefined)
    const range = row === undefined ? given : estimateOf(row, multipliers)
    return range ? new RangeEstimate(range, multipliers).estimate() : null
  }
}
