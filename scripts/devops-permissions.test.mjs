import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { emptyBoard, normalizeBoard } from './devops-board.mjs'
import {
  TOOL_VERB, VERBS, actorOf, analystFor, authorize, checkRow, contextOf, guard, leadOf,
  needsPerson, rolesFor, verbOf,
} from './devops-permissions.mjs'
import { COMMENT_ROLES } from './devops-scrum.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = rel => fs.readFileSync(path.join(root, rel), 'utf8')
const [LEAD, CODER, QA, BA, STRANGER, REV, SEC, OLD_LEAD, OTHER_LEAD, RES] =
  ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'aa'].map(n => `agent-0000${n}`)
const TEAM = 'team-aaaaaa'
const OTHER_TEAM = 'team-bbbbbb'
const GOAL = 'goal-111111'
const OTHER_GOAL = 'goal-222222'
const WORK = 'work-aaaaaa'
const allow = () => true
const TRUSTED = { mayJudge: allow }

function board() {
  const b = normalizeBoard(emptyBoard())
  b.goals[GOAL] = { state: 'in_progress', history: [] }
  b.goals[OTHER_GOAL] = { state: 'in_progress', history: [] }
  b.sprints['sprint-aaaaaa'] = { opened: '2026-11-01' }
  b.allocations['sprint-aaaaaa'] = { teams: [
    { team: TEAM, lead: LEAD, goals: [GOAL] },
    { team: OTHER_TEAM, lead: OTHER_LEAD, goals: [OTHER_GOAL] },
  ] }
  b.meetings['meeting-aaaaaa'] = {
    team: TEAM, kind: 'planning', state: 'held', held_at: '2026-11-29',
    record: { businessAnalyst: BA },
  }
  const row = (agent, job, state) => ({ goal: GOAL, job, agent, team: TEAM, state })
  b.assignments[WORK] = row(CODER, 'coder', 'accepted')
  for (const [agent, job] of [[QA, 'qa'], [REV, 'reviewer'], [SEC, 'security']]) {
    b.assignments[`work-${job}`] = row(agent, job, 'done')
    b.seatRoles[agent] = { primary: job, current: job, history: [] }
  }
  b.handoffs['handoff-aaaaaa'] = { payload: { from: { agent: CODER }, to: { agent: LEAD } } }
  b.seatRoles[RES] = { primary: 'researcher', current: 'researcher', history: [] }
  return b
}

const ctx = {
  goal: GOAL, work: WORK, team: TEAM, job: 'qa', fromTeam: TEAM, handoff: 'handoff-aaaaaa',
  ...TRUSTED,
}
const can = (verb, caller, extra = {}, b = board()) =>
  authorize(verb, caller, b, { ...ctx, ...extra }).ok

/** The intended roles per verb, written out apart from the table so a widened row fails. */
const CONTRACT = {
  'client,orch,seat': ['pointer-open', 'pointer-close', 'pointer-seat'],
  'ba,orch': ['draft', 'goal-vision.ba'],
  ba: ['blocker-concern', 'blocker-park', 'advice-check',
    'steer', 'allocate', 'ba-document', 'ba-pass', 'loop-sign', 'deadlock-resolve', 'goal_scan',
    'report_new_approach', 'bug_report', 'work_decide', 'idea_ba_decide', 'client_message_step'],
  anyone: ['status', 'identity', 'publication', 'push-scope', 'log', 'documents', 'loop-status',
    'deadlock-scan', 'open', 'messages', 'closure', 'chain.waiting', 'tag_history',
    'version_check', 'cleanup_scan', 'story_guidance', 'config_set', 'strictness',
    'packages_report', 'project_map', 'symbol_find', 'package-plan',
    'boundaries_check', 'project_digest', 'gitdiagram_read', 'memory_feedback_list',
    'memory_learned_list', 'clock', 'outcome', 'blockers', 'packages', 'budget-suggest',
    'schedule', 'schedule-due', 'meeting-brief', 'board_stories', 'ideas_list',
    'client_messages', 'staffing_report', 'token-status'],
  'ba,client': ['fire.set'],
  'ba,client,orch': ['fire'],
  client: ['blocker-answer',
    'publication.set', 'push-scope.set', 'publish-approve', 'documents.set', 'vision',
    'answer', 'satisfied', 'continue', 'messages.set', 'closure.set', 'chain.approve',
    'chain.deny', 'chain.bug', 'chain.load', 'config_set.set', 'sprint-waive', 'strictness.set',
    'clock-waive', 'clock-join', 'clock-leave', 'limits', 'package-override', 'token-off',
    'token-accept'],
  'orch,seat': ['publish-sign', 'publish-deny', 'memory_feedback_add',
    'memory_override_record'],
  'orch,researcher': ['mindmap_note', 'story_new', 'story_link'],
  orch: ['retry', 'loop-advance', 'concern', 'close', 'duty', 'roles', 'board_create_sprint',
    'board_add_goal', 'board_move_goal', 'handoff_route', 'board_spin_up', 'report_prepare',
    'report_forward',
    'board_allow_same_team', 'catalog_finalize', 'install_devops_team',
    'ensure_gitignore', 'add_language', 'mindmap_build', 'tag_create', 'tag_pr',
    'release_version', 'ghas_plan', 'clock-advance', 'package-result', 'client_message',
    'staffing_plan'],
  'assignee,lead': ['idea_raise'],
  lead: ['advice-sign', 'deadlock-raise', 'deadlock-forward', 'rework-escalate',
    'package-approve', 'reassign', 'idea_lead_decide',
    'meeting_schedule',
    'meeting_hold',
    'goal_signoff', 'bug_issue', 'bug_filed', 'team_board_open', 'catalog_decide'],
  'assignee,ba,client,lead,orch,qa,reviewer,security': ['comment', 'thread_open', 'thread_reply',
    'thread_resolve', 'thread_mark_read'],
  assignee: ['hours', 'work_accept', 'work_complete', 'blocker-note', 'pass-send'],
  'assignee,lead,orch': ['blocker-clear', 'blocker-try'],
  'assignee,reviewer,lead,orch': ['blocker-consult'],
  security: ['package-scan'],
  'lead,orch': ['budget', 'goal-vision.lead', 'blocker-raise', 'blocker-research', 'pass-retry',
    'blocker-pair', 'blocker-pass', 'blocker-advice', 'work_assign'],
  'ba,lead': ['schedule-book'],
  'ba,lead,orch': ['board_story_enter', 'board_story_import', 'board_story_plan',
    'board_story_issue'],
  'ba,lead,orch,researcher': ['board_story_resource'],
  'client,orch': ['chain.pushed', 'chain.merged', 'seat-move', 'token-issue'],
  sender: ['handoff_send.judge'],
  party: ['handoff_ack', 'handoff_close'],
  'lead,member': ['handoff_lead_decide'],
  seat: ['chain.merge-ok', 'chain.merge-deny', 'chain.done', 'chain.raise', 'handoff_send',
    'goal_merge', 'goal_done', 'goal_raise', 'team_item_add',
    'team_item_move', 'team_item_signoff', 'catalog_release', 'catalog_pull', 'catalog_request',
    'clock-report', 'package-request', 'schedule-skip', 'schedule-forward', 'schedule-hold',
    'board_story_criterion', 'estimate'],
}
const expected = {}
for (const [roles, verbs] of Object.entries(CONTRACT)) {
  verbs.forEach(verb => { expected[verb] = roles.split(',') })
}

test('the table is exactly the contract: no row widened, narrowed or missing', () => {
  for (const verb of Object.keys(VERBS)) {
    assert.ok(expected[verb], `${verb} has no contract row in the test`)
    assert.deepEqual([...VERBS[verb].who].sort(), [...expected[verb]].sort(), verb)
  }
  assert.deepEqual(Object.keys(expected).filter(v => VERBS[v] === undefined), [])
})

const SCOPES = {
  'deadlock-raise': 'goal', 'deadlock-resolve': 'goal', 'deadlock-forward': 'goal',
  'rework-escalate': 'goal', 'package-request': 'goal', 'package-scan': 'goal',
  'package-approve': 'goal', 'blocker-note': 'work', 'blocker-clear': 'work',
  'blocker-raise': 'team', 'blocker-research': 'work', 'blocker-try': 'work',
  'blocker-pair': 'work', 'blocker-pass': 'work', 'blocker-consult': 'work',
  'blocker-advice': 'work', 'blocker-concern': 'work', 'blocker-park': 'work',
  'blocker-answer': 'work', retry: 'none',
  'pass-send': 'work', 'pass-retry': 'work', 'advice-sign': 'work',
  'advice-check': 'work',
  'goal-vision.ba': 'goal', 'goal-vision.lead': 'goal', comment: 'goal',
  'handoff_send.judge': 'goal', thread_open: 'goal', thread_reply: 'goal',
  thread_resolve: 'goal', thread_mark_read: 'goal', goal_scan: 'goal',
  goal_signoff: 'goal', bug_filed: 'goal', hours: 'work', budget: 'work',
  reassign: 'work', work_decide: 'work', work_accept: 'work', work_complete: 'work',
  handoff_ack: 'handoff', handoff_close: 'handoff', handoff_lead_decide: 'handoff',
  meeting_schedule: 'team', 'schedule-book': 'team',
  meeting_hold: 'team', bug_issue: 'team', team_board_open: 'team', catalog_decide: 'team',
  work_assign: 'team',
  board_story_enter: 'team', board_story_import: 'team', board_story_plan: 'team',
  board_story_issue: 'team', board_story_resource: 'team',
  idea_raise: 'goal', idea_lead_decide: 'goal', idea_ba_decide: 'goal',
}

test('each verb keeps its scope, including meeting_schedule on a team', () => {
  for (const verb of Object.keys(VERBS)) {
    assert.equal(VERBS[verb].scope, SCOPES[verb] ?? 'none', verb)
  }
  assert.deepEqual(Object.keys(SCOPES).filter(verb => VERBS[verb] === undefined), [])
})

const CALLERS = {
  unbound: { caller: undefined, roles: [] },
  client: { caller: undefined, person: true, roles: ['client'] },
  orch: { caller: 'orchestration', roles: ['orch'] },
  stranger: { caller: STRANGER, roles: ['seat'] },
  assignee: { caller: CODER, roles: ['seat', 'assignee', 'party'] },
  lead: { caller: LEAD, roles: ['seat', 'lead', 'party'] },
  ba: { caller: BA, roles: ['seat', 'ba'] },
  researcher: { caller: RES, roles: ['seat', 'researcher'] },
  qa: { caller: QA, roles: ['seat', 'qa', 'sender'] },
  reviewer: { caller: REV, roles: ['seat', 'reviewer'] },
  security: { caller: SEC, roles: ['seat', 'security'] },
}

const MEMBER_VERB = 'handoff_lead_decide'

test('member opens only the lead decision: no other verb lists it or changes with it', () => {
  const rows = Object.keys(VERBS).filter(verb => VERBS[verb].who.includes('member'))
  assert.deepEqual(rows, [MEMBER_VERB])
  for (const verb of Object.keys(VERBS).filter(v => v !== MEMBER_VERB)) {
    const anyone = VERBS[verb].who.includes('anyone')
    assert.equal(checkRow(verb, new Set(['seat', 'member'])).ok,
      anyone || VERBS[verb].who.includes('seat'), verb)
    for (const [name, who] of Object.entries(CALLERS)) {
      const base = { ...ctx, person: who.person }
      const plain = authorize(verb, who.caller, board(), base).ok
      const sending = authorize(verb, who.caller, board(), { ...base, sendingTeam: TEAM }).ok
      assert.equal(sending, plain, `${verb} as ${name}`)
    }
  }
})

test('member is read only for the lead decision, from the hand-off on the board', () => {
  const b = board()
  b.handoffs['handoff-aaaaaa'].payload.from.team = TEAM
  const id = 'handoff-aaaaaa'
  assert.equal(contextOf(b, MEMBER_VERB, { id }).sendingTeam, TEAM)
  for (const tool of ['handoff_ack', 'handoff_close', 'handoff_route', 'handoff_send']) {
    assert.equal(contextOf(b, tool, { id }).sendingTeam, undefined, tool)
  }
  const forged = contextOf(b, 'handoff_ack', { id, sendingTeam: TEAM, team: TEAM })
  assert.equal(forged.sendingTeam, undefined)
  const coder = actorOf(CODER)
  assert.equal(rolesFor(b, coder, { team: TEAM }).has('member'), false)
  assert.equal(rolesFor(b, coder, { sendingTeam: TEAM }).has('member'), true)
  assert.equal(rolesFor(b, actorOf(STRANGER), { sendingTeam: TEAM }).has('member'), false)
})

test('every row: a caller holding a listed role passes, any other is refused', () => {
  for (const verb of Object.keys(VERBS)) {
    for (const [name, who] of Object.entries(CALLERS)) {
      const granted = expected[verb].includes('anyone')
        || who.roles.some(r => expected[verb].includes(r))
      const verdict = authorize(verb, who.caller, board(), { ...ctx, person: who.person })
      assert.equal(verdict.ok, granted, `${verb} as ${name}: ${verdict.reason ?? 'allowed'}`)
    }
  }
})

test('roleMayUse alone refuses a lead the row would otherwise accept', () => {
  const lead = new Set(['lead'])
  const row = { scope: 'none', who: ['lead'] }
  assert.equal(checkRow('budget', lead, row).ok, true)
  for (const verb of ['publish-approve', 'chain.approve', 'publication.set', 'chain.pushed',
    'closure.set', 'concern', 'close']) {
    const verdict = checkRow(verb, lead, row)
    assert.equal(verdict.ok, false, verb)
    assert.match(verdict.reason, /may not use/)
  }
})

test('an unknown verb and an unbound caller are refused', () => {
  assert.equal(can('nonsense', 'orchestration'), false)
  assert.match(authorize('work_assign', undefined, board()).reason, /unbound/)
  assert.equal(can('work_assign', 'client'), false)
  assert.equal(can('work_assign', 'orchestration'), true)
  assert.equal(authorize('work_assign', LEAD, board(), { team: TEAM }).ok, true)
})

test('only the ctx passed by the caller makes the person; input cannot', () => {
  const b = board()
  const typed = { caller: STRANGER, person: true, goal: GOAL }
  assert.throws(() => guard(b, 'vision', typed), /needs client/)
  assert.throws(() => guard(b, 'vision', { caller: undefined, person: true }), /unbound/)
  assert.equal(guard(b, 'vision', { caller: undefined }, { person: true }), 'client')
  assert.equal('person' in contextOf(b, 'vision', { person: true }), false)
  const forged = { caller: STRANGER, loopBa: STRANGER, mayJudge: allow, team: TEAM, goal: GOAL }
  assert.throws(() => guard(b, 'ba-pass', forged), /needs ba/)
  assert.equal(guard(b, 'ba-pass', { caller: STRANGER }, { loopBa: STRANGER }), 'ba')
  const judge = { caller: QA, goal: GOAL, mayJudge: allow }
  assert.throws(() => guard(b, 'comment', judge), /needs/)
  assert.equal(guard(b, 'comment', { caller: QA, goal: GOAL }, TRUSTED), 'qa')
})

test('the team comes from the board: a lead of team A has no lead role on team B work', () => {
  const b = board()
  b.assignments['work-bbbbbb'] = {
    goal: OTHER_GOAL, job: 'coder', agent: CODER, team: OTHER_TEAM, state: 'accepted',
  }
  const claim = { work: 'work-bbbbbb', team: TEAM }
  assert.equal(can('budget', LEAD, claim, b), false)
  assert.equal(can('budget', OTHER_LEAD, claim, b), true)
  assert.equal(contextOf(b, 'budget', { work: 'work-bbbbbb', team: TEAM }).team, undefined)
  assert.equal(guard(b, 'comment', { caller: OTHER_LEAD, goal: OTHER_GOAL, team: TEAM }), 'lead')
  assert.throws(() => guard(b, 'comment', { caller: LEAD, goal: OTHER_GOAL, team: TEAM }))
})

test('lead and analyst follow the newest allocation and planning', () => {
  const b = board()
  b.sprints['sprint-bbbbbb'] = { opened: '2026-11-15' }
  b.allocations['sprint-bbbbbb'] = { teams: [{ team: TEAM, lead: OLD_LEAD, goals: [] }] }
  assert.equal(leadOf(b, TEAM), OLD_LEAD)
  assert.equal(can('budget', OLD_LEAD, {}, b), true)
  assert.equal(can('budget', LEAD, {}, b), false)
  b.meetings['meeting-bbbbbb'] = {
    team: TEAM, kind: 'planning', state: 'held', held_at: '2026-12-01',
    record: { businessAnalyst: STRANGER },
  }
  assert.equal(analystFor(b, TEAM), STRANGER)
  assert.equal(analystFor(b, TEAM, { sprint: 'sprint-x' }), undefined)
  assert.equal(analystFor(b, 'team-cccccc', { loopBa: BA }), BA)
})

test('a judging role fails closed without mayJudge, and while on loan', () => {
  const holds = (b, extra) => rolesFor(b, actorOf(QA), { goal: GOAL, ...extra }).has('qa')
  assert.equal(holds(board(), TRUSTED), true)
  assert.equal(holds(board(), {}), false)
  assert.equal(holds(board(), { mayJudge: () => false }), false)
  const loaned = board()
  loaned.seatRoles[QA].temporary = { job: 'coder', from: 'qa' }
  assert.equal(holds(loaned, TRUSTED), false)
  const moved = board()
  moved.seatRoles[QA].current = 'coder'
  assert.equal(holds(moved, TRUSTED), false)
})

test('hours, work and comments follow the work row and the goal', () => {
  assert.equal(can('hours', CODER), true)
  assert.equal(can('hours', LEAD), false)
  assert.equal(can('work_accept', QA), false)
  assert.equal(can('comment', 'orchestration'), true)
  assert.equal(can('comment', STRANGER), false)
})

test('needsPerson is true for client-only rows, false otherwise', () => {
  assert.equal(needsPerson('vision'), true)
  assert.equal(needsPerson('closure', { level: 'all' }), true)
  assert.equal(needsPerson('closure'), false)
  assert.equal(needsPerson('config_set', { apply: true }), true)
  assert.equal(needsPerson('comment'), false)
  assert.equal(needsPerson('nonsense'), false)
  assert.equal(verbOf('messages', { action: 'show' }), 'messages')
  assert.equal(verbOf('messages', { action: 'batches' }), 'messages.set')
})

test('every /devops word, chain word and tool without readOnlyHint true has a row', () => {
  const table = source('scripts/devops-orchestrate.mjs').split('const WORDS = {')[1]
  const words = table.split('\n}\n')[0]
  const names = [...words.matchAll(/^ {2}(?:'([a-z-]+)'|([a-z]+))\(/gm)].map(m => m[1] ?? m[2])
  assert.ok(names.length > 20)
  const rowOf = n => VERBS[n] ?? VERBS[verbOf(n, { source: 'ba' })]
  assert.deepEqual(names.filter(n => rowOf(n) === undefined), [])
  const toolList = source('mcp/server.mjs').split('\nconst RESOURCES = [')[0]
  const tools = toolList.split("\n    name: '").slice(1)
    .filter(block => !block.includes('readOnlyHint: true') && block.includes('inputSchema'))
    .map(block => block.split("'")[0])
  const missing = tools.filter(t => rowOf(TOOL_VERB[t] ?? t) === undefined)
  assert.deepEqual(missing, [])
  for (const word of ['approve', 'deny', 'bug', 'load', 'pushed', 'merged', 'merge-ok',
    'merge-deny', 'done', 'raise', 'waiting']) assert.ok(VERBS[`chain.${word}`], word)
})

test('every setting form verbOf can name is a row of the table', () => {
  const sources = source('scripts/devops-permissions.mjs')
  const settings = sources.split('const SETTERS = ')[1].split('\n})')[0]
  const words = [...settings.matchAll(/(?:^|\s)(?:'([a-z_-]+)'|([a-z_]+)): \{ field: '([a-z]+)'/gm)]
  assert.ok(words.length >= 6)
  for (const [, quoted, bare, field] of words) {
    const word = quoted ?? bare
    const verb = verbOf(word, { [field]: 'x' })
    assert.equal(verb, `${word}.set`)
    assert.ok(VERBS[verb], `${verb} has no row`)
    assert.ok(VERBS[word], `${word} has no row`)
  }
})

test('a researcher may use the story and mind-map notes; a coder or a loaned seat may not', () => {
  for (const verb of ['mindmap_note', 'story_new', 'story_link']) {
    assert.equal(can(verb, RES), true, verb)
    assert.equal(can(verb, CODER), false, verb)
    assert.equal(can(verb, STRANGER), false, verb)
  }
  const loaned = board()
  loaned.seatRoles[RES].temporary = { job: 'coder', from: 'researcher' }
  assert.equal(can('story_new', RES, {}, loaned), false)
  const working = board()
  const research = { goal: GOAL, job: 'researcher', agent: CODER, state: 'accepted' }
  working.assignments['work-res'] = research
  assert.equal(can('story_new', CODER, {}, working), true)
})

test('comment returns the most specific role, not assignee for a judge with an open row', () => {
  const b = board()
  const open = (agent, job) => ({ goal: GOAL, job, agent, team: TEAM, state: 'accepted' })
  b.assignments['work-qa-open'] = open(QA, 'qa')
  b.assignments['work-lead'] = open(LEAD, 'coder')
  const role = caller => guard(b, 'comment', { caller, goal: GOAL }, TRUSTED)
  assert.equal(role(QA), 'qa')
  assert.equal(role(LEAD), 'lead')
  assert.equal(role(CODER), 'assignee')
  assert.equal(role('orchestration'), 'orch')
  assert.equal(guard(b, 'comment', { goal: GOAL }, { person: true }), 'client')
})

test('the comment row and the roles commentOn can stamp name the same roles', () => {
  assert.deepEqual([...VERBS.comment.who].sort(), [...COMMENT_ROLES].sort())
  for (const verb of ['thread_open', 'thread_reply']) {
    assert.deepEqual([...VERBS[verb].who].sort(), [...COMMENT_ROLES].sort(), verb)
  }
})

test('only the lead of the meeting\'s own team holds it; the team comes from the board', () => {
  const held = caller => guard(board(), 'meeting_hold', { caller, id: 'meeting-aaaaaa' }, {})
  assert.equal(held(LEAD), 'lead')
  for (const other of [OTHER_LEAD, CODER, BA, STRANGER, 'orchestration']) {
    assert.throws(() => held(other), /needs lead/, other)
  }
  const claimed = { caller: OTHER_LEAD, id: 'meeting-aaaaaa', team: OTHER_TEAM }
  assert.throws(() => guard(board(), 'meeting_hold', claimed, {}), /needs lead/)
  assert.equal(contextOf(board(), 'meeting_hold', { id: 'meeting-aaaaaa' }).team, TEAM)
})

test('a vision note is written by the role its source names, never as the client', () => {
  const note = (caller, source, person) => authorize(
    verbOf('goal_vision', { source }), caller, board(), { ...ctx, person },
  )
  assert.equal(note(BA, 'ba').ok, true)
  assert.equal(note(LEAD, 'lead').ok, true)
  assert.equal(note('orchestration', 'ba').ok, true)
  for (const caller of [STRANGER, CODER, RES, QA]) {
    assert.equal(note(caller, 'ba').ok, false, `${caller} as ba`)
    assert.equal(note(caller, 'lead').ok, false, `${caller} as lead`)
  }
  assert.equal(note(BA, 'lead').ok, false, 'the BA is not the lead')
  for (const caller of [BA, LEAD, STRANGER, 'orchestration']) {
    assert.equal(note(caller, 'client').ok, false, `${caller} as client`)
  }
  assert.equal(note(undefined, 'client', true).ok, false, 'the person uses the vision word')
})
