// The sprint loop rules: pure functions, persisted by the words.
import path from 'node:path'

import { clientSigned } from './devops-board.mjs'
import { bindNextWaivers, isWaived, seatGaps } from './devops-gates.mjs'
import { heldMeetings } from './devops-scrum.mjs'
import { need } from './devops-store.mjs'
import { REWORK_LIMIT, reworkLimitOf } from './devops-vision.mjs'

export const LOOP_FILE = path.join('.devops', 'loop.json')
export const DEFAULT_SPRINT_LIMIT = 10
export const MAX_SPRINT_LIMIT = 100

const filled = text => typeof text === 'string' && text.trim() !== ''

/** A new loop, started when the first sprint is allocated. */
export function startLoop({ ba, limit = DEFAULT_SPRINT_LIMIT, reworkLimit = REWORK_LIMIT, at }) {
  need(Number.isInteger(limit) && limit >= 1 && limit <= MAX_SPRINT_LIMIT,
    `the sprint limit is 1 to ${MAX_SPRINT_LIMIT}`)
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
export function sprintReport(board, { sprint, at }) {
  const row = board.sprints[sprint]
  need(row?.status === 'closed', `sprint ${sprint} is not closed`)
  const goals = Object.entries(board.goals)
  const done = row.goals
  const approved = done.filter(goal => clientSigned(board.goals[goal] ?? {}))
  const reviews = meetingsOf(board, sprint, 'review').map(m => m.record ?? {})
  return {
    sprint, name: row.name, closed: row.closed, made_by: 'orchestration', made_at: at,
    done, approved,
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

/** The Business Analyst signs the sprint report: its view of how the vision was carried out. */
export function signReport(loop, { sprint, by, notes, askClient, at }) {
  need(by === loop.ba, `only the Business Analyst (${loop.ba}) signs the sprint report`)
  const report = loop.reports[sprint]
  need(report !== undefined, `sprint ${sprint} has no report yet`)
  need(report.ba === null, `the report on ${sprint} is already signed`)
  const ba = { by, at, notes: filled(notes) ? notes.trim() : '' }
  const next = { ...loop, reports: { ...loop.reports, [sprint]: { ...report, ba } } }
  if (!filled(askClient)) return next
  ba.askClient = askClient.trim()
  return { ...next, pause: { reason: 'ask-client', sprint, question: ba.askClient } }
}

/** The client signs off on the latest report: `satisfied` ends the loop; `continue` lifts a pause. */
export function clientDecision(loop, { decision, note, more, at }) {
  need(decision === 'satisfied' || decision === 'continue', 'the client is satisfied or continues')
  need(loop.state !== 'satisfied', 'the client is already satisfied; the loop has ended')
  const report = latestReport(loop)
  const client = { decision, at, ...(filled(note) ? { note: note.trim() } : {}) }
  const signed = report ? { [report.sprint]: { ...report, client } } : {}
  const reports = { ...loop.reports, ...signed }
  if (decision === 'satisfied') return { ...loop, reports, state: 'satisfied', pause: null }
  const extra = more ?? (loop.pause?.reason === 'limit' ? DEFAULT_SPRINT_LIMIT : 0)
  need(Number.isInteger(extra) && extra >= 0, 'more is a whole number of sprints')
  return { ...loop, reports, pause: null, limit: loop.limit + extra }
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

/** What the loop does next: nothing once the client is satisfied. */
export function nextStep(loop, board, { idle = [], seats = [] } = {}) {
  if (loop.state === 'satisfied') return { action: 'none', reason: 'the client is satisfied' }
  const wait = reason => ({ action: 'wait', reason, idle })
  if (loop.pause) return wait(loop.pause.reason)
  const report = latestReport(loop)
  const open = loop.sprints.at(-1)
  if (open === undefined) return wait('no-sprint')
  if (report?.sprint !== open) {
    const missing = openSeatGaps(loop, board, open, seats)
    return missing.length > 0 ? { ...wait('seats-missing'), missing } : wait('sprint-running')
  }
  if (report.ba === null) return wait('ba-signature')
  if (loop.sprints.length >= loop.limit) return { action: 'pause', reason: 'limit' }
  const tasks = nextTasks(board, loop)
  if (tasks.length === 0) return { action: 'pause', reason: 'nothing-left' }
  return { action: 'draft', tasks, title: `Sprint ${loop.sprints.length + 1}` }
}

/**
 * The client sets the sprint limit, the rework limit or both. A limit pause is
 * lifted once the sprint limit is above the sprints already run.
 */
export function setLimits(loop, { sprints, rework }) {
  need(sprints !== undefined || rework !== undefined, 'name a limit: sprints N or rework N')
  const limit = sprints ?? loop.limit
  need(Number.isInteger(limit) && limit >= 1 && limit <= MAX_SPRINT_LIMIT,
    `the sprint limit is 1 to ${MAX_SPRINT_LIMIT}`)
  const reworkLimit = reworkLimitOf({ reworkLimit: rework ?? reworkLimitOf(loop) })
  const lifted = loop.pause?.reason === 'limit' && loop.sprints.length < limit
  return { ...loop, limit, reworkLimit, pause: lifted ? null : loop.pause }
}

/** The limits the loop runs under. */
export const limitsOf = loop => ({
  sprints: loop.limit, rework: reworkLimitOf(loop), sprintsRun: loop.sprints.length,
})

/** Pauses the loop for the client, with why. */
export function pauseLoop(loop, reason) {
  return { ...loop, pause: { reason, sprint: loop.sprints.at(-1) } }
}

const OPEN_STATES = new Set(['assigned', 'accepted', 'held'])

/** Whether the finished work may be published to the publication branch. */
export function publicationReady(loop, board) {
  const blockers = []
  if (loop?.state !== 'satisfied') {
    blockers.push('the client has not signed off (the loop is not satisfied)')
  }
  const open = Object.values(board.assignments ?? {}).filter(w => OPEN_STATES.has(w.state))
  if (open.length > 0) blockers.push(`${open.length} work item(s) still open`)
  const backlog = Object.values(board.goals).filter(g => g.state === 'backlog' && !g.sprint)
  if (backlog.length > 0) blockers.push(`${backlog.length} backlog goal(s) left`)
  return { ready: blockers.length === 0, blockers }
}
