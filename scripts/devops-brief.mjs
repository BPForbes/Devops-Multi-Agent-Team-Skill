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
  EFFICIENCY_FLOOR, boxOf, mvtPoint, rangeOf, suggest,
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

/**
 * S-62: the MVT point of a goal's range over [0, budget], else over
 * [0, buffer_limit] when that window holds none; null when neither does. A
 * goal is past_stop when its next point buys under EFFICIENCY_FLOOR.
 */
export function stopOf(range, { budget, buffer_limit: limit, efficiency }) {
  const box = boxOf(range)
  const found = [budget, limit].filter(hi => hi > 0)
    .map(hi => mvtPoint(0, hi, box).c).find(c => c !== undefined)
  return { mvt_point: found ?? null, past_stop: efficiency < EFFICIENCY_FLOOR }
}

/** The team's goals of the sprint not yet done, each with a suggested budget when sized. */
function candidates(board, { sprint, team }, multipliers) {
  const row = (board.allocations[sprint]?.teams ?? []).find(t => t.team === team)
  return (row?.goals ?? []).filter(goal => board.goals[goal]?.state !== 'done').map(goal => {
    const points = board.goals[goal]?.points
    if (points === undefined) return { goal, points: null, suggested: null }
    const { amount, low, high } = suggest({ likely: points }, multipliers)
    const budget = goalBudget(rangeOf({ likely: points }, multipliers))
    return {
      goal, points, suggested: { amount, low, high },
      efficiency: budget.efficiency, buffer_limit: budget.buffer_limit,
      ...stopOf(rangeOf({ likely: points }, multipliers), budget),
    }
  })
}

/** The team's open goals of the sprint. */
const openGoals = (board, { sprint, team }) =>
  ((board.allocations[sprint]?.teams ?? []).find(t => t.team === team)?.goals ?? [])
    .filter(goal => board.goals[goal]?.state !== 'done')

const PERCENT = 100

/** The percent is given to one decimal place. */
const TENTHS = 10

/** z above this needs attention; below its negative the item is going well. */
const BAND_Z = 1

/** The band of a closed item's z; null when it has none (no spread). */
function bandOf(z) {
  if (z === null) return null
  if (z > BAND_Z) return 'needs-attention'
  return z < -BAND_Z ? 'going-well' : null
}

/** S-61: the team's closed items of the sprint with the retro's scores and band. */
const closedScores = (board, { sprint, team }) => closedItems(board)
  .filter(item => item.sprint === sprint && item.team === team)
  .map(({ work, goal, points, te, sigma, z: score }) => {
    const z = score ?? null
    return { work, goal, actual: points, te: te ?? null, sigma: sigma ?? null, z, band: bandOf(z) }
  })

/**
 * S-60: the chance in percent that the team's open sized work fits the
 * capacity left. K is the held capacity record's plan_points less the points
 * already done (else the preview's capacity_points); R is the sum of TE over
 * the open work rows with a budget; sigma_C and rho are the record's and the
 * measured ones. Null with no capacity or no sized open work.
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
  const { pr_fits: fits } = commitChance({
    capacity: left, sigmaC: record.sigma_c ?? 0, items, rho,
  })
  return Math.round(fits * PERCENT * TENTHS) / TENTHS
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
  daily: (board, where, { seats }) => ({
    over_budget: overBudgetOf(board, where.team),
    chance_to_finish: chanceToFinish(board, where, seats),
  }),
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
