// Pure sprint capacity maths (stage 3). No file access; the board is passed in.
import { CLOCK_CONFIG, pointsForTicks } from './devops-clock.mjs'
import { pert, phi, zOf } from './devops-confidence.mjs'

/** Working ticks per sprint after the meetings each role attends (client numbers). */
export const SEAT_TICKS = Object.freeze({ lead: 268, coder: 272 })
/** Placeholder focus factor until stage 4 measures it. */
export const FOCUS_PLACEHOLDER = 0.8
/** Placeholder sigma_C as a share of C until stage 4 measures it. */
export const SIGMA_C_SHARE = 0.1
/** Closed sprints that make a velocity. */
export const VELOCITY_SPRINTS = 3
/** Confidence the plan has to reach (Pr(fits) target). */
export const COMMIT_CONFIDENCE = 0.85

/** Working ticks of one role in a sprint. */
export function seatTicks(role) {
  const ticks = SEAT_TICKS[role]
  if (ticks === undefined) throw new Error(`unknown seat role: ${role}`)
  return ticks
}

/** R: the team's raw points, the sum of its seats' working ticks over ticks per point. */
export function rawPoints(seats, config = CLOCK_CONFIG) {
  const ticks = seats.reduce((sum, seat) => sum + seatTicks(seat.role), 0)
  return pointsForTicks(ticks, config)
}

/** Points of the team's goals that are done in the sprint. */
export function deliveredPoints(board, sprint, team) {
  const row = board.allocations?.[sprint]?.teams.find(t => t.team === team)
  return (row?.goals ?? [])
    .map(goal => board.goals[goal])
    .filter(goal => goal?.state === 'done')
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
  const closed = Object.entries(board.sprints)
    .filter(([id, row]) => row.status === 'closed' && teamPlayed(board, id, team))
    .slice(-VELOCITY_SPRINTS)
  if (closed.length < VELOCITY_SPRINTS) return null
  const points = closed.map(([id]) => deliveredPoints(board, id, team))
  const mean = points.reduce((sum, p) => sum + p, 0) / points.length
  return { sprints: closed.map(([id]) => id), points, mean, sd: sampleSd(points, mean) }
}

const teamPlayed = (board, sprint, team) =>
  (board.allocations?.[sprint]?.teams ?? []).some(t => t.team === team)

/** Plan against the smaller of capacity and mean velocity; capacity alone before velocity. */
export const planAgainst = (capacity, velocityMean) =>
  velocityMean === null || velocityMean === undefined ? capacity : Math.min(capacity, velocityMean)

/** The record the capacity meeting stores: R beside C, with the placeholder labels. */
export function capacityRecord({ seats, f = FOCUS_PLACEHOLDER, velocity = null, shared = [] }) {
  const raw = rawPoints(seats)
  const capacity = f * raw
  return {
    seats: seats.map(s => ({ agent: s.agent, role: s.role, working_ticks: seatTicks(s.role) })),
    raw_points: raw,
    f,
    f_source: f === FOCUS_PLACEHOLDER ? 'placeholder' : 'measured',
    capacity_points: capacity,
    sigma_c: SIGMA_C_SHARE * capacity,
    sigma_source: 'placeholder',
    velocity,
    plan_against: velocity === null ? 'capacity' : 'velocity',
    plan_points: planAgainst(capacity, velocity?.mean),
    shared,
  }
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
export function commitChance({ capacity, sigmaC, items }) {
  const parts = items.map(({ low, likely, high }) => pert(low, likely, high))
  const sumTe = parts.reduce((sum, part) => sum + part.te, 0)
  const variance = parts.reduce((sum, part) => sum + part.sigma ** 2, 0)
  const sigma = Math.sqrt(variance + sigmaC ** 2)
  const z = zScore(capacity - sumTe, sigma)
  const prFits = z === Infinity ? 1 : z === -Infinity ? 0 : phi(z)
  return {
    sum_te: sumTe, sigma_i: Math.sqrt(variance), sigma_c: sigmaC, z, pr_fits: prFits,
    max_te: capacity - zOf(COMMIT_CONFIDENCE) * sigma,
    confidence: COMMIT_CONFIDENCE, below_confidence: prFits < COMMIT_CONFIDENCE,
  }
}
