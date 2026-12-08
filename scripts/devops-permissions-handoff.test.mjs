import assert from 'node:assert/strict'
import test from 'node:test'

import { emptyBoard, normalizeBoard } from './devops-board.mjs'
import { guard } from './devops-permissions.mjs'

const [LEAD, CODER, QA, EVIL, SEC] = ['a1', 'a2', 'a4', 'a5', 'a7'].map(n => `agent-0000${n}`)
const [BUILD, QAT, SECT] = ['team-aaaaaa', 'team-bbbbbb', 'team-cccccc']
const G = 'goal-111111'
const S = 'sprint-aaaaaa'
const tree = 'b'.repeat(40)
const TRUSTED = { mayJudge: () => true }

function board() {
  const b = normalizeBoard(emptyBoard())
  b.goals[G] = {
    title: 'g', state: 'done', sprint: S, history: [], kind: 'bug', author_agents: [CODER],
    authors: [BUILD], signoffs: [{ step: 'lead' }, { step: 'ba' }, { step: 'ba_final' }],
    concerns: { fixed: { branch: 'side/x', commit: 'a'.repeat(40), tree } },
  }
  b.sprints[S] = { name: 's', status: 'active', opened: 't', weeks: 1, goals: [G] }
  b.allocations[S] = { task: 't', teams: [
    { name: 'B', team: BUILD, lead: LEAD, goals: [G], judges: [] },
    { name: 'Q', team: QAT, lead: 'agent-0000b1', goals: [], qa_goals: [G], judges: [] },
    { name: 'S', team: SECT, lead: 'agent-0000b2', goals: [], security_goals: [G], judges: [] },
  ] }
  const row = (agent, job, team, state) => ({ goal: G, job, agent, team, state })
  b.assignments['work-qa'] = row(QA, 'qa', QAT, 'accepted')
  b.assignments['work-sec'] = row(SEC, 'security', SECT, 'accepted')
  b.assignments['work-code'] = row(CODER, 'coder', BUILD, 'done')
  for (const [agent, job] of [[QA, 'qa'], [SEC, 'security']]) {
    b.seatRoles[agent] = { primary: job, current: job, history: [] }
  }
  return b
}

const payload = (agent, kind, from, to, more = {}) => ({
  kind, item: 'item-aaaaaa', goal: G, signed_by: agent,
  from: { job: from[0], agent, team: from[1] }, to: { job: to[0], agent: '', team: to[1] },
  reason: '', blame: null, created: '2026-11-29T10:00:00Z', ...more,
})
const REVIEW = ['review-to-qa', ['reviewer', 'team-eeeeee'], ['qa', QAT]]
const HAND = ['qa-to-security', ['qa', QAT], ['security', SECT]]
const CLEAR = ['security-signoff', ['security', SECT], ['orchestrator', '']]

const send = (b, caller, spec, more) => guard(b, 'handoff_send',
  { caller, payload: payload(caller, ...spec, more) }, TRUSTED)

test('a seat that holds no judging job cannot send the review, QA and security chain', () => {
  const b = board()
  for (const spec of [REVIEW, HAND, CLEAR]) {
    assert.throws(() => send(b, EVIL, spec, { result: 'clear' }), /needs sender/)
  }
})

test('the holder of the job, in its own team, may send; a claimed other team may not', () => {
  const b = board()
  assert.equal(send(b, QA, HAND), 'sender')
  const wrongTeam = ['qa-to-security', ['qa', SECT], ['security', SECT]]
  assert.throws(() => send(b, QA, wrongTeam), /needs sender/)
  assert.throws(() => send(b, QA, CLEAR, { result: 'clear' }), /needs sender/)
  assert.equal(send(b, SEC, CLEAR, { result: 'clear' }), 'sender')
})

test('a judge needs mayJudge; the author seat cannot send the judging job', () => {
  const b = board()
  const input = { caller: QA, payload: payload(QA, ...HAND) }
  assert.throws(() => guard(b, 'handoff_send', input), /needs sender/)
  assert.throws(() => guard(b, 'handoff_send', input, { mayJudge: () => false }), /needs sender/)
  assert.throws(() => send(b, CODER, HAND), /needs sender/)
})

test('an item belongs to the goal its earlier hand-offs name', () => {
  const b = board()
  b.goals['goal-222222'] = { title: 'h', state: 'review', history: [] }
  b.handoffs['handoff-bbbbbb'] = { payload: payload(CODER, 'coder-to-review',
    ['coder', BUILD], ['reviewer', 'team-eeeeee']), state: 'sent' }
  b.assignments['work-other'] = {
    goal: 'goal-222222', job: 'qa', agent: QA, team: QAT, state: 'accepted',
  }
  const other = { caller: QA, payload: { ...payload(QA, ...HAND), goal: 'goal-222222' } }
  assert.throws(() => guard(b, 'handoff_send', other, TRUSTED), /needs sender/)
})

test('an unrelated seat is not a party to a hand-off: ack, close and route are refused', () => {
  const b = board()
  const to = { job: 'reviewer', agent: QA, team: QAT }
  b.handoffs['handoff-cccccc'] = { state: 'sent', payload: payload(CODER, 'coder-to-review',
    ['coder', BUILD], ['reviewer', 'team-eeeeee'], { to }) }
  const ask = (verb, caller, trusted) => () => guard(b, verb,
    { caller, id: 'handoff-cccccc' }, trusted)
  assert.equal(ask('handoff_ack', QA, TRUSTED)(), 'party')
  assert.equal(ask('handoff_close', CODER, TRUSTED)(), 'party')
  assert.throws(ask('handoff_ack', EVIL, TRUSTED), /needs party/)
  assert.throws(ask('handoff_close', EVIL), /needs party/)
  assert.throws(ask('handoff_route', EVIL), /needs orch/)
})

test('the sending team\'s lead or member decides its review request; a manager may', () => {
  const b = board()
  b.handoffs['handoff-dddddd'] = { state: 'unrouted', payload: payload(CODER, 'coder-to-review',
    ['coder', BUILD], ['reviewer', 'team-eeeeee']) }
  const ask = caller => () => guard(b, 'handoff_lead_decide',
    { caller, id: 'handoff-dddddd', decision: 'approve' }, TRUSTED)
  assert.equal(ask(LEAD)(), 'lead')
  assert.equal(ask(CODER)(), 'member')
  assert.throws(ask(QA), /needs lead or member/)
  assert.throws(ask('agent-0000b1'), /needs lead or member/)
})

test('a QA seat with an open QA row comes back as qa when mayJudge is true', () => {
  const b = board()
  assert.equal(guard(b, 'comment', { caller: QA, goal: G }, TRUSTED), 'qa')
  assert.equal(guard(b, 'comment', { caller: QA, goal: G }, { mayJudge: () => false }), 'assignee')
})
