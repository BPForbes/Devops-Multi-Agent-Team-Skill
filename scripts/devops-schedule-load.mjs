// The one place that turns the board, the team member files and the clock into
// the schedule: orchestrate hands in what it read, this file composes it.
import { scheduleView, rosterOf } from './devops-schedule.mjs'

/**
 * The seats a leads-only meeting (capacity) takes, per team: that team's lead
 * and BA, as a Map of team -> Set. The clock keeps the other seats working.
 */
export function leadSeatsOf(board, teams, { rowsOf }) {
  const roster = rosterOf(board, teams, { rowsOf })
  return new Map(teams.map(team => [team, new Set([roster.lead[team], roster.ba[team]]
    .filter(Boolean))]))
}

/** The schedule rows of the clock's teams now, with the BA and QA of each from its roster. */
export function scheduleOf(state, { board, teams, rowsOf }) {
  const roster = rosterOf(board, teams, { rowsOf })
  return scheduleView(state, { teams, roster })
}

/**
 * What `seat` owes now: the meetings it attends that are due, and the notes
 * it still has to forward (not yet sent).
 */
export function dueFor(rows, seat) {
  return {
    attend: rows.filter(row => row.status === 'due' && row.users.includes(seat)),
    forward: rows.filter(row => row.forward?.by === seat && row.forward.status !== 'sent'
      && row.status !== 'waived'),
  }
}

/** A schedule row as the words and tools show it: no internal start offset. */
export const showRow = row => ({
  id: row.id, slot: row.slot, kind: row.kind, teams: row.teams, users: row.users, day: row.day,
  tick: row.tick, ticks: row.ticks, status: row.status,
  ...(row.forward === undefined ? {} : { forward: row.forward }),
  ...(row.skipped === undefined ? {} : { skipped: row.skipped }),
})
