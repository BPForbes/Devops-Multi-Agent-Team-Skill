// The meeting schedule: the clock's calendar rows with who attends each one.
// Derived on every call from the board, the rosters and the clock; the only
// stored facts are held, waived, skipped and forwarded (see devops-clock.mjs).
import { successorOf } from './devops-board.mjs'
import {
  CLOCK_CONFIG, factFor, indexOf, isMeeting, meetingId, meetingSlot, meetingsOf, positionOf,
} from './devops-clock.mjs'
import { isAgentId } from './devops-ids.mjs'
import { FORWARD_DUE_TICK, JOINT, MEETING_RULES, MEETING_TICKS } from './devops-meeting-rules.mjs'
import { analystFor, leadOf } from './devops-roster.mjs'
import { clashIndexed, scheduleIndex } from './devops-schedule-index.mjs'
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
  for (const row of rows.filter(r => r.team !== JOINT && !r.booked)) {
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
  for (const row of rows.filter(r => r.team === JOINT && !r.booked)) {
    for (const { seat } of wantedSeats(row, roster)) attend(row, seat)
  }
  for (const row of rows.filter(r => r.booked)) for (const seat of row.users) attend(row, seat)
  for (const row of rows.filter(r => r.team !== JOINT && !r.booked)) {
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
  if (row.booked) return decorateBooked(state, row)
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

/** A booked row keeps its own attendees, less one who skipped; it owes no forwarded note. */
function decorateBooked(state, row) {
  const skipped = factFor(state.skipped, row)
  const users = row.users.filter(seat => seat !== skipped?.by)
  return { ...row, users, ...(skipped === undefined ? {} : { skipped }) }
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

/** The longest note a lead forwards. */
export const MAX_NOTE_CHARS = 2000

/** The note to store: the one given now, else the one already sent. */
function noteOf(note, sent) {
  if (note === undefined) return sent?.note
  need(typeof note === 'string', 'a forwarded note is text')
  need(note.length <= MAX_NOTE_CHARS, `a forwarded note is at most ${MAX_NOTE_CHARS} characters`)
  return note.trim() === '' ? sent?.note : note.trim()
}

/** The notes of this sprint's meetings that were forwarded to `seat`. */
export const notesFor = (state, rows, seat) => rows.flatMap(row => {
  const sent = factFor(state.forwarded, row)
  if (sent?.note === undefined || !sent.to.includes(seat)) return []
  const { id, kind, teams, day } = row
  return [{ id, kind, teams, day, by: sent.by, note: sent.note }]
})

/** Records that a lead forwarded the notes a meeting owed: stored under the meeting's id. */
export function recordForward(state, { rows, meeting, by, note, at, config = CLOCK_CONFIG }) {
  const row = rowNamed(rows, meeting)
  need(row.forward !== undefined, `${row.id} owes no forwarded note`)
  need(row.forward.by === by, `only ${row.forward.by}, the lead, forwards the notes of ${row.id}`)
  need(row.status !== 'upcoming', `${row.id} has not taken place yet: no notes to forward`)
  const { day, tick } = positionOf(state.now, config)
  const text = noteOf(note, factFor(state.forwarded, row))
  const sent = {
    by, to: row.forward.to, day, tick, at, ...(text === undefined ? {} : { note: text }),
  }
  const next = structuredClone(state)
  next.forwarded = { ...next.forwarded, [row.id]: sent }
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

const BOOKERS = Object.freeze(['lead', 'ba'])

/** The seats a team's roster holds: its member rows, its lead, BA and QA. */
const rosterSeats = (roster, members, team) => new Set([...(members.get(team) ?? []),
  ...BOOKERS.concat('qa').map(role => roster[role]?.[team]).filter(Boolean)])

/** Refuses a booking whose kind, day, tick or length is not on the calendar. */
function checkWhen({ kind, day, tick, ticks }, config) {
  need(Object.hasOwn(MEETING_TICKS, kind),
    `a meeting is one of: ${Object.keys(MEETING_TICKS).join(', ')}`)
  need(Number.isInteger(day) && day >= 1 && day <= config.daysPerSprint,
    `day is 1 to ${config.daysPerSprint}`)
  need(Number.isInteger(tick) && tick >= 1 && tick <= config.ticksPerDay,
    `tick is 1 to ${config.ticksPerDay}`)
  need(Number.isInteger(ticks) && ticks >= 1, 'a meeting lasts one tick or more')
  need(tick + ticks - 1 <= config.ticksPerDay, 'a meeting ends inside its day')
}

/**
 * The seats that must attend `row`: its `users`. A helper from another team is
 * kept out of `users`, so it is never due, never clashes and takes no clock time.
 */
export const requiredOf = row => row.users

/** Refuses a helper who is not a seat of another known team, or is already on the named ones. */
function checkHelpers(helpers, { teams, known, members }, own) {
  need(Array.isArray(helpers) && helpers.every(isAgentId), 'helpers are agent hashes')
  const others = new Set(known.filter(team => !teams.includes(team))
    .flatMap(team => members.get(team) ?? []))
  for (const seat of helpers) {
    need(others.has(seat) && !own.has(seat), `${seat} is not a helper from another team`)
  }
}

/** Refuses attendees, teams or a booker the rosters do not hold. */
function checkWho({ teams, users, helpers = [], by }, { known, roster, members }) {
  need(Array.isArray(teams) && teams.length > 0, 'a booking names its teams')
  for (const team of teams) need(known.includes(team), `${team} is not on this sprint's clock`)
  need(teams.some(team => BOOKERS.some(role => roster[role]?.[team] === by)),
    `only the lead or the BA of a named team books a meeting; ${by} is neither`)
  need(Array.isArray(users) && users.length > 0 && users.every(isAgentId),
    'attendees are agent hashes, at least one')
  const seats = new Set(teams.flatMap(team => [...rosterSeats(roster, members, team)]))
  for (const seat of users) {
    need(seats.has(seat), `${seat} is not on the roster of ${teams.join(', ')}`)
  }
  checkHelpers(helpers, { teams, known, members }, seats)
}

/** Refuses a booking any attendee already has a meeting across (S-08 index). */
function checkFree(rows, users, window, now) {
  const index = scheduleIndex(rows, now)
  for (const seat of users) {
    const clash = clashIndexed(index, seat, window)
    need(clash === undefined, `${seat} is already in ${clash?.id} (${clash?.kind}) then`)
  }
}

/**
 * S-06: a lead or the BA books a meeting of any kind in the current sprint
 * for named teams, with its attendees and the goal or work item it is about.
 * A booking in the past, across the end of a day, with a seat off the
 * rosters, or overlapping a meeting an attendee already has is refused. It
 * stops the clock when due, like the calendar's own meetings.
 */
export function bookMeeting(state, { rows, booking, by, at, known, roster, members,
  config = CLOCK_CONFIG }) {
  const kind = booking.kind
  const when = { kind, day: booking.day, tick: booking.tick,
    ticks: booking.ticks ?? MEETING_TICKS[kind] }
  checkWhen(when, config)
  const users = [...new Set(booking.users ?? [])]
  const helpers = [...new Set(booking.helpers ?? [])]
  checkWho({ teams: booking.teams, users, helpers, by }, { known, roster, members })
  const { sprint } = positionOf(state.now, config)
  const start = indexOf({ sprint, day: when.day, tick: when.tick }, config)
  need(start >= state.now, 'a meeting is booked now or later, never in the past')
  checkFree(rows, users, { start, ticks: when.ticks }, state.now)
  const label = { ...when, team: `booked${Object.keys(state.booked ?? {}).length + 1}` }
  const id = meetingId(sprint, label)
  const row = { id, slot: meetingSlot(sprint, label), ...when, team: booking.teams[0],
    teams: [...booking.teams], users, subject: booking.subject, sprint, by, at,
    ...(helpers.length === 0 ? {} : { helpers }) }
  const next = structuredClone(state)
  next.booked = { ...next.booked, [id]: row }
  return { state: next, meeting: id }
}

/** The lead or BA who booked a meeting, or one it lists, records it held with who attended. */
export function holdBooked(state, { rows, meeting, by, attended, at }) {
  const row = rowNamed(rows, meeting)
  need(row.booked === true, `${row.id} is on the calendar: meeting_hold holds it`)
  need(row.by === by || row.users.includes(by), `${by} neither booked nor attends ${row.id}`)
  need(row.status === 'due', `${row.id} is ${row.status}; a booked meeting is held once due`)
  const present = [...new Set(attended ?? [by])]
  for (const seat of present) need(row.users.includes(seat) || seat === row.by,
    `${seat} is not an attendee of ${row.id}`)
  const next = structuredClone(state)
  next.held = { ...next.held, [row.id]: { by, at, clock: next.now, attended: present } }
  return { state: next, meeting: row.id }
}
