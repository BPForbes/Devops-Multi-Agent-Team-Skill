// Lending seats between teams (S-69). A cross-team loan is a `seat-lend`
// hand-off on the shared board; the seat's subagent ends on the team it
// leaves and one starts on the team it joins. Pure rules over the board.
import { need, normalizeBoard, sendHandoff, teamLead } from './devops-board.mjs'
import {
  canTake, openNeeds, needTeam, receivingTeam, releaseTemporary, roleOf, seatTeam,
} from './devops-duty.mjs'
import { LEND_KIND, makeHandoff } from './devops-handoff.mjs'
import { isJob } from './devops-ids.mjs'
import { boardLeads, liveLends, openLends, openLoan } from './devops-loans.mjs'
import { progressOf, unsignedGoals } from './devops-progress.mjs'
import { isLead } from './devops-teams.mjs'

const ORCHESTRATION = 'orchestration'
const SUFFIX_CHARS = 6

/**
 * The open work rows a recall can release; held work waits for its Business
 * Analyst.
 */
const RELEASABLE = new Set(['assigned', 'accepted'])

/**
 * The seat's team without its loan: its other work, a seat-move, else its
 * team file.
 */
function homeTeam(board, seat, { work, known }) {
  const assignments = Object.fromEntries(Object.entries(board.assignments)
    .filter(([id]) => id !== work))
  return seatTeam({ ...board, assignments }, seat, known)
}

const ownRole = (board, seat, known) => board.seatRoles[seat]?.primary
  ?? board.seatRoles[seat]?.temporary?.from ?? roleOf(board, seat, known)

/**
 * Every open loan that helps another team than the seat's own, sorted by
 * seat.
 */
export function crossLoans(board, known = []) {
  return Object.keys(board.seatRoles ?? {}).sort()
    .map(seat => ({ seat, mark: openLoan(board, seat) }))
    .filter(({ mark }) => mark !== undefined)
    .map(({ seat, mark: { work, goal, job } }) => {
      const from = homeTeam(board, seat, { work, known })
      const { team } = board.assignments[work]
      const to = team === from ? receivingTeam(board, { goal, job }) : team
      return { seat, role: ownRole(board, seat, known), job, work, goal, from, to }
    })
    .filter(({ from, to }) => from !== undefined && to !== undefined && from !== to)
}

/**
 * What a lend asks of the two teams: end the seat's subagent on one, start
 * it on the other.
 */
export function lendMove(lend) {
  const { seat, role, job, from, to } = lend
  return { ...lend, end: { team: from, seat }, start: { team: to, seat, role, job } }
}

/**
 * What a return asks: end the seat's subagent where it was lent, start its
 * own role at home.
 */
function returnMove(lend) {
  const { seat, role, from, to } = lend
  return {
    ...lend, from: to, to: from, returned: true,
    end: { team: to, seat }, start: { team: from, seat, role, job: role },
  }
}

/** The end and start moves of every loan running between teams now. */
export const liveMoves = board => liveLends(board).map(lendMove)

/**
 * The validated hand-off payload of one lend, signed by Orchestration, which
 * lends seats.
 */
function lendPayload(board, loan, at) {
  const { seat, role, job, work, goal, from, to } = loan
  const { finished } = progressOf(board, from)
  const why = finished ? `${from} is finished` : `${seat} is idle on ${from}`
  return makeHandoff(LEND_KIND, {
    item: `item-${work.slice(-SUFFIX_CHARS)}`, goal, signedBy: ORCHESTRATION,
    fromAgent: ORCHESTRATION, fromTeam: from, toAgent: teamLead(board, to) ?? '', toTeam: to,
    reason: `${why}: ${seat} (${role}) works as ${job} for ${to}`, created: at,
    lend: { seat, role, job, work },
  })
}

/**
 * Files a hand-off for each cross-team loan that has none, from the team that
 * lends to the team that receives. `home_open` keeps the lending team's
 * unsigned goals at that time, so a later one shows as new work.
 */
function fileLends(board, { at, mint, known }) {
  const filed = new Set(openLends(board).map(([, row]) =>
    `${row.payload.lend.seat}/${row.payload.lend.work}`))
  let next = board
  const moves = []
  for (const loan of crossLoans(board, known)) {
    if (filed.has(`${loan.seat}/${loan.work}`)) continue
    const payload = lendPayload(next, loan, at)
    const sent = sendHandoff(next, { payload, caller: ORCHESTRATION, at, mint })
    next = sent.board
    next.handoffs[sent.id].home_open = unsignedGoals(next, loan.from)
    moves.push(lendMove({ ...loan, handoff: sent.id, state: next.handoffs[sent.id].state }))
  }
  return { board: next, moves }
}

/**
 * Closes the hand-off of each loan that ended; the seat's subagent goes back
 * home.
 */
function closeLends(given, at) {
  const board = structuredClone(given)
  const live = new Set(liveLends(board).map(lend => lend.handoff))
  const moves = []
  for (const [id, row] of openLends(board).filter(([each]) => !live.has(each))) {
    Object.assign(row, { state: 'done', done_at: row.done_at ?? at, returned_at: at })
    const { payload } = row
    moves.push(returnMove({
      ...payload.lend, goal: payload.goal, from: payload.from.team, to: payload.to.team,
      handoff: id, state: row.state,
    }))
  }
  return { board, moves }
}

/** Seats counted by their own role: a loan leaves every count unchanged. */
export function headcount(board, known = []) {
  const counts = {}
  for (const seat of Object.keys(board.seatRoles ?? {})) {
    const role = ownRole(board, seat, known)
    counts[role] = (counts[role] ?? 0) + 1
  }
  return counts
}

/**
 * Refuses a lending pass that lent a lead or left a role with fewer seats
 * than before.
 */
export function checkHeadcount(before, after, known = []) {
  const leads = boardLeads(before)
  for (const { seat, work } of crossLoans(after, known)) {
    const fresh = before.seatRoles[seat]?.temporary?.work !== work
    need(!fresh || !(leads.has(seat) || isLead(known, seat)),
      `${seat} leads its team: a lead is never lent`)
  }
  const now = headcount(after, known)
  for (const [role, count] of Object.entries(headcount(before, known))) {
    if (!isJob(role)) continue
    need((now[role] ?? 0) >= count, `lending left ${now[role] ?? 0} of ${count} ${role} seats`)
  }
}

/**
 * Brings the hand-offs in step with the loans on `after`, once the headcount
 * holds: ended loans are closed, new cross-team ones are sent. Returns the
 * board and the end and start moves both teams act on.
 */
export function settleLends(before, after, { at, mint, known = [] }) {
  checkHeadcount(normalizeBoard(before), after, known)
  const closed = closeLends(after, at)
  const filed = fileLends(closed.board, { at, mint, known })
  return { board: filed.board, moves: [...closed.moves, ...filed.moves] }
}

/**
 * The home team's waiting work of the seat's own role that the seat may
 * take.
 */
const waitingAtHome = (board, { seat, role, from }, { needs, known }) => needs
  .find(entry => entry.job === role && needTeam(board, entry) === from
    && canTake(board, seat, entry, known))

/**
 * The goal the seat is needed for at home: one new since the lend, or
 * waiting work.
 */
function newWorkOf(board, lend, context) {
  const before = new Set(board.handoffs[lend.handoff].home_open ?? [])
  const goal = unsignedGoals(board, lend.from).find(each => !before.has(each))
  if (goal !== undefined) return goal
  const entry = waitingAtHome(board, lend, context)
  if (entry === undefined) return undefined
  context.needs.splice(context.needs.indexOf(entry), 1)
  return entry.goal
}

/**
 * Brings a lent seat home when its team has new work. The loan's work row is
 * released, so the receiving team's need opens again. `stay` maps each
 * recalled seat to its home: the same pass may give it work only there.
 */
export function recallLent(given, { at, known = [] }) {
  let board = normalizeBoard(given)
  const context = { needs: openNeeds(board, Object.keys(board.goals)), known }
  const recalled = []
  for (const lend of liveLends(board)) {
    if (!RELEASABLE.has(board.assignments[lend.work].state)) continue
    const goal = newWorkOf(board, lend, context)
    if (goal === undefined) continue
    board = releaseTemporary(structuredClone(board), {
      seat: lend.seat, work: lend.work, by: ORCHESTRATION, at,
    })
    recalled.push({ seat: lend.seat, home: lend.from, from: lend.to, goal })
  }
  return { board, recalled, stay: new Map(recalled.map(({ seat, home }) => [seat, home])) }
}

/** The log line for one end and start move. */
export const moveLine = ({ end, start, returned }) => (returned
  ? `end seat ${end.seat} on ${end.team}; start it again as ${start.role} on ${start.team}`
  : `end seat ${end.seat} on ${end.team}; start a ${start.role} subagent on ${start.team}`)
