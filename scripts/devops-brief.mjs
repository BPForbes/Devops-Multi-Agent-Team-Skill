// Read-only meeting briefs (S-19): the numbers a lead walks in with, one
// shape per meeting kind. Pure: the board is passed in and nothing is written.
import { OPEN_WORK_STATES, need, normalizeBoard } from './devops-board.mjs'
import { budgetOf } from './devops-budget.mjs'
import {
  calibrationFor, closedItems, estimateOf, focusFactor, measuredRho, rangeMultipliers,
  splitCutoff, sprintScoresOf,
} from './devops-calibration.mjs'
import {
  capacityRecord, commitChance, deliveredPoints, goalBudget, oversizedGoals, sharedGoals,
  velocityOf,
} from './devops-capacity.mjs'
import {
  EFFICIENCY_FLOOR, boxOf, capacityFor, mvtPoint, rangeOf, suggest,
} from './devops-confidence.mjs'
import { MEETING_KINDS, agendaOf, heldMeetings } from './devops-scrum.mjs'

/** The record of the team's first held meeting of `kind` in the sprint, if any. */
const heldRecord = (board, { sprint, team }, kind) =>
  heldMeetings(board, { sprint, team, kinds: [kind] })[0]?.record ?? null

/** What the capacity record would hold for `seats` today; null with no seats. */
function capacityPreview(board, { sprint, team }, seats) {
  if (!Array.isArray(seats) || seats.length === 0) return null
  const record = capacityRecord({
    seats, focus: focusFactor(board, { team }), velocity: velocityOf(board, team),
    shared: sharedGoals(board, sprint, team),
  })
  const { raw_points: raw, capacity_points: capacity, sigma_c: sigma } = record
  return {
    raw_points: raw, capacity_points: capacity, sigma_c: sigma,
    sigma_source: record.sigma_source, plan_points: record.plan_points,
    plan_against: record.plan_against,
  }
}

/** The confidence at the low end of the MVT window: the 50% budget. */
const WINDOW_LOW_CONFIDENCE = 0.5

/**
 * S-62: the MVT point of a box over [low, high] (the 50% and 85% budgets),
 * else over [0, buffer_limit] when that window holds none; null when neither
 * does. A goal is past_stop when its next point buys under EFFICIENCY_FLOOR.
 */
export function stopOf(box, { low, high, buffer_limit: limit, efficiency }) {
  const windows = [[low, high], [0, limit]].filter(([lo, hi]) => hi > lo)
  const found = windows.map(([lo, hi]) => mvtPoint(lo, hi, box).c).find(c => c !== undefined)
  return { mvt_point: found ?? null, past_stop: efficiency < EFFICIENCY_FLOOR }
}

/** The budget the planning meeting stored for `goal`, if it was held with one. */
const storedBudget = (board, where, goal) =>
  heldRecord(board, where, 'planning')?.commit?.budgets?.find(row => row.goal === goal)

/**
 * The team's goals of the sprint not yet done, each with a suggested budget when sized.
 * Efficiency and buffer_limit come from the budget the planning meeting stored for the
 * goal, else from the range recomputed here.
 */
function candidates(board, where, multipliers) {
  const row = (board.allocations[where.sprint]?.teams ?? []).find(t => t.team === where.team)
  return (row?.goals ?? []).filter(goal => board.goals[goal]?.state !== 'done').map(goal => {
    const points = board.goals[goal]?.points
    if (points === undefined) return { goal, points: null, suggested: null }
    const { amount, low, high } = suggest({ likely: points }, multipliers)
    const range = rangeOf({ likely: points }, multipliers)
    const budget = goalBudget(range)
    const used = storedBudget(board, where, goal) ?? budget
    const box = boxOf(range)
    const window = { low: capacityFor(WINDOW_LOW_CONFIDENCE, box), high: budget.budget }
    return {
      goal, points, suggested: { amount, low, high },
      efficiency: used.efficiency, buffer_limit: used.buffer_limit,
      ...stopOf(box, { ...window, ...used }),
    }
  })
}

/** The team's open goals of the sprint. */
const openGoals = (board, { sprint, team }) =>
  ((board.allocations[sprint]?.teams ?? []).find(t => t.team === team)?.goals ?? [])
    .filter(goal => board.goals[goal]?.state !== 'done')

const PERCENT = 100

const TENTHS = 10
const HUNDREDTHS = 100

/** `value` to one decimal place, and to two. */
const tenths = value => Math.round(value * TENTHS) / TENTHS
const hundredths = value => Math.round(value * HUNDREDTHS) / HUNDREDTHS

/** z above this needs attention; below its negative the item is going well. */
const BAND_Z = 1

/** The band of a closed item's z; 'no spread' when it has none (no sigma or no estimate). */
function bandOf(z) {
  if (z === null) return 'no spread'
  if (z > BAND_Z) return 'needs-attention'
  return z < -BAND_Z ? 'going-well' : 'on estimate'
}

/**
 * S-61: every item closed in the sprint, all teams (the review is one joint
 * meeting), with the retro's scores and band.
 */
const closedScores = (board, { sprint }) => closedItems(board)
  .filter(item => item.sprint === sprint)
  .map(({ work, goal, team, points, te, sigma, z: score }) => {
    const z = score ?? null
    return {
      work, goal, team, actual: points, te: te ?? null, sigma: sigma ?? null, z,
      band: bandOf(z),
    }
  })

/**
 * S-60: the chance in percent, with its Z, that the team's open sized work
 * fits the capacity left. K is the held capacity record's plan_points less
 * the points already done (else the preview's capacity_points). It is in
 * points because the board holds no clock position; the plan's schedule
 * form (f times the working ticks left over 8) needs that position, so it is
 * a documented deviation. R is the sum of TE over the open work rows with a
 * budget; sigma_C and rho are the record's and the measured ones. Null with
 * no capacity or no sized open work.
 */
function chanceToFinish(board, where, seats) {
  const record = heldRecord(board, where, 'capacity') ?? capacityPreview(board, where, seats)
  const items = Object.values(board.assignments)
    .filter(row => row.team === where.team && OPEN_WORK_STATES.has(row.state))
    .map(estimateOf).filter(estimate => estimate !== null)
  if (record === null || items.length === 0) return null
  const left = (record.plan_points ?? record.capacity_points)
    - deliveredPoints(board, where.sprint, where.team)
  const rho = measuredRho(closedItems(board)) ?? 0
  const { pr_fits: fits, z } = commitChance({
    capacity: left, sigmaC: record.sigma_c ?? 0, items, rho,
  })
  return { percent: tenths(fits * PERCENT), z: Number.isFinite(z) ? hundredths(z) : null }
}

/** The team's open work that is over its budget. */
const overBudgetOf = (board, team) => Object.entries(board.assignments)
  .filter(([id, row]) => row.team === team && OPEN_WORK_STATES.has(row.state)
    && budgetOf(board, id).over)
  .map(([id]) => id)

const BRIEFS = {
  capacity: (board, where, { seats }) => ({
    f: focusFactor(board, where), velocity: velocityOf(board, where.team),
    record: capacityPreview(board, where, seats),
    oversized: oversizedGoals(board, openGoals(board, where), rangeMultipliers(closedItems(board))),
  }),
  planning(board, where) {
    const multipliers = rangeMultipliers(closedItems(board))
    return {
      capacity: heldRecord(board, where, 'capacity'), multipliers,
      goals: candidates(board, where, multipliers),
      commit: heldRecord(board, where, 'planning')?.commit ?? null,
    }
  },
  daily(board, where, { seats }) {
    const finish = chanceToFinish(board, where, seats)
    return {
      over_budget: overBudgetOf(board, where.team),
      chance_to_finish: finish?.percent ?? null, finish,
    }
  },
  refinement: (board, where) => ({
    split_cutoff: splitCutoff(closedItems(board)),
    far_from_estimate: sprintScoresOf(board, where).far_from_estimate,
  }),
  review: (board, where) => ({ closed: closedScores(board, where) }),
  retro: (board, where) => ({ measured: calibrationFor(board, where) }),
}

/**
 * The brief for a meeting of `kind` held by `team` in `sprint`: the items of
 * concern (agendaOf) and the figures that kind works with. `seats` are the
 * team's capacity seats, for the capacity preview.
 */
export function meetingBrief(given, { kind, sprint, team, seats }) {
  need(MEETING_KINDS.includes(kind), `a meeting is one of: ${MEETING_KINDS.join(', ')}`)
  const board = normalizeBoard(given)
  need(board.sprints?.[sprint] !== undefined, `unknown sprint: ${sprint}`)
  const where = { sprint, team }
  return {
    kind, sprint, team, ...agendaOf(board, { kind, ...where }),
    ...BRIEFS[kind](board, where, { seats }),
  }
}
