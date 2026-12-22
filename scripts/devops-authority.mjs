// Seat tokens for team leads, the Business Analyst and Orchestration, and the
// pointers under them. A new sprint, a firing or a new issue ends a seat's
// token. Every other seat proves itself with the code of its seat pointer.

import crypto from 'node:crypto'

import { isFired, mintId, normalizeBoard, teamLead, teamSeats, workInbox } from './devops-board.mjs'
import { isAgentId, isTeamId } from './devops-ids.mjs'
import { claimsOf, readJwt, signJwt } from './devops-jwt.mjs'
import { boardLeads } from './devops-loans.mjs'
import { addPointer, authorityOn, isLive, pointersOf, sprintOf, teamBusy } from
  './devops-pointers.mjs'
import { analystFor } from './devops-roster.mjs'
import { need } from './devops-store.mjs'

/** A token outlives the longest sprint by a week; a newer sprint ends it sooner. */
const TOKEN_SECONDS = 35 * 24 * 60 * 60
const JTI_BYTES = 16
const CODE_BYTES = 18
const MS_PER_SECOND = 1000
export const ORCHESTRATOR = 'orchestration'

const teamsOf = board => [...new Set(Object.values(board.allocations ?? {})
  .flatMap(allocation => allocation.teams ?? []).map(row => row.team))]

/** The seats that hold a token by right: each team lead, then each analyst. */
export function holders(board, { loopBa } = {}) {
  const found = new Map()
  const leads = boardLeads(board)
  for (const team of teamsOf(board)) {
    const lead = teamLead(board, team)
    if (leads.has(lead)) found.set(lead, { role: 'lead', team })
  }
  for (const team of [...teamsOf(board), undefined]) {
    const ba = team === undefined ? loopBa : analystFor(board, team, { loopBa })
    if (ba !== undefined && !found.has(ba)) found.set(ba, { role: 'ba', team })
  }
  for (const seat of [...found.keys()]) if (isFired(board, seat)) found.delete(seat)
  return found
}

const tokensOf = board => board.authority?.tokens ?? {}

/** The reason the seat's issued token no longer holds, once it does not. */
function lapsed(board, seat, held, now = Date.now()) {
  const record = tokensOf(board)[seat]
  if (record === undefined) return 'no token was issued'
  if (!(record.exp * MS_PER_SECOND > now)) return 'it has expired'
  // Orchestration is not a seat: no sprint or firing ends its token.
  if (seat === ORCHESTRATOR) return undefined
  if (record.sprint !== sprintOf(board)) return 'it is from an earlier sprint'
  if (held.get(seat)?.role !== record.role) return `${seat} no longer holds that place`
  return undefined
}

function mintToken(next, seat, { role, team }, { now }) {
  const jti = crypto.randomBytes(JTI_BYTES).toString('base64url')
  const iat = Math.floor(now / MS_PER_SECOND)
  const sprint = sprintOf(next)
  const exp = iat + TOKEN_SECONDS
  const { token, key } = signJwt({ sub: seat, role, team, sprint, jti, iat, exp })
  const at = new Date(now).toISOString()
  next.authority.tokens[seat] = { jti, role, team, sprint, at, exp, key }
  return { seat, role, team, seat_token: token }
}

/** The seats a token may go to: Orchestration, then the leads and analysts. */
const places = (board, { loopBa }) =>
  new Map([[ORCHESTRATOR, { role: 'orch' }], ...holders(board, { loopBa })])

/**
 * Issues a token to Orchestration and each lead or analyst that has none that
 * holds, or a fresh one to `seat` alone, which ends its old token.
 */
export function issueTokens(board, { loopBa, seat, now = Date.now() }) {
  const next = normalizeBoard(structuredClone(board))
  const held = places(next, { loopBa })
  need(seat === undefined || held.has(seat), `${seat} is not a team lead or Business Analyst`)
  const since = next.authority?.since ?? new Date(now).toISOString()
  next.authority = { ...next.authority, on: true, since, tokens: { ...tokensOf(next) },
    pointers: { ...pointersOf(next) } }
  const wanted = seat === undefined
    ? [...held.keys()].filter(id => lapsed(next, id, held, now) !== undefined) : [seat]
  const issued = wanted.map(id => mintToken(next, id, held.get(id), { now }))
  return { board: next, issued }
}

/** The seat a token proves, or an error saying why it proves none. */
export function verifyToken(board, token, { loopBa, now } = {}) {
  need(authorityOn(board), 'seat tokens are not on in this project')
  const { sub: seat, jti } = claimsOf(token)
  const record = tokensOf(board)[seat]
  need(record !== undefined, 'the seat token was never issued on this board')
  need(record.jti === jti, 'the seat token was replaced by a newer one')
  // Each token has its own key, so this also ties the claims to the record.
  readJwt(token, record.key, { now })
  const reason = lapsed(board, seat, places(board, { loopBa }), now)
  need(reason === undefined, `the seat token has ended: ${reason}`)
  return seat
}

const hashOf = code => crypto.createHash('sha256').update(code).digest('base64url')

/** Refuses a seat code for a seat that leads or analyses: those hold tokens. */
function checkCoded(board, seat, { loopBa }) {
  need(authorityOn(board), 'issue seat tokens first: a seat code points to a lead\'s token')
  need(isAgentId(seat), `not an agent hash: ${seat}`)
  need(!holders(board, { loopBa }).has(seat), `${seat} holds a place: it uses its seat token`)
  need(!isFired(board, seat), `${seat} was fired`)
}

const teamWith = (board, seat) =>
  teamsOf(board).find(team => teamSeats(board, team).has(seat))

/**
 * A code that proves `seat`, under the lead of `team`. The board keeps only its
 * hash; it ends with the sprint, the lead's place or the seat's firing.
 */
function mintCode(board, { seat, team, by, at, mint }) {
  const next = normalizeBoard(structuredClone(board))
  dropEnded(next)
  const code = `sp-${crypto.randomBytes(CODE_BYTES).toString('base64url')}`
  const id = mintId('ptr', pointersOf(next), mint)
  addPointer(next, id, { kind: 'seat', seat, lead_team: team,
    lead: teamLead(next, team), proof: hashOf(code), by, at })
  return { id, code, board: next }
}

/** A seat code asked for by name: the seat's team lead or Orchestration gives it. */
export function seatCode(board, { seat, by, at, loopBa, mint }) {
  checkCoded(board, seat, { loopBa })
  const team = teamWith(board, seat)
  need(team !== undefined, `${seat} is on no team yet`)
  need(leads(board, by, team), `only the ${team} lead gives ${seat} its code`)
  return mintCode(board, { seat, team, by, at, mint })
}

/**
 * The change that assigned work, plus a code for its seat when tokens are on.
 * Who may assign was already decided; a lead or analyst uses its own token.
 */
export function withCode(made, { seat, team, by, at, loopBa }) {
  if (!authorityOn(made.board) || holders(made.board, { loopBa }).has(seat)) return made
  const coded = mintCode(made.board, { seat, team, by, at })
  return { ...made, board: coded.board, seat_pointer: coded.code }
}

/** `withCode` for each new row in `made.assigned`. */
export function withCodes(made, { by, at, loopBa }) {
  if (!authorityOn(made.board)) return made
  return made.assigned.reduce((done, id) => {
    const { agent: seat, team } = done.board.assignments[id]
    const { seat_pointer: code, ...next } = withCode(done, { seat, team, by, at, loopBa })
    if (code === undefined) return next
    return { ...next, seat_pointers: [...done.seat_pointers ?? [], { seat, seat_pointer: code }] }
  }, made)
}

/** Old seat codes go once their sprint has. */
function dropEnded(board) {
  for (const [id, pointer] of Object.entries(pointersOf(board))) {
    if (pointer.kind === 'seat' && pointer.sprint !== sprintOf(board)) {
      delete board.authority.pointers[id]
    }
  }
}

/** The seat a code proves, or an error saying that it proves none. */
export function verifyCode(board, code, { loopBa } = {}) {
  need(authorityOn(board), 'seat tokens are not on in this project')
  const hash = hashOf(String(code))
  const found = Object.values(pointersOf(board))
    .find(pointer => pointer.kind === 'seat' && pointer.proof === hash)
  need(found !== undefined && isLive(board, found)
    && teamLead(board, found.lead_team) === found.lead,
  'the seat pointer has ended or was never given: ask the lead for a new one')
  checkCoded(board, found.seat, { loopBa })
  return found.seat
}

const orchestrates = by => by === 'orchestration' || by === 'client'

const leads = (board, by, team) => orchestrates(by) || teamLead(board, team) === by

/** The budget of `work` that no live help pointer has taken. */
function unshared(board, work, row) {
  const taken = Object.values(pointersOf(board))
    .filter(p => p.kind === 'help' && p.work === work && isLive(board, p))
    .reduce((sum, p) => sum + p.share, 0)
  return row.budget.amount - taken
}

/** A helper belongs to the helping team, leads nothing and has finished its work. */
function checkHelper(board, seat, team) {
  need(teamSeats(board, team).has(seat), `${seat} is not on ${team}`)
  need(!boardLeads(board).has(seat), `${seat} leads a team; a lead is never lent`)
  need(!isFired(board, seat), `${seat} was fired`)
  need(workInbox(board, seat).length === 0, `${seat} still has open work`)
}

function checkHelp(board, { work, helping, seats, share, by }) {
  need(authorityOn(board), 'issue seat tokens first: pointers lead to a lead\'s token')
  const row = board.assignments?.[work]
  need(row !== undefined, `work is not on the board: ${work}`)
  need(leads(board, by, row.team), `only the ${row.team} lead shares out its work`)
  need(isTeamId(helping) && helping !== row.team, 'name the other team that helps')
  need(!teamBusy(board, helping), `${helping} finishes its own work before it helps`)
  need(Array.isArray(seats) && seats.length > 0 && seats.every(isAgentId),
    'name the helping seats as agent hashes')
  seats.forEach(seat => checkHelper(board, seat, helping))
  need(row.budget !== undefined, `${work} needs a budget before it is shared`)
  const left = unshared(board, work, row)
  need(share > 0 && share <= left, `share at most ${left} ${row.budget.unit}`)
  return row
}

/** The lead of the work's team gives seats of a finished team a share of it. */
export function openHelp(board, { work, team: helping, seats, share, by, at, mint }) {
  const row = checkHelp(board, { work, helping, seats, share, by })
  const next = normalizeBoard(structuredClone(board))
  const id = mintId('ptr', pointersOf(next), mint)
  addPointer(next, id, {
    kind: 'help', lead_team: row.team, helping_team: helping, seats: [...new Set(seats)],
    work, goal: row.goal, share, unit: row.budget.unit, by, at,
  })
  return { id, board: next }
}

/** The team lead that opened it, Orchestration or the person ends a pointer. */
export function closePointer(board, { id, by, at }) {
  const found = pointersOf(board)[id]
  need(found !== undefined && found.state === 'open', `no open pointer ${id}`)
  need(leads(board, by, found.lead_team), `only the ${found.lead_team} lead closes ${id}`)
  const next = normalizeBoard(structuredClone(board))
  Object.assign(next.authority.pointers[id], { state: 'closed', closed_by: by, closed_at: at })
  return next
}

/** Who holds a token and which pointers stand, without any token text. */
export function authorityView(board, { loopBa } = {}) {
  const held = holders(board, { loopBa })
  return {
    on: authorityOn(board), sprint: sprintOf(board),
    holders: [...held].map(([seat, place]) => ({
      seat, ...place, live: lapsed(board, seat, held) === undefined,
    })),
    pointers: Object.entries(pointersOf(board)).map(([id, { proof: _hash, ...p }]) => ({
      id, ...p, lead: teamLead(board, p.lead_team), live: isLive(board, p),
    })),
  }
}

/** The person turns seat tokens off; issuing again turns them back on. */
export function turnOff(board) {
  need(authorityOn(board), 'seat tokens are not on in this project')
  const next = normalizeBoard(structuredClone(board))
  const kept = Object.entries(pointersOf(next)).filter(([, pointer]) => pointer.kind !== 'seat')
  next.authority = { ...next.authority, on: false, tokens: {},
    pointers: Object.fromEntries(kept) }
  return next
}
