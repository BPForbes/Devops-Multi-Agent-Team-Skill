// What the board says about seat loans (S-69): the live lends between teams,
// the seats each team lent or was lent, and who may never be lent. Pure reads.
import {
  OPEN_WORK_STATES, isFired, movedTeam, normalizeBoard, successorOf,
} from './devops-board.mjs'
import { isLend } from './devops-handoff.mjs'
import { workLeft } from './devops-progress.mjs'
import { jobOfSeat } from './devops-seats.mjs'

const LIVE_ROW = new Set([...OPEN_WORK_STATES, 'held'])

/**
 * The seat's loan marker while the loan's work row is still open, else
 * undefined.
 */
export function openLoan(board, seat) {
  const mark = board.seatRoles?.[seat]?.temporary
  const row = mark === undefined ? undefined : board.assignments?.[mark.work]
  return row !== undefined && row.agent === seat && LIVE_ROW.has(row.state) ? mark : undefined
}

/** Every lend hand-off on the board not yet returned, as [id, row]. */
export const openLends = board => Object.entries(board.handoffs ?? {})
  .filter(([, row]) => isLend(row) && row.returned_at === undefined)

/**
 * The lends whose loan still runs: the seat, its role and job, and both
 * teams.
 */
export function liveLends(board) {
  return openLends(board)
    .filter(([, { payload }]) => openLoan(board, payload.lend.seat)?.work === payload.lend.work)
    .map(([id, { payload, state }]) => ({
      ...payload.lend, goal: payload.goal, from: payload.from.team, to: payload.to.team,
      handoff: id, state,
    }))
}

/**
 * The seats other teams lent to `team` now. They work there and stay on
 * their own team.
 */
export const lentSeats = (board, team) =>
  new Set(liveLends(board).filter(lend => lend.to === team).map(lend => lend.seat))

/**
 * The lead of each team by its newest allocation; a lead a seat-move took
 * off is not one.
 */
export function boardLeads(board) {
  const newest = new Map(Object.values(board.allocations ?? {})
    .flatMap(allocation => allocation.teams ?? []).map(row => [row.team, row.lead]))
  return new Set([...newest].filter(([, lead]) => lead !== undefined)
    .map(([team, lead]) => [team, successorOf(board, lead)])
    .filter(([team, lead]) => [undefined, team].includes(movedTeam(board, lead)))
    .map(([, lead]) => lead))
}

/**
 * The reason `seat` of team `home` may not work for team `to`, or undefined: a
 * team has its entire work done before a seat of it helps another. A seat on
 * no team, and work no team is allocated to (`to` undefined), pass.
 */
export function helpRefusal(board, { seat, home, to }) {
  if (home === undefined || to === undefined || home === to) return undefined
  const { goals, rows } = workLeft(board, home)
  const [first] = [...goals, ...rows]
  if (first === undefined) return undefined
  return `${seat} does the work of ${home} first (${first} is not done): `
    + 'a team helps another only when its entire work is done'
}

const planSeats = plan => [
  ...(plan?.teams ?? []).flatMap(row => row.seats), ...(plan?.shared ?? []),
]

/**
 * Each seat's own role: from the plan, the team files, then the board, the
 * last one winning.
 */
function ownRoles(board, known) {
  const recorded = Object.entries(normalizeBoard(board).seatRoles)
    .map(([seat, role]) => [seat, role.primary ?? role.current])
  return new Map([
    ...planSeats(board.staffing).map(seat => [successorOf(board, seat.agent), seat.primary]),
    ...known.map(entry => [entry.agent, jobOfSeat(entry)]), ...recorded,
  ].filter(([, role]) => role !== undefined))
}

/** True while the seat is on a loan in a job that is not its own role. */
const actsAway = (board, seat, role) => (openLoan(board, seat)?.job ?? role) !== role

/**
 * The reason a cross-team loan of `seat` as `job` would drop its own role below
 * the staffing plan, or undefined. A loan in the seat's own role never does:
 * one subagent ends and one of the same role starts.
 */
export function floorRefusal(board, { seat, job, known = [] }) {
  if (board.staffing == null) return undefined
  const roles = ownRoles(board, known)
  const role = roles.get(seat)
  const planned = planSeats(board.staffing).filter(each => each.primary === role).length
  if (role === undefined || job === role || planned === 0) return undefined
  const acting = [...roles].filter(([each, held]) => held === role
    && !isFired(board, each) && !actsAway(board, each, role)).length
  if (acting > planned) return undefined
  return `${seat} stays a ${role}: lent as ${job}, ${role} seats drop below the ${planned} planned`
}
