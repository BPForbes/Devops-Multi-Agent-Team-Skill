// The sprint gates (orchestrator-design.md 16.31): pure rules, no file access.
import { isAgentId } from './devops-ids.mjs'

/** The seats every team that builds goals needs: its own, its judges' and the loop's BA. */
export const REQUIRED_ROLES = Object.freeze([
  'business-analyst', 'researcher', 'coder', 'reviewer', 'qa', 'security',
])

const judges = (other, row) => (other.judged_goals ?? []).some(g => row.goals.includes(g))

/** The roles held for one building team: by its seats, its judges' seats and the BA. */
function rolesHeld(row, teams, seats, ba) {
  const helping = new Set(teams.filter(t => t === row || judges(t, row)).map(t => t.team))
  const held = new Set(seats.filter(seat => seat.teams.some(t => helping.has(t)))
    .flatMap(seat => seat.roles))
  if (isAgentId(ba)) held.add('business-analyst')
  return held
}

/**
 * The required roles no seat covers, for each allocated team that builds
 * goals: `teams` are allocation rows, `seats` are { teams, roles }.
 */
export function seatGaps(teams, seats, { ba } = {}) {
  return teams.filter(row => (row.goals ?? []).length > 0)
    .map(row => {
      const held = rolesHeld(row, teams, seats, ba)
      return { team: row.team, missing: REQUIRED_ROLES.filter(role => !held.has(role)) }
    })
    .filter(gap => gap.missing.length > 0)
}

/** One line naming each team and the roles it lacks. */
export const describeGaps = gaps => gaps
  .map(gap => `${gap.team} lacks ${gap.missing.join(', ')}`).join('; ')
