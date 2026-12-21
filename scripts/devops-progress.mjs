// Each team's progress from first task to sign-off (S-69): the share of its
// allocated goals that carry the client's signature. Pure reads.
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
