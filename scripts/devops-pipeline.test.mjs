import assert from 'node:assert/strict'
import test from 'node:test'

import {
  addGoal, createSprint, emptyBoard, sendHandoff,
} from './devops-board.mjs'
import { validateEnvelope } from './devops-envelopes.mjs'
import { makeHandoff, validateHandoff } from './devops-handoff.mjs'
import {
  PIPELINE, assertStage, isSigned, passStage, pipelineStages, sendBack,
} from './devops-pipeline.mjs'
import { REVIEW_FIXTURE, securityReviewOf } from './devops-review-fixture.mjs'
import {
  baSignOff, clientSignOff, prepareMerge,
} from './devops-scrum.mjs'

const AT = '2026-12-17T10:00:00Z'
const GOAL = 'goal-7f0a12'
const ITEM = 'item-3c9e41'
const RESEARCHER = 'agent-0f0f0f'
const CODER = 'agent-0a0a0a'
const REVIEWER = 'agent-0b0b0b'
const QA = 'agent-0c0c0c'
const SECURITY = 'agent-0d0d0d'
const BA = 'agent-0e0e0e'
const T_BUILD = 'team-1a2b3c'
const T_REVIEW = 'team-4d5e6f'
const T_QA = 'team-5e5e5e'
const T_SEC = 'team-6f6f6f'
const T_JUDGE = T_QA
const ARTIFACTS = Object.freeze({
  branch: 'side/parser', commit: 'a'.repeat(40), tree: 'b'.repeat(40), files: ['src/parse.js'],
})

function boardWithGoal() {
  const sprint = createSprint(emptyBoard(), { name: 'Sprint 1', at: AT, mint: () => '111111' })
  const board = addGoal(sprint.board, { goal: GOAL, title: 'Parser', sprint: sprint.id, at: AT })
  board.goals[GOAL].signoffs = [
    { step: 'peer', by: 'agent-111111', at: AT },
    { step: 'lead', by: 'agent-222222', at: AT },
    { step: 'ba', by: BA, at: AT },
    { step: 'ba_final', by: BA, at: AT },
  ]
  board.goals[GOAL].state = 'security'
  return board
}

const base = { item: ITEM, goal: GOAL, created: AT, artifacts: ARTIFACTS }

test('the pipeline order is the decided order, and an unknown stage is refused', () => {
  assert.deepEqual([...PIPELINE], [
    'research', 'coder', 'review', 'qa', 'security', 'ba', 'orchestrating', 'human',
  ])
  assert.deepEqual(pipelineStages(), [...PIPELINE])
  assert.throws(() => assertStage('docs'), /unknown stage/)
  const refused = validateEnvelope({
    kind: 'research-to-coder', item: ITEM, goal: GOAL, signed_by: RESEARCHER,
    from: { job: 'researcher', agent: RESEARCHER, team: T_BUILD },
    to: { job: 'coder', agent: CODER, team: T_BUILD },
    reason: '', blame: null, created: AT, artifacts: ARTIFACTS, stage: 'docs',
  })
  assert.equal(refused.ok, false)
})

test('every stage pass and send-back is a validated Handoff envelope', () => {
  const research = makeHandoff('research-to-coder', {
    ...base, signedBy: RESEARCHER, fromAgent: RESEARCHER, fromTeam: T_BUILD,
    toAgent: CODER, toTeam: T_BUILD,
  })
  assert.equal(validateHandoff(research).ok, true)
  assert.equal(validateEnvelope(research).ok, true)
  const qaBack = makeHandoff('triage', {
    item: ITEM, goal: GOAL, created: AT, signedBy: QA, fromAgent: QA, fromTeam: T_JUDGE,
    toAgent: '', toTeam: T_BUILD, reason: 'lint passes still fails', criterion: 'lint passes',
    blame: { agent: CODER, team: T_BUILD },
  })
  assert.equal(validateEnvelope(qaBack).ok, true)
  const noBlame = { ...qaBack, blame: null }
  assert.equal(validateHandoff(noBlame).ok, false)
  assert.equal(validateEnvelope(noBlame).ok, false)
})

test('a send-back from QA returns the item to the Coder and voids later signatures', () => {
  const board = boardWithGoal()
  const payload = makeHandoff('triage', {
    item: ITEM, goal: GOAL, created: AT, signedBy: QA, fromAgent: QA, fromTeam: T_QA,
    toAgent: '', toTeam: T_BUILD, reason: 'lint passes still fails', criterion: 'lint passes',
    blame: { agent: CODER, team: T_BUILD },
  })
  const sent = sendBack(board, {
    stage: 'qa', point: 'lint passes', payload, caller: QA, at: AT, mint: () => 'aaaaaa',
  })
  assert.equal(sent.board.goals[GOAL].state, 'in_progress')
  assert.deepEqual(sent.board.goals[GOAL].signoffs, [])
})

test('an item fails QA, returns to the Coder, then passes every stage', () => {
  let board = boardWithGoal()
  board.goals[GOAL].signoffs = []
  board.goals[GOAL].state = 'in_progress'
  const research = makeHandoff('research-to-coder', {
    ...base, signedBy: RESEARCHER, fromAgent: RESEARCHER, fromTeam: T_BUILD,
    toAgent: CODER, toTeam: T_BUILD,
  })
  board = passStage(board, {
    stage: 'research', payload: research, caller: RESEARCHER, at: AT, mint: () => '100001',
  }).board
  const reviewReq = makeHandoff('coder-to-review', {
    ...base, review: REVIEW_FIXTURE, signedBy: CODER, fromAgent: CODER, fromTeam: T_BUILD,
    toAgent: REVIEWER, toTeam: T_REVIEW, reason: 'ready for review',
  })
  board = passStage(board, {
    stage: 'coder', payload: reviewReq, caller: CODER, at: AT, mint: () => '100002',
  }).board
  const failed = makeHandoff('triage', {
    item: ITEM, goal: GOAL, created: AT, signedBy: QA, fromAgent: QA, fromTeam: T_QA,
    toAgent: '', toTeam: T_BUILD, reason: 'lint passes still fails', criterion: 'lint passes',
    blame: { agent: CODER, team: T_BUILD },
  })
  board = sendBack(board, {
    stage: 'qa', point: 'lint passes', payload: failed, caller: QA, at: AT, mint: () => '100003',
  }).board
  assert.equal(board.goals[GOAL].state, 'in_progress')

  board = passStage(board, {
    stage: 'research', payload: research, caller: RESEARCHER, at: AT, mint: () => '100004',
  }).board
  const second = passStage(board, {
    stage: 'coder', payload: reviewReq, caller: CODER, at: AT, mint: () => '100005',
  })
  board = second.board
  board.handoffs[second.id].lead_ok = { by: 'agent-222222', at: AT }
  const toQa = makeHandoff('review-to-qa', {
    ...base, signedBy: REVIEWER, fromAgent: REVIEWER, fromTeam: T_REVIEW,
    toAgent: QA, toTeam: T_QA, reason: 'review passed',
  })
  board = sendHandoff(board, {
    payload: toQa, caller: REVIEWER, at: AT, mint: () => '100006',
  }).board
  const toSec = makeHandoff('qa-to-security', {
    ...base, signedBy: QA, fromAgent: QA, fromTeam: T_QA,
    toAgent: SECURITY, toTeam: T_SEC, reason: 'qa passed',
  })
  board = sendHandoff(board, {
    payload: toSec, caller: QA, at: AT, mint: () => '100007',
  }).board
  const clear = makeHandoff('security-signoff', {
    ...base, signedBy: SECURITY, fromAgent: SECURITY, fromTeam: T_SEC,
    toAgent: '', toTeam: '', result: 'clear', securityReview: securityReviewOf(ITEM),
  })
  assert.equal(clear.to.job, 'ba')
  board = passStage(board, {
    stage: 'security', payload: clear, caller: SECURITY, at: AT, mint: () => '100008',
  }).board
  const baPass = makeHandoff('ba-signoff', {
    ...base, signedBy: BA, fromAgent: BA, fromTeam: T_BUILD, toAgent: '', toTeam: '',
  })
  board = passStage(board, {
    stage: 'ba', payload: baPass, caller: BA, at: AT, mint: () => '100009',
  }).board
  const human = makeHandoff('human-signoff', {
    ...base, signedBy: 'client', fromAgent: 'client', fromTeam: T_BUILD,
    toAgent: '', toTeam: '',
  })
  assert.throws(() => passStage(board, {
    stage: 'human', payload: human, caller: 'client', at: AT, mint: () => '10000a',
  }), /Sprint Review/)
  board.goals[GOAL].sprint_review = { held_at: AT, meeting: 'meeting-111111' }
  board.goals[GOAL].signoffs = [
    { step: 'peer', by: 'agent-111111', at: AT },
    { step: 'lead', by: 'agent-222222', at: AT },
    { step: 'ba', by: BA, at: AT },
    { step: 'ba_final', by: BA, at: AT },
  ]
  board = passStage(board, {
    stage: 'human', payload: human, caller: 'client', at: AT, mint: () => '10000a',
  }).board
  assert.equal(isSigned({ stage: 'human', humanApproved: true }), true)
  const kinds = Object.values(board.handoffs).map(h => h.payload.kind)
  for (const kind of [
    'research-to-coder', 'coder-to-review', 'triage', 'review-to-qa',
    'qa-to-security', 'security-signoff', 'ba-signoff', 'human-signoff',
  ]) {
    assert.ok(kinds.includes(kind), kind)
  }
})

test('ba_final waits for a held Sprint Review, and agents never give the human push-ok', () => {
  const board = boardWithGoal()
  board.reports = {
    'report-aaaaaa': { sprint: 'sprint-111111', goal: GOAL, team: T_BUILD, state: 'preparing' },
  }
  board.goals[GOAL].signoffs = [
    { step: 'peer', by: 'agent-111111', at: AT },
    { step: 'lead', by: 'agent-222222', at: AT },
    { step: 'ba', by: BA, at: AT },
  ]
  board.goals[GOAL].reviews = [{ step: 'ba_final', by: BA, verdict: 'ok', at: AT }]
  assert.throws(() => baSignOff(board, { goal: GOAL, ba: BA, at: AT }),
    /Sprint Review|Business Analyst/)
  assert.throws(() => prepareMerge(board, { ids: ['report-aaaaaa'], at: AT }), /ba_signed/)
  board.reports['report-bbbbbb'] = {
    sprint: 'sprint-111111', goal: GOAL, team: T_BUILD, state: 'to_person',
  }
  assert.throws(
    () => clientSignOff(board, { ids: ['report-bbbbbb'], at: AT, by: BA }),
    /agents never give the human push-ok|Sprint Review/,
  )
})

test('an item that has not passed a Sprint Review is refused at the human step', () => {
  const board = boardWithGoal()
  const human = makeHandoff('human-signoff', {
    ...base, signedBy: 'client', fromAgent: 'client', fromTeam: T_BUILD,
    toAgent: '', toTeam: '',
  })
  assert.throws(() => sendHandoff(board, {
    payload: human, caller: 'client', at: AT, mint: () => 'bbbbbb',
  }), /Sprint Review/)
  const agentTry = makeHandoff('human-signoff', {
    ...base, signedBy: BA, fromAgent: BA, fromTeam: T_BUILD, toAgent: '', toTeam: '',
  })
  assert.equal(validateHandoff(agentTry).ok, false)
})
