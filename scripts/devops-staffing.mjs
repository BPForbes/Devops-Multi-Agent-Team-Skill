// The staffing plan (S-29, S-30): seats per role, a lead who also holds a
// primary role, and a read-only report against the board. Pure rules.
import { isFired, need, normalizeBoard } from './devops-board.mjs'
import { dutyPlan, idleSeats, openNeeds } from './devops-duty.mjs'
import { isAgentId, isJob, isTeamId } from './devops-ids.mjs'

/** The extra duty a seat may hold on top of its primary role. */
export const LEAD_DUTY = 'lead'

function checkSeat(seat, where) {
  need(isAgentId(seat?.agent), `${where}: not an agent hash: ${seat?.agent}`)
  need(isJob(seat.primary), `${where}: ${seat.agent} needs a primary role that is a team job`)
  const also = seat.also ?? []
  need(Array.isArray(also) && also.every(duty => duty === LEAD_DUTY),
    `${where}: the only extra duty is ${LEAD_DUTY}`)
}

function checkTeam(row) {
  need(isTeamId(row?.team), `not a team hash: ${row?.team}`)
  need(Array.isArray(row.seats) && row.seats.length > 0, `${row.team} needs its seats`)
  row.seats.forEach(seat => checkSeat(seat, row.team))
  const leads = row.seats.filter(seat => (seat.also ?? []).includes(LEAD_DUTY))
  need(leads.length === 1 && leads[0].agent === row.lead,
    `${row.team}: the lead is one of its seats, holding a primary role and ${LEAD_DUTY}`)
}

const seatsOf = plan => [
  ...plan.teams.flatMap(row => row.seats.map(seat => ({ ...seat, team: row.team }))),
  ...(plan.shared ?? []).map(seat => ({ ...seat, team: null })),
]

/**
 * Checks a staffing plan: teams (each with `team`, `lead` and `seats`) and
 * `shared` seats. A seat holds a hash, a primary role and optional `also`
 * duties. A hash is counted once, and a lead doubles: it is one of its
 * team's seats.
 */
export function checkPlan(plan) {
  need(Array.isArray(plan?.teams) && plan.teams.length > 0, 'a staffing plan names its teams')
  plan.teams.forEach(checkTeam)
  for (const seat of plan.shared ?? []) checkSeat(seat, 'shared')
  const agents = seatsOf(plan).map(seat => seat.agent)
  const twice = agents.find((agent, at) => agents.indexOf(agent) !== at)
  need(twice === undefined, `${twice} is counted twice: an agent holds one seat`)
  return plan
}

/** The agents the plan counts, each once whatever roles it holds. */
export const headcount = plan => new Set(seatsOf(plan).map(seat => seat.agent)).size

/** Seats per primary role in the plan. */
export function seatsPerRole(plan) {
  const count = {}
  for (const seat of seatsOf(plan)) count[seat.primary] = (count[seat.primary] ?? 0) + 1
  return count
}

const MAX_CHAIN = 16

/** The last seat in `seat`'s chain of replacements; it is fired only when nothing took over. */
function chainEnd(board, seat) {
  let at = seat
  for (let step = 0; step < MAX_CHAIN && board.fired?.[at]?.replacement !== undefined; step += 1) {
    at = board.fired[at].replacement
  }
  return at
}

/**
 * The plan's seats with no holder: fired with no replacement, or, when `live`
 * (the seats with a running session) is given, held by a seat that is not live.
 * Each carries its `team` and the `holder` a re-issue replaces.
 */
export function vacancies(board, plan, live) {
  const next = normalizeBoard(board)
  return seatsOf(plan).map(seat => ({ ...seat, holder: chainEnd(next, seat.agent) }))
    .filter(seat => isFired(next, seat.holder) || (live !== undefined && !live.has(seat.holder)))
}

/**
 * The holders of plan seats that no team file can show: shared seats and seats of a
 * team with no file in `filed`. The team-file source cannot judge them, so they count as live.
 */
export function unobservedHolders(board, plan, filed) {
  const next = normalizeBoard(board)
  return seatsOf(plan).filter(seat => seat.team === null || !filed.has(seat.team))
    .map(seat => chainEnd(next, seat.agent))
}

/** The plan's seats still filled: a fired seat counts only through a replacement. */
function seated(board, plan) {
  const gone = new Set(vacancies(board, plan).map(seat => seat.agent))
  return seatsOf(plan).filter(seat => !gone.has(seat.agent))
}

/** The roles below plan: how many seats each lacks now. */
export function shortfall(board, plan) {
  const have = {}
  for (const seat of seated(board, plan)) have[seat.primary] = (have[seat.primary] ?? 0) + 1
  return Object.entries(seatsPerRole(plan))
    .map(([role, planned]) => ({ role, planned, have: have[role] ?? 0 }))
    .filter(row => row.have < row.planned)
    .map(row => ({ ...row, missing: row.planned - row.have }))
}

/** Unowned work per team, the team with the most first. */
function unownedByTeam(board) {
  const count = new Map()
  for (const entry of openNeeds(board, Object.keys(board.goals ?? {}))) {
    count.set(entry.team, (count.get(entry.team) ?? 0) + 1)
  }
  return [...count].map(([team, unowned]) => ({ team: team ?? null, unowned }))
    .sort((a, b) => b.unowned - a.unowned || String(a.team).localeCompare(String(b.team)))
}

/**
 * The read-only staffing report: headcount against the plan, the roles below
 * plan, the idle seats, the unowned work per team and the moves suggested
 * for the idle seats. It changes nothing.
 */
export function staffingReport(board, plan, { known = [] } = {}) {
  const moves = dutyPlan(board, Object.keys(board.goals ?? {}), { known })
  const planned = plan == null ? null : checkPlan(plan)
  return {
    plan: planned === null ? null : {
      headcount: headcount(planned), have: seated(board, planned).length,
      seats: seatsPerRole(planned), shortfall: shortfall(board, planned),
      vacant: vacancies(board, planned).map(({ agent, holder, primary, team }) =>
        ({ agent, holder, role: primary, team })),
    },
    idle: idleSeats(board, known), unowned: unownedByTeam(board),
    moves: moves.map(({ seat, goal, job }) => ({ seat, goal, job })),
  }
}
