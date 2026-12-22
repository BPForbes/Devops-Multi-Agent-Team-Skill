// Seat tokens for team leads and the Business Analyst, and the pointers that
// lead teams open. Orchestration issues a token; a new sprint, a firing or a
// new issue ends the old one. Other seats act through their work and pointers.

import crypto from 'node:crypto'

import { isFired, mintId, normalizeBoard, teamLead, teamSeats, workInbox } from './devops-board.mjs'
import { isAgentId, isTeamId } from './devops-ids.mjs'
import { readJwt, signJwt } from './devops-jwt.mjs'
import { boardLeads } from './devops-loans.mjs'
import { addPointer, authorityOn, isLive, pointersOf, sprintOf, teamBusy } from
  './devops-pointers.mjs'
import { analystFor } from './devops-roster.mjs'
import { need } from './devops-store.mjs'

/** A token outlives the longest sprint by a week; a newer sprint ends it sooner. */
const TOKEN_SECONDS = 35 * 24 * 60 * 60
const JTI_BYTES = 16
const MS_PER_SECOND = 1000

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
  if (record.sprint !== sprintOf(board)) return 'it is from an earlier sprint'
  if (held.get(seat)?.role !== record.role) return `${seat} no longer holds that place`
  return undefined
}

function mintToken(next, seat, { role, team }, { key, now }) {
  const jti = crypto.randomBytes(JTI_BYTES).toString('base64url')
  const iat = Math.floor(now / MS_PER_SECOND)
  const sprint = sprintOf(next)
  const exp = iat + TOKEN_SECONDS
  next.authority.tokens[seat] = { jti, role, team, sprint, at: new Date(now).toISOString(), exp }
  const claims = { sub: seat, role, team, sprint, jti, iat, exp }
  return { seat, role, team, seat_token: signJwt(claims, key) }
}

/**
 * Issues tokens to the leads and analysts that have none that holds, or a fresh
 * one to `seat` alone, which ends its old token.
 */
export function issueTokens(board, { key, loopBa, seat, now = Date.now() }) {
  const next = normalizeBoard(structuredClone(board))
  const held = holders(next, { loopBa })
  need(held.size > 0, 'there is no team lead or Business Analyst to give a token to yet')
  need(seat === undefined || held.has(seat), `${seat} is not a team lead or Business Analyst`)
  const since = next.authority?.since ?? new Date(now).toISOString()
  next.authority = { ...next.authority, on: true, since, tokens: { ...tokensOf(next) },
    pointers: { ...pointersOf(next) } }
  const wanted = seat === undefined
    ? [...held.keys()].filter(id => lapsed(next, id, held, now) !== undefined) : [seat]
  const issued = wanted.map(id => mintToken(next, id, held.get(id), { key, now }))
  return { board: next, issued }
}

/** The seat a token proves, or an error saying why it proves none. */
export function verifyToken(board, token, { key, loopBa, now } = {}) {
  need(authorityOn(board), 'seat tokens are not on in this project')
  const claims = readJwt(token, key, { now })
  const seat = claims.sub
  need(tokensOf(board)[seat]?.jti === claims.jti, 'the seat token was replaced by a newer one')
  const reason = lapsed(board, seat, holders(board, { loopBa }), now)
  need(reason === undefined, `the seat token has ended: ${reason}`)
  return seat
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
    pointers: Object.entries(pointersOf(board)).map(([id, p]) => ({
      id, ...p, lead: teamLead(board, p.lead_team), live: isLive(board, p),
    })),
  }
}

/** The person turns seat tokens off; issuing again turns them back on. */
export function turnOff(board) {
  need(authorityOn(board), 'seat tokens are not on in this project')
  const next = normalizeBoard(structuredClone(board))
  next.authority = { ...next.authority, on: false, tokens: {} }
  return next
}
