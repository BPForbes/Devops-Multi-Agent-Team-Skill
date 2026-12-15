// Read-only meeting briefs (S-19): the numbers a lead walks in with, one
// shape per meeting kind. Pure: the board is passed in and nothing is written.
import { OPEN_WORK_STATES, need, normalizeBoard } from './devops-board.mjs'
import { budgetOf } from './devops-budget.mjs'
import {
  calibrationFor, closedItems, focusFactor, rangeMultipliers, splitCutoff, sprintScoresOf,
} from './devops-calibration.mjs'
import {
  capacityRecord, goalBudget, oversizedGoals, sharedGoals, velocityOf,
} from './devops-capacity.mjs'
import { rangeOf, suggest } from './devops-confidence.mjs'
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
    }
  })
}

/** The team's open goals of the sprint. */
const openGoals = (board, { sprint, team }) =>
  ((board.allocations[sprint]?.teams ?? []).find(t => t.team === team)?.goals ?? [])
    .filter(goal => board.goals[goal]?.state !== 'done')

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
  daily: (board, where) => ({ over_budget: overBudgetOf(board, where.team) }),
  refinement: (board, where) => ({
    split_cutoff: splitCutoff(closedItems(board)),
    far_from_estimate: sprintScoresOf(board, where).far_from_estimate,
  }),
  review: () => ({}),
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
