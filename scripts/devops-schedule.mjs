// The meeting schedule: the clock's calendar rows with who attends each one.
// Derived on every call from the board, the rosters and the clock; the only
// stored facts are held, waived, skipped and forwarded (see devops-clock.mjs).
import { successorOf } from './devops-board.mjs'
import {
  CLOCK_CONFIG, factFor, indexOf, isMeeting, meetingsOf, positionOf,
} from './devops-clock.mjs'
import { FORWARD_DUE_TICK, JOINT, MEETING_RULES } from './devops-meeting-rules.mjs'
import { analystFor, leadOf } from './devops-roster.mjs'
import { need } from './devops-store.mjs'
import { rolesFrom } from './devops-teams.mjs'

const QA_ROLE = 'qa'

/** The seat that holds `role` on a team's member rows, or undefined. */
function seatWithRole(board, rows, role) {
  const seat = (rows ?? []).find(row => rolesFrom(row).includes(role))?.agent
  return seat === undefined ? undefined : successorOf(board, seat)
}

/**
 * Who fills each role of each team: { lead, ba, qa }, each a team -> seat map.
 * The QA is the seat with the `qa` role on the team's own member rows, so two
 * teams may share one. `rowsOf(team)` gives a team's member rows.
 */
export function rosterOf(board, teams, { rowsOf, sprint, loopBa }) {
  const byTeam = pick => Object.fromEntries(teams.map(team => [team, pick(team)])
    .filter(([, seat]) => seat !== undefined))
  return {
    lead: byTeam(team => leadOf(board, team)),
    ba: byTeam(team => analystFor(board, team, { loopBa, sprint })),
    qa: byTeam(team => seatWithRole(board, rowsOf(team), QA_ROLE)),
  }
}

const overlaps = (a, b) =>
  a.day === b.day && a.tick < b.tick + b.ticks && b.tick < a.tick + a.ticks

/** The { role, seat } pairs a row wants beyond its lead(s). */
function wantedSeats(row, roster) {
  return MEETING_RULES[row.kind].attend.flatMap(role => {
    const teamSeats = roster[role] ?? {}
    const seats = row.team === JOINT ? Object.values(teamSeats) : [teamSeats[row.team]]
    return [...new Set(seats.filter(Boolean))].map(seat => ({ role, seat }))
  })
}

/** Rotates `rows` so the one at `by` (modulo their count) comes first. */
const rotated = (rows, by) => {
  const start = by % rows.length
  return [...rows.slice(start), ...rows.slice(0, start)]
}

/** Groups the team rows that want one seat in one window, in calendar order. */
function groupsOf(rows, roster) {
  const groups = new Map()
  for (const row of rows.filter(r => r.team !== JOINT)) {
    for (const { seat } of wantedSeats(row, roster)) {
      const key = `${seat}|${row.day}|${row.tick}|${row.kind}`
      groups.set(key, { seat, day: row.day, rows: [...(groups.get(key)?.rows ?? []), row] })
    }
  }
  return [...groups.values()]
}

/**
 * Settles who attends which row. A joint row takes every seat it wants. For
 * team rows that want one seat in one window, the seat attends one team, picked
 * by day (day 1 the first team by name, day 2 the second, and so on); a row
 * that would overlap another the seat attends is left to the next team. Returns
 * { present, away }: row id -> Set of seats.
 */
function bookSeats(rows, roster) {
  const present = new Map(rows.map(row => [row.id, new Set()]))
  const away = new Map(rows.map(row => [row.id, new Set()]))
  const busy = new Map()
  const free = (seat, row) => !(busy.get(seat) ?? []).some(other => overlaps(other, row))
  const attend = (row, seat) => {
    present.get(row.id).add(seat)
    busy.set(seat, [...(busy.get(seat) ?? []), row])
  }
  for (const row of rows.filter(r => r.team === JOINT)) {
    for (const { seat } of wantedSeats(row, roster)) attend(row, seat)
  }
  for (const row of rows.filter(r => r.team !== JOINT)) {
    const lead = roster.lead[row.team]
    if (lead !== undefined) attend(row, lead)
  }
  for (const { seat, day, rows: group } of groupsOf(rows, roster)) {
    const own = group.find(row => present.get(row.id).has(seat))
    const winner = own ?? rotated(group, day - 1).find(row => free(seat, row))
    if (own === undefined && winner !== undefined) attend(winner, seat)
    for (const row of group) if (row !== winner) away.get(row.id).add(seat)
  }
  return { present, away }
}

/** Where a lead's forwarded note stands: sent, overdue once the due tick has passed, or pending. */
function forwardStatus(state, row, due, config) {
  if (factFor(state.forwarded, row) !== undefined) return 'sent'
  return state.now > indexOf({ sprint: row.sprint, day: due[0], tick: due[1] }, config)
    ? 'overdue' : 'pending'
}

/** The note a lead owes the seats that attended another team's meeting instead. */
function forwardFor(state, row, { lead, away, config }) {
  if (away.size === 0 || row.status === 'waived' || lead === undefined) return undefined
  const due = [row.day, FORWARD_DUE_TICK]
  return { by: lead, to: [...away], due, status: forwardStatus(state, row, due, config) }
}

function decorate(state, row, book, { roster, config }) {
  const leads = row.team === JOINT ? Object.values(roster.lead) : [roster.lead[row.team]]
  const away = book.away.get(row.id)
  const skipped = factFor(state.skipped, row)
  const users = [...new Set([...leads, ...book.present.get(row.id)].filter(Boolean))]
    .filter(seat => seat !== skipped?.by)
  const forward = forwardFor(state, row, { lead: leads[0], away, config })
  return {
    ...row, teams: row.team === JOINT ? Object.keys(roster.lead) : [row.team], users,
    ...(forward === undefined ? {} : { forward }), ...(skipped === undefined ? {} : { skipped }),
  }
}

/**
 * The current sprint's schedule: each calendar row with its `teams`, `users`
 * (leads plus the BA and QA who attend), a `forward` note owed by the leads of
 * the teams whose BA or QA was at another team's meeting, and any `skipped` fact.
 * `roster` is { lead, ba, qa } from rosterOf. Nothing here is stored.
 */
export function scheduleView(state, { teams, roster, config = CLOCK_CONFIG }) {
  const rows = meetingsOf(state, teams, config)
  const book = bookSeats(rows, roster)
  return rows.map(row => decorate(state, row, book, { roster, config }))
}

const rowNamed = (rows, meeting) => {
  const row = rows.find(m => isMeeting(m, meeting))
  need(row !== undefined, `unknown meeting in this sprint: ${meeting}`)
  return row
}

/** Records that a lead forwarded the notes a meeting owed: stored under the meeting's id. */
export function recordForward(state, { rows, meeting, by, at, config = CLOCK_CONFIG }) {
  const row = rowNamed(rows, meeting)
  need(row.forward !== undefined, `${row.id} owes no forwarded note`)
  need(row.forward.by === by, `only ${row.forward.by}, the lead, forwards the notes of ${row.id}`)
  need(row.status !== 'upcoming', `${row.id} has not taken place yet: no notes to forward`)
  const { day, tick } = positionOf(state.now, config)
  const next = structuredClone(state)
  next.forwarded = { ...next.forwarded, [row.id]: { by, to: row.forward.to, day, tick, at } }
  return { state: next, meeting: row.id }
}

/** Records that an attendee skips a meeting that is not yet held, with the reason. */
export function recordSkip(state, { rows, meeting, by, reason, at }) {
  const row = rowNamed(rows, meeting)
  need(typeof reason === 'string' && reason.trim() !== '', 'a skip says why')
  need(row.users.includes(by), `${by} is not an attendee of ${row.id}`)
  need(row.status !== 'held', `${row.id} was already held`)
  const next = structuredClone(state)
  next.skipped = { ...next.skipped, [row.id]: { by, reason: reason.trim(), at } }
  return { state: next, meeting: row.id }
}
