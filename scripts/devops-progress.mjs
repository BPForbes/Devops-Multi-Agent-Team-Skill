import {
  applyDuty, dutyPlan, idleSeats, releaseTemporary, roleOf, seatTeam,
} from './devops-duty.mjs'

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

/** The team a loan helps: the work row's team, else the team that owns its goal. */
function receiverOf(board, row, from) {
  if (row === undefined) return undefined
  if (row.team !== undefined && row.team !== from) return row.team
  return teamsOf(board).find(team => team !== from
    && allocatedGoals(board, team).includes(row.goal))
}

/**
 * The subagent moves a cross-team loan makes: end the seat on the team it
 * leaves, start one of the same role on the team it joins.
 */
export function lendMoves(before, after, assigned, known = []) {
  return assigned.map(({ seat, work }) => {
    const from = seatTeam(before, seat, known)
    const to = receiverOf(after, after.assignments[work], from)
    const role = roleOf(before, seat, known)
    return { seat, role, from, to, end: { team: from, seat }, start: { team: to, role } }
  }).filter(move => move.from !== undefined && move.to !== undefined && move.from !== move.to)
}

/** The team a lent seat belongs to: where its last work before the loan was. */
function homeTeam(board, seat, loanWork) {
  const rows = Object.entries(board.assignments ?? {})
    .filter(([id, row]) => row.agent === seat && id !== loanWork)
    .map(([, row]) => row)
  return rows.sort((a, b) => String(a.assigned_at).localeCompare(String(b.assigned_at)))
    .at(-1)?.team
}

/** Open work rows are the only ones a recall can release. */
const OPEN_STATES = new Set(['assigned', 'accepted'])

/**
 * Brings a lent seat home when its home team has unsigned goals again. The
 * loan's work is released; the seat returns in its own role.
 */
export function recallLent(board, { at }) {
  const open = new Set(loopProgress(board).open)
  let next = board
  const recalled = []
  for (const [seat, role] of Object.entries(board.seatRoles ?? {}).sort()) {
    const mark = role.temporary
    const work = mark === undefined ? undefined : board.assignments[mark.work]
    const home = mark === undefined ? undefined : homeTeam(board, seat, mark.work)
    if (home === undefined || !open.has(home)) continue
    if (receiverOf(board, work, home) === undefined) continue
    if (!OPEN_STATES.has(work?.state)) continue
    const release = { seat, work: mark.work, by: 'orchestration', at }
    next = releaseTemporary(structuredClone(next), release)
    recalled.push({ seat, home, from: receiverOf(board, work, home) })
  }
  return { board: next, recalled }
}

/** Seats counted by their own role: a loan must leave every count unchanged. */
export function headcount(board, known = []) {
  const counts = {}
  for (const seat of Object.keys(board.seatRoles ?? {})) {
    const role = board.seatRoles[seat].primary ?? roleOf(board, seat, known)
    counts[role] = (counts[role] ?? 0) + 1
  }
  return counts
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
  const applied = applyDuty(board, plan, { at, mint, known })
  const moves = lendMoves(board, applied.board, applied.assigned, known)
  return { plan, moves, ...applied }
}
