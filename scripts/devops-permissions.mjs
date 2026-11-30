// The one permission table: which role may run which verb. Every write path
// (runWord, the MCP dispatcher, devops-chain's decide) asks `authorize`; none
// keeps a table of its own. Pure: it reads the board it is given.
import { isExempt, normalizeBoard } from './devops-board.mjs'
import { HANDOFF_KINDS } from './devops-handoff.mjs'
import { isAgentId } from './devops-ids.mjs'
import { roleMayUse } from './devops-identity.mjs'
import { analystFor, leadOf } from './devops-roster.mjs'
import { teamOfGoal } from './devops-vision.mjs'

const OPEN_STATES = Object.freeze(['assigned', 'accepted'])
const JOB_ROLES = Object.freeze(['qa', 'reviewer', 'security'])
const LEAD_TOOL_ROLE = 'manager'

/** Tools a role may not use even when a row lists it (devops-identity ROLE_DENIED). */
const TOOL_OF = Object.freeze({
  'publish-approve': 'approve', 'chain.approve': 'approve', 'publication.set': 'push',
  'push-scope.set': 'push', 'chain.pushed': 'push', 'closure.set': 'gate', concern: 'gate',
  close: 'gate', 'config_set.set': 'gate',
})

/** Most specific first: `guard` returns the first role the caller holds, and comment kinds follow it. */
const COMMENTERS = ['lead', 'ba', 'qa', 'reviewer', 'security', 'assignee', 'orch', 'client']
const row = (scope, ...who) => Object.freeze({ scope, who })
const open = () => row('none', 'anyone')

/**
 * verb -> { scope, who }. `scope` says where the role is looked up (the goal,
 * the work row, the team, or nowhere). `who` lists the roles that may run it;
 * 'anyone' is a read, 'seat' is any bound seat whose own step the function
 * then checks itself. A verb missing here is refused.
 */
export const VERBS = Object.freeze({
  // The /devops words (devops-orchestrate WORDS).
  draft: row('none', 'orch', 'ba'), steer: row('none', 'ba'), allocate: row('none', 'ba'),
  status: open(), identity: open(), publication: open(), 'publication.set': row('none', 'client'),
  'push-scope': open(), 'push-scope.set': row('none', 'client'),
  'publish-sign': row('none', 'seat', 'orch'), 'publish-deny': row('none', 'seat', 'orch'),
  'publish-approve': row('none', 'client'), log: open(),
  documents: open(), 'documents.set': row('none', 'client'),
  'ba-document': row('none', 'ba'), 'ba-pass': row('none', 'ba'),
  'loop-status': open(), 'loop-sign': row('none', 'ba'), 'loop-advance': row('none', 'orch'),
  'deadlock-scan': open(), 'deadlock-raise': row('goal', 'lead'),
  'deadlock-resolve': row('goal', 'ba'), 'deadlock-forward': row('goal', 'lead'),
  'goal-vision.ba': row('goal', 'ba', 'orch'), 'goal-vision.lead': row('goal', 'lead', 'orch'),
  open: open(),
  vision: row('none', 'client'), answer: row('none', 'client'),
  satisfied: row('none', 'client'), continue: row('none', 'client'),
  messages: open(), 'messages.set': row('none', 'client'),
  // The public work-item words.
  comment: row('goal', ...COMMENTERS), hours: row('work', 'assignee'),
  budget: row('work', 'lead', 'orch'), reassign: row('work', 'lead'),
  concern: row('none', 'orch'), closure: open(), 'closure.set': row('none', 'client'),
  close: row('none', 'orch'), duty: row('none', 'orch'),
  // The devops-chain words.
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
  board_allow_same_team: row('none', 'orch'), work_assign: row('none', 'orch'),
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
})

/** MCP tools that run a /devops word map to that word's row. */
export const TOOL_VERB = Object.freeze({
  autopilot_draft: 'draft', autopilot_steer: 'steer', autopilot_allocate: 'allocate',
  autopilot_status: 'status', goal_vision: 'goal-vision', deadlock_scan: 'deadlock-scan',
  deadlock_raise: 'deadlock-raise', deadlock_resolve: 'deadlock-resolve',
  deadlock_forward: 'deadlock-forward', loop_status: 'loop-status',
  loop_report_sign: 'loop-sign', loop_advance: 'loop-advance',
  work_comment: 'comment', work_hours: 'hours', work_budget: 'budget',
  work_reassign: 'reassign', goal_status: 'status', goal_concern: 'concern',
  closure_show: 'closure', goal_close: 'close', duty_run: 'duty',
})

/** Words whose setting form is another verb: the input field that sets, and its non-setting value. */
export const SETTERS = Object.freeze({
  publication: { field: 'branch' }, 'push-scope': { field: 'scope' },
  documents: { field: 'request' }, messages: { field: 'action', shows: 'show' },
  closure: { field: 'level' }, config_set: { field: 'apply' },
})

/** Hand-off kinds whose sender must hold the job the kind names on the goal. */
const JUDGE_KINDS = Object.freeze([
  'coder-to-review', 'review-to-qa', 'qa-to-security', 'security-signoff', 'review-send-back',
  'security-send-back', 'research-send-back', 'triage',
])

/**
 * The verb a word or tool runs with this input (`closure` shows, `closure.set`
 * sets; a vision note's source names its verb, so only a source's own role may
 * write it and the client's source is not reachable by a seat).
 */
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
  const team = derived ?? ctx.team
  return { work, goal, team }
}

/** The states in which a seat holds the work it was given: taken up, or finished. */
const HOLDING = new Set(['accepted', 'done'])

const worksOn = (board, id) => Object.values(board.assignments ?? {})
  .filter(w => w.agent === id && w.state !== 'released' && w.state !== 'declined')

/**
 * Whether `id` may judge `goal` in `role`: it acts in that role now and not on
 * loan (`seatRoles.temporary`), and the injected `mayJudge(board, id, goal)`
 * (devops-duty.mjs) says it did not author the goal; an allowSameTeam
 * allowance for the row's team is passed on as `{ exempt, team }`. Without `mayJudge` the
 * answer is no: the check fails closed.
 */
function judgesGoal(board, { id, role, team }, goal, mayJudge) {
  const seat = board.seatRoles?.[id]
  const exempt = team !== undefined && isExempt(board, goal, { team, agent: id, job: role })
  const free = typeof mayJudge === 'function'
    && mayJudge(board, id, goal, { exempt, team }) === true
  return free && seat?.current === role && !seat.temporary
}

const jobRoles = (board, id, goal, mayJudge) => {
  const held = worksOn(board, id).filter(w => w.goal === goal)
  return JOB_ROLES.filter(role => held.some(w => w.job === role
    && judgesGoal(board, { id, role, team: w.team }, goal, mayJudge)))
}

/**
 * Whether `by` holds `role` for the publication chain, by the same rules as
 * `rolesFor`. A judging role holds only if every goal the seat was given that
 * job on passes `judgesGoal`. The BA is the loop's (`ba`).
 */
export function holdsRole(board, by, role, { ba, mayJudge } = {}) {
  if (role === 'orchestration') return by === 'orchestration'
  if (role === 'client') return by === 'client'
  if (role === 'ba') return by === ba
  const normal = normalizeBoard(board)
  const given = worksOn(normal, by).filter(w => w.job === role && HOLDING.has(w.state))
  if (JOB_ROLES.includes(role)) {
    const judges = w => judgesGoal(normal, { id: by, role, team: w.team }, w.goal, mayJudge)
    return given.length > 0 && given.every(judges)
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

/**
 * Whether `id` may send a hand-off of the job `ctx.job` from team `ctx.fromTeam`
 * on `ctx.goal`: it holds that job there in that team (its work row), and a
 * judging job also needs the injected `mayJudge`. The sender's team is the one
 * the board knows, never the one the payload claims.
 */
function sends(board, id, ctx) {
  if (ctx.job === undefined || ctx.goal === undefined) return false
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
  const analyst = team === undefined ? ctx.loopBa : analystFor(board, team, { loopBa: ctx.loopBa })
  if (id === analyst || id === ctx.loopBa) roles.add('ba')
  if (sends(board, id, ctx)) roles.add('sender')
  if (isParty(board, id, ctx.handoff)) roles.add('party')
  return roles
}

const refuse = (verb, reason) => ({ ok: false, reason: `${verb}: ${reason}` })

/**
 * Whether a caller holding `roles` may run `verb` by the table alone: some
 * listed role is held, and `roleMayUse` (devops-identity.mjs) lets that role
 * use the verb's tool. `entry` defaults to the verb's row. A refusal has a
 * `reason`.
 */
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

/**
 * The one decision. Returns { ok, role } or { ok: false, reason }. Unknown
 * verbs, unbound callers and callers who hold no listed role are refused.
 * `ctx`: goal, work, team, loopBa (the loop's BA), mayJudge (injected, see
 * jobRoles); `person` is true only when the caller verified the person's token.
 */
export function authorize(verb, caller, board, ctx = {}) {
  if (VERBS[verb]?.who.includes('anyone')) return checkRow(verb, new Set())
  const actor = actorOf(caller, ctx)
  const verdict = checkRow(verb, rolesFor(board, actor, ctx))
  if (verdict.ok || actor.kind !== 'unbound') return verdict
  return refuse(verb, 'unbound caller: a role-checked verb needs a bound seat, '
    + 'Orchestration or the person\'s token')
}

/** `authorize`, thrown as an Error with the reason. */
export function assertAllowed(verb, caller, board, ctx) {
  const verdict = authorize(verb, caller, board, ctx)
  if (!verdict.ok) throw new Error(verdict.reason)
  return verdict.role
}

const WORK_ID_TOOLS = new Set(['work_accept', 'work_complete', 'work_decide'])

/** The goal a call acts on: a thread's own goal wins, and a conflicting `goal` is refused. */
function goalOf(input, named) {
  const threadGoal = input.thread === undefined ? undefined : named
  if (threadGoal !== undefined && input.goal !== undefined && input.goal !== threadGoal) {
    throw new Error(`thread ${input.thread} belongs to ${threadGoal}, not ${input.goal}`)
  }
  return threadGoal ?? input.goal ?? named
}

/**
 * The goal and work row a call's input names. The team comes from the board
 * (the work row, the goal's allocation, a deadlock or report), never from
 * input, except for a verb scoped to a team, where the named team is the
 * subject the caller must lead.
 */
export function contextOf(board, name, input = {}) {
  const named = board.threads?.[input.thread]?.goal ?? board.deadlocks?.[input.id]?.goal
  const goal = goalOf(input, named)
  const work = WORK_ID_TOOLS.has(name) && name !== 'work_decide' ? input.id : input.work
  const scoped = VERBS[verbOf(name, input)]?.scope === 'team'
  const team = board.deadlocks?.[input.id]?.team ?? board.reports?.[input.report]?.team
    ?? board.meetings?.[input.id]?.team ?? (scoped ? input.team : undefined)
  const sent = verbOf(name, input) === 'handoff_send.judge' ? sentContext(board, input.payload) : {}
  return { goal, work, team, handoff: input.id, ...sent }
}

/**
 * The goal, job and team a judging hand-off claims. An item that already has
 * hand-offs belongs to their goal: a payload naming another goal gets no job,
 * so no seat holds the sender role for it.
 */
function sentContext(board, payload) {
  const known = Object.values(board.handoffs ?? {}).find(h => h.payload.item === payload.item)
  const moved = known !== undefined && known.payload.goal !== payload.goal
  return {
    goal: payload.goal, job: moved ? undefined : HANDOFF_KINDS[payload.kind]?.from,
    fromTeam: payload.from?.team,
  }
}

/**
 * The single call for a word, tool or chain word: names its verb and context
 * from the input, then asserts. `trusted` is set by the caller of this
 * function and never read from `input`: `person` (the verified token),
 * `loopBa` (the loop's BA) and `mayJudge` (devops-duty.mjs). Returns the role
 * that granted the call.
 */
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
