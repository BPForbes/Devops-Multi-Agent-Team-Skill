// Who on a team stays within its budgets: the next lead of a team whose lead is fired.
import { isFired, teamSeats } from './devops-board.mjs'
import { budgetOf } from './devops-budget.mjs'

/** Budgeted effort over logged effort for one done work row; undefined with no budget or log. */
function rowRatio(board, id) {
  const { budget, logged } = budgetOf(board, id)
  return budget === null || !(logged > 0) ? undefined : budget.amount / logged
}

/**
 * How a seat used what its tasks were budgeted: the mean of budget over
 * logged effort across its done rows (1 is on budget, above 1 under it).
 * A seat with no budgeted, logged, done row scores 0 over 0 rows.
 */
export function productivityOf(board, seat) {
  const ratios = Object.entries(board.assignments ?? {})
    .filter(([, row]) => row.agent === seat && row.state === 'done')
    .map(([id]) => rowRatio(board, id))
    .filter(ratio => ratio !== undefined)
  const sum = ratios.reduce((total, ratio) => total + ratio, 0)
  return { seat, rows: ratios.length, score: ratios.length === 0 ? 0 : sum / ratios.length }
}

/** Higher score first, then more rows measured, then the lower seat id. */
const byProductivity = (a, b) => b.score - a.score || b.rows - a.rows
  || a.seat.localeCompare(b.seat)

/** The seats of `team`, best first, leaving out `exclude` and fired seats; each with its score. */
export function rankSeats(board, team, exclude = new Set()) {
  return [...teamSeats(board, team)]
    .filter(seat => !exclude.has(seat) && !isFired(board, seat))
    .map(seat => productivityOf(board, seat))
    .sort(byProductivity)
}

/** The most productive seat of `team` outside `exclude`, with the ranking, or undefined. */
export function bestLead(board, team, exclude) {
  const ranking = rankSeats(board, team, exclude)
  return ranking.length === 0 ? undefined : { ...ranking[0], ranking }
}
