// The sprint loop rules: pure functions, persisted by the words.
import path from 'node:path'

import { clientSigned } from './devops-board.mjs'
import { bindNextWaivers, isWaived, seatGaps } from './devops-gates.mjs'
import { heldMeetings } from './devops-scrum.mjs'
import { loopDone } from './devops-presence.mjs'
import { need } from './devops-store.mjs'
import { runBudget } from './devops-run-budget.mjs'
import { REWORK_LIMIT, reworkLimitOf } from './devops-vision.mjs'

export const LOOP_FILE = path.join('.devops', 'loop.json')
/** Sprints a `continue` adds past a limit the client set; the loop itself has no limit. */
export const DEFAULT_SPRINT_LIMIT = 10
export const MAX_SPRINT_LIMIT = 100
/** Signed sprints in a row that finish no goal before the loop pauses as stalled. */
export const STALL_SPRINTS = 2

const filled = text => typeof text === 'string' && text.trim() !== ''

/**
 * A new loop, started when the first sprint is allocated. With no `limit` it
 * runs until the requested work is done; a limit is the client's own cap.
 */
export function startLoop({ ba, limit = null, reworkLimit = REWORK_LIMIT, at }) {
  need(limit === null || (Number.isInteger(limit) && limit >= 1 && limit <= MAX_SPRINT_LIMIT),
    `the sprint limit is 1 to ${MAX_SPRINT_LIMIT}, or none`)
  reworkLimitOf({ reworkLimit })
  return {
    state: 'running', ba, limit, reworkLimit, started: at, sprints: [], reports: {},
    carry: {}, scopes: {}, deferred: [], pause: null, waivers: {},
  }
}

/** Records an allocated sprint: its teams carry over to the next one. */
export function recordAllocation(loop, { sprint, carry, scopes, deferred }) {
  need(loop.state !== 'satisfied', 'the client is satisfied; no new sprint is allocated')
  const sprints = loop.sprints.includes(sprint) ? loop.sprints : [...loop.sprints, sprint]
  const waivers = bindNextWaivers(loop.waivers, sprint, carry)
  return { ...loop, sprints, carry, scopes: { ...loop.scopes, ...scopes }, deferred, waivers }
}

const meetingsOf = (board, sprint, kind) => heldMeetings(board, { sprint, kinds: [kind] })

const returnedFrom = (goal, sprint) => (goal.history ?? [])
  .some(event => event.event === 'returned' && event.from === sprint)

/** The Orchestrator's report on a closed sprint: the goals done and the ones the client approved. */
export function sprintReport(board, { sprint, at, checks = [] }) {
  const row = board.sprints[sprint]
  need(row?.status === 'closed', `sprint ${sprint} is not closed`)
  const goals = Object.entries(board.goals)
  const done = row.goals
  const approved = done.filter(goal => clientSigned(board.goals[goal] ?? {}))
  const reviews = meetingsOf(board, sprint, 'review').map(m => m.record ?? {})
  return {
    sprint, name: row.name, closed: row.closed, made_by: 'orchestration', made_at: at,
    done, approved, checks,
    unfinished: goals.filter(([, g]) => returnedFrom(g, sprint)).map(([id]) => id),
    feedback: reviews.flatMap(record => record.feedback ?? []),
    newGoals: reviews.flatMap(record => record.newGoals ?? []),
    actions: meetingsOf(board, sprint, 'retro').flatMap(m => m.record?.actions ?? []),
    backlog: goals.filter(([, g]) => g.state === 'backlog' && !g.sprint).length,
    ba: null, client: null,
  }
}

/** Adds the report of a sprint that just closed. */
export function addReport(loop, report) {
  need(loop.reports[report.sprint] === undefined, `sprint ${report.sprint} already has a report`)
  return { ...loop, reports: { ...loop.reports, [report.sprint]: report } }
}

const latestReport = loop => loop.reports[loop.sprints.findLast(s => loop.reports[s])]

/** S-44: a failing check cannot be signed off. */
function needGreen(checks, what) {
  const names = checks.map(row => `"${row.check}"`).join(', ')
  need(checks.length === 0, `${what} while a check is failing: ${names}`)
}

/** The Business Analyst signs the sprint report: its view of how the vision was carried out. */
export function signReport(loop, { sprint, by, notes, askClient, at, checks = [] }) {
  need(by === loop.ba, `only the Business Analyst (${loop.ba}) signs the sprint report`)
  const report = loop.reports[sprint]
  need(report !== undefined, `sprint ${sprint} has no report yet`)
  need(report.ba === null, `the report on ${sprint} is already signed`)
  needGreen(checks, `the report on ${sprint} is not signed`)
  const ba = { by, at, notes: filled(notes) ? notes.trim() : '' }
  const next = { ...loop, reports: { ...loop.reports, [sprint]: { ...report, ba } } }
  if (!filled(askClient)) return next
  Object.assign(ba, { askClient: askClient.trim(), asked_sprint: loop.sprints.at(-1) ?? sprint })
  return { ...next, pause: { reason: 'ask-client', sprint, question: ba.askClient } }
}

/**
 * The client signs off on the latest report: `satisfied` starts no further
 * sprint and lets the loop end (endStep); `continue` lifts a pause.
 */
export function clientDecision(loop, { decision, note, more, at, checks = [] }) {
  need(decision === 'satisfied' || decision === 'continue', 'the client is satisfied or continues')
  need(loop.state !== 'satisfied', 'the client is already satisfied; no further sprint starts')
  if (decision === 'satisfied') needGreen(checks, 'the loop does not end')
  const report = latestReport(loop)
  const client = { decision, at, ...(filled(note) ? { note: note.trim() } : {}) }
  const signed = report ? { [report.sprint]: { ...report, client } } : {}
  const reports = { ...loop.reports, ...signed }
  if (decision === 'satisfied') return { ...loop, reports, state: 'satisfied', pause: null }
  const extra = more ?? (loop.pause?.reason === 'limit' ? DEFAULT_SPRINT_LIMIT : 0)
  need(Number.isInteger(extra) && extra >= 0, 'more is a whole number of sprints')
  const accepted = acceptedOverruns(loop)
  const fresh = loop.pause?.reason === 'repeating' ? { stuckAfter: at, replans: 0 } : {}
  const limit = raisedLimit(loop, extra, more !== undefined)
  return { ...loop, ...fresh, reports, pause: null, overrunOk: accepted, limit }
}

/** The sprints whose overrun the client has accepted, with this pause's when it is one. */
const acceptedOverruns = loop => (loop.pause?.reason === 'budget'
  ? [...(loop.overrunOk ?? []), loop.pause.sprint] : loop.overrunOk ?? [])

/** The limit after a `continue`: no limit stays none unless the client names more sprints. */
function raisedLimit(loop, extra, named) {
  const limit = loop.limit ?? null
  if (limit !== null) return limit + extra
  return named ? loop.sprints.length + extra : null
}

/** Backlog goals with no sprint, plus tasks the loop deferred. */
export function nextTasks(board, loop) {
  const backlog = Object.entries(board.goals)
    .filter(([, goal]) => goal.state === 'backlog' && !goal.sprint)
    .map(([id, goal]) => ({
      title: goal.title, goal: id,
      ...(goal.objective ? { objective: goal.objective } : {}),
      ...(goal.acceptance ? { acceptance: goal.acceptance } : {}),
      ...(goal.priority ? { priority: goal.priority } : {}),
      ...(loop.scopes[id] ? { scope: loop.scopes[id] } : {}),
    }))
  return [...backlog, ...loop.deferred]
}

/** The open sprint's building teams lacking a required seat among `seats`, unless waived. */
function openSeatGaps(loop, board, sprint, seats) {
  const teams = board.allocations?.[sprint]?.teams ?? []
  const waived = gap => isWaived(loop.waivers, { sprint, teams: gap.team, gate: 'seats' })
  return seatGaps(teams, seats, { ba: loop.ba }).filter(gap => !waived(gap))
}

/** The latest signed reports finished no goal, and the client has not answered since. */
function stalled(loop) {
  const signed = loop.sprints.map(s => loop.reports[s]).filter(r => r?.ba != null)
  const recent = signed.slice(-STALL_SPRINTS)
  return recent.length === STALL_SPRINTS && recent.at(-1).client == null
    && recent.every(report => report.done.length === 0)
}

/**
 * The step once the client is satisfied: none only when loopDone holds, else
 * wait for what is left. `teamsOpen` names the teams below p_t = 1; each holds
 * the loop until the client has signed every goal allocated to it.
 */
function endStep({ missingHeads = [], workOpen = [], teamsOpen = [], main }, wait) {
  const { done, blockers } = loopDone({ workOpen, missingHeads, teamsOpen, signed: true })
  if (done) return { action: 'none', reason: 'the client is satisfied' }
  return { ...wait(blockers[0]), workOpen, missingHeads, teamsOpen, main }
}

/**
 * What the loop does next: nothing once the client is satisfied and no check
 * is failing. It runs on
 * its own until the requested work is done, and pauses whenever it needs the
 * person: a question, a limit they set, a stall, or, when `continueEachSprint`
 * (high `sprints` strictness), the end of every sprint. It waits with
 * `tools-missing` while a tool the project's languages need is not installed,
 * and after a sprint's report with `checks-red` until every failing check
 * (tests, lint, build) has passed again.
 */
export function nextStep(loop, board, context = {}) {
  const { idle = [], seats = [], continueEachSprint = false, tools = [], checks = [] } = context
  const wait = reason => ({ action: 'wait', reason, idle })
  const red = () => ({ ...wait('checks-red'), checks })
  if (loop.state === 'satisfied') {
    return checks.length > 0 ? red() : endStep(context, wait)
  }
  if (loop.pause) return wait(loop.pause.reason)
  if (tools.length > 0) return { ...wait('tools-missing'), tools }
  const open = loop.sprints.at(-1)
  if (open === undefined) return wait('no-sprint')
  const report = latestReport(loop)
  if (report?.sprint !== open) {
    const missing = openSeatGaps(loop, board, open, seats)
    return missing.length > 0 ? { ...wait('seats-missing'), missing } : wait('sprint-running')
  }
  if (checks.length > 0) return red()
  if (report.ba === null) return wait('ba-signature')
  const pause = (reason, detail) => ({ action: 'pause', reason, ...(detail ? { detail } : {}) })
  if (loop.limit != null && loop.sprints.length >= loop.limit) return pause('limit')
  const tasks = nextTasks(board, loop)
  if (tasks.length === 0) return pause('nothing-left')
  const budget = runBudget(board, open)
  if (budget.over && !(loop.overrunOk ?? []).includes(open)) return pause('budget', budget)
  if (stalled(loop)) return pause('no-progress')
  if (continueEachSprint && report.client == null) return pause('sprint-end')
  return { action: 'draft', tasks, title: `Sprint ${loop.sprints.length + 1}` }
}

/**
 * The client sets the sprint limit, the rework limit or both. A limit pause is
 * lifted once the sprint limit is above the sprints already run.
 */
export function setLimits(loop, { sprints, rework }) {
  need(sprints !== undefined || rework !== undefined, 'name a limit: sprints N or rework N')
  const limit = sprints === undefined ? loop.limit ?? null : sprints
  need(limit === null || (Number.isInteger(limit) && limit >= 1 && limit <= MAX_SPRINT_LIMIT),
    `the sprint limit is 1 to ${MAX_SPRINT_LIMIT}, or none`)
  const reworkLimit = reworkLimitOf({ reworkLimit: rework ?? reworkLimitOf(loop) })
  const under = limit === null || loop.sprints.length < limit
  const lifted = loop.pause?.reason === 'limit' && under
  return { ...loop, limit, reworkLimit, pause: lifted ? null : loop.pause }
}

/** The limits the loop runs under; `sprints` is `none` when the client set no cap. */
export const limitsOf = loop => ({
  sprints: loop.limit ?? 'none', rework: reworkLimitOf(loop), sprintsRun: loop.sprints.length,
})

/** Pauses the loop for the client, with why. */
export function pauseLoop(loop, reason, detail) {
  const pause = { reason, sprint: loop.sprints.at(-1), ...(detail ? { detail } : {}) }
  return { ...loop, pause }
}

export const MAX_REPLANS = 2

/**
 * A seat going in circles: the lead replans its work, at most MAX_REPLANS
 * times; after that the loop pauses as `repeating` for the client. Refusals
 * up to `at` no longer count.
 */
export function stallStep(loop, stuck, at) {
  const replans = loop.replans ?? 0
  if (replans >= MAX_REPLANS) {
    return { action: 'paused', loop: pauseLoop(loop, 'repeating', { ...stuck, replans }) }
  }
  return { action: 'replan', loop: { ...loop, replans: replans + 1, stuckAfter: at } }
}

const LEDGER_COLUMNS = 8
const ATTEMPT_COLUMN = 4
const RED_STATUS = new Set(['open', 'escalated'])

/**
 * The checks (tests, lint, build) whose latest ledger row is a failure. The
 * ledger holds failures and their fixes only, so a check with no row never
 * failed here and is not red.
 */
export function redChecks(ledger = '') {
  const latest = new Map()
  for (const line of ledger.split('\n')) {
    const cells = line.split(' | ')
    if (cells.length !== LEDGER_COLUMNS || cells[0].startsWith('time')) continue
    const attempt = Number(cells[ATTEMPT_COLUMN])
    latest.set(cells[1], { check: cells[1], attempt, status: cells.at(-1) })
  }
  return [...latest.values()].filter(row => RED_STATUS.has(row.status))
}

const OPEN_STATES = new Set(['assigned', 'accepted', 'held'])

/** Whether the finished work may be published to the publication branch. */
export function publicationReady(loop, board, { checks = [] } = {}) {
  const blockers = checks.map(row => `the check "${row.check}" is failing (${row.status})`)
  if (loop?.state !== 'satisfied') {
    blockers.push('the client has not signed off (the loop is not satisfied)')
  }
  const open = Object.values(board.assignments ?? {}).filter(w => OPEN_STATES.has(w.state))
  if (open.length > 0) blockers.push(`${open.length} work item(s) still open`)
  const backlog = Object.values(board.goals).filter(g => g.state === 'backlog' && !g.sprint)
  if (backlog.length > 0) blockers.push(`${backlog.length} backlog goal(s) left`)
  return { ready: blockers.length === 0, blockers }
}
