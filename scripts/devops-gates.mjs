// The sprint gates (orchestrator-design.md 16.31): pure rules, no file access.
import { isAgentId, isTeamId } from './devops-ids.mjs'
import { need } from './devops-store.mjs'

/** The gates the client may waive for one team in one sprint (sprint-waive). */
export const GATES = Object.freeze(['seats', 'meetings', 'sendback', 'mindmap'])

/** The sprint key of a waiver given before its sprint is allocated (recordAllocation binds it). */
export const NEXT_SPRINT = 'next'

const TEAM_KEY = /^[A-Za-z0-9][\w./-]{0,99}$/
const filled = text => typeof text === 'string' && text.trim() !== ''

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

/** True when the client waived `gate` for `sprint` and one of `teams` (ids or names). */
export function isWaived(waivers, { sprint, teams, gate }) {
  const bySprint = waivers?.[sprint] ?? {}
  return [teams].flat().some(team => Object.hasOwn(bySprint, team)
    && bySprint[team].who === 'client' && bySprint[team].gates.includes(gate))
}

/** The end of a gate's refusal: the word the client types to waive it. */
export const waiverHint = (team, sprint, gate) =>
  `; or the client waives it: /devops sprint-waive ${team} ${sprint} ${gate} REASON`

/** Refuses a waiver naming no known sprint, no team, no gate or no reason. */
function checkWaiver(loop, { by, team, sprint, gate, reason }) {
  need(by === 'client', 'only the client waives a sprint gate')
  need(GATES.includes(gate), `the gate is one of ${GATES.join(', ')}`)
  need(sprint === NEXT_SPRINT || loop.sprints.includes(sprint),
    `the sprint is one of the loop's sprints or ${NEXT_SPRINT}`)
  const named = sprint === NEXT_SPRINT && TEAM_KEY.test(String(team))
  need(isTeamId(team) || named,
    `the team is a team hash, or for ${NEXT_SPRINT} its module or plan name`)
  need(filled(reason), 'a waiver says why')
}

/** The client's waiver of `gate` for one team in one sprint: the risk record's shape. */
export function addWaiver(loop, { by, team, sprint, gate, reason, at }) {
  checkWaiver(loop, { by, team, sprint, gate, reason })
  const bySprint = loop.waivers?.[sprint] ?? {}
  const gates = [...new Set([...(bySprint[team]?.gates ?? []), gate])]
  const row = { who: 'client', reason: reason.trim(), gates, at }
  const waivers = { ...loop.waivers, [sprint]: { ...bySprint, [team]: row } }
  return { ...loop, waivers }
}

/** Moves the next sprint's waivers onto `sprint`, keyed by the team hashes in `carry`. */
export function bindNextWaivers(waivers = {}, sprint, carry = {}) {
  const { [NEXT_SPRINT]: next = {}, ...rest } = waivers
  const bound = Object.fromEntries(Object.entries(next)
    .map(([team, row]) => [carry[team]?.team ?? team, row]))
  if (Object.keys(bound).length === 0) return rest
  return { ...rest, [sprint]: { ...rest[sprint], ...bound } }
}
