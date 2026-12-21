// The receiving side of a cross-team hand-off (S-67, S-70): its estimate, the
// chance both teams finish, and the rule that a gating hand-off is accepted
// only with the receiving team's estimate. Pure rules over the board.
import { ackHandoff, need } from './devops-board.mjs'
import { HANDOFF_JOBS, PASS_KINDS, isCrossTeam, isLend } from './devops-handoff.mjs'
import { checkRange, estimateOf, rangeOf } from './math-engine/index.mjs'

/** The points range a work row stores: its budget, else its work.estimate points. */
function rangeOfRow(row) {
  if (row.budget !== undefined) return estimateOf(row)
  const points = row.estimate?.points
  return points === undefined ? null : rangeOf({ likely: points })
}

/** The first range the rows that pass `keep` store, or null. */
function firstRange(board, keep) {
  const row = Object.values(board.assignments ?? {}).find(entry =>
    keep(entry) && rangeOfRow(entry) !== null)
  return row === undefined ? null : rangeOfRow(row)
}

/** The estimate the receiving team itself gave: on the hand-off, else on its own work. */
export function receivingEstimate(board, { payload, estimate }) {
  if (estimate !== undefined) return rangeOf(estimate)
  return firstRange(board, row => row.team === payload.to.team
    && (row.item === payload.item || row.goal === payload.goal))
}

/** The range a hand-off adds to its sender's chance: the receiver's, else the item's. */
export const handoffRange = (board, row) => receivingEstimate(board, row)
  ?? firstRange(board, entry => entry.item === row.payload.item)

/** Whether `row` is work another team waits on: not a loan, a send-back or a sign-off. */
export const gates = row => !isLend(row) && isCrossTeam(row.payload)
  && PASS_KINDS.includes(row.payload.kind) && !HANDOFF_JOBS.includes(row.payload.to.job)

/**
 * The addressee accepts a hand-off. One that gates another team needs the
 * receiving team's estimate: `estimate` ({ low, likely, high } in points),
 * stored on the hand-off, or a budget or estimate on that team's work.
 */
export function acceptHandoff(board, { estimate, ...args }) {
  if (estimate !== undefined) checkRange(estimate)
  const acked = ackHandoff(board, args)
  const row = acked.handoffs[args.id]
  if (estimate !== undefined) row.estimate = { ...estimate }
  need(!gates(row) || receivingEstimate(acked, row) !== null,
    `handoff ${args.id} needs the estimate of ${row.payload.to.team}: give `
      + 'estimate { likely, low, high } in points, or set one on its work (work_budget)')
  return acked
}
