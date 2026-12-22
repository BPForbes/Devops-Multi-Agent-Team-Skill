// The standing teams and budgets `setup` records on board.project, before any
// sprint exists. A standing team is kept by the key a planned team carries over
// by: its module, or R1, Q1 and S1 for the teams that author nothing.
import { mintId, normalizeBoard } from './devops-board.mjs'
import { capacityRecord } from './math-engine/capacity.mjs'

export const MAX_STANDING = 5
/** The one part of a project with no code. */
export const WHOLE_PROJECT = 'project'
const JUDGE_TEAMS = Object.freeze({ R1: 'reviewer', Q1: 'qa', S1: 'security' })
const AUTHOR_JOBS = Object.freeze(['coder', 'researcher'])

/** The parts of the code that get a team: most files first, then by name. */
export function codeParts(map) {
  const sized = Object.entries(map?.modules ?? {})
    .map(([name, module]) => ({ name, files: module.files?.length ?? 0 }))
    .filter(part => part.files > 0)
  if (sized.length === 0) return [WHOLE_PROJECT]
  return sized.sort((a, b) => b.files - a.files || a.name.localeCompare(b.name))
    .slice(0, MAX_STANDING).map(part => part.name)
}

export const standingCarry = board => board?.project?.teams ?? {}

export const standingTeamIds = board => Object.values(standingCarry(board)).map(t => t.team)

function takenIds(board) {
  const rows = Object.values(board.allocations).flatMap(a => a.teams ?? [])
  const teams = Object.values(standingCarry(board))
  const agents = teams.flatMap(t => t.seats.map(seat => seat.agent))
  const ids = [...rows.flatMap(row => [row.team, row.lead]), ...teams.map(t => t.team),
    ...agents, board.project?.ba]
  return Object.fromEntries(ids.filter(Boolean).map(id => [id, true]))
}

/** A new id each call, unlike any on the board or minted before it. */
function minter(board, mint) {
  const taken = takenIds(board)
  return prefix => {
    const id = mintId(prefix, taken, mint)
    taken[id] = true
    return id
  }
}

function standingTeam(jobs, module, next) {
  const team = next('team')
  const seats = jobs.map(job => ({ agent: next('agent'), job }))
  return { team, lead: seats[0].agent, seats, module }
}

/** The keys that still need a team: parts while there is room, then the judges. */
function wantedTeams(teams, parts) {
  const authoring = Object.values(teams).filter(t => t.module !== null).length
  const fresh = parts.filter(part => teams[part] === undefined)
    .slice(0, Math.max(0, MAX_STANDING - authoring))
    .map(part => ({ key: part, jobs: AUTHOR_JOBS, module: part }))
  const judges = Object.entries(JUDGE_TEAMS).filter(([key]) => teams[key] === undefined)
    .map(([key, job]) => ({ key, jobs: [job], module: null }))
  return [...fresh, ...judges]
}

/** Records a team for each part and each judging job that has none; keeps the rest. */
export function addStanding(board, { parts, mint }) {
  const next = structuredClone(normalizeBoard(board))
  const teams = { ...standingCarry(next) }
  const nextId = minter(next, mint)
  const ba = next.project?.ba ?? nextId('agent')
  const wanted = wantedTeams(teams, parts)
  for (const { key, jobs, module } of wanted) teams[key] = standingTeam(jobs, module, nextId)
  next.project = { ...next.project, ba, teams }
  return { board: next, added: wanted.map(team => team.key) }
}

function pointsOf(team, perSeat) {
  const seats = team.seats
    .map(({ agent }) => ({ agent, role: agent === team.lead ? 'lead' : 'coder' }))
  const capacity = capacityRecord({ seats }).capacity_points
  return perSeat === null ? capacity : Math.min(capacity, perSeat * seats.length)
}

/** Refuses a per-seat budget that is given and is not a number above 0. */
export function checkBudget(perSeat) {
  if (perSeat !== undefined && !(typeof perSeat === 'number' && perSeat > 0)) {
    throw new Error('--budget is a number above 0: the points a seat may plan in a sprint')
  }
}

/** Each standing team's points a sprint; `perSeat` caps a seat's share of them. */
export function setBudgets(board, { perSeat }) {
  checkBudget(perSeat)
  const kept = perSeat ?? board.project?.budgets?.perSeat ?? null
  const teams = Object.fromEntries(Object.values(standingCarry(board))
    .map(team => [team.team, pointsOf(team, kept)]))
  return { ...board, project: { ...board.project, budgets: { perSeat: kept, teams } } }
}
