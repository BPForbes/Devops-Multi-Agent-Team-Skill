// Pure functions over the board.
import {
  OPEN_WORK_STATES, SYSTEM_SPEAKERS, THREAD_KINDS, addGoal, allocatedSprintOf, assignWork,
  checkLeadOrMember, checkMember, cleanText, clientSigned, goalAuthors,
  handoffsSince, isFallbackJudge, isFired,
  isSendBack,
  mintId, need, normalizeBoard, openSendBacks, openThread, pipelinePassed, releaseWork,
  replyThread, resolveThread, returnToCoder, reviewGap, teamLead, teamRowOf, teamSeats,
} from './devops-board.mjs'
import { budgetOf, logWork } from './devops-budget.mjs'
import {
  calibrationFor, capacityRecord, closedItems, focusFactor, measuredRho, planningCommit,
  rangeMultipliers, refinedRanges, sharedGoals, splitCutoff, spreadOf, sprintCheck,
  sprintScoresOf, velocityOf,
} from './math-engine/index.mjs'
import { placeOf, writeConcern } from './devops-concerns.mjs'
import { seatTeam } from './devops-duty.mjs'
import { isLend } from './devops-handoff.mjs'
import { isAgentId, isGoalId, isJob, isTeamId } from './devops-ids.mjs'
import { isWaived, waiverHint } from './devops-gates.mjs'
import { CAPACITY_CALENDAR } from './devops-meeting-rules.mjs'
import {
  MAX_MEETING_TOKENS, MAX_TURNS, boardWorkDone, checkCheckIn, namesId, timeOf,
} from './devops-meetings.mjs'
import { analystFor, askingTeam, leadOf } from './devops-roster.mjs'
import { validateEnvelope } from './devops-envelopes.mjs'
import { heldByPerson } from './devops-status.mjs'

/** Capacity is 30 a week: 4 ticks (one virtual hour) of a two-week sprint. */
const CAPACITY_MINUTES = 30
const PLANNING_MINUTES = 120
const HOUR_MINUTES = 60
const RETRO_MINUTES = 45
const INVITE_KIND = Object.freeze({
  daily: 'standup', capacity: 'one_on_one', planning: 'sprint_planning',
  refinement: 'refinement', review: 'sprint_review', retro: 'retro',
})

function checkedEnvelope(envelope, bound) {
  const result = validateEnvelope(envelope, bound)
  need(result.ok, result.errors.join('; '))
  return envelope
}

function inviteSeats(board, team, lead) {
  const seats = [...teamSeats(board, team)]
  return seats.includes(lead) ? seats : [lead, ...seats]
}

function meetingInvite(meeting, id, tick, attendees) {
  return checkedEnvelope({
    v: 1, kind: 'meeting.invite', id, sent_tick: tick,
    from: { agent: meeting.lead, role: 'manager', team: meeting.team },
    body: {
      meeting: id, meeting_kind: INVITE_KIND[meeting.kind], attendees,
      agenda: [meeting.kind], at_tick: tick, max_turns: MAX_TURNS,
      max_tokens: MAX_MEETING_TOKENS,
    },
  }, { lead: meeting.lead, seats: attendees })
}

function meetingUpdate(meeting, id, note, extra) {
  const updateId = mintId('update', extra.used, extra.mint)
  extra.used[updateId] = true
  return checkedEnvelope({
    v: 1, kind: 'meeting.update', id: updateId, sent_tick: 0,
    from: { agent: meeting.lead, role: 'manager', team: meeting.team },
    body: { meeting: id, did: [note.done], will_do: [note.today], blocked: extra.blocked },
  }, { lead: meeting.lead, seats: [meeting.lead] })
}

function dailyEnvelopes(meeting, id, record, mint) {
  const used = {}
  return (record.updates ?? []).map(note => meetingUpdate(meeting, id, note, {
    mint, used,
    blocked: (record.blockers ?? []).filter(row => row.agent === note.agent)
      .map(row => row.blocker),
  }))
}

function actionItemsOf(record, lead, seats) {
  const rows = record.action_items ?? (record.actions ?? []).map(text => ({ owner: lead, text }))
  for (const row of rows) {
    need(seats.has(row.owner), `${row.owner} is not a seat of this team`)
  }
  return rows.map(row => ({ owner: row.owner, text: String(row.text) }))
}

function meetingSummary(meeting, id, record, extra) {
  const items = actionItemsOf(record, meeting.lead, extra.seats)
  return checkedEnvelope({
    v: 1, kind: 'meeting.summary', id, sent_tick: extra.tick,
    from: { agent: meeting.lead, role: 'manager', team: meeting.team },
    body: {
      meeting: id, decisions: record.decisions ?? [], action_items: items,
      next_meeting_tick: record.next_meeting_tick ?? extra.tick, capped: record.capped === true,
    },
  }, { lead: meeting.lead, seats: [...extra.seats] })
}

/** Scrum timeboxes per sprint week. */
const MINUTES_PER_WEEK = Object.freeze({
  capacity: CAPACITY_MINUTES, planning: PLANNING_MINUTES, refinement: HOUR_MINUTES,
  review: HOUR_MINUTES, retro: RETRO_MINUTES,
})
const DAILY_MINUTES = 15
const POINTS_MAX = 13
const MEETING_RE = /^meeting-[0-9a-f]{6}$/

export const MEETING_KINDS = Object.freeze([
  'capacity', 'planning', 'daily', 'refinement', 'review', 'retro',
])

const filled = value => String(value ?? '').trim() !== ''
const nonEmpty = list => Array.isArray(list) && list.length > 0

function texts(list, what) {
  const ok = Array.isArray(list) && list.every(t => typeof t === 'string' && filled(t))
  need(ok, `${what} must be a list of text`)
  return list.map(t => t.trim())
}

/** The most minutes a meeting of `kind` may take in a sprint of `weeks` weeks. */
export function timebox(kind, weeks) {
  return kind === 'daily' ? DAILY_MINUTES : MINUTES_PER_WEEK[kind] * weeks
}

function held(board, sprint, team) {
  return Object.values(normalizeBoard(board).meetings)
    .filter(m => m.sprint === sprint && m.team === team && m.state === 'held')
    .map(m => m.kind)
}

/**
 * The sprint's goals not yet done, every team's: those in the sprint, and the
 * goals of an allocated team that has not held its Sprint Planning (16.36).
 */
function openSprintGoals(next, sprint) {
  const unplanned = allocatedTeams(next, sprint)
    .filter(t => !held(next, sprint, t.team).includes('planning'))
    .flatMap(t => t.goals ?? []).filter(g => next.goals[g]?.sprint === '')
  const goals = new Set([...next.sprints[sprint].goals, ...unplanned])
  return [...goals].filter(g => next.goals[g]?.state !== 'done')
}

/** Refuses the Sprint Review or a Retrospective while any goal of the sprint is open. */
function checkSprintDone(next, sprint, refusal) {
  const open = openSprintGoals(next, sprint)
  need(open.length === 0, refusal('every goal of the sprint is done first, every '
    + `team's; ${open.join(', ')} still open, and a finished team offers help on them`))
}

/** The first held meeting of `kind` in the sprint, of `team` when one is named. */
const firstHeld = (next, sprint, kind, team) =>
  heldMeetings(next, { sprint, team, kinds: [kind] })[0]

/** True when the sprint opened on the calendar that puts capacity before planning. */
const needsCapacity = (board, sprint) =>
  (board.sprints[sprint]?.calendar ?? 1) >= CAPACITY_CALENDAR

/**
 * Refuses the capacity meeting out of order (once, before planning) and
 * planning without it on a sprint that needs one, unless the client waived
 * the team's `meetings` gate.
 */
function checkCapacity(has, kind, { board, sprint, team, waivers }) {
  if (kind === 'capacity') {
    need(!has('capacity'), 'this team already held its capacity meeting')
    need(!has('planning'), 'the capacity meeting comes before Sprint Planning')
    return
  }
  if (kind !== 'planning' || has('capacity') || !needsCapacity(board, sprint)) return
  if (isWaived(waivers, { sprint, teams: team, gate: 'meetings' })) return
  need(false, 'hold the capacity meeting first: Sprint Planning plans against its record'
    + waiverHint(team, sprint, 'meetings'))
}

/**
 * Refuses a meeting out of order: capacity, then planning; one joint review
 * per sprint, once every goal is done; the retro last. Dailies and refinement
 * wait on no other team (16.36).
 */
function checkOrder(kinds, kind, { board, sprint, team, waivers } = {}) {
  const has = k => kinds.includes(k)
  checkCapacity(has, kind, { board, sprint, team, waivers })
  if (kind === 'planning') need(!has('planning'), 'this team already held its Sprint Planning')
  else if (kind !== 'retro' && kind !== 'capacity') {
    need(has('planning'), 'hold Sprint Planning first')
  }
  if (kind === 'review') {
    need(firstHeld(board, sprint, 'review') === undefined,
      'this sprint already held its joint Sprint Review')
    const way = 'if a goal stays blocked or a team never plans, the client\'s meetings waiver '
      + 'lets each retro close the sprint early'
    checkSprintDone(board, sprint,
      why => `the joint Sprint Review waits: ${why}; ${way}${waiverHint(team, sprint, 'meetings')}`)
  }
  if (kind === 'retro') need(!has('retro'), 'this team already held its retrospective')
}

/** The allocated teams the joint Sprint Review records as neither attending nor excused. */
function unaccounted(next, sprint, review) {
  const record = review.record ?? {}
  const seen = new Set([...(record.teams ?? []), ...(record.excused ?? []).map(e => e.team)])
  return allocatedTeams(next, sprint).map(t => t.team).filter(team => !seen.has(team))
}

/** Refuses a team's retrospective, which closes its sprint, out of order (16.31). */
function checkClosing(next, { sprint, team }, waivers) {
  if (isWaived(waivers, { sprint, teams: team, gate: 'meetings' })) return
  const hint = waiverHint(team, sprint, 'meetings')
  const refusal = why => `${team} cannot close ${sprint}: ${why}${hint}`
  const planned = firstHeld(next, sprint, 'planning', team)
  need(planned !== undefined, refusal('hold its Sprint Planning first'))
  checkSprintDone(next, sprint, refusal)
  const review = firstHeld(next, sprint, 'review')
  need(review !== undefined,
    refusal('its retrospective comes after the joint Sprint Review; hold that first'))
  need(String(planned.held_at) <= String(review.held_at),
    refusal('its Sprint Planning must come before the joint Sprint Review'))
  const absent = unaccounted(next, sprint, review)
  need(absent.length === 0, refusal('the joint Sprint Review records neither attendance '
    + `nor an excuse for ${absent.join(', ')}`))
}

/** Every team the sprint's allocation names, authoring and judging, with its lead. */
function allocatedTeams(next, sprint) {
  const allocation = next.allocations[sprint]
  need(allocation !== undefined, `sprint ${sprint} has no allocation; spin up the board first`)
  return allocation.teams
}

/** Refuses a sprint that does not exist or is closed. */
function openSprint(next, sprint) {
  need(next.sprints[sprint] !== undefined, `unknown sprint: ${sprint}`)
  need(next.sprints[sprint].status !== 'closed', `sprint ${sprint} is closed`)
}

/** Puts a meeting on the board for one allocated team in one sprint. */
export function scheduleMeeting(board, { sprint, team, kind, lead, at, mint }) {
  const next = normalizeBoard(structuredClone(board))
  openSprint(next, sprint)
  need(MEETING_KINDS.includes(kind), `meeting kind is one of ${MEETING_KINDS.join(', ')}`)
  need(isTeamId(team) && isAgentId(lead), 'a meeting names a team hash and its lead')
  const row = allocatedTeams(next, sprint).find(t => t.team === team)
  need(row !== undefined, `team ${team} is not in this sprint's allocation`)
  need(row.lead === lead, `only ${team}'s lead (${row.lead}) runs its meetings`)
  const id = mintId('meeting', next.meetings, mint)
  need(MEETING_RE.test(id), 'bad meeting id')
  next.meetings[id] = {
    sprint, team, kind, lead, state: 'scheduled', scheduled_at: at,
    invite: meetingInvite({ team, kind, lead }, id, 0, inviteSeats(next, team, lead)),
  }
  return { id, board: next }
}

/** Refuses planning tasks that name no chosen goal, no job or no title, and goals with no task. */
function checkTasks(tasks, chosen) {
  need(Array.isArray(tasks), 'Sprint Planning breaks the work into tasks')
  for (const t of tasks) {
    need(chosen.includes(t.goal) && isJob(t.job) && filled(t.title),
      'a task names a chosen goal, a job and a title')
  }
  for (const g of chosen) need(tasks.some(t => t.goal === g), `goal ${g} has no task`)
}

/** Sprint Planning: the sprint goal, the backlog goals chosen, and each goal's tasks. */
function planning(next, meeting, record, options) {
  requireBa(meeting, record, 'Sprint Planning')
  need(filled(record.sprintGoal), 'Sprint Planning sets a sprint goal')
  const chosen = record.goals
  need(nonEmpty(chosen), 'Sprint Planning chooses one backlog goal or more')
  const seat = allocatedTeams(next, meeting.sprint).find(t => t.team === meeting.team)
  const own = [...(seat.goals ?? []), ...(seat.judged_goals ?? [])]
  for (const g of chosen) {
    const where = next.goals[g]?.sprint
    need(isGoalId(g) && (where === '' || where === meeting.sprint), `${g} is not a backlog goal`)
    need(own.includes(g), `${g} is not this team's work; plan the goals it builds or judges`)
  }
  checkTasks(record.tasks, chosen)
  checkJudgedTasks(seat, record.tasks)
  let board = next
  const { sprint, held_at: at } = meeting
  for (const goal of chosen.filter(g => board.goals[g].sprint !== sprint)) {
    board = addGoal(board, { goal, sprint, at })
  }
  const sprintGoal = record.sprintGoal.trim()
  const row = board.sprints[meeting.sprint]
  row.team_goals = { ...(row.team_goals ?? {}), [meeting.team]: sprintGoal }
  const tasks = record.tasks.map(t => ({ goal: t.goal, job: t.job, title: t.title.trim() }))
  const out = { sprintGoal, goals: [...chosen], tasks, desires: clientDesires(board, chosen),
    ...(record.estimates === undefined ? {} : { estimates: record.estimates }),
    ...commitOf(board, meeting, chosen, record) }
  return askAnalyst(board, meeting, { record, out, goals: chosen, ...options })
}

/**
 * The `commit` block of Sprint Planning: Pr(fits) of the chosen goals against
 * the team's capacity record, stored with `below_confidence` when under 85%
 * (stage 3 stores it and does not refuse). `record.confidence` replaces the
 * 85%. None when no capacity was held.
 */
function commitOf(board, meeting, goals, { estimates, confidence }) {
  const held = firstHeld(board, meeting.sprint, 'capacity', meeting.team)
  if (held?.record === undefined) return {}
  need(estimates === undefined || (Array.isArray(estimates)
    && estimates.every(e => goals.includes(e?.goal))), 'estimates name chosen goals')
  const closed = closedItems(board)
  const multipliers = rangeMultipliers(closed)
  // The correlation replaces the default (none) once enough sprints measure it.
  const rho = measuredRho(closed)
  const plan = {
    capacity: held.record, goals, multipliers, rho, confidence,
    estimates: refinedRanges(board, goals, estimates),
  }
  return { commit: planningCommit(board, plan) }
}

/**
 * The capacity meeting (leads and the BA). The record is computed here from
 * the team's seats (`seats`, read from the team files by the server) and the
 * board's closed sprints; the lead types none of it.
 */
function capacity(next, meeting, record, { seats }) {
  requireBa(meeting, record, 'the capacity meeting')
  need(Array.isArray(seats) && seats.length > 0,
    'the capacity meeting needs the team\'s seats from its team file')
  need(seats.some(seat => seat.role === 'lead'), 'the team\'s lead is one of its seats')
  const out = capacityRecord({
    seats, focus: focusFactor(next, { team: meeting.team }),
    velocity: velocityOf(next, meeting.team),
    shared: sharedGoals(next, meeting.sprint, meeting.team),
  })
  return { board: next, record: { ...out, ...baField(record) } }
}

/** Refuses a build task on a goal the team only judges. */
function checkJudgedTasks(seat, tasks) {
  const judging = new Set(['reviewer', 'qa', 'security'])
  for (const t of tasks) {
    const judged = !(seat.goals ?? []).includes(t.goal)
    need(!judged || judging.has(t.job),
      `${t.goal} is judged by this team: a ${t.job} task does not belong here`)
  }
}

/** Asserts a named Business Analyst is an attendee; a Daily may leave it out. */
function requireBa(meeting, record, what) {
  const ba = record.businessAnalyst
  if (!filled(ba)) return
  need(isAgentId(ba), `${what} names a Business Analyst agent hash`)
  need(meeting.attendees.includes(ba), `Business Analyst ${ba} must attend ${what}`)
}

const MEETING_NAMES = Object.freeze({
  planning: 'Sprint Planning', refinement: 'Backlog Refinement', review: 'Sprint Review',
})

/**
 * Planning, Refinement or Review held without the BA: opens a thread to the
 * team's BA on the first goal discussed, with the open questions. With
 * `askClient` (the BA is busy) it asks the client too (16.36).
 */
function askAnalyst(board, meeting, { record, out, goals, loopBa, mint, id }) {
  if (filled(record.businessAnalyst)) return { board, record: { ...out, ...baField(record) } }
  const questions = texts(record.openQuestions ?? [], 'openQuestions')
  need(record.askClient === undefined || typeof record.askClient === 'boolean',
    'askClient is true or false')
  const askClient = record.askClient === true
  const row = allocatedTeams(board, meeting.sprint).find(t => t.team === meeting.team)
  const goal = [...goals, ...(row.goals ?? []), ...(row.judged_goals ?? [])][0]
  const ba = analystFor(board, meeting.team, { loopBa })
  need(!askClient || questions.length > 0, 'askClient asks the client the openQuestions; list them')
  if (questions.length === 0) return { board, record: { ...out, ba_absent: { ba: ba ?? null } } }
  const ping = { to: ba ?? null, client: askClient, questions }
  if (goal === undefined) return { board, record: { ...out, ba_ping: ping } }
  const what = MEETING_NAMES[meeting.kind]
  const body = [`${what} was held without the BA. Goals discussed: ${goals.join(', ') || goal}.`,
    'Open questions:', ...questions.map(q => `- ${q}`)].join('\n')
  const opened = openThread(board, { goal, topic: `${what} held without the BA`,
    agent: meeting.lead, team: meeting.team, body, at: meeting.held_at, mint })
  const thread = opened.board.threads[opened.id]
  if (isAgentId(ba)) thread.participants = [...new Set([...thread.participants, ba])]
  thread.meeting = id
  if (askClient) thread.ask_client = true
  return { board: opened.board, record: { ...out, ba_ping: { ...ping, thread: opened.id } } }
}

/** Optional businessAnalyst field copied onto a held meeting record. */
function baField(record) {
  return filled(record.businessAnalyst)
    ? { businessAnalyst: record.businessAnalyst }
    : {}
}

/** Normalizes Daily Scrum developer updates into notes and blockers. */
function dailyUpdates(updates, attendees) {
  need(nonEmpty(updates), 'a Daily Scrum has an update from each developer')
  for (const u of updates) {
    need(attendees.includes(u.agent), `${u.agent} is not in this Daily Scrum`)
    need(filled(u.done) && filled(u.today), 'an update says what was done and what is next')
  }
  const blockers = updates.flatMap(u => texts(u.blockers ?? [], 'blockers')
    .map(blocker => ({ agent: u.agent, blocker })))
  const notes = updates.map(u => ({
    agent: u.agent, done: u.done.trim(), today: u.today.trim(),
  }))
  return { notes, blockers }
}

/** Stress rows: high-priority goals still carrying open load. */
function parseStress(stress) {
  const rows = Array.isArray(stress) ? stress : []
  for (const row of rows) {
    need(isGoalId(row.goal) && Number.isInteger(row.priority) && row.priority >= 1,
      'stress names a goal and its priority (1 is first)')
  }
  return rows.map(s => ({ goal: s.goal, priority: s.priority, load: s.load ?? '' }))
}

/** Strain rows: higher-priority goals delayed while lower work continues. */
function parseStrain(strain) {
  const rows = Array.isArray(strain) ? strain : []
  for (const row of rows) {
    need(isGoalId(row.goal) && filled(row.reason), 'strain names a delayed goal and why')
  }
  return rows.map(s => ({ goal: s.goal, reason: String(s.reason).trim() }))
}

/** Lead reallocations of attendees onto higher-priority work. */
function parseReallocations(reallocations, attendees) {
  const rows = Array.isArray(reallocations) ? reallocations : []
  for (const move of rows) {
    need(isAgentId(move.agent) && attendees.includes(move.agent),
      'a reallocation names an attending agent')
    need(filled(move.to) && filled(move.reason),
      'a reallocation says where the agent goes and why')
    need((move.goal === undefined) === (move.job === undefined),
      'a reallocation onto board work names both its goal and its job')
    need(move.goal === undefined || (isGoalId(move.goal) && isJob(move.job)),
      'a reallocation names a goal hash and a job')
  }
  return rows.map(m => ({
    agent: m.agent, to: String(m.to).trim(), reason: String(m.reason).trim(),
    cost: filled(m.cost) ? String(m.cost).trim() : '',
    ...(m.goal === undefined ? {} : { goal: m.goal, job: m.job }),
    ...(filled(m.from) ? { from: String(m.from).trim() } : {}),
  }))
}

/** Puts the lead's reallocations onto the board. */
function applyReallocations(board, meeting, moves) {
  const { lead: by, held_at: at, team } = meeting
  let next = board
  const applied = moves.map(move => {
    if (move.goal === undefined) return move
    if (move.from !== undefined) {
      next = releaseWork(next, { id: move.from, agent: move.agent, team, by, at })
    }
    const description = `Daily Scrum reallocation to ${move.to}: ${move.reason}`
    const made = assignWork(next, { ...move, team, description, by, at })
    next = made.board
    return { ...move, work: made.id }
  })
  return { board: next, reallocations: applied }
}

/** Bugs raised at the Daily Scrum by the seat that found them, as the team discussed them. */
function parseBugs(bugs, attendees) {
  const rows = Array.isArray(bugs) ? bugs : []
  for (const b of rows) {
    need(attendees.includes(b.agent), 'a bug is raised by the attending seat that found it')
    need(filled(b.title) && filled(b.behavior) && filled(b.expected),
      'a bug names itself, how the code behaves now and how it should behave')
    need(nonEmpty(b.solutions), 'the team discusses one possible solution or more')
    need(b.goal === undefined || isGoalId(b.goal), 'a bug names a goal hash')
  }
  return rows.map(b => ({
    agent: b.agent, title: b.title.trim(), behavior: b.behavior.trim(),
    expected: b.expected.trim(), solutions: texts(b.solutions, 'solutions'),
    snippets: texts(b.snippets ?? [], 'snippets'),
    ...(b.goal === undefined ? {} : { goal: b.goal }),
  }))
}

/**
 * Refuses a daily that leaves out a seat now on the team with work not yet
 * raised, or an update not naming it. Raised work is listed at a held daily,
 * finished by the previous sprint's last daily (else this sprint's start),
 * or by a daily without `work_done` that the seat attended.
 */
function workDone(next, meeting, notes) {
  const dailies = heldMeetings(next, { kinds: ['daily'] })
  const listed = new Set(dailies.flatMap(m => (m.record?.work_done ?? []).map(w => w.work)))
  const teamDailies = dailies.filter(m => m.team === meeting.team)
  const planned = heldMeetings(next, {
    sprint: meeting.sprint, team: meeting.team, kinds: ['planning'],
  })
  const start = teamDailies.filter(m => m.sprint !== meeting.sprint).at(-1)?.held_at
    ?? planned[0]?.held_at
  const legacy = dailies.filter(m => m.record?.work_done === undefined)
  const since = seat => {
    const own = m => m.team === seatTeam(next, seat) && (m.attendees ?? []).includes(seat)
    const at = legacy.findLast(own)?.held_at
    return timeOf(at) > timeOf(start) ? at : start
  }
  const onTeam = agent => seatTeam(next, agent) === meeting.team
  return boardWorkDone(next.assignments, { since, onTeam, listed }).map(({ seat, item }) => {
    need(meeting.attendees.includes(seat), `${seat} finished ${item}; it attends this daily`)
    const said = notes.find(n => n.agent === seat)?.done ?? ''
    need(namesId(said, item), `${seat}'s update must name ${item} as work done`)
    return { agent: seat, work: item, goal: next.assignments[item].goal }
  })
}

/** Daily Scrum: updates, work done, blockers, stress/strain, bugs and reallocations. */
function daily(next, meeting, record, { chance }) {
  requireBa(meeting, record, 'Daily Scrum')
  const { notes, blockers } = dailyUpdates(record.updates, meeting.attendees)
  const finished = workDone(next, meeting, notes)
  const moves = parseReallocations(record.reallocations, meeting.attendees)
  const { board, reallocations } = applyReallocations(next, meeting, moves)
  return {
    board,
    record: {
      updates: notes,
      work_done: finished,
      blockers,
      stress: parseStress(record.stress),
      strain: parseStrain(record.strain),
      reallocations,
      bugs: parseBugs(record.bugs, meeting.attendees),
      schedule: teamSchedule(board, meeting).find(row => row.team === meeting.team),
      ...(chance === undefined ? {} : { chance_to_finish: chance }),
      ...baField(record),
    },
  }
}

/** Refuses a refinement item that is not an upcoming goal with points and a priority. */
function checkItem(next, meeting, item) {
  const row = next.goals[item.goal]
  need(row !== undefined, `goal is not on the board: ${item.goal}`)
  need(row.sprint !== meeting.sprint, `${item.goal} is in this sprint; refine upcoming goals`)
  const sized = Number.isInteger(item.points) && item.points >= 1 && item.points <= POINTS_MAX
  need(sized, `points are 1 to ${POINTS_MAX}`)
  need(item.priority !== undefined, 'priority is 1 or more (1 is first)')
  return { row, fields: clientFields(item) }
}

/** Sprint Review goals must name objective, acceptance, priority and owner. */
function requireReviewFields(item) {
  need(filled(item.objective), 'a Sprint Review goal states the client objective')
  need(nonEmpty(item.acceptance), 'a Sprint Review goal states its acceptance criteria')
  need(item.priority !== undefined, 'a Sprint Review goal states its priority (1 is first)')
  need(item.owner !== undefined, 'a Sprint Review goal names its owner team')
}

/** The client-facing fields a backlog goal may carry, checked: the client `objective` it serves. */
export function clientFields(item, { required = false } = {}) {
  if (required) requireReviewFields(item)
  const out = {}
  if (filled(item.objective)) out.objective = String(item.objective).trim()
  if (item.acceptance !== undefined) out.acceptance = texts(item.acceptance, 'acceptance')
  if (item.priority !== undefined) {
    const ranked = Number.isInteger(item.priority) && item.priority >= 1
    need(ranked, 'priority is 1 or more (1 is first)')
    out.priority = item.priority
  }
  if (item.owner !== undefined) {
    need(isTeamId(item.owner), `owner is a team hash: ${item.owner}`)
    out.owner = item.owner
  }
  if (item.dependsOn !== undefined) {
    need(Array.isArray(item.dependsOn) && item.dependsOn.every(isGoalId),
      'dependsOn lists the goal hashes this goal depends on')
    out.depends_on = [...new Set(item.dependsOn)]
  }
  if (item.bugIssues !== undefined) {
    need(Array.isArray(item.bugIssues) && item.bugIssues.every(n => Number.isInteger(n) && n > 0),
      "bugIssues lists the open bug issues (numbers) in the project's repo")
    out.bug_issues = [...new Set(item.bugIssues)]
  }
  return out
}

/**
 * The client's desires on each goal that has any: its objective, acceptance
 * criteria and the client's own vision notes (16.36).
 */
export function clientDesires(board, goals) {
  const out = {}
  for (const goal of goals) {
    const row = board.goals[goal] ?? {}
    const words = (row.vision ?? []).filter(n => n.source === 'client').map(n => n.text)
    const desire = {
      ...(filled(row.objective) ? { objective: row.objective } : {}),
      ...(nonEmpty(row.acceptance) ? { acceptance: [...row.acceptance] } : {}),
      ...(words.length > 0 ? { vision: words } : {}),
    }
    if (Object.keys(desire).length > 0) out[goal] = desire
  }
  return out
}

/** Backlog Refinement: upcoming goals clarified, sized and ordered for the next sprints. */
function refinement(next, meeting, record, options) {
  requireBa(meeting, record, 'Backlog Refinement')
  const items = record.items
  need(nonEmpty(items), 'Backlog Refinement works one upcoming goal or more')
  for (const item of items) {
    const { row, fields } = checkItem(next, meeting, item)
    Object.assign(row, fields, { points: item.points, refined_at: meeting.held_at })
    if (filled(item.notes)) row.notes = String(item.notes).trim()
  }
  const cutoff = splitCutoff(closedItems(next)).value
  const refined = items.map(i => ({
    goal: i.goal, points: i.points, priority: i.priority, ...spreadOf(i, cutoff),
  }))
  const goals = items.map(i => i.goal)
  const out = {
    items: refined,
    desires: clientDesires(next, goals),
    ...(filled(record.costNotes) ? { costNotes: String(record.costNotes).trim() } : {}),
  }
  return askAnalyst(next, meeting, { record, out, goals, ...options })
}

const DEMO_SURFACES = Object.freeze(['gui', 'browser', 'terminal', 'other'])

/** A roster row's goal is Done in the sprint; its demoer is the one the BA scheduled. */
function checkDemoer(goal, meeting, row) {
  need(goal?.sprint === meeting.sprint && goal.state === 'done',
    `${row.goal} is not Done in this sprint`)
  const scheduled = goal.signoffs?.find(sig => sig.step === 'ba')?.demo?.agent
  need(scheduled === undefined || scheduled === row.agent,
    `the BA scheduled ${scheduled} to demo ${row.goal}`)
}

/**
 * The goals the BA may add to a sprint's demo roster: Done goals the person
 * holds for sign-off (heldByPerson). They are never required there: only the
 * client's sign-off closes them (closeGoal, 16.35).
 */
export function demoCandidates(board, sprint) {
  return Object.keys(normalizeBoard(board).goals)
    .filter(goal => board.goals[goal].sprint === sprint && heldByPerson(board, goal))
}

/**
 * The candidates `by` sees: every one for the loop's BA, its teams' goals for a
 * BA a team named at Planning, and undefined for anyone else.
 */
export function candidatesFor(board, { sprint, by, loopBa }) {
  if (by !== undefined && by === loopBa) return demoCandidates(board, sprint)
  const teams = (normalizeBoard(board).allocations[sprint]?.teams ?? [])
    .filter(row => sprintAnalyst(board, sprint, row.team) === by)
  if (by === undefined || teams.length === 0) return undefined
  const goals = new Set(teams.flatMap(row => row.goals ?? []))
  return demoCandidates(board, sprint).filter(goal => goals.has(goal))
}

/** Demo roster: Done sprint goals; bugs may appear but are not required demos. */
function parseRoster(next, meeting, roster) {
  need(Array.isArray(roster), 'the Business Analyst prepares a demo roster')
  for (const row of roster) {
    need(isAgentId(row.agent) && isGoalId(row.goal), 'roster rows name an agent and a goal')
    const kind = row.kind ?? 'feature'
    need(['feature', 'improvement', 'bug'].includes(kind),
      'roster kind is feature, improvement or bug')
    if (filled(row.surface)) {
      need(DEMO_SURFACES.includes(row.surface),
        'roster surface is gui, browser, terminal or other')
    }
    checkDemoer(next.goals[row.goal], meeting, row)
  }
  const listed = new Set(roster.map(r => r.goal))
  const missing = Object.entries(next.goals)
    .filter(([g, row]) => row.sprint === meeting.sprint && row.state === 'done'
      && !listed.has(g) && !heldByPerson(next, g))
    .map(([g]) => g)
  need(missing.length === 0,
    `the demo roster lists every Done goal of the sprint (kind bug skips the demo): ${missing}`)
  const demo = roster.filter(r => (r.kind ?? 'feature') !== 'bug').map(r => r.goal)
  return {
    roster: roster.map(r => ({
      agent: r.agent, goal: r.goal, kind: r.kind ?? 'feature',
      ...(filled(r.surface) ? { surface: r.surface } : {}),
    })),
    demo: [...new Set(demo)],
  }
}

const GOAL_IN_TEXT = /goal-[0-9a-f]{6}/

function stringFeedback(row) {
  need(filled(row), 'feedback must be a list of text')
  const goal = row.match(GOAL_IN_TEXT)?.[0]
  return { text: row.trim(), ...(goal === undefined ? {} : { goal }) }
}

function namedFeedback(row) {
  need(isGoalId(row?.goal) && filled(row?.text), 'feedback names a goal and the text')
  return { goal: row.goal, text: String(row.text).trim() }
}

function parseFeedback(feedback) {
  const rows = Array.isArray(feedback) ? feedback : []
  return rows.map(row => (typeof row === 'string' ? stringFeedback(row) : namedFeedback(row)))
}

function sendBackFeedback(board, meeting, rows) {
  let next = board
  for (const row of rows) {
    if (row.goal === undefined) continue
    need(next.goals[row.goal] !== undefined, `goal is not on the board: ${row.goal}`)
    next = reopenGoal(next, row.goal, {
      by: meeting.lead, step: 'review', reason: row.text, at: meeting.held_at,
    })
    next.goals[row.goal].feedback_open = { text: row.text, at: meeting.held_at }
  }
  return next
}

/** Demo follow-ups captured during the joint Sprint Review. */
function parseQuestions(questions) {
  const rows = Array.isArray(questions) ? questions : []
  for (const q of rows) {
    need(isAgentId(q.from) && isAgentId(q.to) && filled(q.question),
      'a review question names from, to and the question text')
  }
  return rows.map(q => ({
    from: q.from, to: q.to, question: String(q.question).trim(),
    answer: filled(q.answer) ? String(q.answer).trim() : '',
  }))
}

/** Adds backlog goals. */
function addReviewGoals(board, added, at, { required = false } = {}) {
  const fields = added.map(g => {
    need(isGoalId(g.goal) && board.goals[g.goal] === undefined, `${g.goal} is not a new goal`)
    return clientFields(g, { required })
  })
  let next = board
  added.forEach((g, i) => {
    next = addGoal(next, { goal: g.goal, title: g.title, at })
    Object.assign(next.goals[g.goal], fields[i])
  })
  return next
}

/** The allocated teams with a seat among the review's attendance. */
function attendingTeams(next, sprint, attendance) {
  return allocatedTeams(next, sprint).map(t => t.team)
    .filter(team => attendance.some(agent => teamSeats(next, team).has(agent)))
}

/** The teams excused from the joint Sprint Review: allocated teams, each with a reason. */
function parseExcused(next, sprint, excused = []) {
  const allocated = allocatedTeams(next, sprint).map(t => t.team)
  const valid = e => allocated.includes(e?.team) && filled(e.reason)
  need(Array.isArray(excused) && excused.every(valid),
    'an excused team is an allocated team with a reason')
  return excused.map(e => ({ team: e.team, reason: String(e.reason).trim() }))
}

/** Marks roster goals that drew no feedback as having passed this Sprint Review. */
function markReviewed(board, meeting, roster, fed) {
  const sentBack = new Set(fed.map(row => row.goal).filter(Boolean))
  for (const row of roster) {
    if (sentBack.has(row.goal) || board.goals[row.goal] === undefined) continue
    board.goals[row.goal].sprint_review = { held_at: meeting.held_at, meeting: meeting.id }
    delete board.goals[row.goal].feedback_open
  }
}

/** Joint Sprint Review (once per sprint): BA roster, feature demos, recorded follow-ups. */
function review(next, meeting, record, options) {
  requireBa(meeting, record, 'Sprint Review')
  const attendance = record.attendance ?? meeting.attendees
  need(Array.isArray(attendance) && attendance.every(isAgentId),
    'Sprint Review attendance is a list of agent hashes')
  const excused = parseExcused(next, meeting.sprint, record.excused)
  need(record.demo === undefined, 'the demos come from the roster; drop record.demo')
  const { roster, demo } = parseRoster(next, meeting, record.roster ?? [])
  const added = record.newGoals ?? []
  const addedBoard = addReviewGoals(next, added, meeting.held_at, { required: true })
  const fed = parseFeedback(record.feedback ?? [])
  const board = sendBackFeedback(addedBoard, meeting, fed)
  markReviewed(board, meeting, roster, fed)
  const goals = [...new Set([...roster.map(r => r.goal), ...added.map(g => g.goal)])]
  const out = {
    attendance: [...attendance],
    teams: attendingTeams(next, meeting.sprint, attendance),
    excused,
    roster,
    demo,
    desires: clientDesires(board, goals),
    questions: parseQuestions(record.questions),
    feedback: fed.map(row => row.text),
    newGoals: added.map(g => g.goal),
    schedule: teamSchedule(board, meeting),
  }
  return askAnalyst(board, meeting, { record, out, goals, ...options })
}

/** True when every team in the allocation has held its retrospective (this one counts). */
function allRetrosHeld(next, meeting) {
  return allocatedTeams(next, meeting.sprint)
    .every(t => t.team === meeting.team || held(next, meeting.sprint, t.team).includes('retro'))
}

/** Closes a sprint: its unfinished goals go back to the backlog. */
function closeSprint(next, sprint, at) {
  const row = next.sprints[sprint]
  const unfinished = row.goals.filter(g => next.goals[g]?.state !== 'done')
  for (const g of unfinished) returnToBacklog(next, g, { at, from: sprint })
  Object.assign(row, { status: 'closed', closed: at })
}

/** Sends a goal from sprint `from` back to the backlog state, out of the sprint. */
function returnToBacklog(next, goal, { at, from }) {
  const target = next.goals[goal]
  const was = target.state
  const judgedFrom = Object.keys(next.handoffs).length
  Object.assign(target, { sprint: '', state: 'backlog', judged_from: judgedFrom })
  delete target.blocked_from
  target.history.push({ at, event: 'returned', from, was, sprint: '' })
  const row = next.sprints[from]
  if (row !== undefined) row.goals = row.goals.filter(g => g !== goal)
}

/**
 * Sprint Retrospective: what went well, the bottlenecks, and the agreed
 * improvements. The record also carries what the retro measured from closed
 * work (S-21), the team's per-item z-scores and how honest the estimates and
 * the commitment were. They are read before the
 * sprint closes, since closing sends unfinished goals back to the backlog.
 */
function retro(next, meeting, record) {
  const actions = texts(record.actions ?? [], 'actions')
  need(actions.length > 0, 'a retrospective agrees one improvement or more')
  const where = { team: meeting.team, sprint: meeting.sprint }
  const outcome = {
    wentWell: texts(record.wentWell ?? [], 'wentWell'),
    bottlenecks: texts(record.bottlenecks ?? [], 'bottlenecks'),
    actions,
    measured: calibrationFor(next, where), check: sprintCheck(next, where),
    ...sprintScoresOf(next, where),
  }
  const row = next.sprints[meeting.sprint]
  row.team_closed = { ...(row.team_closed ?? {}), [meeting.team]: meeting.held_at }
  if (allRetrosHeld(next, meeting)) closeSprint(next, meeting.sprint, meeting.held_at)
  return { board: next, record: outcome }
}

const HOLD = { capacity, planning, daily, refinement, review, retro }

/** Refuses a meeting held by someone other than its lead, or past its timebox. */
function checkHolding(next, meeting, { by, minutes, attendees }) {
  need(meeting.state === 'scheduled', 'the meeting was already held')
  need(by === meeting.lead, 'only the team lead holds the meeting')
  const ok = Array.isArray(attendees) && attendees.includes(by) && attendees.every(isAgentId)
  need(ok, 'attendees are agent hashes, the lead among them')
  const most = timebox(meeting.kind, next.sprints[meeting.sprint].weeks ?? 1)
  need(Number.isInteger(minutes) && minutes > 0 && minutes <= most,
    `${meeting.kind} is timeboxed to ${most} minutes`)
}

/** S-10: one daily a team a virtual day; `day` is undefined without a clock. */
function checkDailyOnce(next, meeting, day) {
  if (meeting.kind !== 'daily' || day === undefined) return
  const same = heldMeetings(next, { team: meeting.team, kinds: ['daily'] })
    .find(m => m.virtual_day === day)
  need(same === undefined,
    `${meeting.team} already held its Daily Scrum this virtual day (${same?.id})`)
}

/** Marks the meeting held, with its summary and a daily's updates. */
function markHeldMeeting(done, meeting, { id, by, record, mint }) {
  const members = teamSeats(done.board, meeting.team)
  members.add(by)
  const summary = meetingSummary(meeting, id, { ...record, ...done.record }, {
    tick: 0, seats: members,
  })
  const mark = { state: 'held', record: done.record, summary }
  if (meeting.kind === 'daily') mark.updates = dailyEnvelopes(meeting, id, done.record, mint)
  Object.assign(done.board.meetings[id], mark)
}

/**
 * The lead holds a scheduled meeting: who attended, how long it took (within
 * its timebox). `chance` is a daily's chance to finish, kept for the next one;
 * `day` is the clock's virtual day, kept on the meeting.
 */
export function holdMeeting(board, args) {
  const { id, by, minutes, attendees, record = {}, at, waivers } = args
  const { loopBa, mint, seats, chance, day } = args
  const next = normalizeBoard(structuredClone(board))
  const meeting = next.meetings[id]
  need(meeting !== undefined, `unknown meeting: ${id}`)
  openSprint(next, meeting.sprint)
  checkHolding(next, meeting, { by, minutes, attendees })
  const { sprint, team } = meeting
  checkOrder(held(next, sprint, team), meeting.kind, { board: next, sprint, team, waivers })
  if (meeting.kind === 'retro') checkClosing(next, meeting, waivers)
  checkDailyOnce(next, meeting, day)
  Object.assign(meeting, { attendees: [...attendees], minutes, held_at: at })
  if (day !== undefined) meeting.virtual_day = day
  const done = HOLD[meeting.kind](next, meeting, record, { loopBa, mint, id, seats, chance })
  markHeldMeeting(done, meeting, { id, by, record, mint })
  return done.board
}

/** A sprint's meetings, or one team's, oldest first. */
/** The held meetings matching the filters (a sprint, a team, kinds: any of). */
export function heldMeetings(board, { sprint, team, kinds } = {}) {
  return Object.entries(normalizeBoard(board).meetings)
    .filter(([, m]) => m.state === 'held'
      && (sprint === undefined || m.sprint === sprint)
      && (team === undefined || m.team === team)
      && (kinds === undefined || kinds.includes(m.kind)))
    .map(([id, m]) => ({ id, ...m }))
    .sort((a, b) => String(a.held_at).localeCompare(String(b.held_at)))
}

export function meetingsFor(board, { sprint, team }) {
  return Object.entries(normalizeBoard(board).meetings)
    .filter(([, m]) => m.sprint === sprint && (team === undefined || m.team === team))
    .map(([id, m]) => ({ id, ...m }))
    .sort((a, b) => String(a.scheduled_at).localeCompare(String(b.scheduled_at)))
}

/** The sprint's joint schedule by team hash: what each team does as a whole. */
export function teamSchedule(board, { sprint }) {
  const next = normalizeBoard(board)
  const planned = team => heldMeetings(next, { sprint, team, kinds: ['planning'] })
    .flatMap(m => m.record?.tasks ?? [])
  const demos = goals => goals.flatMap(goal => {
    const demo = next.goals[goal]?.signoffs?.find(sig => sig.step === 'ba')?.demo
    return demo === undefined ? [] : [{ goal, ...demo }]
  })
  return (next.allocations[sprint]?.teams ?? []).map(t => ({
    team: t.team, lead: t.lead, goals: [...(t.goals ?? [])],
    judged_goals: [...(t.judged_goals ?? [])], tasks: planned(t.team), demos: demos(t.goals ?? []),
  }))
}

/** The index of the last hand-off of `kind` after `after` that passes `ok`, or -1. */
function lastAt(list, kind, ok, after) {
  const index = list.findLastIndex(h => h.payload.kind === kind && ok(h))
  return index > after ? index : -1
}

/** True for a hand-off whose sender never authored the goal and is not its lead. */
function seatIndependent(next, sprint, goal) {
  const teams = allocatedTeams(next, sprint)
  const authors = goalAuthors(next, goal)
  const owner = teams.find(t => (t.goals ?? []).includes(goal))?.lead
  return h => !authors.has(h.payload.from?.agent) && h.payload.from?.agent !== owner
}

/** The lends of a seat to judge `goal` in `job`, as Orchestration filed them. */
const lentToJudge = (board, goal, { agent, team, job }) => Object.values(board.handoffs ?? {})
  .some(h => isLend(h) && h.payload.goal === goal && h.payload.lend.job === job
    && h.payload.lend.seat === agent && h.payload.from.team === team)

/**
 * Whether a side of a judging hand-off is `goal`'s judge in `job`: a seat of the
 * allocated team `named`, or one the server recorded in its place, by a lend
 * from another team or as the same-team fallback.
 */
const judgeOn = (board, goal, job, named) => side =>
  (named !== undefined && side?.team === named)
  || isFallbackJudge(board, goal, { ...side, job })
  || lentToJudge(board, goal, { ...side, job })

function reviewAt(since, atQa, independent) {
  return since.findIndex(h => h.payload.kind === 'review-to-qa'
    && atQa(h.payload.to) && independent(h))
}

function securityClear(since, handed, fromSecurity, independent) {
  const latest = since.slice(handed + 1)
    .filter(h => h.payload.kind === 'security-signoff').at(-1)
  return latest?.payload.result === 'clear' && fromSecurity(latest.payload.from)
    && independent(latest)
}

const allocationDetail = goal => `${goal} has no QA and Security team in the allocation`
const reviewDetail = (goal, qa) =>
  `${goal} has no review hand-off to QA (${qa}) since its last send-back`
const qaDetail = (goal, qa, security) =>
  `${goal} has no QA hand-off from ${qa} to Security (${security}) after its review`
const securityDetail = (goal, security) =>
  `${goal}'s latest Security sign-off after QA's hand-off must be clear, from ${security}`

/** Review, QA and Security hand-offs still missing for a goal that has both judges. */
function handoffGaps(next, sprint, goal, teams) {
  const { qa = 'a recorded seat', security = 'a recorded seat' } = teams
  const atQa = judgeOn(next, goal, 'qa', teams.qa)
  const fromSecurity = judgeOn(next, goal, 'security', teams.security)
  const since = handoffsSince(next, goal)
  const independent = seatIndependent(next, sprint, goal)
  const reviewed = reviewAt(since, atQa, independent)
  const handed = lastAt(since, 'qa-to-security', h => atQa(h.payload.from)
    && fromSecurity(h.payload.to) && independent(h), reviewed)
  const gaps = []
  if (reviewed === -1) gaps.push({ check: 'review', detail: reviewDetail(goal, qa) })
  if (handed === -1) gaps.push({ check: 'qa', detail: qaDetail(goal, qa, security) })
  const clear = handed !== -1 && securityClear(since, handed, fromSecurity, independent)
  if (!clear) gaps.push({ check: 'security', detail: securityDetail(goal, security) })
  return gaps
}

/** Whether `goal` has a judge in `job`: an allocated team, or a recorded seat a hand-off names. */
const hasJudge = (next, goal, job, team) => team !== undefined || handoffsSince(next, goal)
  .flatMap(h => [h.payload.from, h.payload.to]).some(judgeOn(next, goal, job))

/** Review, QA and Security checks still missing, in the order a refusal names them. */
export function verdictGaps(next, sprint, goal) {
  const teams = allocatedTeams(next, sprint)
  const named = job => teams.find(t => (t[`${job}_goals`] ?? []).includes(goal))?.team
  const qa = named('qa')
  const security = named('security')
  if (!hasJudge(next, goal, 'qa', qa) || !hasJudge(next, goal, 'security', security)) {
    return [{ check: 'allocation', detail: allocationDetail(goal) }]
  }
  const gap = reviewGap(next, goal)
  const review = gap === undefined ? [] : [{ check: 'review', detail: `${goal}: ${gap}` }]
  return [...review, ...handoffGaps(next, sprint, goal, { qa, security })]
}

/** True when a client risk record already names every check in `skipped`. */
function riskCovers(row, skipped) {
  if (row?.who !== 'client' || !filled(row.reason)) return false
  const have = new Set(row.skipped.map(item => item.check))
  return skipped.every(item => have.has(item.check))
}

/** The client's risk record for checks or a dependency it skipped. */
function writeRisk(next, goal, { at, reason, skipped, report }) {
  const risk = {
    who: 'client',
    at,
    reason: String(reason).trim(),
    skipped: skipped.map(({ check, detail }) => ({ check, detail })),
  }
  const target = next.goals[goal]
  target.risks = [...(target.risks ?? []), risk]
  target.history.push({
    at, event: 'risk', by: 'client', reason: risk.reason, skipped: risk.skipped,
  })
  if (report !== undefined) {
    next.reports[report].risks = [...(next.reports[report].risks ?? []), risk]
  }
  recordSignature(next, goal, {
    step: 'client', by: 'client', verdict: 'skipped', at, reason: risk.reason, risk,
    ...(report === undefined ? {} : { report }),
  })
  return risk
}

/** Refuses the lead's sign-off unless Review, QA and Security handed the goal on, in order. */
function checkVerdicts(next, sprint, goal, client) {
  const skipped = verdictGaps(next, sprint, goal)
  if (skipped.length === 0) return undefined
  const prior = (next.goals[goal].risks ?? []).find(row => riskCovers(row, skipped))
  if (prior !== undefined) return prior
  const allowed = client?.who === 'client' && filled(client.reason)
  need(allowed, skipped[0].detail)
  return writeRisk(next, goal, { at: client.at, reason: client.reason, skipped })
}

/** The Done chain on a goal, in order: a team member who neither wrote the goal nor leads the team. */
export const SIGNOFF_STEPS = Object.freeze(['peer', 'lead', 'ba', 'ba_final', 'client'])

/** The step of the Done chain the goal waits for, or undefined once the client signed. */
function nextStep(target) {
  const last = target.signoffs?.at(-1)?.step
  return SIGNOFF_STEPS[last === undefined ? 0 : SIGNOFF_STEPS.indexOf(last) + 1]
}

/** Records one signature item as a `chain.signature` envelope. */
function recordSignature(next, goal, { step, by, verdict, at, ...detail }) {
  const id = mintId('sig', next.signatures)
  const body = Object.fromEntries(Object.entries({ goal, step, verdict, at, ...detail })
    .filter(([, value]) => value !== undefined))
  next.signatures[id] = { v: 1, kind: 'chain.signature', id, signer: by, body }
  return id
}

/** Records one signature ("done") of the Done chain on the goal. */
function sign(next, goal, { step, by, at, ...extra }) {
  const target = next.goals[goal]
  const waiting = nextStep(target)
  need(waiting === step, `the next signature on this goal is ${waiting ?? 'none'}, not ${step}`)
  const approved = (target.reviews ?? [])
    .some(r => r.step === step && r.by === by && r.verdict === 'ok')
  need(approved, `${by} runs merge-ok on the ${step} step before done`)
  const sig = recordSignature(next, goal, { step, by, verdict: 'signed', at, ...extra })
  target.signoffs = [...(target.signoffs ?? []), { step, by, at, sig, ...extra }]
  target.history.push({ at, event: `${step}_signoff`, by, sig, ...extra })
}

/** Records a merge-ok or merge-deny on the goal (`reviews`) and as a signature envelope. */
function recordVerdict(next, goal, { step, by, verdict, reason, at, ...detail }) {
  const sig = recordSignature(next, goal, { step, by, verdict, reason, at, ...detail })
  const target = next.goals[goal]
  target.reviews = [...(target.reviews ?? []), { step, by, verdict, at, reason, sig }]
}

/** The goal's done report still moving up the chain, if any. */
function liveReport(next, goal) {
  return Object.entries(next.reports)
    .find(([, r]) => r.goal === goal && LIVE_REPORTS.has(r.state))
}

const LIVE_REPORTS = new Set([
  'awaiting_ba', 'ba_signed', 'preparing', 'to_orchestration', 'to_person',
])

/** The Business Analyst named on `team`'s held Sprint Planning in `sprint`. */
function sprintAnalyst(next, sprint, team) {
  return analystFor(next, team, { sprint })
}

/** Refuses `by` as the signer of `step` on the goal. */
function checkSigner(next, goal, step, { by, team, members }) {
  const target = next.goals[goal]
  need(target !== undefined, `goal is not on the board: ${goal}`)
  const [id, report] = liveReport(next, goal) ?? []
  if (step === 'peer' || step === 'lead') {
    const row = buildingTeam(next, target.sprint, goal)
    need(target.state === 'security', `${goal} must pass security first (it is ${target.state})`)
    const acting = { by, team, members, authors: goalAuthors(next, goal), what: goal }
    const peer = target.signoffs?.find(s => s.step === 'peer')?.by
    let leadSigns = false
    if (step === 'lead') {
      leadSigns = checkLeadOrMember(next, row, { ...acting, verb: 'signs', except: [peer] })
    } else checkMember(next, row, { ...acting, except: [row.lead] })
    need(step === 'lead' || by !== row.lead, 'the lead signs next; a peer is another member')
    need(leadSigns || step === 'peer' || by !== peer, 'the peer cannot also sign for the lead')
    return { row }
  }
  need(report !== undefined, `${goal} has no done report at the ${step} step`)
  if (step === 'client') {
    need(by === 'client' && report.state === 'to_person', 'only the client signs the merge report')
  } else {
    const analyst = sprintAnalyst(next, report.sprint, report.team)
    need(analyst !== undefined && by === analyst,
      `only ${report.team}'s Business Analyst (${analyst ?? 'none'}) signs ${goal}`)
  }
  return { id, report }
}

/** merge-ok or merge-deny on the step a goal waits for, by that step's signer (checkSigner). */
export function goalVerdict(board, { goal, by, team, members, decision, reason, override, at }) {
  const next = normalizeBoard(structuredClone(board))
  need(decision === 'ok' || decision === 'deny', 'the verdict is merge-ok or merge-deny')
  need(decision === 'ok' || filled(reason), 'merge-deny says why')
  const target = next.goals[goal]
  need(target !== undefined, `goal is not on the board: ${goal}`)
  const step = nextStep(target)
  need(step !== undefined, `${goal} was signed by the client; open a new goal instead`)
  try {
    checkSigner(next, goal, step, { by, team, members })
  } catch (refusal) {
    if (decision === 'ok' || !mayReopen(next, goal, by)) throw refusal
  }
  const denied = bugDenial(next, goal, { step, by, at, override, decision })
  if (denied !== undefined) return denied
  const trimmed = filled(reason) ? String(reason).trim() : undefined
  const verdict = decision === 'ok' ? 'ok' : 'deny'
  if (verdict === 'ok') checkScan(target, step)
  const signedOver = overrideOf(next, goal, override)
  recordVerdict(next, goal, { step, by, verdict, reason: trimmed, at, ...signedOver })
  if (verdict === 'ok') return pingAnalyst(next, goal, { step, by, at })
  const [id, report] = liveReport(next, goal) ?? []
  if (step === 'client' && by === 'client') {
    Object.assign(report, { state: 'denied', decided_at: at, decision_reason: trimmed })
    target.history.push({ at, event: 'client_denied', by, reason: trimmed, report: id })
    return next
  }
  return reopenGoal(next, goal, { by, step, reason: trimmed, at })
}

/** The goal's BA, or the client, may deny any step to reopen the goal on feedback. */
function mayReopen(next, goal, by) {
  if (by === 'client') return true
  const analyst = goalAnalyst(next, goal)
  return analyst !== undefined && by === analyst
}

/** The BA the goal's building team named at its Sprint Planning, if any. */
function goalAnalyst(next, goal) {
  const [, report] = liveReport(next, goal) ?? []
  const sprint = report?.sprint ?? next.goals[goal].sprint
  const team = report?.team ?? allocatedTeams(next, sprint)
    .find(t => (t.goals ?? []).includes(goal))?.team
  return team === undefined ? undefined : sprintAnalyst(next, sprint, team)
}

/** Refuses merge-ok while the BA's latest scan of this step holds or denies it. */
function checkScan(target, step) {
  const scan = (target.scans ?? []).findLast(s => s.step === step)
  need(scan === undefined || scan.verdict === 'ok',
    `the Business Analyst's scan ${scan?.verdict === 'hold' ? 'holds' : 'denies'} the ${step}`
      + ` step: ${scan?.reason}; merge-ok waits for the BA's ok`)
}

/** Records that merge-ok pinged the goal's BA to scan the step as needed (`pings`. */
function pingAnalyst(next, goal, { step, by, at }) {
  const ba = goalAnalyst(next, goal)
  if (ba === undefined || ba === by) return next
  const target = next.goals[goal]
  target.pings = [...(target.pings ?? []), { step, ba, by, at }]
  target.history.push({ at, event: 'ba_pinged', ba, step, by })
  return next
}

/** The BA's scan of the step a goal waits for, as needed: `ok`, or `hold` or `deny` with a reason. */
export function baScan(board, { goal, ba, verdict, reason, at }) {
  const next = normalizeBoard(structuredClone(board))
  const target = next.goals[goal]
  need(target !== undefined, `goal is not on the board: ${goal}`)
  const step = nextStep(target)
  need(step !== undefined, `${goal} was signed by the client; nothing to scan`)
  const analyst = goalAnalyst(next, goal)
  need(analyst !== undefined && ba === analyst,
    `only the goal's Business Analyst (${analyst ?? 'none'}) scans ${goal}`)
  need(['ok', 'hold', 'deny'].includes(verdict), 'a scan is ok, hold or deny')
  need(verdict === 'ok' || filled(reason), 'a scan that holds or denies says why')
  const said = filled(reason) ? String(reason).trim() : undefined
  const sig = recordSignature(next, goal, {
    step: 'scan', by: ba, verdict, reason: said, at, scanned: step,
  })
  target.scans = [...(target.scans ?? []), { step, by: ba, verdict, reason: said, at, sig }]
  target.history.push({ at, event: 'ba_scan', by: ba, step, verdict, reason: said, sig })
  return next
}

/** Merge-oks that pinged `ba` (any BA when unnamed) with no scan of that step since. */
export function pingsFor(board, { ba } = {}) {
  const next = normalizeBoard(board)
  const open = g => p => (ba === undefined || p.ba === ba)
    && !(g.scans ?? []).some(s => s.step === p.step && s.at >= p.at)
  const goals = Object.entries(next.goals)
    .flatMap(([goal, g]) => (g.pings ?? []).filter(open(g)).map(p => ({ goal, ...p })))
  return [...goals, ...heldPings(next, ba)]
}

/** Work held past a seat's open-work limit, as pings for its team's BA (step `load`). */
function heldPings(next, ba) {
  return Object.entries(next.assignments)
    .filter(([, w]) => w.state === 'held')
    .map(([work, w]) => ({
      goal: w.goal, work, step: 'load', ba: teamAnalyst(next, w.team), by: w.assigned_by,
      at: w.held.at,
    }))
    .filter(p => ba === undefined || p.ba === ba)
}

/** The BA the team named at its latest held Sprint Planning. */
function teamAnalyst(next, team) {
  return analystFor(next, team)
}

/** Sends a goal back to work after a denial: it returns to `in_progress`. */
function reopenGoal(next, goal, { by, step, reason, at }) {
  const target = next.goals[goal]
  const was = target.state
  const stage = step === 'client'
    ? 'human' : (step === 'ba' || step === 'ba_final' ? 'ba' : 'review')
  returnToCoder(next, goal, { by, stage, reason, at })
  Object.assign(target, {
    state: 'in_progress', judged_from: Object.keys(next.handoffs).length,
  })
  delete target.blocked_from
  delete target.raised
  const dropped = target.closed?.by === 'policy' ? { policy_close: target.closed } : {}
  if (dropped.policy_close !== undefined) delete target.closed
  target.history.push({ at, event: 'reopened', by, step, reason, was, ...dropped })
  const [, report] = liveReport(next, goal) ?? []
  if (report !== undefined) {
    Object.assign(report, {
      state: 'reopened', reopened_at: at, reopen_reason: reason,
      needs_client_review: was === 'done',
    })
  }
  return next
}

/** True when this sprint's joint Sprint Review has been held. */
function reviewHeld(next, sprint) {
  return Object.values(next.meetings)
    .some(m => m.sprint === sprint && m.kind === 'review' && m.state === 'held')
}

/** Feedback still open on `goal` after the Sprint Review. */
function openFeedback(next, goal) {
  if (next.goals[goal]?.feedback_open !== undefined) return next.goals[goal].feedback_open
  const sprint = next.goals[goal]?.sprint
  const held = Object.values(next.meetings).find(m =>
    m.sprint === sprint && m.kind === 'review' && m.state === 'held')
  const named = (held?.record?.feedback ?? []).some(row =>
    typeof row === 'object' && row?.goal === goal)
  return named ? { text: 'Sprint Review feedback is still open' } : undefined
}

/** The peer step's "done": a member verifies the goal before the lead signs. */
export function peerVerify(board, { goal, peer, team, members, at }) {
  const next = normalizeBoard(structuredClone(board))
  checkSigner(next, goal, 'peer', { by: peer, team, members })
  sign(next, goal, { step: 'peer', by: peer, at, seq: Object.keys(next.handoffs).length })
  return next
}

/** Refuses the lead's sign-off without a peer verification since the last send-back. */
function checkPeer(next, goal) {
  const target = next.goals[goal]
  const peer = (target.signoffs ?? []).findLast(s => s.step === 'peer')
  const later = Object.values(next.handoffs).slice(peer?.seq ?? 0)
  const current = peer !== undefined && peer.seq >= (target.judged_from ?? 0)
    && !later.some(h => h.payload.goal === goal && isSendBack(h))
  need(current, `${goal} needs a team member's peer verification since its last send-back`)
}

/** The lead step's "done": the team lead. */
export function leadSignOff(board, { sprint, goal, lead, team, members, at, mint, waivers }) {
  const next = normalizeBoard(structuredClone(board))
  need(next.goals[goal]?.sprint === sprint, `${goal} is not in this sprint`)
  const acting = { by: lead, team: team ?? buildingTeam(next, sprint, goal).team, members }
  const { row } = checkSigner(next, goal, 'lead', acting)
  const waived = checkVerdicts(next, sprint, goal)
  const sendBackWaived = isWaived(waivers, { sprint, teams: row.team, gate: 'sendback' })
  if (!sendBackWaived) checkSendBacks(next, goal, waiverHint(row.team, sprint, 'sendback'))
  checkPeer(next, goal)
  return fileDone(next, {
    sprint, goal, team: row.team, lead: row.lead, by: lead, at, mint, risk: waived,
  })
}

/** Refuses done while a send-back on the goal is open (openSendBacks). */
function checkSendBacks(next, goal, hint) {
  const open = openSendBacks(next, goal)
  need(open.length === 0, `${goal} has an open send-back (${open.join(', ')}): the coder `
    + `resubmits with coder-to-review, or the addressee closes it${hint}`)
}

/**
 * The board's reason to refuse closing `goal`, or undefined when it would
 * not or no sprint holds the goal: an open send-back or a lead step missing
 * its verdicts, the send-back unless waived (16.33). Sprint Planning gates the
 * sprint's closing, not each goal (checkClosing).
 */
export function doneRefusal(board, goal, { waivers } = {}) {
  const next = normalizeBoard(board)
  const target = next.goals[goal]
  const sprint = target?.sprint || allocatedSprintOf(next, goal)
  if (!sprint) return undefined
  const team = teamRowOf(next, goal)?.team
  const unwaived = gate => !isWaived(waivers, { sprint, teams: team, gate })
  try {
    if (unwaived('sendback')) checkSendBacks(next, goal, waiverHint(team, sprint, 'sendback'))
    if (nextStep(target) === 'lead') checkVerdicts(next, sprint, goal)
    return undefined
  } catch (error) {
    return error.message
  }
}

/** The allocated team that builds `goal` in an open `sprint`, the goal being in it. */
function buildingTeam(next, sprint, goal) {
  openSprint(next, sprint)
  const row = allocatedTeams(next, sprint).find(t => (t.goals ?? []).includes(goal))
  need(row !== undefined, `${goal} is not built by a team in this sprint's allocation`)
  need(next.goals[goal]?.sprint === sprint, `${goal} is not in this sprint`)
  return row
}

/** Moves a goal to done on the lead step and files its done report for the BA. */
function fileDone(next, { sprint, goal, team, lead, by, at, mint, risk }) {
  const target = next.goals[goal]
  const from = target.state
  const carried = risk === undefined ? {} : { risk }
  sign(next, goal, { step: 'lead', by, at, from, to: 'done', ...carried })
  Object.assign(target, { state: 'done', done_by: by, done_at: at })
  delete target.blocked_from
  const id = mintId('report', next.reports, mint)
  next.reports[id] = {
    sprint, goal, team, lead, signed_at: at, state: 'awaiting_ba',
    ...(by === lead ? {} : { signed_by: by }),
    ...(risk === undefined ? {} : { risks: [risk] }),
  }
  return { id, board: next }
}

/** A Sprint Review of `sprint` that is scheduled and not held yet. */
function reviewScheduled(next, sprint) {
  return Object.values(next.meetings)
    .some(m => m.sprint === sprint && m.kind === 'review' && m.state === 'scheduled')
}

const BA_STEPS = Object.freeze({
  awaiting_ba: { step: 'ba', then: 'ba_signed' },
  preparing: { step: 'ba_final', then: 'to_orchestration' },
})

/** The BA steps' "done". */
export function baSignOff(board, {
  goal, ba, kind = 'feature', surface, demoer, meets, override, at,
}) {
  const next = normalizeBoard(structuredClone(board))
  const step = nextStep(next.goals[goal] ?? {})
  need(step === 'ba' || step === 'ba_final', `${goal} is not waiting for the Business Analyst`)
  const { report } = checkSigner(next, goal, step, { by: ba })
  need(BA_STEPS[report.state]?.step === step,
    step === 'ba' ? `${goal}'s report is ${report.state}`
      : `Orchestration prepares the merge presentation before the BA's second signature`)
  if (step === 'ba_final') {
    need(reviewHeld(next, report.sprint),
      `${goal}'s BA second signature waits for the Sprint Review to be held`)
    const open = openFeedback(next, goal)
    need(open === undefined,
      `${goal} has Sprint Review feedback still open: ${open?.text ?? 'open'}`)
    need(next.goals[goal].sprint_review !== undefined,
      `${goal} has not passed a Sprint Review`)
  }
  const denied = bugDenial(next, goal, { step, by: ba, at, override, decision: 'ok' })
  if (denied !== undefined) return denied
  const first = step === 'ba'
    ? firstSignature(next, goal, report, { kind, surface, demoer, meets }) : {}
  sign(next, goal, { step, by: ba, at, ...first, ...overrideOf(next, goal, override) })
  report.state = BA_STEPS[report.state].then
  return next
}

const BA_STEP_NAMES = new Set(Object.values(BA_STEPS).map(row => row.step))

/** What the BA's first signature records. */
function firstSignature(next, goal, report, { kind, surface, demoer, meets }) {
  const target = next.goals[goal]
  if (kind !== 'bug' && target.kind !== 'bug') {
    const demo = demoEntry(next, report.sprint, { kind, surface, demoer })
    return { ...demo, expectations: expectationsMet(target, meets) }
  }
  if (filled(target.objective)) return { expectations: expectationsMet(target, meets) }
  need(target.raised !== undefined,
    `${goal} is a bug found during development: the team lead raises it to the BA first`)
  return { raised: { ...target.raised } }
}

/** The lead step's signer raises a bug found during development. */
export function raiseToAnalyst(board, { goal, lead, reason, at }) {
  const next = normalizeBoard(structuredClone(board))
  const target = next.goals[goal]
  need(target !== undefined, `goal is not on the board: ${goal}`)
  need(nextStep(target) === 'ba', `${goal} is not waiting for the BA's first signature`)
  const signer = target.signoffs.find(sig => sig.step === 'lead')?.by
  need(lead === signer, `only ${signer}, who signed the lead step, raises ${goal} to the BA`)
  need(filled(reason), 'raising a bug to the BA says why')
  target.raised = { by: lead, reason: String(reason).trim(), at }
  target.history.push({ at, event: 'raised_to_ba', by: lead })
  return pingAnalyst(next, goal, { step: 'ba', by: lead, at })
}

/** The BA's merge-ok or done on a goal with an open reported bug is denied as needing a bug fix. */
function bugDenial(next, goal, { step, by, at, override, decision }) {
  need(!filled(override) || BA_STEP_NAMES.has(step),
    'only the Business Analyst signs over a reported bug (override)')
  const open = decision === 'ok' && BA_STEP_NAMES.has(step) && reportedBugs(next, goal).length > 0
  return open && !filled(override) ? denyForBug(next, goal, { step, by, at }) : undefined
}

/** The override a BA signature carries: its reason and the bugs it signs over. */
function overrideOf(next, goal, override) {
  if (!filled(override)) return {}
  return { override: { reason: String(override).trim(), bugs: reportedBugs(next, goal) } }
}

/** The reported bugs open on a goal: issues in the project's repo it lists (`bug_issues`). */
export function reportedBugs(next, goal) {
  const fixed = n => Object.values(next.goals)
    .some(g => g.kind === 'bug' && g.issue === n && g.state === 'done')
  const issues = (next.goals[goal].bug_issues ?? []).filter(n => !fixed(n)).map(n => `issue #${n}`)
  const triage = Object.entries(next.handoffs)
    .filter(([, h]) => h.payload.goal === goal && h.payload.kind === 'triage' && h.state !== 'done')
    .map(([id]) => `triage ${id}`)
  const found = Object.entries(next.reports)
    .filter(([, r]) => r.kind === 'bug' && r.envelope.body.goal === goal
      && BUG_TO_FIX.has(r.state) && next.goals[r.bug_goal]?.state !== 'done'
      && next.goals[r.bug_goal]?.issue === undefined)
    .map(([id]) => `bug ${id}`)
  return [...issues, ...triage, ...found]
}

/** The BA does not sign a goal that needs a bug fix: its merge-ok or done is recorded as merge-deny. */
function denyForBug(next, goal, { step, by, at }) {
  const bugs = reportedBugs(next, goal)
  const reason = `bug fix needed${bugs.length > 0 ? `: ${bugs.join(', ')}` : ''}`
  const [, report] = liveReport(next, goal) ?? []
  const from = next.goals[goal].sprint
  recordVerdict(next, goal, { step, by, verdict: 'deny', reason, at })
  const reopened = reopenGoal(next, goal, { by, step, reason, at })
  returnToBacklog(reopened, goal, { at, from })
  return bugFixNeeded(reopened, goal, { by, team: report?.team, bugs, reason, at })
}

/** Records that a goal needs a bug fix, which is planned like other work rather than made at once. */
function bugFixNeeded(next, goal, { by, team, bugs, reason, at }) {
  const target = next.goals[goal]
  const criteria = (target.acceptance ?? []).map(a => `- [ ] ${a}`)
  const body = [reason, goal, ...criteria].join('\n')
  const draft = { title: `Bug fix needed: ${target.title}`, body }
  target.bug_fix = { by, at, reason, bugs, issue_draft: draft }
  target.history.push({ at, event: 'bug_fix_needed', by, bugs })
  const item = Object.values(next.handoffs)
    .findLast(h => h.payload.goal === goal && !isLend(h))?.payload.item
  if (item === undefined || !isTeamId(team)) return next
  const topic = 'bug fix needed'
  return openThread(next, { goal, item, topic, agent: by, team, body: reason, at }).board
}

/** The client's expectations the BA checked at its first signature, by task. */
function expectationsMet(target, meets) {
  need(filled(target.objective) && nonEmpty(target.acceptance),
    'the BA signs a goal against its objective and acceptance criteria; set them first')
  need(meets === true, "the BA confirms the goal meets its acceptance criteria (meets)")
  return { objective: target.objective, acceptance: [...target.acceptance] }
}

/** The demo-list entry of the BA's first signature, refused without a scheduled review. */
function demoEntry(next, sprint, { kind, surface, demoer }) {
  need(reviewScheduled(next, sprint), `schedule ${sprint}'s Sprint Review first`)
  need(['feature', 'improvement'].includes(kind), 'demo kind is feature or improvement')
  need(surface === undefined || DEMO_SURFACES.includes(surface),
    'demo surface is gui, browser, terminal or other')
  need(isAgentId(demoer), 'the demo names the agent hash of the seat that demos it')
  return { demo: { kind, agent: demoer, ...(surface === undefined ? {} : { surface }) } }
}

/** The "done" of the step a goal waits for, run by that step's signer: peer, lead. */
export function goalDone(board, {
  goal, by, team, members, kind, surface, demoer, meets, override, at, mint, waivers,
}) {
  const target = normalizeBoard(board).goals[goal]
  need(target !== undefined, `goal is not on the board: ${goal}`)
  const step = nextStep(target)
  if (step === 'peer') return { board: peerVerify(board, { goal, peer: by, team, members, at }) }
  if (step === 'lead') {
    const sprint = target.sprint
    return leadSignOff(board, { sprint, goal, lead: by, team, members, at, mint, waivers })
  }
  need(step === 'ba' || step === 'ba_final',
    step === 'client' ? "the client's push-ok signs the merge report" : `${goal} is fully signed`)
  const after = baSignOff(board, { goal, ba: by, kind, surface, demoer, meets, override, at })
  const fix = after.goals[goal].bug_fix
  return { board: after, ...(fix?.at === at && fix.by === by ? { bugFixNeeded: fix } : {}) }
}

/** Done reports by where they stand: `awaiting_ba`, `ba_signed`, `preparing`, `to_orchestration`. */
export function reportsFor(board, { state } = {}) {
  return Object.entries(normalizeBoard(board).reports)
    .filter(([, r]) => state === undefined || r.state === state)
    .map(([id, r]) => ({ id, ...r }))
}

/** Refuses an id list naming a report that is not in `state`. */
function reportsIn(next, ids, state, what) {
  need(Array.isArray(ids) && ids.length > 0, `${what} one done report or more`)
  return ids.map(id => {
    const row = next.reports[id]
    need(row !== undefined, `unknown report: ${id}`)
    need(row.state === state, `report ${id} is ${row.state}, not ${state}`)
    return row
  })
}

/** Orchestration starts preparing the merge presentation for reports the BA signed once. */
export function prepareMerge(board, { ids, at }) {
  const next = normalizeBoard(structuredClone(board))
  for (const row of reportsIn(next, ids, 'ba_signed', 'prepare')) {
    Object.assign(row, { state: 'preparing', preparing_at: at })
  }
  return next
}

/** The id of a report row on the board. */
function reportId(next, row) {
  return Object.keys(next.reports).find(id => next.reports[id] === row)
}

/** The big-picture merge plan Orchestration attaches to the reports it forwards. */
function mergePlan(merge) {
  const plan = merge ?? {}
  need(filled(plan.branch) && filled(plan.design) && filled(plan.implementation),
    'a merge report names the real branch, how it fits the design, and the implementation')
  return {
    branch: String(plan.branch).trim(), design: String(plan.design).trim(),
    implementation: String(plan.implementation).trim(),
    risks: texts(plan.risks ?? [], 'risks'),
    side: texts(plan.side ?? [], 'side'),
  }
}

/** Orchestration delivers the merge report to the client for reports the BA signed twice. */
export function forwardReports(board, { sprint, ids, summary, merge, at }) {
  const next = normalizeBoard(structuredClone(board))
  need(next.sprints[sprint] !== undefined, `unknown sprint: ${sprint}`)
  need(String(summary ?? '').trim() !== '', 'a report to the person needs a summary')
  const plan = mergePlan(merge)
  for (const row of reportsIn(next, ids, 'to_orchestration', 'forward')) {
    need(row.sprint === sprint, `a report belongs to ${row.sprint}; forward one sprint at a time`)
    const presented = next.goals[row.goal].concerns?.fixed?.tree
    Object.assign(row, {
      state: 'to_person', forwarded_at: at, summary: summary.trim(), merge: plan,
      ...(presented === undefined ? {} : { presented_tree: presented }),
    })
    row.sig = recordSignature(next, row.goal, {
      step: 'report', by: 'orchestration', verdict: 'signed', at, report: reportId(next, row),
    })
  }
  return next
}

/** The refusal when a merge report's dependency is not yet approved. */
function waitsOn(next, id) {
  const blocker = blockingDependency(next, next.reports[id].goal)
  return `report ${id} waits on ${blocker}`
}

/** True when `id` depends on another report still in this approval. */
function dependsOnWaiting(next, id, waiting) {
  const deps = new Set(next.goals[next.reports[id].goal].depends_on ?? [])
  return waiting.some(other => other !== id && deps.has(next.reports[other].goal))
}

/** Records a skipped dependency on the report and returns it for the signatures. */
function dependencyRisk(next, goal, { at, client, blocker, report }) {
  need(client !== undefined, 'a risk override needs a reason')
  return {
    risk: writeRisk(next, goal, {
      at, reason: client.reason, report,
      skipped: [{ check: 'dependency', detail: blocker }],
    }),
  }
}

/** Approves one report. A skipped dependency is a risk, not an approval of that goal. */
function approveOne(next, id, at, client) {
  const row = next.reports[id]
  const blocker = blockingDependency(next, row.goal)
  const carried = blocker === undefined ? {}
    : dependencyRisk(next, row.goal, { at, client, blocker, report: id })
  recordVerdict(next, row.goal, { step: 'client', by: 'client', verdict: 'ok', at, ...carried })
  sign(next, row.goal, { step: 'client', by: 'client', at, report: id, ...carried })
  next.goals[row.goal].archived = true
  const current = next.goals[row.goal].concerns?.fixed?.tree
  need(row.presented_tree === undefined || row.presented_tree === current,
    'the fixed tree changed after the report was sent to the person')
  const covered = row.presented_tree ?? current
  const tree = covered ? { approved_tree: covered } : {}
  Object.assign(row, { state: 'approved', decided_at: at, ...tree })
  return blocker === undefined ? 0 : 1
}

/** Approves every named report. */
function approveReports(next, ids, at, client) {
  for (const id of ids) {
    need(next.reports[id]?.state === 'to_person', `report ${id} is not waiting for the client`)
  }
  let waiting = [...ids]
  let wrote = 0
  while (waiting.length > 0) {
    let ready = waiting.filter(id => blockingDependency(next, next.reports[id].goal) === undefined)
    if (ready.length === 0) {
      need(client !== undefined, waitsOn(next, waiting[0]))
      const outside = waiting.filter(id => !dependsOnWaiting(next, id, waiting))
      ready = [outside[0] ?? waiting[0]]
    }
    for (const id of ready) wrote += approveOne(next, id, at, client)
    waiting = waiting.filter(id => !ready.includes(id))
  }
  return wrote
}

/** Records the client's risk for missing Review, QA or Security checks on `goals`. */
function waiveVerdicts(next, goals, client) {
  let wrote = 0
  for (const goal of goals) {
    const row = next.goals[goal]
    need(row !== undefined, `goal is not on the board: ${goal}`)
    need(filled(row.sprint), `${goal} is not in a sprint`)
    need(client !== undefined, 'a risk override needs a reason')
    const before = row.risks?.length ?? 0
    checkVerdicts(next, row.sprint, goal, client)
    if ((row.risks?.length ?? 0) > before) wrote += 1
  }
  return wrote
}

/** The client's last signature: push-ok approves the named merge reports. */
export function clientSignOff(board, { ids = [], goals = [], at, risk, by = 'client' }) {
  const next = normalizeBoard(structuredClone(board))
  if (risk !== undefined && !filled(risk)) need(false, 'a risk override needs a reason')
  const client = filled(risk) ? { who: 'client', at, reason: String(risk).trim() } : undefined
  const fromGoals = waiveVerdicts(next, goals, client)
  if (ids.length === 0) {
    need(goals.length > 0, 'push-ok names the merge reports it approves')
    return { board: next, approved: [], risks: fromGoals }
  }
  need(by === 'client', 'agents never give the human push-ok')
  for (const id of ids) {
    const row = next.reports[id]
    if (row === undefined) continue
    refuseHumanStep(next, row.goal)
  }
  return { board: next, approved: ids, risks: fromGoals + approveReports(next, ids, at, client) }
}

/** The human step is refused unless the item passed every earlier gate, including a Sprint Review. */
function refuseHumanStep(next, goal) {
  const target = next.goals[goal]
  need(target !== undefined, `goal is not on the board: ${goal}`)
  need(target.sprint_review !== undefined,
    `${goal} has not passed a Sprint Review: the human step is refused`)
  const signed = new Set((target.signoffs ?? []).map(s => s.step))
  need(signed.has('ba') && signed.has('ba_final'),
    `${goal} needs the BA's two signatures before the human step`)
  need(pipelinePassed(next, goal) || (target.risks ?? []).some(r => r.who === 'client'),
    `${goal} has not passed research through security`)
}

/** The first goal `goal` depends on that is denied or not signed off by the client yet, described. */
function blockingDependency(next, goal) {
  for (const dep of next.goals[goal].depends_on ?? []) {
    const row = next.goals[dep]
    if (row === undefined) return `${dep}, which is not on the board`
    const denied = Object.values(next.reports).some(r => r.goal === dep && r.state === 'denied')
    if (denied) return `${dep}, which the client denied`
    if (!clientSigned(row)) return `${dep}, which is not signed off yet`
  }
  return undefined
}

/** Records the push of approved merge reports: who ran it (`by`), the tree and when. */
export function recordPush(board, { ids, by, tree, branch, commit, at }) {
  const next = normalizeBoard(structuredClone(board))
  for (const id of ids) {
    const row = next.reports[id]
    need(row?.state === 'approved', `report ${id} is not approved`)
    need(row.approved_tree === undefined || row.approved_tree === tree,
      `report ${id}: the pushed tree is not the tree the push-ok covered`)
    Object.assign(row, { pushed_by: by, pushed_at: at, pushed_tree: tree })
    next.goals[row.goal].history.push({ at, event: 'pushed', by, report: id, tree })
    writeConcern(next.goals[row.goal], 'fixed', placeOf({ branch, commit, tree }), { at, by })
  }
  return next
}

/** Records that the real PR carrying pushed reports was merged (by the person, on the forge). */
export function recordMerged(board, { ids, by, at }) {
  const next = normalizeBoard(structuredClone(board))
  const side = []
  for (const id of ids) {
    const row = next.reports[id]
    need(row?.pushed_at !== undefined, `report ${id} was not pushed`)
    if (row.merged_at === undefined) {
      Object.assign(row, { merged_at: at, merged_by: by })
      next.goals[row.goal].history.push({ at, event: 'merged', by, report: id })
    }
    side.push(...(row.merge?.side ?? []))
  }
  return { board: next, side: [...new Set(side)] }
}

/** After the client denies a merge report, the BA turns the client's feedback into the new approach. */
export function newApproach(board, { report: id, ba, goals, at }) {
  const next = normalizeBoard(structuredClone(board))
  const row = next.reports[id]
  need(row?.state === 'denied', `report ${id} was not denied by the client`)
  const analyst = sprintAnalyst(next, row.sprint, row.team)
  need(ba === analyst, `only ${row.team}'s Business Analyst (${analyst}) files the new approach`)
  need(nonEmpty(goals), 'a new approach adds one backlog goal or more')
  need(goals.every(g => filled(g.objective) && nonEmpty(g.acceptance)),
    'each new-approach goal states the objective it answers and its acceptance criteria')
  const added = addReviewGoals(next, goals, at)
  for (const g of goals) {
    Object.assign(added.goals[g.goal], { from_report: id, client_feedback: row.decision_reason })
  }
  Object.assign(added.reports[id], {
    state: 'reworked', reworked_at: at, new_goals: goals.map(g => g.goal),
  })
  return added
}

const BUG_TO_FIX = new Set(['bug_fix', 'issue_drafted'])

/** The BA files a bug the team raised at a held Daily Scrum. */
export function fileBugReport(board, { meeting: mid, index, ba, report, at, mint }) {
  const next = normalizeBoard(structuredClone(board))
  const meeting = next.meetings[mid]
  need(meeting?.kind === 'daily' && meeting.state === 'held', `${mid} is not a held Daily Scrum`)
  const bug = meeting.record.bugs?.[index]
  need(bug !== undefined, `${mid} raised no bug ${index}`)
  const analyst = sprintAnalyst(next, meeting.sprint, meeting.team)
  need(ba === analyst, `only ${meeting.team}'s Business Analyst (${analyst}) reports its bugs`)
  need(meeting.attendees.includes(ba), `the Business Analyst attends ${mid} to report its bugs`)
  const filed = Object.values(next.reports).some(r => r.meeting === mid && r.bug_index === index)
  need(!filed, `bug ${index} of ${mid} is reported already`)
  const id = mintId('report', next.reports, mint)
  const raised = { title: bug.title, behavior: bug.behavior, expected: bug.expected }
  const body = {
    team: meeting.team, meeting: mid, found_by: bug.agent, ...(bug.goal ? { goal: bug.goal } : {}),
    ...raised, ...bugReportFields(report), at,
  }
  next.reports[id] = {
    kind: 'bug', sprint: meeting.sprint, team: meeting.team, ba, meeting: mid, bug_index: index,
    state: 'bug_to_person', filed_at: at,
    envelope: { v: 1, kind: 'bug.report', id, from: ba, body },
  }
  return { id, board: next }
}

/** What a bug report tells the client: the issue, why it is reported, the proposed solutions. */
function bugReportFields(report) {
  const row = report ?? {}
  const words = ['issue', 'reason', 'explanation', 'plan']
  need(words.every(k => filled(row[k])),
    'a bug report states the issue, why, an easy-to-read explanation and the plan of attack')
  const lists = ['proposals', 'files', 'lines', 'snippets']
  need(lists.every(k => nonEmpty(row[k])),
    'a bug report lists proposed solutions, files, lines and code snippets')
  return {
    ...Object.fromEntries(words.map(k => [k, String(row[k]).trim()])),
    ...Object.fromEntries(lists.map(k => [k, texts(row[k], k)])),
  }
}

const BUG_DECISIONS = Object.freeze({ fine: 'bug_fine', fix: 'bug_fix' })

/** The client's answer to a bug report: the behavior is fine. */
export function decideBug(board, { id, decision, proposal, alternative, at }) {
  const next = normalizeBoard(structuredClone(board))
  const row = next.reports[id]
  need(row?.kind === 'bug' && row.state === 'bug_to_person',
    `report ${id} is not a bug report waiting for the client`)
  need(Object.hasOwn(BUG_DECISIONS, decision), 'the client finds the behavior fine or has it fixed')
  const { proposals } = row.envelope.body
  const fix = decision === 'fix' ? fixChoice(proposals, proposal, alternative) : {}
  Object.assign(row, { state: BUG_DECISIONS[decision], decided_at: at, ...fix })
  return next
}

/** The fix the client chose: a proposal by number, or its own alternative. */
function fixChoice(proposals, proposal, alternative) {
  need((proposal === undefined) !== (alternative === undefined),
    'a fix picks one proposal by number or gives an alternative')
  if (alternative !== undefined) {
    need(filled(alternative), 'an alternative says what to do')
    return { fix: String(alternative).trim(), alternative: true }
  }
  need(Number.isInteger(proposal) && proposal >= 1 && proposal <= proposals.length,
    `pick a proposal from 1 to ${proposals.length}`)
  return { fix: proposals[proposal - 1], proposal }
}

/** The team lead makes the issue from the BA's report and the client's choice. */
export function bugIssue(board, { id, lead, goal, title, assign, found, at, mint }) {
  const next = normalizeBoard(structuredClone(board))
  const row = next.reports[id]
  need(row?.kind === 'bug' && row.state === 'bug_fix',
    `report ${id} has no fix to make an issue of`)
  checkReportLead(next, row, lead)
  need(isGoalId(goal) && next.goals[goal] === undefined, `${goal} is not a new goal`)
  const body = row.envelope.body
  const draft = bugIssueDraft(body, { goal, fix: row.fix, title })
  const added = addGoal(next, { goal, title: draft.title, at })
  Object.assign(added.goals[goal], {
    kind: 'bug', from_report: id, client_feedback: row.fix, acceptance: [body.expected],
    issue_draft: draft, ...(body.goal === undefined ? {} : { bug_of: body.goal }),
  })
  Object.assign(added.reports[id], { state: 'issue_drafted', bug_goal: goal, issue_at: at })
  writeConcern(added.goals[goal], 'found', found, { at, by: lead })
  if (assign === undefined) return { board: added }
  const { id: work, board: given, held } = assignWork(added, {
    ...assign, goal, team: row.team, by: lead, at, mint,
  })
  return { board: given, work, held }
}

/** Refuses anyone but the team lead the allocation names for the report's team. */
function checkReportLead(next, row, lead) {
  const owner = leadOf(next, row.team)
  need(lead === owner, `only ${row.team}'s team lead (${owner}) makes the issue`)
}

/** The issue text the team lead files: the work item (the bug goal's hash, kind bug). */
function bugIssueDraft(body, { goal, fix, title }) {
  const lines = [
    `Work item: ${goal} (bug)`, '', body.explanation, '',
    `Now: ${body.behavior}`, `Expected: ${body.expected}`,
    `Fix (client's choice): ${fix}`, '', 'Plan:', body.plan, '',
    'Files:', ...body.files.map(f => `- ${f}`), 'Lines:', ...body.lines.map(l => `- ${l}`),
    '', 'Snippets:', ...body.snippets.map(c => ['```', c, '```'].join('\n')),
  ]
  return { title: filled(title) ? String(title).trim() : body.title, body: lines.join('\n') }
}

const ISSUE_TITLE = /^#[1-9][0-9]* \S/
const ISSUE_PREFIX = /^#[0-9]+ /

/** The title of real issue `number` with `description`. */
export function issueTitle(number, description) {
  const text = String(description ?? '').replace(ISSUE_PREFIX, '').trim()
  need(Number.isInteger(number) && number > 0, 'an issue number is a positive whole number')
  need(text !== '', 'an issue title carries a description after its number')
  return `#${number} ${text}`
}

/** Refuses an issue whose title or body breaks the format for a bug work item. */
function checkIssue(draft, goal) {
  need(ISSUE_TITLE.test(draft.title), `issue title "${draft.title}" is not "#<number> <text>"`)
  need(draft.body.includes(`Work item: ${goal} (bug)`),
    `the issue names its work item: Work item: ${goal} (bug)`)
}

/** The team lead records the real issue it filed for a bug goal. */
export function recordIssue(board, { goal, lead, number, at }) {
  const next = normalizeBoard(structuredClone(board))
  const target = next.goals[goal]
  need(target?.kind === 'bug', `${goal} is not a work item of kind bug`)
  need(target.issue === undefined, `${goal} already has issue #${target.issue}`)
  checkReportLead(next, next.reports[target.from_report], lead)
  const title = issueTitle(number, target.title)
  const draft = { ...target.issue_draft, title }
  checkIssue(draft, goal)
  Object.assign(target, { title, issue: number, issue_draft: draft })
  target.history.push({ at, event: 'issue_filed', by: lead, issue: number })
  const touched = next.goals[target.bug_of]
  if (touched !== undefined) {
    touched.bug_issues = [...new Set([...(touched.bug_issues ?? []), number])]
  }
  return next
}

const HELD_DECISIONS = Object.freeze({ approve: 'assigned', decline: 'declined' })

/** The team's BA decides work held past a seat's open-work limit against the client's objectives. */
export function decideHeldWork(board, { id, ba, decision, reason, at, mint }) {
  const next = normalizeBoard(structuredClone(board))
  const row = next.assignments[id]
  need(row?.state === 'held', `work ${id} is not held for the Business Analyst`)
  const analyst = teamAnalyst(next, row.team)
  need(ba === analyst, `only ${row.team}'s Business Analyst (${analyst}) decides held work`)
  need(decision === 'ask' || Object.hasOwn(HELD_DECISIONS, decision),
    'held work is approved, declined, or asked of the client')
  need(decision === 'approve' || filled(reason), `${decision} on held work says why`)
  if (decision !== 'ask') return { board: settleHeld(next, id, { by: ba, decision, reason, at }) }
  const report = mintId('report', next.reports, mint)
  next.reports[report] = {
    kind: 'load', work: id, goal: row.goal, team: row.team, ba, reason: String(reason).trim(),
    state: 'load_to_person', filed_at: at,
  }
  row.state = 'held_for_client'
  return { board: next, report }
}

/** The client's answer on a load report: approve or decline the held work. */
export function decideLoad(board, { id, decision, reason, at }) {
  const next = normalizeBoard(structuredClone(board))
  const row = next.reports[id]
  need(row?.kind === 'load' && row.state === 'load_to_person',
    `report ${id} is not a load report waiting for the client`)
  need(Object.hasOwn(HELD_DECISIONS, decision), 'the client approves or declines the held work')
  Object.assign(row, { state: `load_${decision}d`, decided_at: at })
  return settleHeld(next, row.work, { by: 'client', decision, reason, at })
}

/** Records the decision on held work: it reaches the seat, or it is declined. */
function settleHeld(next, id, { by, decision, reason, at }) {
  const row = next.assignments[id]
  const decided = { by, decision, at, ...(filled(reason) ? { reason: String(reason).trim() } : {}) }
  Object.assign(row, { state: HELD_DECISIONS[decision], held: { ...row.held, decided } })
  return next
}

export const MAX_COMMENT = 10000

export const ROLE_KINDS = Object.freeze({
  assignee: ['discussion', 'checkin', 'bug', 'repro'],
  lead: THREAD_KINDS,
  ba: ['discussion', 'checkin'],
  qa: ['discussion', 'checkin', 'bug', 'repro', 'review'],
  reviewer: ['discussion', 'review', 'repro'],
  security: ['discussion', 'review'],
  orch: ['discussion', 'checkin'],
  client: THREAD_KINDS,
})

export const COMMENT_ROLES = Object.freeze(Object.keys(ROLE_KINDS))

/** The team a speaker writes under: its own work row's team, else the goal's building team. */
function speakerTeam(next, goal, agent, thread) {
  const rows = Object.values(next.assignments).filter(w => w.goal === goal)
  const own = rows.find(w => w.agent === agent) ?? rows[0]
  const team = own?.team ?? teamRowOf(next, goal)?.team ?? askingTeam(next, thread)
  need(isTeamId(team), `${goal} is not built by a team; there is no team to comment under`)
  return team
}

/** The row `id` of a table, or undefined; inherited names such as `__proto__` are not rows. */
const onBoard = (table, id) => (Object.hasOwn(table, id) ? table[id] : undefined)

const MEETING_ASKERS = new Set(['lead', 'ba', 'orch', 'client'])

/**
 * Resolves a thread: its opener does. On a meeting's question, the meeting's
 * lead, the BA, Orchestration and the client may too (16.36).
 */
export function resolveOn(board, { thread, agent, role, at }) {
  const row = onBoard(normalizeBoard(board).threads, thread)
  need(row !== undefined, `unknown thread: ${thread}`)
  const asked = askingTeam(board, row) !== undefined && MEETING_ASKERS.has(role)
  return resolveThread(board, { thread, agent: asked ? row.opened_by.agent : agent, at })
}

const CHECKIN_KEYS = ['status', 'needs', 'summary']

/** A check-in's structured body, from the check-in vocabulary (devops-meetings.mjs). */
function checkinBody(checkin) {
  const extra = Object.keys(checkin ?? {}).filter(key => !CHECKIN_KEYS.includes(key))
  const only = CHECKIN_KEYS.join(', ')
  need(extra.length === 0, `a check-in carries only ${only}: ${extra.join(', ')}`)
  const check = checkCheckIn(checkin)
  need(check.ok, `a check-in carries status, needs and summary: ${check.errors.join('; ')}`)
  return { status: checkin.status, needs: checkin.needs, summary: checkin.summary.trim() }
}

/** The lead, the BA and the open assignees of a goal: who a check-in must reach. */
function interested(next, goal) {
  const seats = Object.values(next.assignments)
    .filter(w => w.goal === goal && OPEN_WORK_STATES.has(w.state)).map(w => w.agent)
  const lead = teamRowOf(next, goal)?.lead
  const planned = Object.hasOwn(next.allocations, next.goals[goal].sprint)
  return [lead, planned ? goalAnalyst(next, goal) : undefined, ...seats].filter(isAgentId)
}

/** Adds the interested seats to a thread's participants, so it reaches their inboxes. */
/**
 * S-24: a thread opened to one seat, which joins its participants. The thread
 * stays in the board (no clock ticks, no meeting): a circle back is recorded
 * here and not in the schedule.
 */
function addRecipient(next, thread, to) {
  need(isAgentId(to), `not an agent hash: ${to}`)
  const row = next.threads[thread]
  row.to = to
  row.participants = [...new Set([...row.participants, to])]
  return next
}

function addInterested(next, thread, goal) {
  const row = next.threads[thread]
  row.participants = [...new Set([...row.participants, ...interested(next, goal)])]
  return next
}

const TOPIC_CHARS = 60
/** One line for a thread title: no control characters, one space between words. */
const topicOf = (kind, body) => `${kind}: ${body.replace(/\s+/g, ' ').slice(0, TOPIC_CHARS)}`

/** The one gate in front of openThread and replyThread. */
export function commentOn(board, args) {
  const { goal, thread, kind, role, caller, text, checkin, work, at, mint, resolve } = args
  need(Object.hasOwn(ROLE_KINDS, role), `unknown comment role: ${role}`)
  const next = normalizeBoard(board)
  need(thread !== undefined || goal !== undefined, 'a comment needs a goal or a thread')
  const row = thread === undefined ? undefined : onBoard(next.threads, thread)
  const goalId = row === undefined ? goal : row.goal
  need(row === undefined || goal === undefined || goal === row.goal,
    `thread ${thread} belongs to ${row?.goal}, not ${goal}`)
  need(onBoard(next.goals, goalId) !== undefined, `${goalId} is not on the board`)
  const asked = kind ?? row?.kind ?? 'discussion'
  need(ROLE_KINDS[role].includes(asked), `a ${role} does not write ${asked} comments`)
  const sent = asked === 'checkin' ? checkinBody(checkin) : undefined
  const clean = cleanText(text ?? sent?.summary, { max: MAX_COMMENT, what: 'a comment' })
  const agent = SYSTEM_SPEAKERS[role] ?? caller
  const stamped = SYSTEM_SPEAKERS[role] ?? role
  const said = { agent, team: speakerTeam(next, goalId, agent, row), body: clean,
    role: stamped, checkin: sent, at }
  need(resolve !== true || thread !== undefined, 'only a reply on a thread resolves it')
  if (thread === undefined) {
    const route = { to: args.to, needs: args.needs, asker: agent }
    return openedComment(next, { goal, asked, clean, work, said, mint, route })
  }
  const replied = replyThread(next, { thread, ...said, kind: asked })
  const message = replied.threads[thread].messages.at(-1)
  const out = resolve === true ? resolveOn(replied, { thread, agent, role, at }) : replied
  return { board: out, thread, message }
}

const openRowsOf = (board, seat) => Object.values(board.assignments)
  .filter(w => w.agent === seat && OPEN_WORK_STATES.has(w.state)).length

/**
 * Orchestration's routing of a circle back: the seat acting in the job
 * `needs` that holds the least open work, never the asker or a fired seat.
 */
export function routeCircleBack(board, { needs, asker }) {
  need(isJob(needs), `not a team job: ${needs}`)
  const next = normalizeBoard(board)
  const seats = Object.keys(next.seatRoles)
    .filter(seat => next.seatRoles[seat].current === needs && seat !== asker)
    .filter(seat => !isFired(next, seat))
  need(seats.length > 0, `no other seat acts as ${needs}: name the seat with \`to\``)
  const load = seat => openRowsOf(next, seat)
  return seats.sort((a, b) => load(a) - load(b) || a.localeCompare(b))[0]
}

/** Opens a thread for a comment on a goal, with its interested seats and an optional recipient. */
function openedComment(next, { goal, asked, clean, work, said, mint, route = {} }) {
  const opened = openThread(next, { goal, topic: topicOf(asked, clean), kind: asked,
    work, ...said, mint })
  const board2 = addInterested(opened.board, opened.id, goal)
  const routed = route.to === undefined && route.needs !== undefined
  const to = routed ? routeCircleBack(board2, route) : route.to
  if (to !== undefined) addRecipient(board2, opened.id, to)
  if (routed) board2.threads[opened.id].routed = { by: 'orchestration', needs: route.needs }
  return { board: board2, thread: opened.id, message: board2.threads[opened.id].messages[0] }
}

/** The open check-in thread pinned to one work row, if any. */
const checkinFor = (next, work) => Object.entries(next.threads)
  .find(([, t]) => t.kind === 'checkin' && t.work === work && t.state === 'open')?.[0]

/** Orchestration's check-in to the lead: the work row has logged past its budget. */
function overrunCheckIn(board, work, { at, mint }) {
  const row = board.assignments[work]
  const spent = budgetOf(board, work)
  if (checkinFor(board, work) !== undefined) return board
  const summary = `${row.agent} logged ${spent.logged} ${spent.unit} of ${spent.budget.amount}`
  const checkin = { status: 'ok', needs: 'manager', summary: `over budget: ${summary}` }
  return commentOn(board, { goal: row.goal, caller: 'orchestration', role: 'orch',
    kind: 'checkin', checkin, work, at, mint }).board
}

/** The assignee logs hours or points on its work. */
export function logHours(board, { work, agent, hours, points, note, at, mint }) {
  const logged = logWork(board, { work, agent, hours, points, note, at })
  const spent = budgetOf(logged, work)
  if (!spent.over) return { board: logged, ...spent }
  return { board: overrunCheckIn(normalizeBoard(logged), work, { at, mint }), ...spent }
}

/** Work over its budget, as pings for its team's lead (step `budget`). */
export function budgetPings(board, { lead } = {}) {
  const next = normalizeBoard(board)
  return Object.entries(next.assignments)
    .filter(([id]) => budgetOf(next, id).over)
    .map(([work, w]) => ({
      goal: w.goal, work, step: 'budget', lead: teamLead(next, w.team), by: w.agent,
    }))
    .filter(p => lead === undefined || p.lead === lead)
}

/** The team's held meetings of `kind` in the sprint, latest last. */
const heldOf = (board, { sprint, team }, kind) =>
  heldMeetings(board, { sprint, team, kinds: [kind] })

/** Daily: the blockers raised at the team's last daily and work done since it. */
function dailyAgenda(board, where) {
  const last = heldOf(board, where, 'daily').at(-1)
  const since = timeOf(last?.held_at ?? heldOf(board, where, 'planning')[0]?.held_at)
  const done = Object.entries(board.assignments).filter(([, w]) => w.team === where.team
    && w.state === 'done' && timeOf(w.done_at) > since).map(([id]) => id)
  return { blockers: last?.record?.blockers ?? [], done_since: done }
}

/** Refinement: the team's upcoming goals still unsized, and those flagged to split or spike. */
function refinementAgenda(board, { sprint, team }) {
  const row = (board.allocations[sprint]?.teams ?? []).find(t => t.team === team)
  const upcoming = (row?.goals ?? []).filter(g => board.goals[g]?.sprint !== sprint)
  const flagged = heldOf(board, { sprint, team }, 'refinement')
    .flatMap(m => m.record?.items ?? []).filter(i => i.flag !== undefined).map(i => i.goal)
  return { unsized: upcoming.filter(g => board.goals[g]?.points === undefined), flagged }
}

const doneGoals = (board, sprint) =>
  (board.sprints[sprint]?.goals ?? []).filter(g => board.goals[g]?.state === 'done')

/**
 * The items of concern a meeting of `kind` takes up, read off the board
 * (S-10, S-13, S-14). The retro lists the done goals and the team's closed
 * items with their z-scores (actual against estimate).
 */
export function agendaOf(board, { kind, sprint, team }) {
  const next = normalizeBoard(board)
  if (next.sprints[sprint] === undefined) return {}
  const where = { sprint, team }
  const capacity = heldOf(next, where, 'capacity')[0]?.record
  const AGENDA = {
    capacity: () => ({ shared: sharedGoals(next, sprint, team) }),
    planning: () => ({ plan_points: capacity?.plan_points ?? null, backlog:
      refinementAgenda(next, where).unsized }),
    daily: () => dailyAgenda(next, where),
    refinement: () => refinementAgenda(next, where),
    review: () => ({ done: doneGoals(next, sprint) }),
    retro: () => ({ done: doneGoals(next, sprint), ...sprintScoresOf(next, where) }),
  }
  return AGENDA[kind]?.() ?? {}
}
