// The one source for who leads a team and who is its Business Analyst.
import { teamLead } from './devops-board.mjs'

export const leadOf = teamLead

/** The Business Analyst of `team` named at its latest held Sprint Planning (in `sprint` when given). */
export function analystFor(board, team, { loopBa, sprint } = {}) {
  const record = Object.values(board.meetings ?? {})
    .filter(m => m.team === team && m.kind === 'planning' && m.state === 'held'
      && (sprint === undefined || m.sprint === sprint))
    .sort((a, b) => String(a.held_at).localeCompare(String(b.held_at)))
    .at(-1)?.record
  return record?.businessAnalyst ?? record?.ba_ping?.to ?? record?.ba_absent?.ba ?? loopBa
}

/** The team of the meeting that asked on `thread`, or undefined (16.36). */
export function askingTeam(board, thread) {
  const meeting = thread?.meeting
  if (meeting === undefined || !Object.hasOwn(board.meetings ?? {}, meeting)) return undefined
  return board.meetings[meeting].team
}
