// Who leads a team and who is its Business Analyst, read from the board. The
// one place for both answers; devops-permissions and devops-scrum use it.
import { teamLead } from './devops-board.mjs'

/** The lead of `team`: the newest allocation's (devops-board.mjs teamLead). */
export const leadOf = teamLead

/**
 * The Business Analyst of `team` named at its latest held Sprint Planning (in
 * `sprint` when given), else the loop's (`loopBa`) when none was named.
 */
export function analystFor(board, team, { loopBa, sprint } = {}) {
  const named = Object.values(board.meetings ?? {})
    .filter(m => m.team === team && m.kind === 'planning' && m.state === 'held'
      && (sprint === undefined || m.sprint === sprint))
    .sort((a, b) => String(a.held_at).localeCompare(String(b.held_at)))
    .at(-1)?.record?.businessAnalyst
  return named ?? loopBa
}
