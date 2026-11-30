// The client's status words for a work item (a goal), derived from the board.
// Nothing is stored: the goal's state, sign-offs and done report say it.
import { need, normalizeBoard } from './devops-board.mjs'

/** The status words, in the order a goal passes them. */
export const STATUSES = Object.freeze([
  'triaged', 'open', 'in-development', 'testing', 'qa', 'ba-review', 'human-signoff', 'closed',
])

/** Goal states before the lead's Done, and the status each shows. `review` is `testing`. */
const BY_STATE = Object.freeze({
  backlog: 'open', ready: 'open', in_progress: 'in-development', review: 'testing',
  qa: 'qa', security: 'qa',
})

const reportOf = (board, goal) => Object.values(board.reports)
  .findLast(r => r.goal === goal && r.kind === undefined)

/** Closed: the stored record, or the client's own sign-off when the record is not written yet. */
const isClosed = row => row.closed !== undefined || row.signoffs?.at(-1)?.step === 'client'

/** A done goal waits for the person only while its merge report is with them. */
const afterDone = (board, goal) => (reportOf(board, goal)?.state === 'to_person'
  ? 'human-signoff' : 'ba-review')

/**
 * The client's word for `goal`. A blocked goal shows the status it left. A
 * done goal is in BA review until its report reaches the person; `done` is the
 * lead's step, so it is never `closed` by itself.
 */
export function statusOf(board, goal) {
  const normal = normalizeBoard(board)
  const row = Object.hasOwn(normal.goals, goal) ? normal.goals[goal] : undefined
  need(row !== undefined, `goal is not on the board: ${goal}`)
  if (isClosed(row)) return 'closed'
  const state = row.state === 'blocked' ? row.blocked_from : row.state
  if (state === 'done') return afterDone(normal, goal)
  if (state === 'backlog' && row.kind === 'bug') return 'triaged'
  need(Object.hasOwn(BY_STATE, state), `${goal} is in an unknown state: ${state}`)
  return BY_STATE[state]
}
