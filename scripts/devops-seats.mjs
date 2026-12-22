import fs from 'node:fs'
import path from 'node:path'

import { movedTeam, normalizeBoard } from './devops-board.mjs'
import { standingTeamIds } from './devops-project.mjs'
import { isAgentId, isJob, isTeamId } from './devops-ids.mjs'
import { need, projectPath } from './devops-store.mjs'
import { LEAD_ROLE, TEAM_DIR, readMemberRows, rolesFrom } from './devops-teams.mjs'

const BOARD_EXT = '.json'

/** The team board files, or a `failed` reason when the directory cannot be read. */
function teamFiles(dest) {
  let dir
  try {
    dir = projectPath(dest, TEAM_DIR)
  } catch (error) {
    return { files: [], failed: { file: TEAM_DIR, reason: error.message } }
  }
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

const sprintTeams = board => Object.values(board?.allocations ?? {})
  .flatMap(allocation => (allocation.teams ?? []).map(row => row.team))

/** The team hashes the sprint allocations and the standing teams name. */
export const allocatedTeams = board =>
  new Set([...sprintTeams(board), ...standingTeamIds(board)])

/** The seats, each marked `standby` when no sprint has ever given its teams work. */
function marked(board, seats) {
  const worked = new Set(sprintTeams(board))
  const waiting = new Set(standingTeamIds(board).filter(team => !worked.has(team)))
  return seats.map(seat => seat.teams.every(team => waiting.has(team))
    ? { ...seat, standby: true } : seat)
}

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

/** The seats on the team boards, sorted by hash, each with its first team, all its teams. */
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
  const seats = marked(board, [...found.values()].map(seat => placed(board, seat)))
  return { seats: seats.sort((a, b) => a.agent.localeCompare(b.agent)), skipped }
}

/** The seat on the team of its latest work row after a move, its move, or its first team. */
function placed(board, seat) {
  const { seatRoles, assignments } = normalizeBoard(board ?? {})
  const latest = Object.values(assignments).findLast(row => row.agent === seat.agent)?.team
  const team = movedTeam(board, seat.agent)
    ?? (seatRoles[seat.agent]?.team === undefined ? undefined : latest)
  return team === undefined ? { ...seat, team: seat.teams[0] }
    : { ...seat, team, teams: [team] }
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
