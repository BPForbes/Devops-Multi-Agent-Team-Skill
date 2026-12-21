// The one place that turns the board, the team member files and the clock into
// the schedule: orchestrate hands in what it read, this file composes it.
import { OPEN_WORK_STATES, teamSeats } from './devops-board.mjs'
import { dueIndexed, forwardIndexed, indexFor } from './devops-schedule-index.mjs'
import { scheduleView, rosterOf, requiredOf } from './devops-schedule.mjs'

/**
 * The seats a leads-only meeting (capacity) takes, per team: that team's lead
 * and BA, as a Map of team -> Set. The clock keeps the other seats working.
 */
export function leadSeatsOf(board, teams, { rowsOf }) {
  const roster = rosterOf(board, teams, { rowsOf })
  return new Map(teams.map(team => [team, new Set([roster.lead[team], roster.ba[team]]
    .filter(Boolean))]))
}

/**
 * The seats each team's own meetings take: those on its team file (`seats`,
 * from knownSeats), those with open work under it, and its lead and BA
 * (`leads`, from leadSeatsOf), as a Map of team -> Set.
 */
export function memberSeatsOf(board, teams, { seats, leads }) {
  const working = Object.values(board.assignments ?? {})
    .filter(row => OPEN_WORK_STATES.has(row.state))
  const onTeam = team => [
    ...seats.filter(seat => seat.teams.includes(team)).map(seat => seat.agent),
    ...working.filter(row => row.team === team).map(row => row.agent),
    ...(leads.get(team) ?? []),
  ]
  return new Map(teams.map(team => [team, new Set(onTeam(team))]))
}

/** The schedule rows of the clock's teams now, with the BA and QA of each from its roster. */
export function scheduleOf(state, { board, teams, rowsOf }) {
  const roster = rosterOf(board, teams, { rowsOf })
  return scheduleView(state, { teams, roster })
}

/**
 * What a booking checks against: the rosters ({ lead, ba, qa }) and each
 * team's seats, from its team file and from the board's allocation.
 */
export function bookingScope(board, teams, { rowsOf }) {
  const seatsOf = team => [...(rowsOf(team) ?? []).map(row => row.agent), ...teamSeats(board, team)]
  const members = new Map(teams.map(team => [team, seatsOf(team)]))
  return { roster: rosterOf(board, teams, { rowsOf }), members, known: teams }
}

/**
 * What `seat` owes now: the meetings it attends that are due, and the notes
 * it still has to forward (not yet sent). `now` is the clock's tick index;
 * the due meetings come from the index (S-08), O(log k) per seat once built.
 */
export function dueFor(rows, seat, now) {
  const index = indexFor(rows, now)
  return { attend: dueIndexed(index, seat), forward: forwardIndexed(index, seat) }
}

/** A schedule row as the words and tools show it: no internal start offset. */
export const showRow = row => ({
  id: row.id, slot: row.slot, kind: row.kind, teams: row.teams, users: row.users,
  required: requiredOf(row), day: row.day, tick: row.tick, ticks: row.ticks, status: row.status,
  ...(row.subject === undefined ? {} : { subject: row.subject }),
  ...(row.forward === undefined ? {} : { forward: row.forward }),
  ...(row.skipped === undefined ? {} : { skipped: row.skipped }),
})
