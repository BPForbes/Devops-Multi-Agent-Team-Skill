// Each team's progress from first task to sign-off (S-69): the share of its
// allocated goals that carry the client's signature, and the work it still has
// to do before its seats may help another team. Pure reads.
import { OPEN_WORK_STATES, allocatedSprintOf } from './devops-board.mjs'

const CLIENT_STEP = 'client'
const SIGNATURE = 'chain.signature'

/** Every goal allocated to `team`, building or judging, over all sprints. */
export function allocatedGoals(board, team) {
  const goals = Object.values(board.allocations ?? {})
    .flatMap(alloc => alloc.teams ?? [])
    .filter(row => row.team === team)
    .flatMap(row => [...(row.goals ?? []), ...(row.judged_goals ?? [])])
  return [...new Set(goals)].sort()
}

/**
 * True only when the goal's client sign-off points at a client
 * `chain.signature` for it.
 */
export function isSigned(board, goal) {
  const step = (board.goals?.[goal]?.signoffs ?? []).find(s => s.step === CLIENT_STEP)
  const record = step === undefined ? undefined : board.signatures?.[step.sig]
  return record?.kind === SIGNATURE && record.body?.goal === goal
    && record.body.step === CLIENT_STEP
}

/** The team's allocated goals the client has not signed. */
export const unsignedGoals = (board, team) =>
  allocatedGoals(board, team).filter(goal => !isSigned(board, goal))

/**
 * A team's progress. `p` is signed over allocated goals, null when nothing is
 * allocated: such a team did no work, so it is not `finished`.
 */
export function progressOf(board, team) {
  const allocated = allocatedGoals(board, team).length
  const signed = allocated - unsignedGoals(board, team).length
  const p = allocated === 0 ? null : signed / allocated
  return { team, allocated, signed, p, finished: p === 1 }
}

const GOAL_LISTS = Object.freeze([
  'goals', 'judged_goals', 'review_goals', 'qa_goals', 'security_goals',
])
const lists = (row, goal) => GOAL_LISTS.some(key => (row[key] ?? []).includes(goal))

/**
 * The allocation that says who answers for `goal` now: the open sprint's, else
 * the one of the sprint the goal still names, as a goal reopened after its
 * sprint closed does.
 */
export function allocationOf(board, goal) {
  const sprint = allocatedSprintOf(board, goal) ?? board.goals?.[goal]?.sprint
  return board.allocations?.[sprint]
}

/** The goals `team` builds or judges that are not done, in any stage. */
function unfinishedGoals(board, team) {
  return Object.keys(board.goals ?? {}).filter(goal => board.goals[goal].state !== 'done'
    && (allocationOf(board, goal)?.teams ?? [])
      .some(row => row.team === team && lists(row, goal))).sort()
}

/**
 * The open work rows (assigned, accepted, held) of `team`. A loan's row is not
 * one: it keeps the seat's own team but is work for the goal's team, and on
 * the seat's own team the goal itself is counted.
 */
function openRows(board, team) {
  const loans = new Set(Object.values(board.seatRoles ?? {}).map(role => role.temporary?.work))
  return Object.entries(board.assignments ?? {})
    .filter(([id, row]) => row.team === team && !loans.has(id)
      && (row.state === 'held' || OPEN_WORK_STATES.has(row.state)))
    .map(([id]) => id)
}

/**
 * What `team` still has to do before its seats may help another team: its
 * goals until the lead's sign-off makes them done, and its open work rows. The
 * client's signature is not waited for: it comes after the Sprint Review.
 */
export const workLeft = (board, team) => ({
  goals: unfinishedGoals(board, team), rows: openRows(board, team),
})

/** True when the team has its entire work done; one with nothing to do has. */
export function allWorkDone(board, team) {
  const { goals, rows } = workLeft(board, team)
  return goals.length + rows.length === 0
}

/** The teams named by any allocation, sorted. */
export const teamsOf = board => [...new Set(Object.values(board.allocations ?? {})
  .flatMap(alloc => (alloc.teams ?? []).map(row => row.team)))].sort()

/**
 * Progress for every team, and the teams with allocated goals still
 * unsigned.
 */
export function loopProgress(board) {
  const teams = teamsOf(board).map(team => progressOf(board, team))
  const open = teams.filter(row => row.allocated > 0 && !row.finished).map(row => row.team)
  return { teams, open }
}
