import { applyDuty, dutyPlan, idleSeats, seatTeam } from './devops-duty.mjs'

const CLIENT_STEP = 'client'

/** Every goal allocated to `team`, building or judging, over all sprints. */
export function allocatedGoals(board, team) {
  const goals = Object.values(board.allocations ?? {})
    .flatMap(alloc => alloc.teams ?? [])
    .filter(row => row.team === team)
    .flatMap(row => [...(row.goals ?? []), ...(row.judged_goals ?? [])])
  return [...new Set(goals)].sort()
}

/** A goal counts as signed only when a client `chain.signature` record exists for it. */
export function isSigned(board, goal) {
  const step = (board.goals?.[goal]?.signoffs ?? []).find(s => s.step === CLIENT_STEP)
  return step !== undefined && board.signatures?.[step.sig]?.kind === 'chain.signature'
}

/** A team's progress: signed over allocated goals, 1 when nothing is allocated. */
export function progressOf(board, team) {
  const goals = allocatedGoals(board, team)
  const signed = goals.filter(goal => isSigned(board, goal))
  const p = goals.length === 0 ? 1 : signed.length / goals.length
  return { team, allocated: goals.length, signed: signed.length, p }
}

/** The teams named by any allocation, sorted. */
export const teamsOf = board => [...new Set(Object.values(board.allocations ?? {})
  .flatMap(alloc => (alloc.teams ?? []).map(row => row.team)))].sort()

/** Progress for every team, and the teams still below 1. */
export function loopProgress(board) {
  const teams = teamsOf(board).map(team => progressOf(board, team))
  return { teams, open: teams.filter(t => t.p < 1).map(t => t.team) }
}

/**
 * Seat loans from finished teams to the others: a finished team's idle seats
 * take work the neediest team waits on. A lent seat keeps its role, a lead is
 * never lent, and the loan ends by itself so the seat returns home.
 */
export function lendFinished(board, { at, mint, known = [], limit = Infinity }) {
  const { open } = loopProgress(board)
  const done = new Set(teamsOf(board).filter(team => !open.includes(team)))
  const idle = new Set(idleSeats(board, known))
  const plan = dutyPlan(board, undefined, { limit, known })
    .filter(entry => idle.has(entry.seat) && done.has(seatTeam(board, entry.seat, known))
      && open.some(team => allocatedGoals(board, team).includes(entry.goal)))
  return { plan, ...applyDuty(board, plan, { at, mint, known }) }
}
