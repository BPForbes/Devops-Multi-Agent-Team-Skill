import crypto from 'node:crypto'
import path from 'node:path'
import { isAgentId, isGoalId, isItemId, isJob, isTeamId } from './devops-ids.mjs'
import { isWaived, waiverHint } from './devops-gates.mjs'
import {
  HANDOFF_KINDS, isLend, makeHandoffAck, validateHandoff,
} from './devops-handoff.mjs'
import { validateEnvelope } from './devops-envelopes.mjs'
import { CAPACITY_CALENDAR } from './devops-meeting-rules.mjs'
import { hostReviewCommand } from './devops-roles.mjs'
import { need } from './devops-store.mjs'
import { addPointer, authorityOn, helpPointer, pointersOf } from './devops-pointers.mjs'

export { need }

/** The reason only Orchestration may give for a same-team review: the other teams are busy. */
export const BUSY_REASON = 'busy'

export const BOARD_FILE = path.join('devops-skill', 'thoughts', 'non-final', 'board.json')

const FORWARD_JUDGING = new Set(['coder-to-review', 'review-to-qa', 'qa-to-security'])
const JUDGING = new Set([
  ...FORWARD_JUDGING, 'triage', 'review-send-back', 'security-send-back', 'security-signoff',
])
const AUTHORING = new Set(['coder-to-review', 'research-to-coder'])
const REVIEW_KIND = 'coder-to-review'
const SIGNOFF_KIND = 'security-signoff'
/** The host a sign-off row records when the signer's host is not known. */
export const UNKNOWN_HOST = 'unknown'
/** The state of a review request its lead sent back before review. */
const LEAD_SENT_BACK = 'sent_back'
/** The states a review request waits for its lead in: not yet routed, or sent to a seat. */
const LEAD_PENDING = new Set(['unrouted', 'sent'])
/** The kinds the judging seat sends in answer to a review request. */
const REVIEWER_KINDS = new Set(['review-to-qa', 'review-send-back'])
export const LEAD_DECISIONS = Object.freeze(['approve', 'send-back'])
const MAX_LEAD_REASON = 1000
const SEND_BACKS = new Set(
  Object.keys(HANDOFF_KINDS).filter(kind => HANDOFF_KINDS[kind].sendBack))

/** True for a send-back hand-off, or a review request its lead sent back. */
export const isSendBack = h => SEND_BACKS.has(h.payload.kind) || h.state === LEAD_SENT_BACK

export const GOAL_STATES = Object.freeze([
  'backlog', 'ready', 'in_progress', 'review', 'qa', 'security', 'done',
])
const STATE_SET = new Set([...GOAL_STATES, 'blocked'])

const SPRINT_RE = /^sprint-[0-9a-f]{6}$/
const HANDOFF_RE = /^handoff-[0-9a-f]{6}$/

export function emptyBoard() {
  return {
    version: 1,
    sprints: {},
    goals: {},
    handoffs: {},
    blame: [],
    threads: {},
    exceptions: [],
    assignments: {},
    reads: {},
    meetings: {},
    allocations: {},
    reports: {},
    signatures: {},
  }
}

/** True when the client's sign-off is the goal's last signature. */
export const clientSigned = row => row.signoffs?.at(-1)?.step === 'client'

/** Closed only by the client: a policy close still waits on the client's push-ok. */
export const isClosed = row => clientSigned(row) || row.closed?.by === 'client'

/** The goals a board view lists: archived and closed goals stay on the board but are hidden. */
export function activeGoals(board) {
  return Object.entries(normalizeBoard(board).goals)
    .filter(([, goal]) => goal.archived !== true && !isClosed(goal))
}

/** A board saved before blame and threads existed still loads with empty ones. */
export function normalizeBoard(board) {
  return {
    blame: [], threads: {}, exceptions: [], assignments: {}, reads: {},
    meetings: {}, allocations: {}, reports: {}, signatures: {}, seatRoles: {},
    publications: {}, documents: {}, documentRequest: null,
    ...board,
  }
}

/** The stage a seat moves to once its work on a task is done: research hands to coding. */
export const NEXT_JOB = Object.freeze({
  researcher: 'coder', coder: 'reviewer', reviewer: 'qa', qa: 'security',
})

/** The seat's role record: `primary` is the first job it was given, `current` the job it acts in now. */
function setSeatRole(board, agent, patch) {
  const before = board.seatRoles[agent] ?? {}
  board.seatRoles[agent] = {
    primary: before.primary ?? patch.current, history: before.history ?? [], ...before, ...patch,
  }
}

/** Every seat that has held work, with its primary and current role, what it is doing. */
export function roleView(board) {
  return Object.entries(normalizeBoard(board).seatRoles)
    .map(([agent, role]) => ({
      agent, ...role,
      promotions: (role.history ?? []).filter(step => step.from !== step.to).length,
    }))
    .sort((a, b) => a.agent.localeCompare(b.agent))
}

const MINT_TRIES = 16
const HEX_BYTES = 3

export function mintId(prefix, existing, mint) {
  const hex = () => crypto.randomBytes(HEX_BYTES).toString('hex')
  let id = `${prefix}-${(mint ?? hex)()}`
  for (let tries = 0; existing[id] !== undefined; tries += 1) {
    if (tries >= MINT_TRIES) {
      throw new Error(`could not mint a ${prefix} id that is not on the board`)
    }
    id = `${prefix}-${(mint ?? hex)()}`
  }
  return id
}

export const MAX_SPRINT_WEEKS = 4

/**
 * Opens a sprint on the calendar with a capacity meeting before planning
 * (a sprint opened before that has no `calendar` and plans without one).
 * Returns { id, board }.
 */
export function createSprint(board, { name, at, mint, weeks = 1 }) {
  need(typeof name === 'string' && name.trim() !== '', 'a sprint needs a name')
  const runs = Number.isInteger(weeks) && weeks >= 1 && weeks <= MAX_SPRINT_WEEKS
  need(runs, `a sprint runs 1 to ${MAX_SPRINT_WEEKS} weeks`)
  const next = structuredClone(board)
  const id = mintId('sprint', next.sprints, mint)
  need(SPRINT_RE.test(id), 'bad sprint id')
  next.sprints[id] = {
    name: name.trim(), status: 'active', opened: at, weeks, goals: [], calendar: CAPACITY_CALENDAR,
  }
  return { id, board: next }
}

/** Puts a goal from goal memory on the board and in a sprint (or the backlog when sprint is empty). */
/** True when `allocation` lists `goal`, built or judged there. */
const listsGoal = (allocation, goal) => allocation.teams
  .some(t => (t.goals ?? []).includes(goal) || (t.judged_goals ?? []).includes(goal))

/** The open sprint whose allocation lists `goal`, or undefined; it holds the goal. */
export function allocatedSprintOf(board, goal) {
  return Object.entries(board.allocations ?? {})
    .find(([sprint, allocation]) => board.sprints?.[sprint]?.status !== 'closed'
      && listsGoal(allocation, goal))?.[0]
}

/** True when any allocation, open or closed, has listed `goal`: it is done only by sign-off. */
export function everAllocated(board, goal) {
  return Object.values(board.allocations ?? {}).some(allocation => listsGoal(allocation, goal))
}

/** Puts a goal on the board, in its sprint or in the backlog. */
export function addGoal(board, { goal, title, sprint = '', state = 'backlog', at }) {
  need(isGoalId(goal), `not a goal hash: ${goal}`)
  const starts = STATE_SET.has(state) && state !== 'blocked' && state !== 'done'
  need(starts, `bad starting state: ${state}`)
  const allocated = allocatedSprintOf(board, goal)
  need(allocated === undefined || sprint === allocated,
    `${goal} belongs to sprint ${allocated}'s allocation; it stays there`)
  const next = structuredClone(board)
  if (sprint !== '') need(next.sprints[sprint] !== undefined, `unknown sprint: ${sprint}`)
  for (const row of Object.values(next.sprints)) {
    row.goals = row.goals.filter(g => g !== goal)
  }
  if (sprint !== '') next.sprints[sprint].goals.push(goal)
  const existing = next.goals[goal]
  // Keep everything the goal already carries: its authors, team and history.
  next.goals[goal] = {
    ...(existing ?? {}),
    title: title ?? existing?.title ?? goal,
    state: existing?.state ?? state,
    sprint,
    history: [...(existing?.history ?? []), { at, event: existing ? 'moved' : 'added', sprint }],
  }
  return next
}

/** Moves a goal to a new state. */
export function moveGoal(board, { goal, state, at }) {
  need(isGoalId(goal) && board.goals[goal] !== undefined, `goal is not on the board: ${goal}`)
  need(state !== 'done' || !everAllocated(board, goal),
    `${goal} is in a sprint's allocation: only its team lead's sign-off marks it done`)
  need(STATE_SET.has(state), `unknown state: ${state}`)
  const row = board.goals[goal]
  const from = row.state
  const next = structuredClone(board)
  const target = next.goals[goal]
  if (from === 'blocked') {
    need(state === row.blocked_from, `a blocked goal resumes at ${row.blocked_from}, not ${state}`)
  } else if (state === 'blocked') {
    need(from !== 'done',
      `${goal} is done: only a lead's sign-off makes it done, and it stays done`)
    target.blocked_from = from
  } else {
    const forward = GOAL_STATES.indexOf(state) === GOAL_STATES.indexOf(from) + 1
    need(forward, `a goal moves one step at a time: ${from} -> ${state} is not allowed`)
  }
  target.state = state
  target.history.push({ at, event: 'state', from, to: state })
  return next
}

/** Goals on the board that belong to no sprint. */
export function backlogView(board) {
  return Object.entries(normalizeBoard(board).goals)
    .filter(([, g]) => !g.sprint)
    .map(([goal, g]) => ({ goal, title: g.title, state: g.state }))
}

const JUDGE_JOB = Object.freeze({
  'coder-to-review': 'reviewer', 'review-to-qa': 'qa', 'qa-to-security': 'security',
  'triage': 'qa', 'review-send-back': 'reviewer', 'security-send-back': 'security',
  'security-signoff': 'security', 'ba-send-back': 'ba', 'ba-signoff': 'ba',
})

/** Sign-off steps that come after a pipeline stage; a send-back from that stage voids them. */
const SIGNOFFS_AFTER = Object.freeze({
  research: ['peer', 'lead', 'ba', 'ba_final', 'client'],
  coder: ['peer', 'lead', 'ba', 'ba_final', 'client'],
  review: ['peer', 'lead', 'ba', 'ba_final', 'client'],
  qa: ['peer', 'lead', 'ba', 'ba_final', 'client'],
  security: ['peer', 'lead', 'ba', 'ba_final', 'client'],
  ba: ['ba', 'ba_final', 'client'],
  orchestrating: ['ba_final', 'client'],
  human: ['client'],
})

const SEND_BACK_STAGE = Object.freeze({
  'research-send-back': 'coder',
  'review-send-back': 'review',
  triage: 'qa',
  'security-send-back': 'security',
  'ba-send-back': 'ba',
  'human-send-back': 'human',
})

/**
 * Returns the item to the Coder and voids signatures after `stage`.
 * Used by send-backs and by Sprint Review feedback.
 */
export function returnToCoder(next, goal, { by, stage, reason, at }) {
  const target = next.goals[goal]
  const was = target.state
  const drop = new Set(SIGNOFFS_AFTER[stage] ?? SIGNOFFS_AFTER.coder)
  target.signoffs = (target.signoffs ?? []).filter(row => !drop.has(row.step))
  target.reviews = (target.reviews ?? []).filter(row => !drop.has(row.step))
  target.scans = (target.scans ?? []).filter(row => !drop.has(row.step))
  target.pings = (target.pings ?? []).filter(row => !drop.has(row.step))
  if (was !== 'backlog' && was !== 'ready') target.state = 'in_progress'
  delete target.blocked_from
  target.history.push({ at, event: 'returned_to_coder', by, stage, reason, was })
  return next
}

/** Who judges this hand-off's item: team, seat, job and item; team and seat '' if unnamed. */
function judgeOf(payload) {
  const review = { job: JUDGE_JOB[payload.kind] ?? '', item: payload.item }
  const side = FORWARD_JUDGING.has(payload.kind) ? payload.to
    : JUDGING.has(payload.kind) ? payload.from : { team: '', agent: '' }
  return { team: side.team, agent: side.agent, ...review }
}

/** True when the exception was used by this same seat, in this same job, on this same item. */
function sameReview(e, judge) {
  return judge.agent !== '' && e.judge === judge.agent && e.job === judge.job
    && (e.item === undefined || judge.item === undefined || e.item === judge.item)
}

/** The exception that lets `judge` judge `goal`: an unused one, or the one this review used. */
function exceptionFor(board, goal, judge) {
  if (judge.team === '') return undefined
  return normalizeBoard(board).exceptions
    .find(e => e.goal === goal && e.team === judge.team && (!e.used_at || sameReview(e, judge)))
}

export function isExempt(board, goal, judge) {
  return exceptionFor(board, goal, judge) !== undefined
}

/** Binds the exception, in `next`, to one review. */
function useException(next, goal, judge, { at, by }) {
  if (judge.agent === '' || !(next.goals[goal]?.authors ?? []).includes(judge.team)) return
  const row = exceptionFor(next, goal, judge)
  if (row === undefined) return
  if (!row.used_at) {
    Object.assign(row, { used_at: at, used_by: by, judge: judge.agent, job: judge.job })
  }
  if (row.used_by === undefined) row.used_by = by
  if (row.item === undefined && judge.item !== undefined) row.item = judge.item
}

/**
 * The board with a row that lets one seat of an authoring team judge
 * `goal` in `job` because no other team can. The row is an exception already
 * bound to that seat and job, so no other seat can use it.
 */
export function recordFallback(board, { goal, job, team, agent, reason, at }) {
  const next = normalizeBoard(structuredClone(board))
  next.exceptions.push({
    goal, team, reason, at, fallback: true, judge: agent, job, used_at: at,
  })
  return next
}

/** True when a fallback row names this seat of `team` as judge of `goal` in `job`. */
export const isFallbackJudge = (board, goal, { agent, team, job }) =>
  (board.exceptions ?? []).some(row => row.fallback === true && row.goal === goal
    && row.team === team && row.judge === agent && row.job === job)

/** The board after `fallback` recorded the receiving judge where the rule needs it. */
function withReceiver(board, payload, judge, { at, fallback }) {
  if (typeof fallback !== 'function' || !FORWARD_JUDGING.has(payload.kind)) return board
  return judge.agent === '' ? board : fallback(board, { goal: payload.goal, ...judge, at })
}

/** Refuses a judge from a team that authored this goal, unless Orchestration allowed it. */
function assertIndependent(board, payload, judge) {
  if (judge.team === '' || isExempt(board, payload.goal, judge)) return
  const authors = normalizeBoard(board).goals[payload.goal]?.authors ?? []
  need(
    !authors.includes(judge.team),
    `team ${judge.team} authored this goal: another team must judge it, `
      + 'unless Orchestration allows it',
  )
}

/**
 * The goal's hand-offs as [id, row] since its latest review request, that
 * request first; every one when the goal has none. Both read only the
 * hand-offs since the goal's last reopening (`goalHandoffEntries`).
 */
export function sinceResend(board, goal) {
  const mine = goalHandoffEntries(board, goal)
  return mine.slice(Math.max(0, mine.findLastIndex(([, h]) => h.payload.kind === REVIEW_KIND)))
}

/** The ids of the goal's send-backs still open: not closed, no coder-to-review sent after. */
export function openSendBacks(board, goal) {
  return sinceResend(board, goal)
    .filter(([, h]) => isSendBack(h) && h.state !== 'done')
    .map(([id]) => id)
}

/** The judging kinds a hand-off's sender judged by sending. */
const JUDGED_BY_SENDER = new Set([
  'triage', 'review-send-back', 'security-send-back', 'security-signoff',
])

/** What each seat did on the goal: work rows in any state, handoffs and listed authors. */
export function stakesOn(board, goal) {
  const b = normalizeBoard(board)
  const fromRows = Object.values(b.assignments).filter(row => row.goal === goal)
    .map(row => ({
      agent: row.agent, coded: row.job === 'coder', judged: JUDGING_JOBS.has(row.job),
    }))
  const sent = Object.values(b.handoffs).map(h => h.payload).filter(p => p?.goal === goal)
    .flatMap(p => [
      {
        agent: p.from?.agent, coded: AUTHORING.has(p.kind),
        judged: JUDGED_BY_SENDER.has(p.kind),
      },
      { agent: p.to?.agent, coded: false, judged: FORWARD_JUDGING.has(p.kind) },
    ])
  const listed = listedAuthors(b, goal).map(agent => ({ agent, coded: true }))
  return [...fromRows, ...sent, ...listed].filter(entry => entry.agent)
}

/** True when `stakes` show the seat did `kind` (`coded` or `judged`). */
export const didAs = (stakes, seat, kind) =>
  stakes.some(entry => entry.agent === seat && entry[kind])

/** True when the seat judged the goal in any state or by handoff. */
export const judgedBefore = (board, seat, goal) => didAs(stakesOn(board, goal), seat, 'judged')

/** Lists a seat and its team as authors of `goal` on the board `next`. */
export function addAuthor(next, goal, { agent, team }) {
  const row = next.goals[goal]
  row.authors = [...new Set([...(row.authors ?? []), team])]
  row.author_agents = [...new Set([...listedAuthors(next, goal), agent])]
}

/** The seats the goal lists as its authors (`author_agents`), [] when none. */
export function listedAuthors(board, goal) {
  const named = board.goals?.[goal]?.author_agents
  return Array.isArray(named) ? named : []
}

/**
 * The seats that wrote a goal's work: each listed author, each authoring
 * sender, a researcher's coder, and every seat given a coder row on the goal,
 * in any state.
 */
export function goalAuthors(board, goal) {
  const ever = Object.values(board.handoffs ?? {}).filter(h => h.payload.goal === goal)
  const coders = Object.values(board.assignments ?? {})
    .filter(w => w.goal === goal && w.job === 'coder').map(w => w.agent)
  const sent = ever.filter(h => AUTHORING.has(h.payload.kind)).flatMap(h => [
    h.payload.from?.agent, ...(h.payload.kind === 'research-to-coder' ? [h.payload.to?.agent] : []),
  ])
  return new Set([...listedAuthors(board, goal), ...coders, ...sent])
}

/** Records a send-back's blame on the board and `sent_back` in the goal's history. */
export function recordBlame(next, { at, goal, item, kind, blamed, by, reason, handoff }) {
  next.blame.push({ at, goal, item, kind, blamed, by, reason, handoff })
  next.goals[goal].history.push({ at, event: 'sent_back', by, blamed: blamed.agent, handoff })
}

/** The way out when no seat of a team is free of its own goal `goal`. */
export const lendHint = goal => 'Orchestration lends the team a seat that did not write it: '
  + `duty_run with signer ${goal} (/devops duty --signer ${goal})`

/** True when the board lends `seat` to `team` for `goal` right now (a live temporary row). */
export function lentTo(board, seat, team, goal) {
  const work = board.seatRoles?.[seat]?.temporary?.work
  const row = work === undefined ? undefined : board.assignments?.[work]
  return row !== undefined && row.team === team && row.goal === goal
    && OPEN_WORK_STATES.has(row.state)
}

/** The seats of `row.team` that did not write the work, `except` left out. */
export function freeMembers(board, row, { authors, except = [] }) {
  return [...teamSeats(board, row.team)]
    .filter(seat => !authors.has(seat) && !except.includes(seat))
}

/**
 * Refuses `by` as a member of `row.team` looking at work that `authors`
 * wrote; `except` are seats that may not take this step. With no free seat
 * the refusal names the lend path, since no author signs its own work.
 */
export function checkMember(board, row, { by, team, members, authors, what, except }) {
  need(isAgentId(by) && (team === undefined || team === row.team),
    `${by} acts here as a seat of ${row.team}`)
  need(teamSeats(board, row.team).has(by), `${by} holds no assignment on ${row.team}`)
  need(members === undefined || members.includes(by) || lentTo(board, by, row.team, what),
    `${by} is not a member of ${row.team}`)
  need(!judgedBefore(board, by, what), `${by} judged ${what}: it cannot also sign for its team`)
  need(freeMembers(board, row, { authors, except }).length > 0,
    `no seat of ${row.team} is free of ${what}: ${lendHint(what)}`)
  need(!authors.has(by), `${by} wrote ${what}; another member looks at it`)
}

/**
 * Refuses `by` acting for `row.team`'s lead on `what`: the lead, or another
 * member (checkMember) when the lead wrote it. True when the lead acts.
 */
export function checkLeadOrMember(board, row, { by, team, members, authors, what, verb, except }) {
  if (authors.has(row.lead)) {
    checkMember(board, row, { by, team, members, authors, what, except })
    return false
  }
  need(by === row.lead, `only ${row.team}'s lead (${row.lead}) ${verb} ${what}`)
  return true
}

/**
 * Hand-offs for `goal` as [id, row] since its last return to the backlog or
 * reopening. A seat lend moves a seat, not the item, so it is never one.
 */
export function goalHandoffEntries(board, goal) {
  return Object.entries(board.handoffs ?? {})
    .slice(board.goals[goal]?.judged_from ?? 0)
    .filter(([, h]) => h.payload.goal === goal && !isLend(h))
}

/** Hand-offs for `goal` since its last return to the backlog or reopening. */
export function goalHandoffs(board, goal) {
  return goalHandoffEntries(board, goal).map(([, h]) => h)
}

/** The hand-offs in `list` after its last send-back. */
export const afterSendBack = list => list.slice(list.findLastIndex(isSendBack) + 1)

/** Hand-offs for `goal` since its last send-back or return to the backlog. */
export function handoffsSince(board, goal) {
  return afterSendBack(goalHandoffs(board, goal))
}

/** Refuses a judge's non-pass verdict that sent nothing back to the coder (16.31). */
function checkSentBack(board, payload, waivers) {
  if (payload.kind !== 'security-signoff' || payload.result !== 'blocked') return
  const { goal } = payload
  const sprint = board.goals[goal].sprint
  const team = board.allocations?.[sprint]?.teams?.find(t => (t.goals ?? []).includes(goal))?.team
  if (isWaived(waivers, { sprint, teams: team, gate: 'sendback' })) return
  need(openSendBacks(board, goal).length > 0,
    `a blocked Security sign-off on ${goal} needs a security-send-back to the coder first`
      + waiverHint(team ?? 'TEAM', sprint || 'SPRINT', 'sendback'))
}

/**
 * Refuses a receiving seat that was ever given other work than judging on the
 * goal, or holds open work on it in any job but the one this hand-off gives
 * it: its own judging row is what the hand-off delivers (16.35).
 */
function assertNoWorkOn(board, payload) {
  const seat = payload.to?.agent ?? ''
  if (!FORWARD_JUDGING.has(payload.kind) || seat === '') return
  const busy = holdsOpenWork(board, seat, payload.goal, JUDGE_JOB[payload.kind])
  need(!busy, `${seat} holds open work on ${payload.goal}: `
    + 'a seat with work on a goal cannot review it')
  need(!wasAssigned(board, seat, payload.goal), `${seat} was assigned work on ${payload.goal}: `
    + 'a seat never reviews a goal it was assigned')
}

/** The kinds that pass a goal on after review: each needs its latest request reviewed. */
const AFTER_REVIEW = new Set(['qa-to-security', 'security-signoff'])

/**
 * The reason the goal's latest review request still holds QA, Security and
 * the done step, or undefined when it does not or the goal has none: it must be
 * decided by its team (lead_ok, or sent straight to a seat of that team) and
 * have a review-to-qa after it (16.37).
 */
export function reviewGap(board, goal) {
  const [latest, ...after] = sinceResend(board, goal)
  if (latest === undefined || latest[1].payload.kind !== REVIEW_KIND) return undefined
  const [id, row] = latest
  if (row.state === LEAD_SENT_BACK) return `review request ${id} was sent back by its team lead`
  const to = row.payload.to?.agent ?? ''
  const decided = row.lead_ok !== undefined || (to !== '' && !otherTeam(board, row, to))
  if (!decided) return `review request ${id} waits for its team lead's decision`
  const reviewed = after.some(([, h]) => h.payload.kind === 'review-to-qa')
  return reviewed ? undefined : `review request ${id} has no review-to-qa after it`
}

/** Refuses QA's or Security's step while the latest review request is not reviewed. */
function checkReviewed(board, payload) {
  if (!AFTER_REVIEW.has(payload.kind)) return
  const gap = reviewGap(board, payload.goal)
  need(gap === undefined, `${payload.kind} on ${payload.goal} is refused: ${gap}`)
}

/**
 * Refuses a Security sign-off before QA passed the item to the signer: a
 * qa-to-security for the same item, to the signer or its team, since the
 * latest review request.
 */
function checkQaPassed(board, payload) {
  if (payload.kind !== 'security-signoff') return
  const passed = sinceResend(board, payload.goal).some(([, h]) =>
    h.payload.kind === 'qa-to-security' && h.payload.item === payload.item
    && (h.payload.to.agent === payload.from.agent || h.payload.to.team === payload.from.team))
  need(passed, `Security signs ${payload.item} off only after QA hands it to Security`)
}

/** Teams named on any allocation, plus any extra hashes the caller knows. */
function knownTeamsOf(board, extra) {
  const named = new Set(extra ?? [])
  for (const allocation of Object.values(board.allocations ?? {})) {
    for (const row of allocation.teams ?? []) named.add(row.team)
  }
  return named
}

/** Refuses a named `to.team` that is not on the plan or the caller's list. */
function checkKnownTeam(board, payload, knownTeams) {
  const team = payload.to?.team
  if (!team) return
  const known = knownTeamsOf(board, knownTeams)
  if (known.size === 0) return
  need(known.has(team), `unknown team: ${team}`)
}

/** Research is the first stage of every item: the Coder's review request waits for it. */
function checkResearched(board, payload) {
  if (payload.kind !== 'coder-to-review') return
  const researched = goalHandoffs(board, payload.goal)
    .some(h => h.payload.kind === 'research-to-coder' && h.payload.item === payload.item)
  need(researched,
    `${payload.item} starts at research: research-to-coder comes before coder-to-review`)
}

/** True when research through a clear security sign-off has passed this goal. */
export function pipelinePassed(board, goal) {
  const rows = goalHandoffs(board, goal)
  const kinds = new Set(rows.map(h => h.payload.kind))
  return kinds.has('research-to-coder') && kinds.has('review-to-qa')
    && kinds.has('qa-to-security')
    && rows.some(h => h.payload.kind === 'security-signoff' && h.payload.result === 'clear')
}

/** The BA pass waits for a clear security sign-off on the same item. */
function checkBaPass(board, payload) {
  if (payload.kind !== 'ba-signoff' && payload.kind !== 'ba-send-back') return
  const cleared = goalHandoffs(board, payload.goal).some(h =>
    h.payload.kind === 'security-signoff' && h.payload.result === 'clear'
    && h.payload.item === payload.item)
  need(cleared, `${payload.kind} on ${payload.item} waits for a clear security-signoff`)
}

/**
 * The human step is last: agents never give it, and it waits for every earlier
 * role, the BA's two signatures, and a passed Sprint Review.
 */
function checkHumanStep(board, payload) {
  if (payload.kind !== 'human-signoff' && payload.kind !== 'human-send-back') return
  need(payload.from?.agent === 'client', 'agents never give the human push-ok')
  const target = board.goals[payload.goal]
  need(target?.sprint_review !== undefined,
    `${payload.goal} has not passed a Sprint Review: the human step is refused`)
  const signed = new Set((target.signoffs ?? []).map(s => s.step))
  need(signed.has('ba') && signed.has('ba_final'),
    `${payload.goal} needs the BA's two signatures before the human step`)
  need(pipelinePassed(board, payload.goal),
    `${payload.goal} has not passed research through security`)
}

/** Refuses a hand-off whose earlier stages are not passed, or one send-back too many. */
function checkStages(board, payload, waivers) {
  checkReviewed(board, payload)
  checkQaPassed(board, payload)
  checkResearched(board, payload)
  checkBaPass(board, payload)
  checkHumanStep(board, payload)
  checkReviewDecided(board, payload)
  checkSentBack(board, payload, waivers)
}

/** Refuses a hand-off with a bad judge, shape, team or stage. */
function checkSend(board, { payload, waivers, host, knownTeams }, judge) {
  assertIndependent(board, payload, judge)
  assertNoWorkOn(board, payload)
  const allowSameTeam = isExempt(board, payload.goal, judge)
  const reviewCommand = host === undefined ? undefined : hostReviewCommand(host)
  const check = validateHandoff(payload, { allowSameTeam, reviewCommand })
  need(check.ok, `handoff refused: ${check.errors.join('; ')}`)
  checkKnownTeam(board, payload, knownTeams)
  checkStages(board, payload, waivers)
}

/** What hand-off `id` changes on its goal in `next`: a send-back, the blame. */
function applyToGoal(next, payload, { id, caller, at }) {
  const stage = SEND_BACK_STAGE[payload.kind]
  if (stage !== undefined && HANDOFF_KINDS[payload.kind]?.to === 'coder') {
    returnToCoder(next, payload.goal, { by: caller, stage, reason: payload.reason, at })
  }
  if (payload.blame) {
    recordBlame(next, {
      at, goal: payload.goal, item: payload.item, kind: payload.kind,
      blamed: payload.blame, by: caller, reason: payload.reason, handoff: id,
    })
  }
}

/**
 * Accepts a handoff from the seat that signed it; `host` is the signer's
 * (16.37) and `fallback` the server's same-team rule (withFallback in duty).
 */
export function sendHandoff(given, args) {
  const { payload, caller, at, mint, host, fallback } = args
  need(caller === payload.from.agent, 'only the sending seat can send its handoff')
  need(
    !JUDGING.has(payload.kind) || payload.to.agent !== payload.from.agent,
    'a seat cannot hand judging work to itself',
  )
  need(given.goals[payload.goal] !== undefined, `goal is not on the board: ${payload.goal}`)
  const judge = judgeOf(payload)
  const board = withReceiver(given, payload, judge, { at, fallback })
  checkSend(board, args, judge)
  const next = normalizeBoard(structuredClone(board))
  if (AUTHORING.has(payload.kind)) addAuthor(next, payload.goal, payload.from)
  const id = mintId('handoff', next.handoffs, mint)
  need(HANDOFF_RE.test(id), 'bad handoff id')
  useException(next, payload.goal, judge, { at, by: id })
  applyToGoal(next, payload, { id, caller, at })
  next.handoffs[id] = {
    payload,
    state: payload.to.agent === '' ? 'unrouted' : 'sent',
    sent_at: at,
    ack_at: null,
    done_at: null,
    ...(payload.kind === SIGNOFF_KIND ? { host: host ?? UNKNOWN_HOST } : {}),
  }
  return { id, board: next }
}

/** Refuses acting on a review request its team lead has not approved (16.37). */
function checkLeadOk(row, id) {
  need(row.state !== LEAD_SENT_BACK,
    `handoff ${id} was sent back by its team lead: the coder sends a new review request`)
  need(row.payload.kind !== REVIEW_KIND || row.lead_ok !== undefined,
    `handoff ${id} waits for its team lead's decision (handoff_lead_decide)`)
}

/** True when a review request still waits for its own team's decision. */
const awaitsLead = h => h.payload.kind === REVIEW_KIND && h.lead_ok === undefined
  && LEAD_PENDING.has(h.state)

/** True when the board puts `seat` on no seat of the team that sent row `h`. */
const otherTeam = (board, h, seat) => !teamSeats(board, h.payload.from.team).has(seat)

/**
 * Refuses a judging seat on another team acting on the goal's latest review
 * request, routed or sent straight to it, before its lead approved it.
 */
function checkReviewDecided(board, payload) {
  if (!REVIEWER_KINDS.has(payload.kind)) return
  const [latest] = sinceResend(board, payload.goal)
  if (latest === undefined || latest[1].payload.kind !== REVIEW_KIND) return
  if (otherTeam(board, latest[1], payload.from.agent)) checkLeadOk(latest[1], latest[0])
}

/**
 * Refuses a judging seat that may not judge the goal (16.37): `mayJudge` is
 * the duty predicate the caller passes in, under a same-team allowance too.
 */
function assertMayJudge(board, payload, judge, mayJudge) {
  if (typeof mayJudge !== 'function' || !FORWARD_JUDGING.has(payload.kind)) return
  const exempt = isExempt(board, payload.goal, judge)
  need(mayJudge(board, judge.agent, payload.goal, { exempt, team: judge.team }) === true,
    `${judge.agent} may not judge ${payload.goal}: it worked on it or its team wrote it`)
}

/** The orchestrator picks the receiving seat for an unrouted handoff. */
export function routeHandoff(given, { id, agent, team, at, mayJudge, knownTeams, fallback }) {
  let board = given
  need(board.handoffs[id] !== undefined, `unknown handoff: ${id}`)
  checkLeadOk(board.handoffs[id], id)
  checkLatestRequest(board, id)
  need(board.handoffs[id].state === 'unrouted', `handoff ${id} is already routed`)
  need(isAgentId(agent), `not an agent hash: ${agent}`)
  need(isTeamId(team), `not a team hash: ${team}`)
  const payload = structuredClone(board.handoffs[id].payload)
  payload.to.agent = agent
  payload.to.team = team
  need(payload.to.agent !== payload.from.agent, 'a seat cannot hand judging work to itself')
  const judge = judgeOf(payload)
  board = withReceiver(board, payload, judge, { at, fallback })
  assertIndependent(board, payload, judge)
  assertNoWorkOn(board, payload)
  assertMayJudge(board, payload, judge, mayJudge)
  const check = validateHandoff(payload, { allowSameTeam: isExempt(board, payload.goal, judge) })
  need(check.ok, `handoff refused: ${check.errors.join('; ')}`)
  checkKnownTeam(board, payload, knownTeams)
  const next = normalizeBoard(structuredClone(board))
  useException(next, payload.goal, judge, { at, by: id })
  next.handoffs[id].payload = payload
  next.handoffs[id].payload.to.agent = agent
  next.handoffs[id].state = 'sent'
  next.handoffs[id].sent_at = at
  return next
}

/** Refuses a review request a newer one for the same goal replaced. */
function checkLatestRequest(board, id) {
  const row = board.handoffs[id]
  if (row.payload.kind !== REVIEW_KIND) return
  need(sinceResend(board, row.payload.goal)[0]?.[0] === id,
    `handoff ${id} was replaced by a newer review request for ${row.payload.goal}`)
}

/** The seats that decide a review request for its team: the lead, else non-author members. */
function leadDeciders(board, payload) {
  const lead = teamLead(board, payload.from.team)
  const authors = goalAuthors(board, payload.goal)
  if (lead !== undefined && !authors.has(lead)) return [lead]
  return freeMembers(board, { team: payload.from.team }, { authors })
}

/**
 * True when the seat should read hand-off `id`: it decides it, its sender was
 * sent back, or it is the addressee and no lead decision holds it back.
 */
function readsHandoff(board, agent, [id, h]) {
  if (h.state === 'done') return false
  if (h.payload.kind === REVIEW_KIND && h.state === LEAD_SENT_BACK) {
    return h.payload.from.agent === agent && openSendBacks(board, h.payload.goal).includes(id)
  }
  const waiting = awaitsLead(h)
  const latest = sinceResend(board, h.payload.goal)[0]?.[0] === id
  if (waiting && latest && leadDeciders(board, h.payload).includes(agent)) return true
  if (h.payload.to.agent !== agent) return false
  return !waiting || !otherTeam(board, h, agent)
}

/** The handoffs a seat should read: addressed to it and not done, or waiting on it as lead. */
export function inboxFor(board, agent) {
  return Object.entries(board.handoffs)
    .filter(entry => readsHandoff(board, agent, entry))
    .map(([id, h]) => ({
      id, state: h.state, payload: h.payload,
      ...(h.lead_sent_back === undefined ? {} : { lead_sent_back: h.lead_sent_back }),
    }))
}

/**
 * The owning team's decision on the goal's latest review request, unrouted
 * or sent to a seat, before any other team reviews it (16.37): its lead, or
 * another member when the lead wrote the goal, approves it or sends it back
 * to the coder with a reason. When every seat wrote the goal, a seat
 * Orchestration lends the team decides; no author decides its own work.
 */
export function leadReviewDecision(board, { id, by, team, members, decision, reason, at }) {
  const row = board.handoffs?.[id]
  need(row !== undefined, `unknown handoff: ${id}`)
  need(row.payload.kind === REVIEW_KIND, `handoff ${id} is not a review request`)
  need(awaitsLead(row), `handoff ${id} is not waiting for its team lead's decision`)
  checkLatestRequest(board, id)
  need(LEAD_DECISIONS.includes(decision), `the decision is ${LEAD_DECISIONS.join(' or ')}`)
  const { payload } = row
  const lead = teamLead(board, payload.from.team)
  need(lead !== undefined, `${payload.from.team} has no lead on the board's allocation`)
  const next = normalizeBoard(structuredClone(board))
  checkLeadOrMember(next, { team: payload.from.team, lead }, {
    by, team, members, authors: goalAuthors(next, payload.goal), what: payload.goal,
    verb: 'decides on',
  })
  const said = cleanText(reason, { max: MAX_LEAD_REASON, what: 'the reason' })
  const goal = next.goals[payload.goal]
  if (decision === 'approve') {
    next.handoffs[id].lead_ok = { by, at, ...(said === '' ? {} : { reason: said }) }
    goal.history.push({ at, event: 'lead_approved', by, handoff: id })
    return next
  }
  need(said !== '', 'a send-back says why: the feedback for the coder')
  const sentBack = { by, at, reason: said }
  Object.assign(next.handoffs[id], { state: LEAD_SENT_BACK, lead_sent_back: sentBack })
  recordBlame(next, {
    at, goal: payload.goal, item: payload.item, kind: 'lead-send-back',
    blamed: { agent: payload.from.agent, team: payload.from.team }, by, reason: said, handoff: id,
  })
  return next
}

/** Ack envelope id from the hand-off id: `handoff-abc123` -> `ack-abc123`. */
const ackIdOf = id => `ack-${String(id).slice(-6)}`

/** The addressee acknowledges a handoff it has read. */
export function ackHandoff(board, { id, agent, at, role, team, tick }) {
  const row = board.handoffs[id]
  need(row !== undefined, `unknown handoff: ${id}`)
  need(row.payload.to.agent === agent, 'only the addressee can acknowledge a handoff')
  if (otherTeam(board, row, agent)) checkLeadOk(row, id)
  need(row.state === 'sent', `handoff ${id} is ${row.state}, not sent`)
  const envelope = makeHandoffAck({
    id: ackIdOf(id), agent, team: team ?? row.payload.to.team,
    role, job: row.payload.to.job, tick, handoffId: id,
  })
  const checked = validateEnvelope(envelope)
  need(checked.ok, `ack refused: ${checked.errors.join('; ')}`)
  const next = structuredClone(board)
  next.handoffs[id].state = 'acked'
  next.handoffs[id].ack_at = at
  next.handoffs[id].ack = envelope
  return next
}

/** The addressee marks a handoff done once its work is finished. */
export function closeHandoff(board, { id, agent, at }) {
  const row = board.handoffs[id]
  need(row !== undefined, `unknown handoff: ${id}`)
  need(row.payload.to.agent === agent, 'only the addressee can close a handoff')
  need(row.state === 'acked', `handoff ${id} must be acknowledged before it is closed`)
  const next = structuredClone(board)
  next.handoffs[id].state = 'done'
  next.handoffs[id].done_at = at
  return next
}

/** A sprint's goals with their states, for a board view. */
export function sprintView(board, sprint) {
  need(board.sprints[sprint] !== undefined, `unknown sprint: ${sprint}`)
  return board.sprints[sprint].goals.map(goal => ({
    goal,
    title: board.goals[goal].title,
    state: board.goals[goal].state,
  }))
}

/** Blame entries for a goal, or for every goal when none is given. */
export function blameFor(board, { goal } = {}) {
  const entries = normalizeBoard(board).blame
  return goal === undefined ? entries : entries.filter(entry => entry.goal === goal)
}

export const THREAD_KINDS = Object.freeze(['discussion', 'checkin', 'bug', 'repro', 'review'])

export const SYSTEM_SPEAKERS = Object.freeze({ orch: 'orchestration', client: 'client' })

/** Who may speak: a seat hash, or Orchestration or the client when the stamped role is that name. */
const isSpeaker = (agent, role) => isAgentId(agent)
  || (Object.values(SYSTEM_SPEAKERS).includes(agent) && role === agent)

/** One thread message; `role` is stamped by the caller's gate, never typed by the speaker. */
function messageOf({ agent, team, at, body, role, kind, checkin }) {
  return {
    agent, team, at, body: body.trim(),
    ...(role === undefined ? {} : { role }),
    ...(kind === undefined ? {} : { kind }),
    ...(checkin === undefined ? {} : { checkin }),
  }
}

/** Opens a virtual PR thread on a goal, or on one of its items when `item` is given: a question. */
export function openThread(board, { goal, item, topic, agent, team, body, at, mint, ...more }) {
  need(board.goals[goal] !== undefined, `goal is not on the board: ${goal}`)
  need(item === undefined || isItemId(item), `not an item hash: ${item}`)
  need(String(topic ?? '').trim() !== '', 'a thread needs a topic')
  need(String(body ?? '').trim() !== '', 'a thread needs a first message')
  need(isSpeaker(agent, more.role), `not an agent hash: ${agent}`)
  need(isTeamId(team), `not a team hash: ${team}`)
  const kind = more.kind ?? 'discussion'
  need(THREAD_KINDS.includes(kind), `thread kind is one of ${THREAD_KINDS.join(', ')}`)
  const pinned = more.work === undefined || board.assignments?.[more.work]?.goal === goal
  need(pinned, `work ${more.work} is not work on ${goal}`)
  const next = normalizeBoard(structuredClone(board))
  const id = mintId('thread', next.threads, mint)
  const participants = [...new Set([agent, ...listedAuthors(next, goal)])]
    .filter(isAgentId)
  next.threads[id] = {
    goal,
    ...(item === undefined ? {} : { item }),
    ...(more.work === undefined ? {} : { work: more.work }),
    kind,
    topic: topic.trim(),
    state: 'open',
    opened_by: { agent, team },
    opened_at: at,
    participants,
    messages: [messageOf({ agent, team, at, body, kind, role: more.role, checkin: more.checkin })],
  }
  next.reads[agent] = { ...(next.reads[agent] ?? {}), [id]: 1 }
  return { id, board: next }
}

/** Any seat may reply to an open thread; `commentOn` (devops-scrum.mjs) gates who does. */
export function replyThread(board, { thread, agent, team, body, at, ...more }) {
  const row = normalizeBoard(board).threads[thread]
  need(row !== undefined, `unknown thread: ${thread}`)
  need(row.state === 'open', `thread ${thread} is resolved`)
  need(String(body ?? '').trim() !== '', 'a reply needs a message')
  need(isSpeaker(agent, more.role), `not an agent hash: ${agent}`)
  need(isTeamId(team), `not a team hash: ${team}`)
  need(more.kind === undefined || THREAD_KINDS.includes(more.kind), 'unknown thread kind')
  const next = normalizeBoard(structuredClone(board))
  const row2 = next.threads[thread]
  row2.messages.push(messageOf({ agent, team, at, body, ...more }))
  row2.participants = [...new Set([...row2.participants, agent])].filter(isAgentId)
  next.reads[agent] = { ...(next.reads[agent] ?? {}), [thread]: row2.messages.length }
  return next
}

/** The seat has read a thread up to its latest message. */
export function markThreadRead(board, { thread, agent }) {
  const row = normalizeBoard(board).threads[thread]
  need(row !== undefined, `unknown thread: ${thread}`)
  need(row.participants.includes(agent), 'only a participant can read a thread')
  const next = normalizeBoard(structuredClone(board))
  next.reads[agent] = { ...(next.reads[agent] ?? {}), [thread]: row.messages.length }
  return next
}

/** Open threads this seat takes part in that have messages it has not read. */
export function unreadThreads(board, agent) {
  const b = normalizeBoard(board)
  return Object.entries(b.threads)
    .filter(([id, t]) => t.state === 'open' && t.participants.includes(agent)
      && t.messages.length > (b.reads[agent]?.[id] ?? 0))
    .map(([id, t]) => {
      const seen = b.reads[agent]?.[id] ?? 0
      return { id, goal: t.goal, topic: t.topic, unread: t.messages.length - seen }
    })
}

/** The seat that opened a thread resolves it. */
function mayResolve(board, row, agent) {
  if (row.opened_by.agent === agent) return true
  const overrun = row.work !== undefined && row.opened_by.agent === 'orchestration'
  return overrun && teamRowOf(board, row.goal)?.lead === agent
}

export function resolveThread(board, { thread, agent, at }) {
  const row = normalizeBoard(board).threads[thread]
  need(row !== undefined, `unknown thread: ${thread}`)
  need(mayResolve(board, row, agent), 'only the seat that opened a thread can resolve it')
  need(row.state === 'open', `thread ${thread} is already resolved`)
  const next = normalizeBoard(structuredClone(board))
  next.threads[thread].state = 'resolved'
  next.threads[thread].resolved_at = at
  return next
}

/** The threads on a goal, or on every goal when none is given. */
export function threadsFor(board, { goal } = {}) {
  return Object.entries(normalizeBoard(board).threads)
    .filter(([, t]) => goal === undefined || t.goal === goal)
    .map(([id, t]) => ({ id, ...t }))
}

/**
 * Orchestration allows one same-team review: `team` may judge `goal` even though it authored it.
 * Only `by: 'orchestration'` may give the BUSY_REASON.
 */
export function allowSameTeam(board, { goal, team, reason, by, at }) {
  need(board.goals[goal] !== undefined, `goal is not on the board: ${goal}`)
  need(isTeamId(team), `not a team hash: ${team}`)
  const why = String(reason ?? '').trim()
  need(why !== '', 'a same-team review needs a reason')
  need(why !== BUSY_REASON || by === 'orchestration',
    'only Orchestration may declare a team busy')
  const next = normalizeBoard(structuredClone(board))
  next.exceptions.push({ goal, team, reason: why, at })
  return next
}

export const JUDGING_JOBS = new Set(['reviewer', 'qa', 'security'])

export const OPEN_WORK_STATES = new Set(['assigned', 'accepted'])
/** Open work, and work held for the Business Analyst. */
export const LIVE_WORK_STATES = new Set([...OPEN_WORK_STATES, 'held'])

export const OPEN_WORK_LIMIT = 3

const BRIEF_KEYS = Object.freeze(['objective', 'output', 'tools', 'boundaries'])

/** The delegation brief as stored: its known keys, trimmed; undefined when none is given. */
function briefOf(brief) {
  if (brief === undefined) return undefined
  need(brief !== null && typeof brief === 'object' && !Array.isArray(brief),
    'a brief is an object: { objective, output, tools, boundaries }')
  const unknown = Object.keys(brief).find(key => !BRIEF_KEYS.includes(key))
  need(unknown === undefined, `a brief has no ${unknown}`)
  const kept = BRIEF_KEYS.filter(key => brief[key] !== undefined)
    .map(key => [key, String(brief[key]).trim()])
  need(kept.every(([, value]) => value !== ''), 'a brief entry is not empty')
  const stored = Object.fromEntries(kept)
  need(stored.objective !== undefined && stored.output !== undefined,
    'a brief needs an objective and an output')
  return stored
}

/**
 * With seat tokens on, a seat another team holds does this team's work only
 * under a live help pointer; returns that pointer's id.
 */
function sharedUnder(board, { agent, team, job, lent }) {
  if (!authorityOn(board) || lent || JUDGING_JOBS.has(job)) return undefined
  const own = Object.fromEntries(Object.entries(board.assignments ?? {})
    .filter(([, row]) => row.pointer === undefined))
  const teams = Object.values(board.allocations ?? {}).flatMap(a => a.teams ?? [])
  const homes = [...new Set(teams.map(row => row.team))]
    .filter(id => teamSeats({ ...board, assignments: own }, id).has(agent))
  if (homes.length === 0 || homes.includes(team)) return undefined
  const found = helpPointer(board, { seat: agent, team })
  need(found !== undefined,
    `${agent} is on ${homes[0]}: the ${team} lead opens a help pointer for it first`)
  return found
}

/** A judging assignment is a review pointer: that seat, that goal, that step. */
function pointReview(board, { agent, goal, job, team, by, at }) {
  if (!authorityOn(board) || !JUDGING_JOBS.has(job)) return
  addPointer(board, mintId('ptr', pointersOf(board)), {
    kind: 'review', seat: agent, goal, step: job, lead_team: team, by, at,
  })
}

/** The seat, team, description and assigner of a new piece of work are well formed. */
/** Jobs whose work changes code. */
export const EDIT_JOBS = new Set(['coder', 'cleaner', 'ci', 'integrator'])

/** Repo paths a coding work covers: files or folders, each inside the repo. */
export function workFiles(files = []) {
  return files.map(entry => {
    const path = String(entry).replaceAll('\\', '/').replace(/^(?:\.\/)+|\/+$/g, '')
    const climbs = path.split('/').some(part => /^\.\.?$/.test(part))
    need(path !== '' && !path.startsWith('/') && !climbs,
      `name a file or folder inside the repository, not ${entry}`)
    return path
  })
}

function checkAssignment({ agent, team, description, by }) {
  need(isAgentId(agent), `not an agent hash: ${agent}`)
  need(isTeamId(team), `not a team hash: ${team}`)
  need(String(description ?? '').trim() !== '', 'assigned work needs a description')
  need(
    by === 'orchestration' || isAgentId(by),
    `assigned_by must be orchestration or an agent hash: ${by}`,
  )
}

/** Gives a seat a piece of work on a goal, with what it has to do. */
export function assignWork(board, input) {
  const { goal, job, agent, team, description, by, at, mint } = input
  const brief = briefOf(input.brief)
  need(board.goals[goal] !== undefined, `goal is not on the board: ${goal}`)
  need(isJob(job), `not a job: ${job}`)
  checkAssignment({ agent, team, description, by })
  const open = workInbox(board, agent).length
  const held = open >= OPEN_WORK_LIMIT
  if (JUDGING_JOBS.has(job) && !isExempt(board, goal, { team, agent, job })) {
    const authors = normalizeBoard(board).goals[goal].authors ?? []
    need(!authors.includes(team), `team ${team} authored this goal and cannot judge it`)
  }
  const shared = sharedUnder(board, input)
  const files = workFiles(input.files)
  const next = normalizeBoard(structuredClone(board))
  const id = mintId('work', next.assignments, mint)
  if (JUDGING_JOBS.has(job)) useException(next, goal, { team, agent, job }, { at, by: id })
  next.assignments[id] = {
    goal, job, agent, team, description: description.trim(), state: held ? 'held' : 'assigned',
    assigned_by: by, assigned_at: at, accepted_at: null, done_at: null,
    ...(held ? { held: { open, limit: OPEN_WORK_LIMIT, at } } : {}),
    ...(brief === undefined ? {} : { brief }),
    ...(shared === undefined ? {} : { pointer: shared }),
    ...(files.length === 0 ? {} : { files }),
  }
  pointReview(next, input)
  if (!held) setSeatRole(next, agent, { current: job, doing: description.trim(), since: at })
  return { id, board: next, held }
}

/** Closes the open work on a goal that goes to a new sprint. */
export function carryOpenWork(board, { goal, sprint, at }) {
  const next = normalizeBoard(structuredClone(board))
  for (const row of Object.values(next.assignments)) {
    if (row.goal !== goal || (row.state !== 'assigned' && row.state !== 'accepted')) continue
    Object.assign(row, { state: 'carried', carried_at: at, carried_to: sprint })
  }
  return next
}

/** The work a seat has been given and has not finished. */
export function workInbox(board, agent) {
  return Object.entries(normalizeBoard(board).assignments)
    .filter(([, w]) => w.agent === agent && OPEN_WORK_STATES.has(w.state))
    .map(([id, w]) => ({ id, ...w }))
}

/** True when the seat holds open or accepted work on `goal` in any job but `job`. */
export function holdsOpenWork(board, agent, goal, job) {
  return workInbox(board, agent).some(w => w.goal === goal && w.job !== job)
}

/** True when the seat was ever given work on `goal` that is not judging, whatever became of it. */
export function wasAssigned(board, agent, goal) {
  return Object.values(board.assignments ?? {})
    .some(w => w.goal === goal && w.agent === agent && !JUDGING_JOBS.has(w.job))
}

export function ownWork(board, id, agent) {
  const row = normalizeBoard(board).assignments[id]
  need(row !== undefined, `unknown work: ${id}`)
  need(row.agent === agent, 'only the assigned seat can change its work')
  return row
}

const COMMIT_HASH = /^[0-9a-f]{40,64}$/

/** The assigned seat accepts the work it was given. */
export function acceptWork(board, { id, agent, at, base }) {
  const row = ownWork(board, id, agent)
  need(row.state === 'assigned', `work ${id} is ${row.state}, not assigned`)
  const next = normalizeBoard(structuredClone(board))
  next.assignments[id].state = 'accepted'
  next.assignments[id].accepted_at = at
  const goal = next.goals[row.goal]
  if (goal !== undefined && goal.base_commit === undefined && COMMIT_HASH.test(base ?? '')) {
    goal.base_commit = base
  }
  return next
}

/** A team lead releases a seat's open work when it moves the seat elsewhere. */
export function releaseWork(board, { id, agent, team, by, at }) {
  const row = ownWork(board, id, agent)
  need(row.state === 'assigned' || row.state === 'accepted',
    `work ${id} is ${row.state}; only open work is released`)
  need(team === undefined || row.team === team, `work ${id} belongs to team ${row.team}`)
  const next = normalizeBoard(structuredClone(board))
  Object.assign(next.assignments[id], { state: 'released', released_at: at, released_by: by })
  reconcileDoing(next, { agent, except: id, at })
  return next
}

/**
 * Marks the seat's accepted work done. The optional `nextRole` picks the
 * seat's next role from the board, the seat and the finished row; NEXT_JOB
 * applies when it is absent or returns undefined.
 */
export function completeWork(board, { id, agent, at, nextRole }) {
  const row = ownWork(board, id, agent)
  need(row.state === 'accepted', `work ${id} must be accepted before it is done`)
  const next = normalizeBoard(structuredClone(board))
  next.assignments[id].state = 'done'
  next.assignments[id].done_at = at
  settleSeatRole(next, { agent, row, id, at, nextRole })
  return next
}

/** The allocation row of the team that builds `goal`: the newest one that lists it. */
export function teamRowOf(board, goal) {
  return Object.values(board.allocations ?? {}).flatMap(a => a.teams)
    .findLast(t => (t.goals ?? []).includes(goal))
}

/** The longest chain of firings `successorOf` follows. */
const MAX_FIRINGS = 64

/** Whether `seat` was fired (`/devops fire`). */
export const isFired = (board, seat) => board?.fired?.[seat] !== undefined

/** The seat now standing in for `seat`: its replacement, followed through later firings. */
export function successorOf(board, seat) {
  let at = seat
  for (let step = 0; step < MAX_FIRINGS && isFired(board, at); step += 1) {
    at = board.fired[at].replacement
  }
  return at
}

/** The lead the NEWEST allocation naming `team` gives it (its replacement once fired), or undefined. */
export function teamLead(board, team) {
  const lead = Object.values(board.allocations ?? {}).flatMap(a => a.teams)
    .findLast(t => t.team === team)?.lead
  return lead === undefined ? undefined : successorOf(board, lead)
}

/** The reason a seat-move records on the work it pauses and on the seat's history. */
export const SEAT_MOVE = 'seat-move'

/** The team a seat-move placed the seat on; a work row assigned later wins. */
export function movedTeam(board, agent) {
  const { seatRoles, assignments } = normalizeBoard(board ?? {})
  const role = seatRoles[agent]
  if (role?.team === undefined) return undefined
  const later = Object.values(assignments)
    .some(w => w.agent === agent && String(w.assigned_at) > String(role.team_at))
  return later ? undefined : role.team
}

/** The seats the board puts on `team`: its leads, its work rows (not those a move paused) and moves. */
export function teamSeats(board, team) {
  const stays = new Set(['assigned', 'accepted', 'held', 'done'])
  const leads = Object.values(board.allocations ?? {}).flatMap(a => a.teams ?? [])
    .filter(t => t.team === team).map(t => t.lead)
    .filter(lead => movedTeam(board, lead) === undefined || movedTeam(board, lead) === team)
  const given = Object.values(board.assignments ?? {})
    .filter(w => w.team === team && stays.has(w.state) && w.held?.reason !== SEAT_MOVE)
    .map(w => w.agent)
  const moved = Object.keys(board.seatRoles ?? {}).filter(agent => movedTeam(board, agent) === team)
  return new Set([...leads, ...given, ...moved].filter(Boolean))
}

/** Printable characters, tab and newline stay; other control characters go. */
const keepsChar = (ch) => {
  const code = ch.codePointAt(0)
  return code >= SPACE_CODE ? code !== DELETE_CODE : code === TAB_CODE || code === NEWLINE_CODE
}
const SPACE_CODE = 32
const DELETE_CODE = 127
const TAB_CODE = 9
const NEWLINE_CODE = 10

/** Text from a seat, checked for size, with control characters (not newline or tab) removed. */
export function cleanText(text, { max, what }) {
  need(text === undefined || typeof text === 'string', `${what} must be text`)
  const clean = [...String(text ?? '')].filter(keepsChar).join('').trim()
  need(clean.length <= max, `${what} is at most ${max} characters`)
  return clean
}

/** The seat's other open work, newest assignment last. */
const openWorkOf = (board, agent, except) => Object.entries(board.assignments)
  .filter(([id, w]) => id !== except && w.agent === agent && OPEN_WORK_STATES.has(w.state))
  .map(([, w]) => w)

/** Puts the seat on its newest other open work; false when it has none. */
function resumeOther(board, { agent, except, at }) {
  const still = openWorkOf(board, agent, except).at(-1)
  if (still === undefined) return false
  setSeatRole(board, agent, { current: still.job, doing: still.description, since: at })
  return true
}

/** Sets doing from another open assignment, or clears it; never promotes. */
function reconcileDoing(board, { agent, except, at }) {
  if (board.seatRoles[agent] === undefined || resumeOther(board, { agent, except, at })) return
  setSeatRole(board, agent, { doing: null, since: at })
}

/** After a seat finishes work: with other work still open the seat keeps acting on it. */
function settleSeatRole(board, { agent, row, id, at, nextRole }) {
  if (board.seatRoles[agent] === undefined) {
    setSeatRole(board, agent, { current: row.job, doing: row.description, since: row.assigned_at })
  }
  if (resumeOther(board, { agent, except: id, at })) return
  const history = board.seatRoles[agent].history ?? []
  const demanded = nextRole?.(board, { agent, row })
  const to = demanded ?? NEXT_JOB[row.job] ?? row.job
  const reason = demanded === undefined ? 'next' : 'demand'
  const step = { from: row.job, to, goal: row.goal, work: id, at, reason }
  const nextHistory = step.from === step.to ? history : [...history, step]
  setSeatRole(board, agent, { current: to, doing: null, since: at, history: nextHistory })
}
