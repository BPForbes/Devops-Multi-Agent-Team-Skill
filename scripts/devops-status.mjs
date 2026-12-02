// Stores nothing: the goal's state, hand-offs and sign-offs say it.
import {
  afterSendBack, goalHandoffs, isClosed, isSendBack, need, normalizeBoard, reviewGap, sinceResend,
} from './devops-board.mjs'

const PENDING = 'closed-pending-on-human-check'

export const STATUSES = Object.freeze([
  'triaged', 'open', 'in-development', 'testing', 'ready-to-test', 'qa', PENDING, 'closed',
])

const BY_STATE = Object.freeze({
  backlog: 'open', ready: 'open', in_progress: 'in-development', review: 'testing',
  qa: 'ready-to-test', security: 'qa', done: PENDING,
})

/** Closed: the stored record, or the client's own sign-off when the record is not written yet. */
const isClosed = row => row.closed !== undefined || row.signoffs?.at(-1)?.step === 'client'

const reportOf = (board, goal) => Object.values(board.reports)
  .findLast(r => r.goal === goal && r.kind === undefined)

/** A done, unclosed goal whose merge report is with the person. */
export function heldByPerson(board, goal) {
  const normal = normalizeBoard(board)
  const row = Object.hasOwn(normal.goals, goal) ? normal.goals[goal] : undefined
  return row?.state === 'done' && !isClosed(row)
    && reportOf(normal, goal)?.state === 'to_person'
}

const has = (list, kind) => list.some(h => h.payload.kind === kind)

/** True when the latest Security sign-off in `list` is clear. */
const cleared = list => list.findLast(h => h.payload.kind === 'security-signoff')
  ?.payload.result === 'clear'

/** The states a newer review request can hold back: past review, up to done. */
const PAST_REVIEW = new Set(['qa', 'security', 'done'])

/**
 * The word for a goal whose latest review request is not yet reviewed
 * (reviewGap): in-development when it or a hand-off after it is a send-back,
 * else testing.
 */
function heldByRequest(board, goal) {
  if (reviewGap(board, goal) === undefined) return undefined
  const sentBack = sinceResend(board, goal).some(([, h]) => isSendBack(h))
  return sentBack ? 'in-development' : 'testing'
}

/** The word for a goal QA or Security holds, from its hand-offs since the last send-back. */
function judgedStatus(board, goal, state) {
  const mine = goalHandoffs(board, goal)
  const since = afterSendBack(mine)
  const passed = since.findLastIndex(h => h.payload.kind === 'qa-to-security')
  if (passed !== -1) return cleared(since.slice(passed + 1)) ? PENDING : 'qa'
  if (has(since, 'review-to-qa')) return 'ready-to-test'
  if (since.length < mine.length) {
    return has(since, 'coder-to-review') ? 'testing' : 'in-development'
  }
  return BY_STATE[state]
}

/** The state a goal shows: a blocked goal shows the state it left. */
const shownState = row => (row.state === 'blocked' ? row.blocked_from : row.state)

/** The client's word for `goal`, or undefined when its state is not one the board knows. */
export function knownStatusOf(board, goal) {
  const normal = normalizeBoard(board)
  const row = Object.hasOwn(normal.goals, goal) ? normal.goals[goal] : undefined
  need(row !== undefined, `goal is not on the board: ${goal}`)
  if (isClosed(row)) return 'closed'
  if (row.closed !== undefined) return PENDING
  const state = shownState(row)
  if (state === 'backlog' && row.kind === 'bug') return 'triaged'
  if (!Object.hasOwn(BY_STATE, state)) return undefined
  const held = PAST_REVIEW.has(state) ? heldByRequest(normal, goal) : undefined
  if (held !== undefined) return held
  if (state === 'qa' || state === 'security') return judgedStatus(normal, goal, state)
  return BY_STATE[state]
}

/** The client's word for `goal`; refuses a state the board does not know. */
export function statusOf(board, goal) {
  const status = knownStatusOf(board, goal)
  need(status !== undefined, `${goal} is in an unknown state: ${shownState(board.goals[goal])}`)
  return status
}
