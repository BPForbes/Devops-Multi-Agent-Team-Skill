// The seats registered on the team boards (.devops/teams/<team>.json), with
// their team and roles; devops-duty.mjs takes the list as `known`. The folder
// is data from writers this module does not trust, so a seat counts only when
// its hash and team are well formed and Orchestration allocated the team.
import fs from 'node:fs'
import path from 'node:path'

import { isAgentId, isJob, isTeamId } from './devops-ids.mjs'
import { projectPath } from './devops-store.mjs'
import { LEAD_ROLE, TEAM_DIR, readMemberRows, rolesFrom } from './devops-teams.mjs'

const BOARD_EXT = '.json'

/** The team board files, or a `failed` reason when the directory cannot be read. */
function teamFiles(dest) {
  const dir = projectPath(dest, TEAM_DIR)
  if (!fs.existsSync(dir)) return { files: [] }
  try {
    const files = fs.readdirSync(dir).filter(name => name.endsWith(BOARD_EXT)).sort()
      .map(name => ({ team: path.basename(name, BOARD_EXT), file: path.join(dir, name) }))
    return { files }
  } catch (error) {
    return { files: [], failed: { file: TEAM_DIR, reason: error.message } }
  }
}

/** The job a seat is registered for: the first of its roles that is a job (researcher, coder, ...). */
export const jobOfSeat = seat => seat.roles.find(isJob)

/** The team hashes the sprint allocations name. */
const allocatedTeams = board => new Set(Object.values(board?.allocations ?? {})
  .flatMap(allocation => (allocation.teams ?? []).map(row => row.team)))

/** The reason a team file is not read, or undefined when it may be. */
function refusal({ team }, allocated) {
  if (!isTeamId(team)) return 'the file name is not a team hash'
  return allocated.has(team) ? undefined : 'no sprint allocation names this team'
}

/** The member rows of one file that are real seats; a damaged file throws. */
function seatsOfFile({ team, file }) {
  const rows = readMemberRows(file) ?? []
  need(Array.isArray(rows), 'members is not a list')
  return rows.filter(member => isAgentId(member?.agent))
    .map(member => ({ agent: member.agent, team, roles: rolesFrom(member) }))
}

function need(condition, message) {
  if (!condition) throw new Error(message)
}

/**
 * The seats on the team boards, sorted by hash, each with its first team, all
 * its teams, its roles and `lead` (true when it is a manager on any board).
 * `board` supplies the allocations: a file counts only when it is named for a
 * team hash that Orchestration allocated. A damaged or refused file is skipped
 * and returned in `skipped` as `{ file, reason }`; this never throws.
 * A seat on no board has no team: duty lends it only to a researcher or coder
 * job, because a judging job needs a team to show independence and fails
 * closed. Returns `{ seats, skipped }`.
 */
export function knownSeats(dest, board) {
  const allocated = allocatedTeams(board)
  const found = new Map()
  const { files, failed } = teamFiles(dest)
  const skipped = failed === undefined ? [] : [failed]
  for (const entry of files) {
    const reason = refusal(entry, allocated)
    if (reason !== undefined) {
      skipped.push({ file: path.basename(entry.file), reason })
      continue
    }
    try {
      for (const seat of seatsOfFile(entry)) merge(found, seat)
    } catch (error) {
      skipped.push({ file: path.basename(entry.file), reason: error.message })
    }
  }
  const seats = [...found.values()].map(seat => ({ ...seat, team: seat.teams[0] }))
  return { seats: seats.sort((a, b) => a.agent.localeCompare(b.agent)), skipped }
}

function merge(found, seat) {
  const before = found.get(seat.agent) ?? { agent: seat.agent, teams: [], roles: [], lead: false }
  found.set(seat.agent, {
    ...before,
    teams: [...new Set([...before.teams, seat.team])],
    roles: [...new Set([...before.roles, ...seat.roles])],
    lead: before.lead || seat.roles.includes(LEAD_ROLE),
  })
}
