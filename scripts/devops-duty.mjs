import { CEILING } from './devops-allocation.mjs'
import { claimSideWork, claimants, idleLadder, sideNote, sideWorkItems } from './devops-idle.mjs'
import { independenceOk, teamsOf } from './devops-ids.mjs'
import { boardLeads, floorRefusal, helpRefusal } from './devops-loans.mjs'
import { allWorkDone, allocationOf } from './devops-progress.mjs'
import { standardRoles } from './devops-roles.mjs'
import { jobOfSeat } from './devops-seats.mjs'
import { isLead } from './devops-teams.mjs'
import {
  JUDGING_JOBS, OPEN_WORK_STATES, addAuthor, allocatedSprintOf, assignWork, completeWork,
  didAs, goalAuthors, isExempt, judgedBefore, movedTeam, need, recordFallback,
  isFired, normalizeBoard, releaseWork, roleView, stakesOn, successorOf, teamSeats as seatsOn,
  wasAssigned,
} from './devops-board.mjs'

/** Board states duty lending still walks; research is the first of them. */
const STAGE_JOB = Object.freeze({
  backlog: 'researcher', ready: 'researcher', in_progress: 'coder',
  review: 'reviewer', qa: 'qa', security: 'security',
})
const STAGES = Object.freeze(['backlog', 'ready', 'in_progress', 'review', 'qa', 'security'])

/** The item pipeline, decided 2026-12-17: no step skipped. Duty lending keeps STAGES. */
export const PIPELINE = Object.freeze([
  'research', 'coder', 'review', 'qa', 'security', 'ba', 'orchestrating', 'human',
])

const OPEN = new Set(['assigned', 'accepted', 'held'])
const ORCHESTRATION = 'orchestration'
const PROBE_TIME = ''
export const MAX_LOANS_PER_ADVANCE = 4

const JUDGES = JUDGING_JOBS

const rowsOf = board => Object.entries(normalizeBoard(board).assignments)

/** The marker on the seat's role record, only while its work is still open. */
function liveMarker(board, seat) {
  const mark = normalizeBoard(board).seatRoles[seat]?.temporary
  const row = mark === undefined ? undefined : board.assignments[mark.work]
  return row !== undefined && OPEN.has(row.state) ? mark : undefined
}

const knownOf = (known, seat) => known.find(entry => entry.agent === seat)

/** The team the goal's allocation gave it to build. */
function buildingTeam(board, goal) {
  return allocationOf(board, goal)?.teams
    .find(row => (row.goals ?? []).includes(goal))?.team
}

const latestTeam = (board, seat) => movedTeam(board, seat) ?? rowsOf(board)
  .filter(([, row]) => row.agent === seat).at(-1)?.[1].team

/** The team a seat works under now: its move or latest work row, else its registered team. */
export const seatTeam = (board, seat, known = []) => latestTeam(board, seat)
  ?? knownOf(known, seat)?.team

/** The team a seat works under on `goal`: its latest work row. */
function teamFor(board, seat, known, { goal, job }) {
  const fromRows = latestTeam(board, seat)
  if (fromRows !== undefined) return fromRows
  const teams = [...(knownOf(known, seat)?.teams ?? [])].sort()
  const authors = normalizeBoard(board).goals[goal]?.authors
  const builds = buildingTeam(board, goal)
  const free = teams.find(team => !(Array.isArray(authors) ? authors : []).includes(team))
  const chosen = JUDGES.has(job) ? free ?? teams[0] : (teams.includes(builds) ? builds : teams[0])
  return chosen ?? (JUDGES.has(job) ? undefined : builds)
}

/** Every team the seat ever worked for: its assignment rows, the handoffs it sent or got and its team boards. */
function teamsSeen(board, seat, known = []) {
  const handoffs = Object.values(normalizeBoard(board).handoffs)
    .flatMap(({ payload }) => [payload?.from ?? {}, payload?.to ?? {}])
  const teams = [...rowsOf(board).map(([, row]) => row), ...handoffs]
    .filter(entry => entry.agent === seat).map(entry => entry.team)
  return teamsOf({ teams: [...teams, ...(knownOf(known, seat)?.teams ?? [])] })
}


/** Judging is only for a seat never assigned other work on the goal, nor its coder by handoff. */
export function mayJudge(board, agent, goal, known = []) {
  if (wasAssigned(board, agent, goal)) return false
  const stakes = stakesOn(board, goal)
  const teams = teamsSeen(board, agent, known)
  const authors = [...new Set(stakes.filter(entry => entry.coded).map(entry => entry.agent))]
  const records = authors.map(author => ({ agent: author, teams: teamsSeen(board, author, known) }))
  const listedTeams = normalizeBoard(board).goals[goal]?.authors
  const authoring = Array.isArray(listedTeams) ? listedTeams : []
  if (didAs(stakes, agent, 'coded')) return false
  if (teams.some(team => authoring.includes(team))) return false
  return records.length === 0 ? teams.length > 0 : independenceOk({ agent, teams }, records).ok
}

/** Judging under an allowSameTeam allowance for `team`. */
export function mayJudgeAllowed(board, agent, goal, { known = [], team } = {}) {
  if (wasAssigned(board, agent, goal)) return false
  const stakes = stakesOn(board, goal)
  const seen = teamsSeen(board, agent, known)
  if (didAs(stakes, agent, 'coded') || seen.length === 0) return false
  const apart = list => list.filter(each => each !== team)
  const authors = [...new Set(stakesOn(board, goal).filter(entry => entry.coded)
    .map(entry => entry.agent))]
  if (authors.some(author => teamsSeen(board, author, known).length === 0)) return false
  const own = apart(seen)
  if (own.length === 0) return true
  const listed = normalizeBoard(board).goals[goal]?.authors
  if (own.some(each => (Array.isArray(listed) ? listed : []).includes(each))) return false
  const records = authors.map(author => ({
    agent: author, teams: apart(teamsSeen(board, author, known)),
  })).filter(record => record.teams.length > 0)
  return records.length === 0 || independenceOk({ agent, teams: own }, records).ok
}

/** Judging under the same-team allowance when one covers it, else by mayJudge. */
function judgesOn(board, { seat, goal, team, role }, known) {
  if (isExempt(board, goal, { team, agent: seat, job: role })) {
    return mayJudgeAllowed(board, seat, goal, { known, team })
  }
  return mayJudge(board, seat, goal, known)
}

/** The goals `team` builds or authored, and those it judges in `role`, on any allocation. */
function goalsOfTeam(board, team, role) {
  const rows = Object.values(normalizeBoard(board).allocations).flatMap(a => a.teams ?? [])
    .filter(row => row.team === team)
  const authored = Object.keys(board.goals)
    .filter(goal => (board.goals[goal].authors ?? []).includes(team))
  return {
    built: [...new Set([...rows.flatMap(row => row.goals ?? []), ...authored])],
    judged: [...new Set(rows.flatMap(row => goalsOfRole(row, role)))],
  }
}

/** The known seats with `seat` placed on `team` as well. */
function joined(known, seat, team) {
  const own = knownOf(known, seat) ?? { agent: seat, roles: [] }
  const teams = [team, ...(own.teams ?? [])]
  return [...known.filter(entry => entry.agent !== seat), { ...own, team, teams }]
}

/**
 * The reason a judging seat may not join `team`, or undefined when it may: it coded
 * a goal the team builds or authored, or may not judge a goal the team gives
 * its role (mayJudge, under a same-team allowance mayJudgeAllowed).
 */
export function joinRefusal(board, { seat, team, known = [] }) {
  const role = roleOf(board, seat, known)
  if (!JUDGES.has(role)) return undefined
  const { built, judged } = goalsOfTeam(board, team, role)
  const coded = built.find(goal => didAs(stakesOn(board, goal), seat, 'coded'))
  if (coded !== undefined) return `${seat} coded ${coded}, a goal of ${team}; a ${role} cannot join`
  const after = joined(known, seat, team)
  const barred = judged.find(goal => !judgesOn(board, { seat, goal, team, role }, after))
  return barred === undefined ? undefined : `${seat} cannot judge ${barred} on ${team}`
}

/** Every seat with open, accepted or held work, found in one pass over the rows. */
const busySeats = board => new Set(rowsOf(board)
  .filter(([, row]) => row.state === 'held' || OPEN_WORK_STATES.has(row.state))
  .map(([, row]) => row.agent))

/** Refuses a `known` list that is not a list of seat records. */
function checkKnown(known) {
  const ok = Array.isArray(known) && known.every(entry => entry !== null
    && typeof entry === 'object' && typeof entry.agent === 'string')
  need(ok, 'known is the list knownSeats returns: seat records with an agent, not hashes')
}

/**
 * Seats with no open work, no held work and no live loan; a team's lead and
 * a fired seat are never one.
 */
export function idleSeats(board, known = []) {
  checkKnown(known)
  const seats = new Set([...Object.keys(normalizeBoard(board).seatRoles),
    ...known.map(entry => entry.agent)])
  const busy = busySeats(board)
  const leads = boardLeads(board)
  return [...seats].sort()
    .filter(seat => !busy.has(seat) && !leads.has(seat) && !isFired(board, seat)
      && liveMarker(board, seat) === undefined && !isLead(known, seat))
}

/**
 * Whether the seat of the allocated judging team may take this judging job, or
 * was given it already: the seat that did it once takes the goal back after a
 * send-back.
 */
function mayStaff(board, seat, { goal, job, team }, known) {
  if (rowsOf(board).some(([, row]) => row.goal === goal && row.agent === seat && row.job === job
    && row.state !== 'released' && row.state !== 'declined')) return true
  const role = roleOf(board, seat, known)
  const leads = boardLeads(board).has(seat) || isLead(known, seat)
  return (!leads || role === undefined || role === job) && !judgedBefore(board, seat, goal)
    && mayJudge(board, seat, goal, joined(known, seat, team))
}

/** Whether `team` has a live seat for the judging job, busy or not. */
function staffs(board, team, need, known) {
  const listed = known.filter(entry => (entry.teams ?? [entry.team]).includes(team))
  const members = new Set([...seatsOn(board, team), ...listed.map(entry => entry.agent)])
  return [...members].map(seat => successorOf(board, seat))
    .some(seat => seat !== undefined && mayStaff(board, seat, { ...need, team }, known))
}

/**
 * The team a need is the work of: the one it falls to (needTeam), else, for
 * judging no allocated team has a seat for, the one building the goal.
 */
export function receivingTeam(board, { goal, job }, known = []) {
  const team = needTeam(board, { goal, job })
  const staffed = team !== undefined
    && (!JUDGES.has(job) || staffs(board, team, { goal, job }, known))
  return staffed ? team : buildingTeam(board, goal) ?? team
}

/**
 * The reason a loan to another team is refused: the seat's own team has work
 * left, or its role would drop below the staffing plan. A named `team` is a
 * signer's loan (lendSigner): no seat of that team may sign, so it may come
 * from any team.
 */
function crossRefusal(board, { seat, job, goal, team }, known) {
  if (team !== undefined) return undefined
  const to = receivingTeam(board, { goal, job }, known)
  const home = seatTeam(board, seat, known)
  if (to === undefined || to === home) return undefined
  return helpRefusal(board, { seat, home, to }) ?? floorRefusal(board, { seat, job, known })
}

/** The reason the seat may not take this job on the goal; undefined when it may. */
function lendableReason(board, request, known = []) {
  const { seat, job, goal } = request
  const kept = crossRefusal(board, request, known)
  if (kept !== undefined) return kept
  if (!JUDGES.has(job)) {
    return judgedBefore(board, seat, goal) ? `${seat} judged ${goal}: no coding` : undefined
  }
  const reason = judgeRefusal(board, request, known)
  if (reason === undefined) return undefined
  const team = seatTeam(board, seat, known)
  return fallbackReason(board, { goal, job, agent: seat, team }, known) === undefined
    ? reason : undefined
}

/** The judging job whose seat hands the goal on to each later one. */
const HANDS_ON = Object.freeze({ qa: 'reviewer', security: 'qa' })

/** The team whose judge hands `goal` on to `job`; a judging hand-off never stays inside a team. */
const handingTeam = (board, { goal, job }) => rowsOf(board).map(([, row]) => row)
  .findLast(row => row.goal === goal && row.job === HANDS_ON[job] && row.state !== 'released')?.team

/** The reason the seat may not judge the goal for another team; undefined when it may. */
function judgeRefusal(board, { seat, job, goal }, known) {
  if (judgedBefore(board, seat, goal)) return `${seat} already judged ${goal}`
  if (!mayJudge(board, seat, goal, known)) return `${seat} cannot judge ${goal}`
  const team = seatTeam(board, seat, known)
  return team !== undefined && team === handingTeam(board, { goal, job })
    ? `${seat} cannot judge ${goal}: ${team} hands it on, and another team takes it` : undefined
}

/** An idle seat outside `team` that may take the judging job now, else undefined. */
const otherTeamsSeat = (board, { goal, job, team }, known) => idleSeats(board, known)
  .find(seat => !isFired(board, seat) && seatTeam(board, seat, known) !== team
    && roleOf(board, seat, known) !== undefined
    && crossRefusal(board, { seat, job, goal }, known) === undefined
    && judgeRefusal(board, { seat, job, goal }, known) === undefined)

/**
 * Whether the seat itself may be the fallback: a live member of `team`, not
 * its lead, that never worked on or judged the goal.
 */
function freeOf(board, { goal, agent, team }, known) {
  const leads = boardLeads(board).has(agent) || isLead(known, agent)
  return !leads && !isFired(board, agent) && seatTeam(board, agent, known) === team
    && !goalAuthors(board, goal).has(agent) && !judgedBefore(board, agent, goal)
    && mayJudgeAllowed(board, agent, goal, { known, team })
}

/**
 * The reason a seat of the team that wrote `goal` may judge it, or undefined
 * when it may not. A judge comes from another team; only when none has a seat for it now
 * may a member that was never assigned the goal stand in. The allocated
 * judging team counts while it has a live seat for the job, though it is busy.
 */
export function fallbackReason(board, { goal, job, agent, team }, known = []) {
  if (!JUDGES.has(job) || team === undefined || board.goals[goal] === undefined) return undefined
  const authors = board.goals[goal].authors
  const wrote = Array.isArray(authors) && authors.includes(team)
  if (!wrote && buildingTeam(board, goal) !== team) return undefined
  if (!freeOf(board, { goal, agent, team }, known)) return undefined
  const judging = needTeam(board, { goal, job })
  if (judging !== undefined && staffs(board, judging, { goal, job }, known)) return undefined
  if (otherTeamsSeat(board, { goal, job, team }, known) !== undefined) return undefined
  const allocated = judging === undefined ? `no team is allocated its ${job} work`
    : `${judging} has no live seat that may judge it as ${job}`
  return `${allocated}, and no idle seat of a team with its work done may take it`
}

/** The board with the same-team fallback recorded when the seat judges by it, else unchanged. */
export function withFallback(board, { goal, job, agent, team, at }, known = []) {
  if (!JUDGES.has(job) || isExempt(board, goal, { team, agent, job })) return board
  const reason = fallbackReason(board, { goal, job, agent, team }, known)
  return reason === undefined ? board
    : recordFallback(board, { goal, job, team, agent, reason, at })
}

/** The role a seat returns to: its current role, else the job it is registered for. */
export function roleOf(board, seat, known) {
  const registered = knownOf(known, seat)
  return normalizeBoard(board).seatRoles[seat]?.current
    ?? (registered === undefined ? undefined : jobOfSeat(registered))
}

/** Refuses a loan the duty rules forbid; the board's own checks run in assignWork. */
function assertLendable(board, request) {
  const { seat, by, known = [] } = request
  need(by === ORCHESTRATION, 'only orchestration lends a seat to temporary work')
  need(!boardLeads(board).has(seat) && !isLead(known, seat),
    `${seat} is not idle: it leads its team, and a lead is never lent`)
  need(idleSeats(board, known).includes(seat), `${seat} is not idle: it holds work or a loan`)
  need(roleOf(board, seat, known) !== undefined, `${seat} has no role to return to`)
  const reason = lendableReason(board, request, known)
  need(reason === undefined, reason)
}

/** A coder loan makes the seat and its team authors of the goal at once, before any handoff. */
function recordAuthor(board, { seat, goal, job, team }) {
  if (job === 'coder') addAuthor(board, goal, { agent: seat, team })
}

/** Gives an idle seat temporary work. */
export function temporaryWork(given, args) {
  const board = settleLoans(given).board
  assertLendable(board, args)
  const { seat, job, goal, at } = args
  const known = args.known ?? []
  const from = roleOf(board, seat, known)
  const fresh = board.seatRoles[seat] === undefined
  const team = args.team ?? teamFor(board, seat, known, args)
  const ready = withFallback(board, { goal, job, agent: seat, team, at }, known)
  const made = assignWork(ready, { ...args, agent: seat, team })
  need(!made.held, `${seat} was given held work, not a temporary assignment`)
  const role = made.board.seatRoles[seat]
  if (fresh) role.primary = from
  const signer = args.team === undefined ? {} : { signer: true }
  role.temporary = { job, goal, work: made.id, from, at, ...signer }
  role.history = [...role.history, { from, to: job, goal, at, temporary: true }]
  recordAuthor(made.board, { seat, goal, job, team })
  return { id: made.id, board: made.board }
}

/** The job a seat lent to sign or decide for a team takes: never coder, never judging. */
const SIGNER_JOB = 'researcher'

/**
 * Lends an idle seat that did not write `goal` to the goal's building team, so
 * it can take the lead decision or a done step no author may take (16.37).
 * `seat` names the seat, else an idle seat free of the goal is lent, one of a
 * team with its work done before others. An unfinished team's seat may be lent
 * too: the signature waits for a seat its own team does not have.
 */
export function lendSigner(given, { goal, seat, at, mint, known = [] }) {
  const board = settleLoans(given).board
  const team = buildingTeam(board, goal)
  need(team !== undefined, `${goal} has no building team in its sprint's allocation`)
  const authors = goalAuthors(board, goal)
  const free = idle => !authors.has(idle) && !judgedBefore(board, idle, goal)
  const spare = idleSeats(board, known).filter(free)
  const done = idle => allWorkDone(board, seatTeam(board, idle, known))
  const pick = seat ?? spare.find(done) ?? spare[0]
  need(pick !== undefined, `no idle seat is free of ${goal} to lend to ${team}`)
  need(!authors.has(pick), `${pick} wrote ${goal}: an author cannot sign for its team`)
  need(!judgedBefore(board, pick, goal), `${pick} judged ${goal}: it cannot also sign for its team`)
  const description = `Lent to ${team} to decide or sign ${goal}`
  const request = { seat: pick, goal, job: SIGNER_JOB, team, description, by: ORCHESTRATION }
  const made = temporaryWork(board, { ...request, at, mint, known })
  return { ...made, seat: pick, team }
}

/** The marker the finish or release call names, or a refusal. */
function markerFor(board, seat, work) {
  const mark = normalizeBoard(board).seatRoles[seat]?.temporary
  need(mark !== undefined && mark.work === work, `${seat} has no temporary work ${work}`)
  return mark
}

/** The role record with the marker cleared. */
function settled(role, patch) {
  const next = { ...role, ...patch }
  delete next.temporary
  return next
}

const ROLE_OWNER = new Set(['assigned', 'accepted'])

/** Whether the seat holds open work other than the loan's: that work owns the role fields. */
const holdsOther = (board, seat, mark) => Object.entries(board.assignments)
  .some(([id, row]) => id !== mark.work && row.agent === seat && ROLE_OWNER.has(row.state))

/** An ordinary promotion after the loan, distinguished from the loan's own step by its work id. */
function earnedLater(history, mark) {
  const list = history ?? []
  const loanAt = list.findIndex(step => step.temporary === true && step.goal === mark.goal
    && step.to === mark.job)
  const after = loanAt === -1 ? [] : list.slice(loanAt + 1)
  return after.some(step => step.temporary !== true && step.work !== undefined
    && step.work !== mark.work)
}

/** The role patch that puts the seat back where the loan found it, and logs the return. */
function returnPatch({ board, seat, role }, mark, at) {
  if (mark.from === undefined || holdsOther(board, seat, mark) || earnedLater(role.history, mark)) {
    return {}
  }
  const step = { from: mark.job, to: mark.from, goal: mark.goal, at, temporary: true }
  return { current: mark.from, doing: null, since: at, history: [...role.history, step] }
}

/** The history without the promotion step this stint's own work wrote; other work's steps stay. */
function withoutStintPromotion(history, mark) {
  return history.filter(step => step.temporary || step.work !== mark.work)
}

/** Finishes temporary work (completeWork when it is still accepted) and puts the seat back in its `f... */
export function finishTemporary(given, { seat, work, at }) {
  const board = structuredClone(normalizeBoard(given))
  const mark = markerFor(board, seat, work)
  const row = board.assignments[work]
  const before = { ...board.seatRoles[seat] }
  const done = row.state === 'accepted' ? completeWork(board, { id: work, agent: seat, at }) : board
  need(done.assignments[work].state === 'done', `work ${work} is ${row.state}, not done`)
  const role = done.seatRoles[seat]
  const stripped = { ...role, history: withoutStintPromotion(role.history, mark) }
  const kept = { current: before.current, doing: before.doing, since: before.since }
  const back = returnPatch({ board: done, seat, role: stripped }, mark, at)
  const patch = holdsOther(board, seat, mark) ? kept : back
  done.seatRoles[seat] = settled(stripped, patch)
  return done
}

/** Puts the seat back in its `from` role and clears the loan, whatever happened to the work row. */
function endLoan(board, seat, at) {
  const mark = markerFor(board, seat, board.seatRoles[seat].temporary?.work)
  const role = board.seatRoles[seat]
  board.seatRoles[seat] = settled(role, returnPatch({ board, seat, role }, mark, at))
  return board
}

/** Releases temporary work (releaseWork) and puts the seat back in its `from` role. */
export function releaseTemporary(board, { seat, work, by, at }) {
  markerFor(board, seat, work)
  return endLoan(releaseWork(board, { id: work, agent: seat, by, at }), seat, at)
}

/** Closes every loan whose work row is no longer open: done work goes through finishTemporary. */
export function settleLoans(given, at) {
  let next = structuredClone(normalizeBoard(given))
  const returned = []
  const skipped = []
  for (const [seat, role] of Object.entries(next.seatRoles).sort()) {
    const mark = role.temporary
    const row = mark === undefined ? undefined : next.assignments[mark.work]
    if (mark === undefined || OPEN.has(row?.state)) continue
    const when = at ?? row?.done_at ?? row?.released_at ?? mark.at
    try {
      next = row?.state === 'done' ? finishTemporary(next, { seat, work: mark.work, at: when })
        : endLoan(next, seat, when)
      returned.push({ seat, work: mark.work, to: mark.from })
    } catch (error) {
      skipped.push({ seat, reason: error.message })
    }
  }
  return { board: next, returned, skipped }
}

/** How many unfinished goals each team still has, by the team that answers each. */
function teamLoad(board, goals) {
  const load = new Map()
  for (const goal of goals) {
    const job = STAGE_JOB[board.goals[goal]?.state]
    const team = job === undefined ? undefined : needTeam(board, { goal, job })
    if (team !== undefined) load.set(team, (load.get(team) ?? 0) + 1)
  }
  return load
}

/** How many seats hold open work under each team. */
function teamSeats(board) {
  const seats = new Map()
  for (const [, row] of rowsOf(board).filter(([, each]) => OPEN.has(each.state))) {
    if (row.team === undefined) continue
    seats.set(row.team, (seats.get(row.team) ?? new Set()).add(row.agent))
  }
  return new Map([...seats].map(([team, agents]) => [team, agents.size]))
}

/** Unfinished goals per working seat: a team's share of the work still to do. */
const shareOf = (load, seats, team) => (load.get(team) ?? 0) / (1 + (seats.get(team) ?? 0))

/**
 * Goals waiting for a job nobody holds. The team with the most work left per
 * working seat comes first, so a team that finishes goes to help the one that
 * needs it most; within a team the goal closest to done comes first.
 */
export function openNeeds(board, goals) {
  const load = teamLoad(board, goals)
  const seats = teamSeats(board)
  const taken = new Set(rowsOf(board).filter(([, row]) => OPEN.has(row.state))
    .map(([, row]) => `${row.goal}/${row.job}`))
  for (const row of Object.values(normalizeBoard(board).handoffs ?? {})) {
    if (row.state === 'done' || row.payload?.to?.job === undefined) continue
    taken.add(`${row.payload.goal}/${row.payload.to.job}`)
  }
  return goals.map(goal => ({ goal, state: board.goals[goal]?.state }))
    .filter(({ state }) => STAGE_JOB[state] !== undefined)
    .map(({ goal, state }) => ({ goal, job: STAGE_JOB[state], rank: STAGES.indexOf(state) }))
    .filter(entry => !taken.has(`${entry.goal}/${entry.job}`))
    .map(entry => ({ entry, share: shareOf(load, seats, needTeam(board, entry)) }))
    .sort((a, b) => b.share - a.share || b.entry.rank - a.entry.rank
      || a.entry.goal.localeCompare(b.entry.goal))
    .map(({ entry }) => entry)
}

/** The role each open goal's stage calls for, under the team that answers it. */
export function stageRoles(board, goals = Object.keys(board.goals)) {
  return goals.map(goal => ({ goal, job: STAGE_JOB[board.goals[goal]?.state] }))
    .filter(entry => entry.job !== undefined)
    .map(entry => ({ goal: entry.goal, role: entry.job, team: needTeam(board, entry) }))
}

/** True when assignWork would accept the seat for this need; it owns the team independence rule. */
function canTake(board, seat, { goal, job }, known) {
  try {
    if (lendableReason(board, { seat, job, goal }, known) !== undefined) return false
    const team = teamFor(board, seat, known, { goal, job })
    const probe = { goal, job, agent: seat, team, by: ORCHESTRATION, at: PROBE_TIME }
    assignWork(withFallback(board, probe, known), { ...probe, description: 'probe' })
    return true
  } catch {
    return false
  }
}

/** The allocation list naming the goals a team judges in each judging job. */
const JUDGED_LIST = Object.freeze({
  reviewer: 'review_goals', qa: 'qa_goals', security: 'security_goals',
})

/** The goals an allocation row gives `role`: its judged list for a judge, else its built goals. */
export const goalsOfRole = (row, role) => row?.[JUDGED_LIST[role] ?? 'goals'] ?? []

/** The team a need falls to: the team allocated to judge it, else the team building it. */
export function needTeam(board, { goal, job }) {
  const list = JUDGED_LIST[job]
  if (list === undefined) return buildingTeam(board, goal)
  return allocationOf(board, goal)?.teams
    .find(row => (row[list] ?? []).includes(goal))?.team
}

function count(tally, { team, role }, side) {
  if (team === undefined || role === undefined) return
  const key = `${team}/${role}`
  const entry = tally.get(key) ?? { team, role, demand: 0, supply: 0 }
  entry[side] += 1
  tally.set(key, entry)
}

/** Open work rows and goals waiting for a job nobody holds, each under its team. */
function countDemand(board, tally) {
  for (const [, row] of rowsOf(board)) {
    if (OPEN_WORK_STATES.has(row.state)) count(tally, { team: row.team, role: row.job }, 'demand')
  }
  for (const entry of openNeeds(board, Object.keys(board.goals))) {
    count(tally, { team: needTeam(board, entry), role: entry.job }, 'demand')
  }
}

/** Every non-lead seat under its latest team, in its current or registered role. */
function countSupply(board, tally, known) {
  const seats = new Set([...Object.keys(normalizeBoard(board).seatRoles),
    ...known.map(entry => entry.agent)])
  for (const seat of [...seats].filter(each => !isLead(known, each))) {
    count(tally, { team: seatTeam(board, seat, known), role: roleOf(board, seat, known) }, 'supply')
  }
}

/** Per team and role, work wanted against seats acting in it; the most short-handed first. */
export function roleBalance(board, { known = [] } = {}) {
  checkKnown(known)
  const tally = new Map()
  countDemand(board, tally)
  countSupply(board, tally, known)
  return [...tally.values()].map(entry => ({ ...entry, gap: entry.demand - entry.supply }))
    .sort((a, b) => b.gap - a.gap || a.team.localeCompare(b.team)
      || a.role.localeCompare(b.role))
}

/** A seat on `team` acting in `role`: a member first, its lead only when no member does. */
export function seatFor(board, { team, role, known = [] }) {
  const onTeam = known.filter(entry => (entry.teams ?? [entry.team]).includes(team)
    && roleOf(board, entry.agent, known) === role)
  return (onTeam.find(entry => !entry.lead) ?? onTeam[0])?.agent
}

/**
 * The reason a seat that is no member of `team` may not be given its work: the
 * seat's own team is unfinished (helpRefusal). Undefined for a member.
 */
export function outsideRefusal(board, { seat, team, known = [] }) {
  const entry = known.find(each => each.agent === seat)
  if ((entry?.teams ?? [entry?.team]).includes(team)) return undefined
  return helpRefusal(board, { seat, home: seatTeam(board, seat, known), to: team })
}

/** The seat on `team` in `role` with the least open work; its lead only when no member is. */
export function freestSeat(board, { team, role, known = [] }) {
  const load = seat => rowsOf(board)
    .filter(([, row]) => row.agent === seat && OPEN.has(row.state)).length
  const inRole = known.filter(entry => (entry.teams ?? [entry.team]).includes(team)
    && !isFired(board, entry.agent) && roleOf(board, entry.agent, known) === role)
  const members = inRole.filter(entry => !entry.lead)
  return (members.length > 0 ? members : inRole).map(entry => entry.agent)
    .sort((a, b) => load(a) - load(b) || a.localeCompare(b))[0]
}

const isStandard = role => standardRoles().includes(role)

/**
 * The role a seat that just finished `row` should stand in next: the most
 * short-handed standard role on the same team, below CEILING, with a waiting
 * goal canTake lets it hold. Undefined (NEXT_JOB applies) for a loaned or
 * non-standard seat, or when no role qualifies.
 */
export function demandedRole(board, { agent, row, known = [] }) {
  const onLoan = normalizeBoard(board).seatRoles[agent]?.temporary !== undefined
  if (onLoan || !isStandard(row.job)) return undefined
  const needs = openNeeds(board, Object.keys(board.goals))
    .filter(entry => needTeam(board, entry) === row.team)
  const takes = job => needs.some(entry => entry.job === job
    && canTake(board, agent, entry, known))
  return roleBalance(board, { known })
    .filter(entry => entry.team === row.team && entry.gap > 0 && isStandard(entry.role)
      && entry.supply < CEILING)
    .find(entry => takes(entry.role))?.role
}

/** The seats that can hold a claim: on the board or registered, and not fired. */
const claimSeats = (board, known) => ({
  live: new Set([...Object.keys(normalizeBoard(board).seatRoles), ...known.map(e => e.agent)]
    .filter(seat => !isFired(board, seat))),
})

/** The board with the side-work moves claimed; claims of gone seats and old ones drop. */
export const claimMoves = (board, moves, { at, known = [] }) =>
  claimSideWork(board, moves, at, claimSeats(board, known))

/** The idle seats and the open work on the board, in the idle algorithm's shape. */
export function idleInput(board, { goals = Object.keys(board.goals ?? {}), known = [], at } = {}) {
  const seats = idleSeats(board, known).map(id => ({
    id, team: seatTeam(board, id, known), role: roleOf(board, id, known),
  })).filter(seat => seat.role !== undefined)
  const tasks = openNeeds(board, goals).map(entry => ({
    id: `${entry.goal}/${entry.job}`, goal: entry.goal, job: entry.job,
    role: entry.job, team: receivingTeam(board, entry, known),
  }))
  const claims = { ...claimSeats(board, known), at }
  const teams = [...new Set(seats.map(seat => seat.team))]
  const unfinished = teams.filter(team => !allWorkDone(board, team))
  const fits = (seat, task) => canTake(board, seat.id, task, known)
  return { seats, tasks, unfinished, fits, side: sideWorkItems(board, claims),
    load: teamLoad(board, goals),
    working: teamSeats(board), claimed: claimants(board, claims) }
}

/** The idle algorithm's moves for the idle seats of `goals`: tasks and side work. */
function idleMoves(given, { goals, known, limit, at }) {
  const board = settleLoans(given).board
  const input = idleInput(board, { goals, known, at })
  return { board, moves: idleLadder({ ...input, limit }).moves }
}

/** Proposes work for the idle seats from the goals (default: all on the board). */
export function dutyPlan(given, goals = Object.keys(given.goals), options = {}) {
  need(options !== null && typeof options === 'object',
    'dutyPlan options are { limit, known }, not a number')
  const { limit = Infinity, known = [] } = options
  const { board, moves } = idleMoves(given, { goals, known, limit })
  return moves.filter(move => move.task !== null)
    .map(move => planEntry(board, move.seat, move.task, known))
}

/** One loan in the plan, naming the team the seat leaves and the one it joins. */
function planEntry(board, seat, { goal, job, team }, known) {
  const description = `Temporary ${job} work on ${goal}`
  const from = seatTeam(board, seat, known)
  return { seat, goal, job, description, temporary: true, from, team }
}

/** Applies a plan with temporaryWork, one seat at a time. */
export function applyDuty(board, plan, { at, mint, known = [] }) {
  let next = board
  const assigned = []
  const skipped = []
  for (const { seat, goal, job, description } of plan) {
    try {
      const request = { seat, goal, job, description, by: ORCHESTRATION, at, mint, known }
      const made = temporaryWork(next, request)
      next = made.board
      assigned.push({ seat, work: made.id, temporary: true })
    } catch (error) {
      skipped.push({ seat, reason: error.message })
    }
  }
  return { board: next, assigned, skipped }
}

/** The dashboard view: idle seats, live loans and every seat's role, with ended loans read as returned. */
export function dutyView(given, known = []) {
  const board = settleLoans(given).board
  const idle = idleSeats(board, known)
  const temporary = Object.keys(board.seatRoles).sort()
    .map(seat => ({ seat, mark: liveMarker(board, seat) }))
    .filter(({ mark }) => mark !== undefined)
    .map(({ seat, mark }) => ({ seat, ...mark }))
  const line = `duty: ${idle.length} idle, ${temporary.length} on temporary work`
  return { idle, temporary, line, roles: roleView(board) }
}

/** The log lines for the plan's loans that were applied. */
function lentNotes(plan, assigned) {
  return plan.filter(({ seat }) => assigned.some(entry => entry.seat === seat))
    .flatMap(({ seat, goal, job, from, team }) => [
      { note: `seat ${seat} lent to ${job} on goal ${goal}` },
      ...(from !== undefined && team !== undefined && from !== team
        ? [{ note: `${from} joined ${team}: seat ${seat} on goal ${goal}` }] : []),
    ])
}

/** One lending pass: returns seats whose loan ended, then lends the idle seats the plan finds. */
export function lendIdle(board, options) {
  const { at, mint, known = [], limit = MAX_LOANS_PER_ADVANCE } = options
  const after = settleLoans(board, at)
  const goals = Object.keys(after.board.goals)
  const { moves } = idleMoves(after.board, { goals, known, limit, at })
  const plan = moves.filter(move => move.task !== null)
    .map(move => planEntry(after.board, move.seat, move.task, known))
  const done = applyDuty(after.board, plan, { at, mint, known })
  const skipped = [...after.skipped, ...done.skipped]
  const note = text => ({ note: text })
  const log = [
    ...after.returned.map(({ seat, to }) => note(`seat ${seat} returned to ${to}`)),
    ...lentNotes(plan, done.assigned),
    ...moves.filter(move => move.task === null).map(move => note(sideNote(move))),
    ...skipped.map(({ seat, reason }) => note(`seat ${seat} skipped: ${reason}`)),
  ]
  return {
    board: claimMoves(done.board, moves, { at, known }), returned: after.returned,
    assigned: done.assigned, skipped, log,
  }
}
