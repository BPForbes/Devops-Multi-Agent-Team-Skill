// The one permission table. Every write path is checked against it.
import { isExempt, normalizeBoard, teamSeats } from './devops-board.mjs'
import { firedRefusal } from './devops-fire.mjs'
import { HANDOFF_KINDS } from './devops-handoff.mjs'
import { isAgentId } from './devops-ids.mjs'
import { standardRoles } from './devops-roles.mjs'
import { roleMayUse } from './devops-identity.mjs'
import { analystFor, askingTeam, leadOf } from './devops-roster.mjs'
import { teamOfGoal } from './devops-vision.mjs'
import { holders } from './devops-authority.mjs'
import { authorityOn, reviewPointer } from './devops-pointers.mjs'
import { provenSeat } from './devops-proof.mjs'

const OPEN_STATES = Object.freeze(['assigned', 'accepted'])
const JOB_ROLES = Object.freeze(['qa', 'reviewer', 'security'])
const LEAD_TOOL_ROLE = 'manager'

const TOOL_OF = Object.freeze({
  'publish-approve': 'approve', 'chain.approve': 'approve', 'publication.set': 'push',
  'push-scope.set': 'push', 'chain.pushed': 'push', 'closure.set': 'gate', concern: 'gate',
  'strictness.set': 'gate', 'fire.set': 'gate',
  close: 'gate', 'config_set.set': 'gate',
})

const COMMENTERS = ['lead', 'ba', 'qa', 'reviewer', 'security', 'assignee', 'orch', 'client']
const row = (scope, ...who) => Object.freeze({ scope, who })
const open = () => row('none', 'anyone')

/** verb -> { scope, who }. */
export const VERBS = Object.freeze({
  draft: row('none', 'orch', 'ba'), steer: row('none', 'ba'), allocate: row('none', 'ba'),
  status: open(), identity: open(), publication: open(), 'publication.set': row('none', 'client'),
  'push-scope': open(), 'push-scope.set': row('none', 'client'),
  'publish-sign': row('none', 'seat', 'orch'), 'publish-deny': row('none', 'seat', 'orch'),
  'publish-approve': row('none', 'client'), log: open(),
  documents: open(), 'documents.set': row('none', 'client'),
  'ba-document': row('none', 'ba'), 'ba-pass': row('none', 'ba'),
  'loop-status': open(), 'loop-sign': row('none', 'ba'), 'loop-advance': row('none', 'orch'),
  'deadlock-scan': open(), 'rework-escalate': row('goal', 'lead'),
  'deadlock-raise': row('goal', 'lead'),
  'deadlock-resolve': row('goal', 'ba'), 'deadlock-forward': row('goal', 'lead'),
  'goal-vision.ba': row('goal', 'ba', 'orch'), 'goal-vision.lead': row('goal', 'lead', 'orch'),
  open: open(),
  vision: row('none', 'client'), answer: row('none', 'client'),
  satisfied: row('none', 'client'), continue: row('none', 'client'),
  'sprint-waive': row('none', 'client'), limits: row('none', 'client'), outcome: open(),
  'blocker-note': row('work', 'assignee'), 'blocker-clear': row('work', 'assignee', 'lead', 'orch'),
  'blocker-raise': row('team', 'lead', 'orch'), blockers: open(),
  'blocker-research': row('work', 'lead', 'orch'),
  retry: row('none', 'orch'), 'package-plan': open(),
  'pass-send': row('work', 'assignee'), 'pass-retry': row('work', 'lead', 'orch'),
  'blocker-consult': row('work', 'assignee', 'reviewer', 'lead', 'orch'),
  'blocker-advice': row('work', 'lead', 'orch'),
  'advice-sign': row('work', 'lead'), 'advice-check': row('work', 'ba'),
  'blocker-concern': row('work', 'ba'), 'blocker-park': row('work', 'ba'),
  'blocker-answer': row('work', 'client'),
  'blocker-pair': row('work', 'lead', 'orch'), 'blocker-pass': row('work', 'lead', 'orch'),
  'blocker-try': row('work', 'assignee', 'lead', 'orch'),
  'package-request': row('goal', 'seat'), 'package-scan': row('goal', 'security'),
  'package-approve': row('goal', 'lead'), 'package-override': row('none', 'client'),
  'package-result': row('none', 'orch'), packages: open(),
  clock: open(), 'clock-advance': row('none', 'orch'), 'clock-report': row('none', 'seat'),
  'clock-waive': row('none', 'client'), 'clock-join': row('none', 'client'),
  'clock-leave': row('none', 'client'),
  'meeting-brief': open(),
  schedule: open(), 'schedule-due': open(), 'schedule-skip': row('none', 'seat'),
  'schedule-forward': row('none', 'seat'), 'schedule-book': row('team', 'lead', 'ba'),
  'schedule-hold': row('none', 'seat'),
  messages: open(), 'messages.set': row('none', 'client'),
  comment: row('goal', ...COMMENTERS), hours: row('work', 'assignee'),
  budget: row('work', 'lead', 'orch'), estimate: row('none', 'seat'),
  'budget-suggest': open(), reassign: row('work', 'lead'),
  concern: row('none', 'orch'), closure: open(), 'closure.set': row('none', 'client'),
  strictness: open(), 'strictness.set': row('none', 'client'),
  packages_report: open(), project_map: open(), symbol_find: open(),
  boundaries_check: open(), project_digest: open(), gitdiagram_read: open(),
  fire: row('none', 'orch', 'ba', 'client'),
  'fire.set': row('none', 'ba', 'client'),
  close: row('none', 'orch'), duty: row('none', 'orch'), roles: row('none', 'orch'),
  'seat-move': row('none', 'orch', 'client'),
  memory_feedback_list: open(), memory_learned_list: open(),
  memory_feedback_add: row('none', 'seat', 'orch'),
  memory_override_record: row('none', 'seat', 'orch'),
  'chain.approve': row('none', 'client'), 'chain.deny': row('none', 'client'),
  'chain.bug': row('none', 'client'), 'chain.load': row('none', 'client'),
  'chain.pushed': row('none', 'orch', 'client'),
  'chain.merged': row('none', 'orch', 'client'), 'chain.waiting': open(),
  'chain.merge-ok': row('none', 'seat'), 'chain.merge-deny': row('none', 'seat'),
  'chain.done': row('none', 'seat'), 'chain.raise': row('none', 'seat'),
  // MCP tools that write the board without running a word.
  board_create_sprint: row('none', 'orch'), board_add_goal: row('none', 'orch'),
  board_move_goal: row('none', 'orch'),
  handoff_send: row('none', 'seat'), 'handoff_send.judge': row('goal', 'sender'),
  handoff_route: row('none', 'orch'), handoff_ack: row('handoff', 'party'),
  handoff_lead_decide: row('handoff', 'lead', 'member'),
  handoff_close: row('handoff', 'party'),
  thread_open: row('goal', ...COMMENTERS), thread_reply: row('goal', ...COMMENTERS),
  thread_resolve: row('goal', ...COMMENTERS), thread_mark_read: row('goal', ...COMMENTERS),
  board_spin_up: row('none', 'orch'), meeting_schedule: row('team', 'lead'),
  meeting_hold: row('team', 'lead'), goal_merge: row('none', 'seat'),
  goal_scan: row('goal', 'ba'), goal_done: row('none', 'seat'), goal_raise: row('none', 'seat'),
  goal_signoff: row('goal', 'lead'), report_prepare: row('none', 'orch'),
  report_new_approach: row('none', 'ba'), bug_report: row('none', 'ba'),
  bug_issue: row('team', 'lead'), bug_filed: row('goal', 'lead'),
  work_decide: row('work', 'ba'), report_forward: row('none', 'orch'),
  board_allow_same_team: row('none', 'orch'), work_assign: row('team', 'lead', 'orch'),
  work_accept: row('work', 'assignee'), work_complete: row('work', 'assignee'),
  team_board_open: row('team', 'lead'), team_item_add: row('none', 'seat'),
  team_item_move: row('none', 'seat'), team_item_signoff: row('none', 'seat'),
  catalog_release: row('none', 'seat'), catalog_pull: row('none', 'seat'),
  catalog_request: row('none', 'seat'), catalog_finalize: row('none', 'orch'),
  catalog_decide: row('team', 'lead'),
  // Project tools: reads are open, every write is Orchestration's.
  install_devops_team: row('none', 'orch'), ensure_gitignore: row('none', 'orch'),
  add_language: row('none', 'orch'), mindmap_build: row('none', 'orch'),
  mindmap_note: row('none', 'researcher', 'orch'), tag_history: open(),
  tag_create: row('none', 'orch'),
  tag_pr: row('none', 'orch'), release_version: row('none', 'orch'), version_check: open(),
  cleanup_scan: open(), story_new: row('none', 'researcher', 'orch'),
  story_link: row('none', 'researcher', 'orch'),
  story_guidance: open(), ghas_plan: row('none', 'orch'),
  config_set: open(), 'config_set.set': row('none', 'client'),
  // Stories on the board: a lead or the BA plans, QA checks the criteria.
  board_story_enter: row('team', 'lead', 'ba', 'orch'),
  board_story_import: row('team', 'lead', 'ba', 'orch'),
  board_story_plan: row('team', 'lead', 'ba', 'orch'),
  board_story_issue: row('team', 'lead', 'ba', 'orch'),
  board_story_resource: row('team', 'lead', 'ba', 'researcher', 'orch'),
  board_story_criterion: row('none', 'seat'), board_stories: open(),
  // A better idea: the lead, then the BA.
  // A client message: Orchestration, then the BA.
  idea_raise: row('goal', 'assignee', 'lead'), idea_lead_decide: row('goal', 'lead'),
  idea_ba_decide: row('goal', 'ba'), ideas_list: open(),
  client_message: row('none', 'orch'), client_message_step: row('none', 'ba'),
  client_messages: open(),
  staffing_plan: row('none', 'orch'), staffing_report: open(),
  'token-issue': row('none', 'orch', 'client'), 'token-status': open(),
  'token-off': row('none', 'client'), 'token-accept': row('none', 'client'),
  'pointer-seat': row('none', 'seat', 'orch', 'client'),
  'pointer-open': row('none', 'seat', 'orch', 'client'),
  'pointer-close': row('none', 'seat', 'orch', 'client'),
})

export const TOOL_VERB = Object.freeze({
  autopilot_draft: 'draft', autopilot_steer: 'steer', autopilot_allocate: 'allocate',
  autopilot_status: 'status', goal_vision: 'goal-vision', deadlock_scan: 'deadlock-scan',
  deadlock_raise: 'deadlock-raise', rework_escalate: 'rework-escalate',
  blocker_note: 'blocker-note', blocker_clear: 'blocker-clear', blocker_raise: 'blocker-raise',
  blockers_list: 'blockers',
  blocker_research: 'blocker-research', blocker_try: 'blocker-try',
  blocker_pair: 'blocker-pair', blocker_pass: 'blocker-pass',
  retry_step: 'retry', package_plan: 'package-plan',
  pass_send: 'pass-send', pass_retry: 'pass-retry',
  advice_sign: 'advice-sign', advice_check: 'advice-check',
  blocker_consult: 'blocker-consult', blocker_advice: 'blocker-advice',
  blocker_concern: 'blocker-concern', blocker_park: 'blocker-park',
  package_request: 'package-request', package_scan: 'package-scan',
  package_approve: 'package-approve', package_result: 'package-result', packages_list: 'packages',
  deadlock_resolve: 'deadlock-resolve',
  deadlock_forward: 'deadlock-forward', loop_status: 'loop-status', word_outcome: 'outcome',
  loop_report_sign: 'loop-sign', loop_advance: 'loop-advance',
  work_comment: 'comment', work_hours: 'hours', work_budget: 'budget',
  work_estimate: 'estimate', budget_suggest: 'budget-suggest',
  work_reassign: 'reassign', goal_status: 'status', goal_concern: 'concern',
  closure_show: 'closure', goal_close: 'close', duty_run: 'duty', roles_balance: 'roles',
  seat_move: 'seat-move', strictness_show: 'strictness',
  seat_fire: 'fire', fire_pending: 'fire',
  clock_status: 'clock', clock_advance: 'clock-advance', clock_report: 'clock-report',
  schedule_status: 'schedule', schedule_due: 'schedule-due', schedule_skip: 'schedule-skip',
  schedule_book: 'schedule-book', schedule_hold: 'schedule-hold',
  schedule_forward: 'schedule-forward', meeting_brief: 'meeting-brief',
  seat_token_issue: 'token-issue', seat_token_status: 'token-status',
  pointer_open: 'pointer-open', pointer_close: 'pointer-close',
  seat_pointer_issue: 'pointer-seat',
})

export const SETTERS = Object.freeze({
  publication: { field: 'branch' }, 'push-scope': { field: 'scope' },
  documents: { field: 'request' }, messages: { field: 'action', shows: 'show' },
  closure: { field: 'level' }, config_set: { field: 'apply' }, strictness: { field: 'level' },
  fire: { field: 'seat' },
})

/** Kinds only a holder of the kind's sending role may file (verb .judge). */
const JUDGE_KINDS = Object.freeze([
  'coder-to-review', 'review-to-qa', 'qa-to-security', 'security-signoff', 'review-send-back',
  'security-send-back', 'research-send-back', 'triage',
  'research-to-coder', 'ba-signoff', 'ba-send-back',
])

/** The verb a word or tool runs with this input (`closure` shows, `closure.set` sets. */
export function verbOf(name, input = {}) {
  const word = TOOL_VERB[name] ?? name
  if (word === 'goal-vision') return `${word}.${input.source}`
  if (word === 'handoff_send') {
    return JUDGE_KINDS.includes(input.payload?.kind) ? 'handoff_send.judge' : word
  }
  const setter = SETTERS[word]
  const value = setter === undefined ? undefined : input[setter.field]
  const sets = value !== undefined && value !== false && value !== setter?.shows
  return sets ? `${word}.set` : word
}

export { analystFor, leadOf }

/** Classifies a caller as a seat, Orchestration, the verified client or unbound. */
export function actorOf(caller, { person = false } = {}) {
  const seat = isAgentId(caller) ? caller : undefined
  if (person) return { kind: 'client', seat }
  if (caller === 'orchestration') return { kind: 'orch' }
  return seat === undefined ? { kind: 'unbound' } : { kind: 'seat', seat }
}

const openRows = (board, test) => Object.values(board.assignments ?? {})
  .filter(w => OPEN_STATES.includes(w.state) && test(w))

/** What the verb's context names: the work row, the goal and the team. */
function placeOf(board, ctx) {
  const work = ctx.work === undefined ? undefined : board.assignments?.[ctx.work]
  const goal = ctx.goal ?? work?.goal
  const derived = work?.team ?? (goal === undefined ? undefined : teamOfGoal(board, goal))
  const team = ctx.askingTeam ?? derived ?? ctx.team
  return { work, goal, team }
}

const HOLDING = new Set(['accepted', 'done'])

const worksOn = (board, id) => Object.values(board.assignments ?? {})
  .filter(w => w.agent === id && w.state !== 'released' && w.state !== 'declined')

/** Whether the seat acts in `role`: not on loan, or lent to judge one of `goals` in that role. */
const actsAs = (seat, role, goals) => seat?.current === role
  && (!seat.temporary || (seat.temporary.job === role && goals?.includes(seat.temporary.goal)))

/**
 * Whether `id` may judge `goal` in `role`: it acts in that role now, and a
 * loan counts for the goal it was made for, or one of `goals` when given.
 */
function judgesGoal(board, { id, role, team, goals }, goal, mayJudge) {
  const seat = board.seatRoles?.[id]
  const exempt = team !== undefined && isExempt(board, goal, { team, agent: id, job: role })
  const free = typeof mayJudge === 'function'
    && mayJudge(board, id, goal, { exempt, team }) === true
  return free && actsAs(seat, role, goals ?? [goal]) && vouched(board, id, goal, role)
}

/**
 * With seat tokens on, a judging seat that has not proven itself needs a live
 * review pointer for this goal and step.
 */
const vouched = (board, seat, goal, step) => !authorityOn(board) || seat === provenSeat()
  || reviewPointer(board, { seat, goal, step }) !== undefined

/** With seat tokens on, a lead's or analyst's ID counts only with its token. */
function unproven(board, caller, { person, loopBa }) {
  if (!authorityOn(board) || person || caller === provenSeat()) return undefined
  const place = holders(board, { loopBa }).get(caller)
  return place === undefined ? undefined
    : `${caller} holds the ${place.role} place: pass its seat token`
}

const jobRoles = (board, id, goal, mayJudge) => {
  const held = worksOn(board, id).filter(w => w.goal === goal)
  return JOB_ROLES.filter(role => held.some(w => w.job === role
    && judgesGoal(board, { id, role, team: w.team }, goal, mayJudge)))
}

/** Whether `by` holds `role` for the publication chain, by the same rules as `rolesFor`. */
export function holdsRole(board, by, role, { ba, mayJudge, goals } = {}) {
  if (role === 'orchestration') return by === 'orchestration'
  if (role === 'client') return by === 'client'
  if (role === 'ba') return by === ba
  if (!standardRoles().includes(role)) return false
  const normal = normalizeBoard(board)
  const given = worksOn(normal, by).filter(w => w.job === role && HOLDING.has(w.state))
  if (JOB_ROLES.includes(role)) {
    const seat = normal.seatRoles[by]
    if (!actsAs(seat, role, goals) || given.length === 0) return false
    const inScope = w => goals === undefined || w.goal === undefined || goals.includes(w.goal)
    const checked = given.filter(inScope)
    if (checked.length === 0) return true
    const judges = w => judgesGoal(
      normal, { id: by, role, team: w.team, goals }, w.goal, mayJudge)
    return checked.every(judges)
  }
  const seat = normal.seatRoles[by]
  return given.length > 0 || seat?.primary === role || seat?.current === role
}

/** A researcher: acting in that job now and not on loan, or holding open research work. */
function researches(board, id) {
  const seat = board.seatRoles?.[id]
  const acting = seat?.current === 'researcher' && !seat.temporary
  return acting || openRows(board, w => w.agent === id && w.job === 'researcher').length > 0
}

/** The BA holds no work row: the goal team's analyst, or the loop's. */
function isAnalyst(board, id, { goal, loopBa }) {
  return id === loopBa || id === analystFor(board, teamOfGoal(board, goal), { loopBa })
}

/** Whether `id` may send a hand-off of the job `ctx.job` from team `ctx.fromTeam` on `ctx.goal`. */
function sends(board, id, ctx) {
  if (ctx.job === undefined || ctx.goal === undefined) return false
  if (ctx.job === 'ba') return isAnalyst(board, id, ctx)
  const given = worksOn(board, id).some(w => w.goal === ctx.goal && w.job === ctx.job
    && w.team === ctx.fromTeam)
  if (!given) return false
  const judge = { id, role: ctx.job, team: ctx.fromTeam }
  return !JOB_ROLES.includes(ctx.job) || judgesGoal(board, judge, ctx.goal, ctx.mayJudge)
}

/** Whether `id` is the sender or the addressee of hand-off `handoff`. */
function isParty(board, id, handoff) {
  const payload = board.handoffs?.[handoff]?.payload
  return payload !== undefined && [payload.from?.agent, payload.to?.agent].includes(id)
}

/** The roles `actor` holds in this context, from the board and never from typed text. */
export function rolesFor(board, actor, ctx = {}) {
  const roles = new Set([actor.kind])
  if (actor.seat !== undefined) roles.add('seat')
  if (actor.kind === 'unbound') return roles
  if (actor.seat !== undefined && researches(board, actor.seat)) roles.add('researcher')
  const { work, goal, team } = placeOf(board, ctx)
  const id = actor.seat
  if (id === undefined) return roles
  const mine = w => w.agent === id && (work === undefined ? w.goal === goal : w === work)
  if (goal !== undefined || work !== undefined) {
    if (openRows(board, mine).length > 0) roles.add('assignee')
    jobRoles(board, id, goal ?? work.goal, ctx.mayJudge).forEach(role => roles.add(role))
  }
  if (team !== undefined && leadOf(board, team) === id) roles.add('lead')
  const sending = ctx.sendingTeam
  if (sending !== undefined && teamSeats(board, sending).has(id)) roles.add('member')
  const analyst = team === undefined ? ctx.loopBa : analystFor(board, team, { loopBa: ctx.loopBa })
  if (id === analyst || id === ctx.loopBa) roles.add('ba')
  if (sends(board, id, ctx)) roles.add('sender')
  if (isParty(board, id, ctx.handoff)) roles.add('party')
  return roles
}

const refuse = (verb, reason) => ({ ok: false, reason: `${verb}: ${reason}` })

/** Whether a caller holding `roles` may run `verb` by the table alone: some listed role is held. */
export function checkRow(verb, roles, entry = VERBS[verb]) {
  if (entry === undefined) return refuse(verb, 'unknown verb')
  if (entry.who.includes('anyone')) return { ok: true, role: 'anyone' }
  const role = entry.who.find(r => roles.has(r))
  if (role === undefined) return refuse(verb, `needs ${entry.who.join(' or ')}`)
  const tool = TOOL_OF[verb] ?? verb
  if (!roleMayUse(role === 'lead' ? LEAD_TOOL_ROLE : role, tool)) {
    return refuse(verb, `a ${role} may not use ${tool}`)
  }
  return { ok: true, role }
}

/** The one decision. A fired seat is refused everything, reads included. */
export function authorize(verb, caller, board, ctx = {}) {
  const fired = ctx.person ? undefined : firedRefusal(board, caller)
  if (fired !== undefined) return refuse(verb, fired)
  if (VERBS[verb]?.who.includes('anyone')) return checkRow(verb, new Set())
  const lacks = unproven(board, caller, ctx)
  if (lacks !== undefined) return refuse(verb, lacks)
  const actor = actorOf(caller, ctx)
  const verdict = checkRow(verb, rolesFor(board, actor, ctx))
  if (verdict.ok || actor.kind !== 'unbound') return verdict
  const hint = authorityOn(board) ? '; pass your seat_token or seat_pointer' : ''
  return refuse(verb, 'unbound caller: a role-checked verb needs a bound seat, '
    + `Orchestration or the person's token${hint}`)
}

/** `authorize`, thrown as an Error with the reason. */
export function assertAllowed(verb, caller, board, ctx) {
  const verdict = authorize(verb, caller, board, ctx)
  if (!verdict.ok) throw new Error(verdict.reason)
  return verdict.role
}

const WORK_ID_TOOLS = new Set(['work_accept', 'work_complete', 'work_decide'])
/** Tools whose team is the sending team of the hand-off `id` names. */
const FROM_TEAM_TOOLS = new Set(['handoff_lead_decide'])

/** The team that sent hand-off `id`, read from the board. */
const sendingTeam = (board, id) => board.handoffs?.[id]?.payload?.from?.team

/** The goal a call acts on: a thread's own goal wins, and a conflicting `goal` is refused. */
function goalOf(input, named) {
  const threadGoal = input.thread === undefined ? undefined : named
  if (threadGoal !== undefined && input.goal !== undefined && input.goal !== threadGoal) {
    throw new Error(`thread ${input.thread} belongs to ${threadGoal}, not ${input.goal}`)
  }
  return threadGoal ?? input.goal ?? named
}

/** The goal and work row a call's input names. */
export function contextOf(board, name, input = {}) {
  const named = board.threads?.[input.thread]?.goal ?? board.deadlocks?.[input.id]?.goal
    ?? board.ideas?.[input.id]?.goal
  const goal = goalOf(input, named)
  const work = WORK_ID_TOOLS.has(name) && name !== 'work_decide' ? input.id : input.work
  const scoped = VERBS[verbOf(name, input)]?.scope === 'team'
  const sending = FROM_TEAM_TOOLS.has(name) ? sendingTeam(board, input.id) : undefined
  const team = board.deadlocks?.[input.id]?.team ?? board.reports?.[input.report]?.team
    ?? board.meetings?.[input.id]?.team ?? sending ?? (scoped ? input.team : undefined)
  const sent = verbOf(name, input) === 'handoff_send.judge' ? sentContext(board, input.payload) : {}
  const asking = askingTeam(board, board.threads?.[input.thread])
  return { goal, work, team, handoff: input.id, sendingTeam: sending, askingTeam: asking, ...sent }
}

/** The goal, job and team a judging hand-off claims. */
function sentContext(board, payload) {
  const known = Object.values(board.handoffs ?? {}).find(h => h.payload.item === payload.item)
  const moved = known !== undefined && known.payload.goal !== payload.goal
  return {
    goal: payload.goal, job: moved ? undefined : HANDOFF_KINDS[payload.kind]?.from,
    fromTeam: payload.from?.team,
  }
}

/** The single call for a word, tool or chain word: names its verb and context from the input. */
export function guard(board, name, input = {}, trusted = {}) {
  const { person = false, loopBa, mayJudge } = trusted
  const ctx = { ...contextOf(board, name, input), person, loopBa, mayJudge }
  return assertAllowed(verbOf(name, input), input.caller, board, ctx)
}

/** True when the word's row lists the person alone, so a token is needed to run it. */
export function needsPerson(word, input = {}) {
  const who = VERBS[verbOf(word, input)]?.who
  return who !== undefined && who.length === 1 && who[0] === 'client'
}
