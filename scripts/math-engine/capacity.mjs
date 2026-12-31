// Pure sprint capacity maths (stage 3). No file access; the board is passed in.
import { Estimator } from './estimator.mjs'
import { CLOCK_CONFIG, pointsForTicks, sprintCalendar } from '../devops-clock.mjs'
import { boxOf } from './box.mjs'
import { Budget } from './budget.mjs'
import { phi, zOf } from './normal.mjs'
import { RangeEstimate, pert, rangeOf } from './range.mjs'

/** The roles a capacity seat takes: its lead sits in every meeting, others skip capacity. */
export const SEAT_ROLES = Object.freeze(['lead', 'coder'])
const ONE_TEAM = ['team-000000']
/** Placeholder focus factor until stage 4 measures it. */
export const FOCUS_PLACEHOLDER = 0.8
/** Placeholder sigma_C as a share of C until stage 4 measures it. */
export const SIGMA_C_SHARE = 0.1
/** Closed sprints that make a velocity. */
export const VELOCITY_SPRINTS = 3
/**
 * Refinement flags an item to split or spike when its spread sigma/TE is
 * above this. Placeholder until stage 4 measures the cutoff (plan default).
 */
export const SPLIT_CUTOFF = 0.35
/** Confidence the plan has to reach (Pr(fits) target) unless planning chooses one. */
export const COMMIT_CONFIDENCE = 0.85
/** The range planning may choose from: a commitment is at least an even bet. */
export const CONFIDENCE_RANGE = Object.freeze([1 / 2, 1 - 1 / 100])

function checkConfidence(confidence) {
  const [low, high] = CONFIDENCE_RANGE
  if (typeof confidence !== 'number' || !(confidence >= low && confidence <= high)) {
    throw new Error(`record.confidence is a number from ${low} to ${high}`)
  }
}

/**
 * Working ticks of one role in a sprint: the sprint's ticks less the meetings
 * the role sits in, read off one team's calendar (client numbers: lead 268,
 * coder 272, since a coder keeps working through the leads-only capacity).
 */
export function seatTicks(role, config = CLOCK_CONFIG) {
  if (!SEAT_ROLES.includes(role)) throw new Error(`unknown seat role: ${role}`)
  const rows = sprintCalendar(ONE_TEAM, config)
  const meetings = rows.filter(row => role === 'lead' || !row.leadsOnly)
    .reduce((sum, row) => sum + row.ticks, 0)
  return config.ticksPerDay * config.daysPerSprint - meetings
}

/** The 0-based tick of a sprint at a { day, tick } position (both from 1). */
const sprintIndex = ({ day, tick }, config) => (day - 1) * config.ticksPerDay + (tick - 1)

/**
 * Working ticks of one role still ahead of `position` in the sprint: the
 * ticks left less the meetings of the role that have not started yet.
 */
export function seatTicksLeft(role, position, config = CLOCK_CONFIG) {
  seatTicks(role, config)
  const elapsed = sprintIndex(position, config)
  const ahead = sprintCalendar(ONE_TEAM, config)
    .filter(row => (role === 'lead' || !row.leadsOnly) && sprintIndex(row, config) >= elapsed)
    .reduce((sum, row) => sum + row.ticks, 0)
  return Math.max(0, config.ticksPerDay * config.daysPerSprint - elapsed - ahead)
}

/** R: the team's raw points, the sum of its seats' working ticks over ticks per point. */
export function rawPoints(seats, config = CLOCK_CONFIG) {
  const ticks = seats.reduce((sum, seat) => sum + seatTicks(seat.role), 0)
  return pointsForTicks(ticks, config)
}

/** The row the sprint's allocation gives a team, or undefined. */
export const teamIn = (board, { sprint, team }) =>
  board.allocations?.[sprint]?.teams?.find(t => t.team === team)

/**
 * Points of the team's goals that were done in the sprint. A goal returned to
 * the backlog and finished in a later sprint counts there, not here.
 */
export function deliveredPoints(board, sprint, team) {
  return (teamIn(board, { sprint, team })?.goals ?? [])
    .map(goal => board.goals[goal])
    .filter(goal => goal?.state === 'done' && goal.sprint === sprint)
    .reduce((sum, goal) => sum + (goal.points ?? 0), 0)
}

/** Sample (n-1) standard deviation; 0 for fewer than two values. */
function sampleSd(values, mean) {
  if (values.length < 2) return 0
  const squares = values.reduce((sum, v) => sum + (v - mean) ** 2, 0)
  return Math.sqrt(squares / (values.length - 1))
}

/** Mean and sd of delivered points over the last three closed sprints; null before that. */
export function velocityOf(board, team) {
  const closed = Object.entries(board.sprints ?? {})
    .filter(([id, row]) => row.status === 'closed' && teamIn(board, { sprint: id, team }))
    .slice(-VELOCITY_SPRINTS)
  if (closed.length < VELOCITY_SPRINTS) return null
  const points = closed.map(([id]) => deliveredPoints(board, id, team))
  const mean = points.reduce((sum, p) => sum + p, 0) / points.length
  return { sprints: closed.map(([id]) => id), points, mean, sd: sampleSd(points, mean) }
}

/** Plan against the smaller of capacity and mean velocity; capacity alone before velocity. */
export const planAgainst = (capacity, velocityMean) =>
  velocityMean === null || velocityMean === undefined ? capacity : Math.min(capacity, velocityMean)

const PLACEHOLDER_FOCUS = Object.freeze({ value: FOCUS_PLACEHOLDER, source: 'placeholder' })

/**
 * The record the capacity meeting stores: R beside C. `focus` is the focus
 * factor with its label ({ value, source }); sigma_C is the deviation of the
 * last three velocities once they exist, else the placeholder share of C.
 */
export function capacityRecord({
  seats, focus = PLACEHOLDER_FOCUS, velocity = null, shared = [], ceiling,
}) {
  const raw = rawPoints(seats)
  const capacity = focus.value * raw
  const record = {
    seats: seats.map(s => ({ agent: s.agent, role: s.role, working_ticks: seatTicks(s.role) })),
    raw_points: raw,
    f: focus.value,
    f_source: focus.source,
    capacity_points: capacity,
    sigma_c: velocity === null ? SIGMA_C_SHARE * capacity : velocity.sd,
    sigma_source: velocity === null ? 'placeholder' : 'measured',
    velocity,
    plan_against: velocity !== null && velocity.mean < capacity ? 'velocity' : 'capacity',
    plan_points: planAgainst(capacity, velocity?.mean),
    shared,
  }
  return underBudget(record, ceiling)
}

/** A client's `--budget`, in points a seat, caps what the team plans against. */
function underBudget(record, ceiling) {
  const most = ceiling === undefined ? Infinity : ceiling * record.seats.length
  if (most >= record.plan_points) return record
  return { ...record, plan_points: most, plan_against: 'budget' }
}

/** Slack over spread; with no spread any slack at all (even 0) fits for sure. */
const zScore = (slack, sigma) => {
  if (sigma > 0) return slack / sigma
  return slack >= 0 ? Infinity : -Infinity
}

/**
 * Chance the planned items fit: Pr = phi((C - sum TE) / sqrt(sum sigma^2 + sigma_C^2)).
 * Each item is { low, likely, high } in points. Below the target it is
 * stored with `below_confidence`, not refused (stage 3 default).
 */
export function commitChance({
  capacity, sigmaC, items, rho = 0, confidence = COMMIT_CONFIDENCE,
}) {
  const parts = items.map(({ low, likely, high }) => pert(low, likely, high))
  const sumTe = parts.reduce((sum, part) => sum + part.te, 0)
  const squares = parts.reduce((sum, part) => sum + part.sigma ** 2, 0)
  const sumSigma = parts.reduce((sum, part) => sum + part.sigma, 0)
  // Items that move together: (1 - rho) * sum(s^2) + rho * (sum s)^2.
  const variance = (1 - rho) * squares + rho * sumSigma ** 2
  const sigma = Math.sqrt(variance + sigmaC ** 2)
  const z = zScore(capacity - sumTe, sigma)
  const prFits = z === Infinity ? 1 : z === -Infinity ? 0 : phi(z)
  return {
    sum_te: sumTe, sigma_i: Math.sqrt(variance), sigma_c: sigmaC, rho, z, pr_fits: prFits,
    max_te: capacity - zOf(confidence) * sigma,
    confidence, below_confidence: prFits < confidence,
  }
}

const BA_ROLE = 'business-analyst'

/**
 * The seats a team's capacity counts, from the team files (knownSeats): its
 * lead as `lead`, every other seat of the team as `coder`. The BA (the one
 * named, or any seat with the BA role) floats between teams and is not
 * counted (stage 3 default).
 */

export function capacitySeats(seats, { team, lead, ba }) {
  const isBa = seat => seat.agent === ba || (seat.roles ?? []).includes(BA_ROLE)
  return seats.filter(seat => seat.team === team && !isBa(seat))
    .map(seat => ({ agent: seat.agent, role: seat.agent === lead ? 'lead' : 'coder' }))
}

/**
 * R7: the goals `team` shares with another team of the sprint's allocation,
 * each with the teams it is shared with. A shared goal counts in each
 * sharing team's capacity and plan.
 */
export function sharedGoals(board, sprint, team) {
  const rows = board.allocations?.[sprint]?.teams ?? []
  const goalsOf = row => new Set([...(row.goals ?? []), ...(row.judged_goals ?? [])])
  const mine = rows.find(row => row.team === team)
  if (mine === undefined) return []
  return [...goalsOf(mine)].map(goal => ({
    goal, with: rows.filter(row => row.team !== team && goalsOf(row).has(goal)).map(r => r.team),
  })).filter(row => row.with.length > 0)
}

/**
 * The commit block Sprint Planning stores: the chance the chosen goals fit
 * the capacity record's plan points. A goal takes its range from
 * `estimates` ({ goal, low, likely, high }), else the cold-start range around
 * its refined points (with the measured `multipliers` once they exist); a
 * goal with neither is listed as `unsized`.
 */
export function planningCommit(board, {
  capacity, goals, estimates = [], multipliers, rho, confidence = COMMIT_CONFIDENCE,
}) {
  checkConfidence(confidence)
  const given = new Map(estimates.map(e => [e.goal, e]))
  const items = []
  const unsized = []
  for (const goal of goals) {
    const range = given.get(goal) ?? { likely: board.goals[goal]?.points }
    if (range.likely === undefined) unsized.push(goal)
    else items.push(rangeOf(range, multipliers))
  }
  if (unsized.length > 0) {
    // A goal with no estimate has no spread: any chance stated would be false.
    return {
      capacity: capacity.plan_points, sum_te: null, pr_fits: null, below_confidence: true,
      confidence, unsized,
    }
  }
  const chance = new Capacity(capacity).commitChance(items, { rho, confidence })
  const budgets = goals.map((goal, i) => ({ goal, ...goalBudget(items[i]) }))
  return { capacity: capacity.plan_points, ...chance, budgets, unsized }
}

/**
 * S-16: one goal's budget at 85% (`Budget` over its
 * range), with the corner floor, the efficiency of the next point and the
 * buffer limit past which a point buys under half the best gain.
 */
export function goalBudget(range) {
  const out = new Budget(boxOf(range), COMMIT_CONFIDENCE).estimate()
  return {
    budget: out.budget, ticks: out.ticks, floor: out.floor, efficiency: out.efficiency,
    buffer_limit: out.buffer_limit,
  }
}

/** One coder seat's points in a sprint: a goal budgeted above it is a split-or-spike candidate. */
export const seatSprintPoints = (config = CLOCK_CONFIG) =>
  pointsForTicks(seatTicks('coder', config), config)

/**
 * S-16, capacity meeting: the sized goals whose budget at the commit
 * confidence is more than one seat can do in the sprint, to split or spike.
 * `ranges` are the ones refinement gave (refinedRanges).
 */
export function oversizedGoals(board, goals, multipliers, ranges = []) {
  const limit = seatSprintPoints()
  const given = new Map(ranges.map(row => [row.goal, row]))
  return goals.filter(goal => board.goals[goal]?.points !== undefined).map(goal => ({
    goal,
    ...goalBudget(rangeOf(given.get(goal) ?? { likely: board.goals[goal].points }, multipliers)),
  })).filter(row => row.budget > limit).map(row => ({ goal: row.goal, budget: row.budget,
    limit, flag: 'split-or-spike' }))
}

/**
 * The spread of a refined item given as low, points (likely) and high:
 * sigma/TE, and `split-or-spike` when above `cutoff` (the measured one, else
 * the placeholder). Undefined when the item gives no range.
 */
export function spreadOf({ low, points, high }, cutoff = SPLIT_CUTOFF) {
  if (low === undefined && high === undefined) return undefined
  const { te, sigma } = new RangeEstimate({ low, likely: points, high }).estimate()
  const spread = sigma / te
  return { low, high, spread, ...(spread > cutoff ? { flag: 'split-or-spike' } : {}) }
}

/**
 * Upper bound on both teams finishing when they share seats: the product of
 * the two chances. Each chance is a number in [0, 1].
 */
export function sharedSeatBound(pA, pB) {
  const chance = (value, name) => {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new Error(`${name} is a chance from 0 to 1`)
    }
    return value
  }
  return chance(pA, 'pA') * chance(pB, 'pB')
}

/**
 * What a blocked item costs other teams: TE times the chance it gates one.
 * That chance is 0 when no other team waits on the item, else 1 less the
 * holding team's chance to finish (1 when `finish` is null, not known).
 */
export function gateCost({ te, finish, waits }) {
  const chance = waits ? 1 - (finish ?? 0) : 0
  return { gate_chance: chance, cost: te === null ? null : te * chance }
}

/** A capacity record (`capacityRecord`), held or previewed, and what fits it. */
export class Capacity extends Estimator {
  constructor(record) {
    super('capacity')
    this.record = record
  }

  estimate() {
    return this.record
  }

  /** K from the schedule: f times the seats' working ticks left, over ticks per point. */
  left(position) {
    const { seats, f } = this.record
    return f * pointsForTicks(seats.reduce((sum, s) => sum + seatTicksLeft(s.role, position), 0))
  }

  /** The chance `items` fit `points`, the record's plan points when not given. */
  commitChance(items, { points = this.record.plan_points, rho, confidence } = {}) {
    return commitChance({
      capacity: points, sigmaC: this.record.sigma_c, items, rho, confidence,
    })
  }
}
