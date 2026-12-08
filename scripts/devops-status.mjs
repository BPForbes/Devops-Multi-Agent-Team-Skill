// Stores nothing: the goal's state, sign-offs and done report say it.
import { need, normalizeBoard } from './devops-board.mjs'

export const STATUSES = Object.freeze([
  'triaged', 'open', 'in-development', 'testing', 'ready-to-test', 'qa', 'ba-review',
  'closed-pending-on-human-check', 'closed',
])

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
  ? 'closed-pending-on-human-check' : 'ba-review')

/** True once QA has passed the goal on to Security (the QA PASS handoff). */
const qaPassed = (board, goal) => Object.values(board.handoffs)
  .slice(board.goals[goal].judged_from ?? 0)
  .some(h => h.payload?.goal === goal && h.payload?.kind === 'qa-to-security')

/** The client's word for `goal`. */
export function statusOf(board, goal) {
  const normal = normalizeBoard(board)
  const row = Object.hasOwn(normal.goals, goal) ? normal.goals[goal] : undefined
  need(row !== undefined, `goal is not on the board: ${goal}`)
  if (isClosed(row)) return 'closed'
  const state = row.state === 'blocked' ? row.blocked_from : row.state
  if (state === 'done') return afterDone(normal, goal)
  if (state === 'backlog' && row.kind === 'bug') return 'triaged'
  need(Object.hasOwn(BY_STATE, state), `${goal} is in an unknown state: ${state}`)
  if (state === 'qa' && !qaPassed(normal, goal)) return 'ready-to-test'
  return BY_STATE[state]
}
