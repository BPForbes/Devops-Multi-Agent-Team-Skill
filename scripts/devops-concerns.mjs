// Where a goal was found and where it was fixed: `goal.concerns` holds a
// `found` and a `fixed` place, each overwritten as the goal moves. Only
// orchestration writes them; `concerns.log` is a ring of what was replaced.
import { need, normalizeBoard } from './devops-board.mjs'
import { isBranchName } from './devops-publication.mjs'
import { RingBuffer } from './devops-ring.mjs'

/** The two sets a goal carries. */
export const CONCERN_KINDS = Object.freeze(['found', 'fixed'])
/** How many overwrites the audit ring keeps per goal. */
export const CONCERN_LOG_CAPACITY = 20

/** A commit or tree id as git prints it: 40 hex digits (sha1) or 64 (sha256), never abbreviated. */
const HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** A place with a validated branch (absent on a detached HEAD), a commit and an optional tree. */
function checkedPlace(where) {
  const branch = where?.branch
  need(branch === undefined || isBranchName(branch), `not a branch name: ${branch}`)
  need(HASH.test(where?.commit ?? ''), 'a concern names its commit (a full hex hash)')
  need(where.tree === undefined || HASH.test(where.tree), 'a concern tree is a full hex hash')
  const place = { commit: where.commit, ...(branch === undefined ? {} : { branch }) }
  return where.tree === undefined ? place : { ...place, tree: where.tree }
}

/** `{ branch, commit, tree }` for a call site, or undefined when it has no commit to record. */
export function placeOf({ branch, commit, tree }) {
  return commit === undefined ? undefined : { branch, commit, tree }
}

/**
 * Sets `kind` on the goal row to `where` (branch, commit, optional tree) and
 * logs the place it replaced. An undefined `where` changes nothing, so call
 * sites without a place pass theirs straight through. Mutates the row.
 */
export function writeConcern(target, kind, where, { at, by = 'orchestration' }) {
  if (where === undefined) return target
  need(CONCERN_KINDS.includes(kind), `a concern kind must be ${CONCERN_KINDS.join(' or ')}`)
  const place = checkedPlace(where)
  const before = target.concerns ?? {}
  const log = RingBuffer.from(before.log ?? [], CONCERN_LOG_CAPACITY)
  log.push({ at, by, kind, to: place, replaced: before[kind] ?? null })
  target.concerns = { ...before, [kind]: place, log: log.toArray() }
  return target
}

/** The `concern` word's board change: writes one set on the goal. Returns the board. */
export function setConcern(board, { goal, kind, at, by, ...where }) {
  const next = normalizeBoard(structuredClone(board))
  need(Object.hasOwn(next.goals, goal), `unknown goal: ${goal}`)
  need(where.branch !== undefined, 'a concern names its branch')
  writeConcern(next.goals[goal], kind, where, { at, by })
  return next
}

/** The goal's found and fixed sets with the audit log; `{}` when none was written. */
export function concernsOf(board, goal) {
  const { goals } = normalizeBoard(board)
  need(Object.hasOwn(goals, goal), `unknown goal: ${goal}`)
  return goals[goal].concerns ?? {}
}
