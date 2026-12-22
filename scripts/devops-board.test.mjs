import assert from 'node:assert/strict'
import test from 'node:test'

import {
  BUSY_REASON,
  UNKNOWN_HOST,
  acceptWork,
  activeGoals,
  isClosed,
  assignWork,
  completeWork,
  releaseWork,
  workInbox,
  ackHandoff,
  addGoal,
  allowSameTeam,
  blameCounts,
  blameFor,
  closeHandoff,
  createSprint,
  emptyBoard,
  goalAuthors,
  inboxFor,
  leadReviewDecision,
  moveGoal,
  openSendBacks,
  backlogView,
  markThreadRead,
  openThread,
  replyThread,
  unreadThreads,
  resolveThread,
  roleView,
  routeHandoff,
  sendHandoff,
  sinceResend,
  sprintView,
  threadsFor,
} from './devops-board.mjs'
import { addWaiver } from './devops-gates.mjs'
import { lendSigner, mayJudge } from './devops-duty.mjs'
import { makeHandoff, validateHandoff } from './devops-handoff.mjs'
import { REVIEW_FIXTURE, securityReviewOf } from './devops-review-fixture.mjs'

const AT = '2026-11-23T10:00:00Z'
const GOAL = 'goal-3c9e41'
const QA = 'agent-0c0c0c'
const CODER = 'agent-0a0a0a'
const RESEARCHER = 'agent-0f0f0f'
const T_CODER = 'team-1a2b3c'
const T_QA = 'team-4d5e6f'
const ARTIFACTS = Object.freeze({
  branch: 'side/lint', commit: 'a'.repeat(40), tree: 'b'.repeat(40), files: ['src/lint.js'],
})

function triagePayload(overrides = {}) {
  return makeHandoff('triage', {
    item: 'item-3c9e41',
    goal: GOAL,
    signedBy: QA,
    fromAgent: QA,
    fromTeam: T_QA,
    toAgent: '',
    toTeam: T_CODER,
    reason: 'The lint gate still fails: lint passes',
    criterion: 'lint passes',
    blame: { agent: CODER, team: T_CODER },
    created: AT,
    ...overrides,
  })
}

function withGoal() {
  const sprint = createSprint(emptyBoard(), { name: 'Sprint 1', at: AT, mint: () => '111111' })
  const board = addGoal(sprint.board, { goal: GOAL, title: 'Lint gate', sprint: sprint.id, at: AT })
  board.handoffs['handoff-000001'] = {
    state: 'done',
    payload: {
      kind: 'research-to-coder', goal: GOAL, item: 'item-3c9e41',
      from: { agent: RESEARCHER, team: T_CODER }, to: { agent: CODER, team: T_CODER },
    },
  }
  return { sprint: sprint.id, board }
}

test('a sprint opens active with no goals, and needs a name', () => {
  const { id, board } = createSprint(emptyBoard(), {
    name: ' Sprint 1 ', at: AT, mint: () => 'aaaaaa',
  })
  assert.equal(id, 'sprint-aaaaaa')
  assert.equal(board.sprints[id].name, 'Sprint 1')
  assert.equal(board.sprints[id].status, 'active')
  assert.throws(() => createSprint(emptyBoard(), { name: ' ', at: AT }), /needs a name/)
})

test('a goal goes into a sprint and can move to another one', () => {
  const { sprint, board } = withGoal()
  assert.deepEqual(sprintView(board, sprint), [
    { goal: GOAL, title: 'Lint gate', state: 'backlog' },
  ])
  const second = createSprint(board, { name: 'Sprint 2', at: AT, mint: () => 'bbbbbb' })
  const moved = addGoal(second.board, { goal: GOAL, sprint: second.id, at: AT })
  assert.deepEqual(moved.sprints[sprint].goals, [])
  assert.deepEqual(moved.sprints[second.id].goals, [GOAL])
  assert.equal(moved.goals[GOAL].history.at(-1).event, 'moved')
})

test('a goal must be a goal hash and its sprint must exist', () => {
  assert.throws(() => addGoal(emptyBoard(), { goal: 'item-3c9e41', at: AT }), /not a goal hash/)
  const unknown = () => addGoal(emptyBoard(), { goal: GOAL, sprint: 'sprint-000000', at: AT })
  assert.throws(unknown, /unknown sprint/)
})

test('a goal moves one step at a time, may block, and resumes', () => {
  const { board } = withGoal()
  const ready = moveGoal(board, { goal: GOAL, state: 'ready', at: AT })
  assert.equal(ready.goals[GOAL].state, 'ready')
  assert.throws(() => moveGoal(ready, { goal: GOAL, state: 'qa', at: AT }), /one step at a time/)
  const blocked = moveGoal(ready, { goal: GOAL, state: 'blocked', at: AT })
  const back = moveGoal(blocked, { goal: GOAL, state: 'ready', at: AT })
  assert.equal(back.goals[GOAL].state, 'ready', 'a blocked goal resumes where it was')
  assert.equal(board.goals[GOAL].state, 'backlog', 'the input board is not changed')
})

test('a handoff is accepted only from the seat that signed it', () => {
  const { board } = withGoal()
  const payload = triagePayload()
  const wrong = () => sendHandoff(board, { payload, caller: CODER, at: AT })
  assert.throws(wrong, /only the sending seat/)
  const sent = sendHandoff(board, { payload, caller: QA, at: AT, mint: () => 'cccccc' })
  assert.equal(sent.id, 'handoff-cccccc')
  assert.equal(sent.board.handoffs[sent.id].state, 'unrouted')
})

test('a handoff must name a goal on the board and pass the validator', () => {
  const { board } = withGoal()
  const missing = triagePayload({ goal: 'goal-999999' })
  const absent = () => sendHandoff(board, { payload: missing, caller: QA, at: AT })
  assert.throws(absent, /not on the board/)
  const bad = triagePayload({ reason: '' })
  assert.throws(() => sendHandoff(board, { payload: bad, caller: QA, at: AT }), /handoff refused/)
})

test('an unrouted handoff is routed to a seat, then appears in its inbox', () => {
  const { board } = withGoal()
  const sent = sendHandoff(board, {
    payload: triagePayload(), caller: QA, at: AT, mint: () => 'eeeeee',
  })
  assert.deepEqual(inboxFor(sent.board, CODER), [])
  const routed = routeHandoff(sent.board, { id: sent.id, agent: CODER, team: T_CODER, at: AT })
  assert.equal(routed.handoffs[sent.id].state, 'sent')
  assert.equal(routed.handoffs[sent.id].payload.to.agent, CODER)
  assert.equal(inboxFor(routed, CODER)[0].id, sent.id)
  const again = () => routeHandoff(routed, { id: sent.id, agent: QA, team: T_QA, at: AT })
  assert.throws(again, /already routed/)
})

test('only the addressee acknowledges, then closes, a handoff, in that order', () => {
  const { board } = withGoal()
  const sent = sendHandoff(board, {
    payload: triagePayload(), caller: QA, at: AT, mint: () => 'eeeeee',
  })
  const routed = routeHandoff(sent.board, { id: sent.id, agent: CODER, team: T_CODER, at: AT })
  assert.throws(() => ackHandoff(routed, { id: sent.id, agent: QA, at: AT }), /only the addressee/)
  const early = () => closeHandoff(routed, { id: sent.id, agent: CODER, at: AT })
  assert.throws(early, /acknowledged before/)
  const acked = ackHandoff(routed, { id: sent.id, agent: CODER, at: AT })
  assert.equal(acked.handoffs[sent.id].state, 'acked')
  const done = closeHandoff(acked, { id: sent.id, agent: CODER, at: AT })
  assert.equal(done.handoffs[sent.id].state, 'done')
  assert.deepEqual(inboxFor(done, CODER), [], 'a done handoff leaves the inbox')
})

test('a send-back records blame on the board and in the goal history', () => {
  const { board } = withGoal()
  const payload = triagePayload()
  const sent = sendHandoff(board, { payload, caller: QA, at: AT, mint: () => 'ffffff' })
  assert.equal(sent.board.blame.length, 1)
  assert.equal(sent.board.blame[0].blamed.agent, CODER)
  assert.equal(sent.board.blame[0].by, QA)
  assert.equal(sent.board.goals[GOAL].history.at(-1).event, 'sent_back')
  assert.deepEqual(blameCounts(sent.board), { [CODER]: 1 })
  assert.equal(blameFor(sent.board, { goal: GOAL }).length, 1)
  assert.equal(blameFor(sent.board, { goal: 'goal-000000' }).length, 0)
})

test('a non send-back records no blame', () => {
  const { board } = withGoal()
  const payload = makeHandoff('research-to-coder', {
    item: 'item-3c9e41', goal: GOAL, signedBy: RESEARCHER, fromAgent: RESEARCHER,
    fromTeam: T_CODER, toAgent: CODER, toTeam: T_CODER, created: AT,
    artifacts: ARTIFACTS,
  })
  const sent = sendHandoff(board, { payload, caller: RESEARCHER, at: AT })
  assert.deepEqual(sent.board.blame, [])
})

test('a board saved before blame and threads existed still loads', () => {
  const old = { version: 1, sprints: {}, goals: {}, handoffs: {} }
  const sprint = createSprint(old, { name: 'Sprint 1', at: AT, mint: () => '222222' })
  const board = addGoal(sprint.board, { goal: GOAL, title: 'Lint gate', sprint: sprint.id, at: AT })
  const sent = sendHandoff(board, { payload: triagePayload(), caller: QA, at: AT })
  assert.equal(sent.board.blame.length, 1)
  assert.deepEqual(threadsFor(board), [])
})

test('a thread is opened, answered in turn, then resolved by the seat that opened it', () => {
  const { board } = withGoal()
  const opened = openThread(board, {
    goal: GOAL, item: 'item-3c9e41', topic: 'Repro fails on the VM',
    agent: QA, team: T_QA, body: 'Step 3 gives exit 2, not 0', at: AT, mint: () => '111aaa',
  })
  assert.equal(opened.id, 'thread-111aaa')
  const replied = replyThread(opened.board, {
    thread: opened.id, agent: CODER, team: T_CODER, body: 'Which VM image?', at: AT,
  })
  assert.equal(replied.threads[opened.id].messages.length, 2)
  assert.throws(
    () => resolveThread(replied, { thread: opened.id, agent: CODER, at: AT }),
    /only the seat that opened/,
  )
  const resolved = resolveThread(replied, { thread: opened.id, agent: QA, at: AT })
  assert.equal(resolved.threads[opened.id].state, 'resolved')
  assert.throws(
    () => replyThread(resolved, {
      thread: opened.id, agent: CODER, team: T_CODER, body: 'late', at: AT,
    }),
    /is resolved/,
  )
  assert.equal(threadsFor(resolved, { goal: GOAL }).length, 1)
})

test('a thread needs a goal on the board, an item hash, a topic and a message', () => {
  const { board } = withGoal()
  const base = {
    goal: GOAL, item: 'item-3c9e41', topic: 'T', agent: QA, team: T_QA, body: 'B', at: AT,
  }
  assert.throws(() => openThread(board, { ...base, goal: 'goal-999999' }), /not on the board/)
  assert.throws(() => openThread(board, { ...base, item: 'goal-3c9e41' }), /not an item hash/)
  assert.throws(() => openThread(board, { ...base, topic: ' ' }), /needs a topic/)
  assert.throws(() => openThread(board, { ...base, body: '' }), /first message/)
})

test('a thread is written only by a valid agent hash and team hash', () => {
  const { board } = withGoal()
  const base = {
    goal: GOAL, item: 'item-3c9e41', topic: 'T', agent: QA, team: T_QA, body: 'B', at: AT,
  }
  assert.throws(() => openThread(board, { ...base, agent: '../../etc' }), /not an agent hash/)
  assert.throws(() => openThread(board, { ...base, team: 42 }), /not a team hash/)
  const opened = openThread(board, { ...base, mint: () => '222bbb' })
  const reply = { thread: opened.id, agent: CODER, team: T_CODER, body: 'ok', at: AT }
  const badAgent = { ...reply, agent: '../../etc' }
  assert.throws(() => replyThread(opened.board, badAgent), /not an agent hash/)
  assert.throws(() => replyThread(opened.board, { ...reply, team: 42 }), /not a team hash/)
})

const REVIEWER_SEAT = 'agent-0b0b0b'
const T_REVIEW = 'team-7a8b9c'

const LEAD_SEAT = 'agent-0e1f2a'
const MEMBER_SEAT = 'agent-0e1f2b'

/** The board with T_CODER led by `lead` in the goal's sprint, other teams kept. */
function led(board, lead = LEAD_SEAT) {
  const next = structuredClone(board)
  const kept = (next.allocations?.['sprint-111111']?.teams ?? []).filter(t => t.team !== T_CODER)
  const have = new Set(kept.map(row => row.team))
  const judges = [T_REVIEW, T_QA, T_SECURITY].filter(team => !have.has(team))
    .map(team => ({ team, goals: [] }))
  const teams = [...kept, ...judges, { team: T_CODER, lead, goals: [GOAL] }]
  next.allocations = { ...next.allocations, 'sprint-111111': { teams } }
  return next
}

/** The sent review request's board once T_CODER's lead approved it. */
function approved({ id, board }) {
  return leadReviewDecision(led(board), { id, by: LEAD_SEAT, decision: 'approve', at: AT })
}

/** The coder's review request sent straight to the judging seat, not yet decided. */
function directReview(board, { reviewerTeam = T_REVIEW } = {}) {
  const payload = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    item: 'item-3c9e41', goal: GOAL, signedBy: CODER, fromAgent: CODER, fromTeam: T_CODER,
    toAgent: REVIEWER_SEAT, toTeam: reviewerTeam, reason: 'ready for review', created: AT,
  })
  return sendHandoff(board, { payload, caller: CODER, at: AT, mint: () => '333333' })
}

/** The coder's review request sent to the judging seat and approved by its lead. */
function coderToReview(board, options) {
  const sent = directReview(board, options)
  return { id: sent.id, board: approved(sent) }
}

function reviewToQa(board, { qaTeam, reviewerTeam = T_REVIEW }) {
  const payload = makeHandoff('review-to-qa', {
    item: 'item-3c9e41', goal: GOAL, signedBy: REVIEWER_SEAT, fromAgent: REVIEWER_SEAT,
    fromTeam: reviewerTeam, toAgent: QA, toTeam: qaTeam, reason: 'review passed',
    created: AT,
    artifacts: ARTIFACTS,
  })
  return sendHandoff(board, { payload, caller: REVIEWER_SEAT, at: AT, mint: () => '444444' })
}

test('the coder who wrote the work is recorded as its author team', () => {
  const { board } = withGoal()
  const sent = coderToReview(board)
  assert.deepEqual(sent.board.goals[GOAL].authors, [T_CODER])
})

test('a reviewer from the authoring team is refused', () => {
  const { board } = withGoal()
  assert.throws(() => coderToReview(board, { reviewerTeam: T_CODER }), /another team|must differ/)
})

test('a QA from the authoring team cannot judge the item later', () => {
  const { board } = withGoal()
  const reviewed = coderToReview(board).board
  assert.throws(
    () => reviewToQa(reviewed, { qaTeam: T_CODER }),
    /authored this goal/,
  )
  const qa = reviewToQa(reviewed, { qaTeam: T_QA })
  assert.equal(qa.board.handoffs[qa.id].state, 'sent')
})

test('routing a judge from the authoring team is refused too', () => {
  const { board } = withGoal()
  const reviewed = coderToReview(board).board
  const payload = makeHandoff('review-to-qa', {
    item: 'item-3c9e41', goal: GOAL, signedBy: REVIEWER_SEAT, fromAgent: REVIEWER_SEAT,
    fromTeam: T_REVIEW, toAgent: '', toTeam: T_QA, reason: 'review passed', created: AT,
    artifacts: ARTIFACTS,
  })
  const sent = sendHandoff(reviewed, {
    payload, caller: REVIEWER_SEAT, at: AT, mint: () => '555555',
  })
  assert.throws(
    () => routeHandoff(sent.board, { id: sent.id, agent: QA, team: T_CODER, at: AT }),
    /authored this goal/,
  )
})

test('Orchestration can allow one same-team review, with a reason, and it is kept', () => {
  const { board } = withGoal()
  const reviewed = coderToReview(board).board
  assert.throws(() => reviewToQa(reviewed, { qaTeam: T_CODER }), /authored this goal/)
  const blank = () => allowSameTeam(reviewed, { goal: GOAL, team: T_CODER, reason: ' ', at: AT })
  assert.throws(blank, /needs a reason/)
  const allowed = allowSameTeam(reviewed, {
    goal: GOAL, team: T_CODER, reason: 'Only one QA seat is free', at: AT,
  })
  assert.equal(allowed.exceptions.length, 1)
  const qa = reviewToQa(allowed, { qaTeam: T_CODER })
  assert.equal(qa.board.handoffs[qa.id].payload.to.team, T_CODER)
})

/** A review-to-qa hand-off to one QA seat of `qaTeam`. */
function reviewToSeat(board, { qaTeam, qaSeat, mint }) {
  const payload = makeHandoff('review-to-qa', {
    item: 'item-3c9e41', goal: GOAL, signedBy: REVIEWER_SEAT, fromAgent: REVIEWER_SEAT,
    fromTeam: T_REVIEW, toAgent: qaSeat, toTeam: qaTeam, reason: 'review passed', created: AT,
    artifacts: ARTIFACTS,
  })
  return sendHandoff(board, { payload, caller: REVIEWER_SEAT, at: AT, mint: () => mint })
}

/** The exception for T_CODER on GOAL, after one coder-to-review. */
function allowedBoard() {
  const reviewed = coderToReview(withGoal().board).board
  return allowSameTeam(reviewed, { goal: GOAL, team: T_CODER, reason: 'One QA seat free', at: AT })
}

test('a same-team exception binds to the first judging seat; another seat is refused', () => {
  const first = reviewToSeat(allowedBoard(), { qaTeam: T_CODER, qaSeat: QA, mint: 'aaa111' })
  assert.equal(first.board.exceptions[0].used_by, first.id)
  assert.equal(first.board.exceptions[0].judge, QA)
  const again = reviewToSeat(first.board, { qaTeam: T_CODER, qaSeat: QA, mint: 'aaa222' })
  assert.equal(again.board.handoffs[again.id].state, 'sent')
  const otherSeat = { qaTeam: T_CODER, qaSeat: 'agent-0e0e0e', mint: 'aaa333' }
  const other = () => reviewToSeat(first.board, otherSeat)
  assert.throws(other, /authored this goal/)
})

test('the excepted seat can send its item back, not only pass it', () => {
  const seat = { qaTeam: T_CODER, qaSeat: QA, mint: 'bbb111' }
  const received = reviewToSeat(allowedBoard(), seat).board
  const payload = triagePayload({ fromTeam: T_CODER, toTeam: T_REVIEW })
  const sent = sendHandoff(received, { payload, caller: QA, at: AT, mint: () => 'bbb222' })
  assert.equal(sent.board.handoffs[sent.id].payload.kind, 'triage')
})

test('one allowance covers one review: not a second job, not a second item', () => {
  const seat = { qaTeam: T_CODER, qaSeat: QA, mint: 'eee111' }
  const received = reviewToSeat(allowedBoard(), seat).board
  const toSecurity = seat => makeHandoff('qa-to-security', {
    item: 'item-3c9e41', goal: GOAL, signedBy: QA, fromAgent: QA, fromTeam: T_CODER,
    toAgent: seat, toTeam: T_CODER, created: AT,
    artifacts: ARTIFACTS,
  })
  const send = payload => sendHandoff(received, {
    payload, caller: QA, at: AT, mint: () => 'eee222',
  })
  assert.throws(() => send(toSecurity(QA)), /cannot hand judging work to itself/)
  assert.throws(() => send(toSecurity('agent-0e0e0e')), /authored this goal/)
  const otherItem = makeHandoff('review-to-qa', {
    item: 'item-4d4d4d', goal: GOAL, signedBy: REVIEWER_SEAT, fromAgent: REVIEWER_SEAT,
    fromTeam: T_REVIEW, toAgent: QA, toTeam: T_CODER, reason: 'review passed', created: AT,
    artifacts: ARTIFACTS,
  })
  const second = () => sendHandoff(received, {
    payload: otherItem, caller: REVIEWER_SEAT, at: AT, mint: () => 'eee333',
  })
  assert.throws(second, /authored this goal/)
})

test('an unrouted hand-off to the excepted team can still be routed to one of its seats', () => {
  const sent = reviewToSeat(allowedBoard(), { qaTeam: T_CODER, qaSeat: '', mint: 'ccc111' })
  assert.equal(sent.board.exceptions[0].used_at, undefined, 'no seat is named yet')
  const routed = routeHandoff(sent.board, { id: sent.id, agent: QA, team: T_CODER, at: AT })
  assert.equal(routed.handoffs[sent.id].state, 'sent')
  assert.equal(routed.exceptions[0].judge, QA)
})

test('routing a same-team judge through an exception uses it up', () => {
  const { board } = withGoal()
  const reviewed = coderToReview(board).board
  const allowance = { goal: GOAL, team: T_CODER, reason: 'One QA seat', at: AT }
  const allowed = allowSameTeam(reviewed, allowance)
  const payload = makeHandoff('review-to-qa', {
    item: 'item-3c9e41', goal: GOAL, signedBy: REVIEWER_SEAT, fromAgent: REVIEWER_SEAT,
    fromTeam: T_REVIEW, toAgent: '', toTeam: T_QA, reason: 'review passed', created: AT,
    artifacts: ARTIFACTS,
  })
  const sent = sendHandoff(allowed, {
    payload, caller: REVIEWER_SEAT, at: AT, mint: () => '555555',
  })
  assert.equal(sent.board.exceptions[0].used_at, undefined, 'another team judges until routed')
  const routed = routeHandoff(sent.board, { id: sent.id, agent: QA, team: T_CODER, at: AT })
  assert.equal(routed.exceptions[0].used_by, sent.id)
})

test('an exception covers only its goal and its team', () => {
  const { board } = withGoal()
  const reviewed = coderToReview(board).board
  const allowed = allowSameTeam(reviewed, { goal: GOAL, team: T_QA, reason: 'Other pod', at: AT })
  assert.throws(() => reviewToQa(allowed, { qaTeam: T_CODER }), /authored this goal/)
})

const T_SEC = 'team-9a8b7c'
const SEC_SEAT = 'agent-0d0d0d'

test('work is assigned to a seat with a description, and the seat sees it', () => {
  const { board } = withGoal()
  const made = assignWork(board, {
    goal: GOAL, job: 'coder', agent: CODER, team: T_CODER,
    description: 'Fix the lint gate on the parser', by: QA, at: AT, mint: () => '666666',
  })
  assert.equal(made.id, 'work-666666')
  assert.equal(workInbox(made.board, CODER).length, 1)
  assert.equal(workInbox(made.board, SEC_SEAT).length, 0)
  assert.equal(workInbox(made.board, CODER)[0].description, 'Fix the lint gate on the parser')
})

test('assigned work needs a goal on the board, a job, a team, and a description', () => {
  const { board } = withGoal()
  const base = {
    goal: GOAL, job: 'coder', agent: CODER, team: T_CODER,
    description: 'Do it', by: QA, at: AT,
  }
  assert.throws(() => assignWork(board, { ...base, goal: 'goal-999999' }), /not on the board/)
  assert.throws(() => assignWork(board, { ...base, job: 'pizza' }), /not a job/)
  assert.throws(() => assignWork(board, { ...base, team: 'pod-1' }), /not a team hash/)
  assert.throws(() => assignWork(board, { ...base, description: ' ' }), /needs a description/)
  const stranger = { ...base, by: 'someone' }
  assert.throws(() => assignWork(board, stranger), /orchestration or an agent hash/)
  const made = assignWork(board, { ...base, by: 'orchestration', mint: () => '999999' })
  assert.equal(made.board.assignments[made.id].assigned_by, 'orchestration')
})

test('a judging assignment binds the exception to that seat, which then gets its work', () => {
  const work = {
    goal: GOAL, job: 'qa', agent: QA, team: T_CODER,
    description: 'QA it', by: 'orchestration', at: AT,
  }
  const first = assignWork(allowedBoard(), { ...work, mint: () => 'aaaaaa' })
  assert.equal(first.board.exceptions[0].used_by, first.id)
  assert.equal(first.board.exceptions[0].judge, QA)
  const handed = reviewToSeat(first.board, { qaTeam: T_CODER, qaSeat: QA, mint: 'ddd111' })
  assert.equal(handed.board.handoffs[handed.id].state, 'sent')
  const otherSeat = { ...work, agent: 'agent-0e0e0e', mint: () => 'bbbbbb' }
  assert.throws(() => assignWork(first.board, otherSeat), /authored this goal/)
  for (const job of ['security', 'reviewer']) {
    const otherJob = { ...work, job, mint: () => 'cccccc' }
    assert.throws(() => assignWork(first.board, otherJob), /authored this goal/, job)
  }
})

test('a judging job may not go to a team that authored the goal', () => {
  const { board } = withGoal()
  const reviewed = sendHandoff(board, {
    payload: makeHandoff('coder-to-review', {
      review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
      item: 'item-3c9e41', goal: GOAL, signedBy: CODER, fromAgent: CODER, fromTeam: T_CODER,
      toAgent: '', toTeam: T_REVIEW, reason: 'ready for review', created: AT,
    }),
    caller: CODER, at: AT, mint: () => '777777',
  }).board
  assert.throws(
    () => assignWork(reviewed, {
      goal: GOAL, job: 'reviewer', agent: 'agent-0b0b0b', team: T_CODER,
      description: 'Review it', by: QA, at: AT,
    }),
    /authored this goal/,
  )
  const ok = assignWork(reviewed, {
    goal: GOAL, job: 'reviewer', agent: 'agent-0b0b0b', team: T_SEC,
    description: 'Review it', by: QA, at: AT,
  })
  assert.equal(ok.board.assignments[ok.id].state, 'assigned')
})

test('only the assigned seat accepts, and it completes only after accepting', () => {
  const { board } = withGoal()
  const made = assignWork(board, {
    goal: GOAL, job: 'security', agent: SEC_SEAT, team: T_SEC,
    description: 'Scan the parser', by: QA, at: AT, mint: () => '888888',
  })
  const wrongSeat = () => acceptWork(made.board, { id: made.id, agent: CODER, at: AT })
  assert.throws(wrongSeat, /only the assigned/)
  const early = () => completeWork(made.board, { id: made.id, agent: SEC_SEAT, at: AT })
  assert.throws(early, /accepted before/)
  const acc = acceptWork(made.board, { id: made.id, agent: SEC_SEAT, at: AT })
  assert.equal(acc.assignments[made.id].state, 'accepted')
  const done = completeWork(acc, { id: made.id, agent: SEC_SEAT, at: AT })
  assert.equal(done.assignments[made.id].state, 'done')
  assert.deepEqual(workInbox(done, SEC_SEAT), [], 'done work leaves the inbox')
})

test('a thread reaches the goal authors and its opener, and their unread counts', () => {
  const { board } = withGoal()
  const reviewed = coderToReview(board).board
  const opened = openThread(reviewed, {
    goal: GOAL, item: 'item-3c9e41', topic: 'Repro fails', agent: QA, team: T_QA,
    body: 'Step 3 gives exit 2', at: AT, mint: () => 'a1b2c3',
  })
  assert.deepEqual(opened.board.threads[opened.id].participants.sort(), [CODER, QA].sort())
  assert.deepEqual(unreadThreads(opened.board, CODER), [
    { id: opened.id, goal: GOAL, topic: 'Repro fails', unread: 1 },
  ])
  assert.deepEqual(unreadThreads(opened.board, QA), [], 'the opener has read its own thread')
  assert.deepEqual(unreadThreads(opened.board, REVIEWER_SEAT), [], 'not a participant')
})

test('a reply makes the thread unread for the others, and a read clears it', () => {
  const { board } = withGoal()
  const reviewed = coderToReview(board).board
  const opened = openThread(reviewed, {
    goal: GOAL, item: 'item-3c9e41', topic: 'Repro fails', agent: QA, team: T_QA,
    body: 'Step 3 gives exit 2', at: AT, mint: () => 'd4e5f6',
  })
  const replied = replyThread(opened.board, {
    thread: opened.id, agent: CODER, team: T_CODER, body: 'Which image?', at: AT,
  })
  assert.equal(unreadThreads(replied, QA)[0].unread, 1)
  assert.deepEqual(unreadThreads(replied, CODER), [], 'the replier has read its own reply')
  const read = markThreadRead(replied, { thread: opened.id, agent: QA })
  assert.deepEqual(unreadThreads(read, QA), [])
  assert.throws(
    () => markThreadRead(read, { thread: opened.id, agent: REVIEWER_SEAT }),
    /only a participant/,
  )
})

test('a blocked goal can only resume at the state it was blocked from', () => {
  const { board } = withGoal()
  const ready = moveGoal(board, { goal: GOAL, state: 'ready', at: AT })
  const blocked = moveGoal(ready, { goal: GOAL, state: 'blocked', at: AT })
  assert.throws(() => moveGoal(blocked, { goal: GOAL, state: 'done', at: AT }), /resumes at ready/)
  assert.throws(() => moveGoal(blocked, { goal: GOAL, state: 'in_progress', at: AT }), /resumes at/)
})

test('the backlog lists the goals that belong to no sprint', () => {
  const { board } = withGoal()
  const loose = addGoal(board, { goal: 'goal-7f0a12', title: 'Loose', at: AT })
  assert.deepEqual(backlogView(loose), [{ goal: 'goal-7f0a12', title: 'Loose', state: 'backlog' }])
})

test('moving a goal to another sprint keeps its authors, so independence still holds', () => {
  const { board, sprint } = withGoal()
  const reviewed = directReview(board).board
  const second = createSprint(reviewed, { name: 'Sprint 2', at: AT, mint: () => 'cccccc' })
  const moved = addGoal(second.board, { goal: GOAL, sprint: second.id, at: AT })
  assert.deepEqual(moved.goals[GOAL].authors, [T_CODER])
  assert.equal(moved.goals[GOAL].sprint, second.id)
  assert.ok(sprint)
  const judged = makeHandoff('review-to-qa', {
    item: 'item-3c9e41', goal: GOAL, signedBy: REVIEWER_SEAT, fromAgent: REVIEWER_SEAT,
    fromTeam: T_REVIEW, toAgent: QA, toTeam: T_CODER, reason: 'review passed', created: AT,
    artifacts: ARTIFACTS,
  })
  const refused = () => sendHandoff(moved, {
    payload: judged, caller: REVIEWER_SEAT, at: AT, mint: () => '999999',
  })
  assert.throws(refused, /authored this goal/)
})

test('a goal signed off as done cannot be blocked, so it cannot be stranded', () => {
  const board = addGoal(emptyBoard(), { goal: GOAL, title: 'Lint gate', at: AT })
  board.goals[GOAL].state = 'done'
  assert.throws(() => moveGoal(board, { goal: GOAL, state: 'blocked', at: AT }), /is done/)
})

test('a seat is promoted to the next stage when its work is done', () => {
  const { board } = withGoal()
  const given = assignWork(board, {
    goal: GOAL, job: 'coder', agent: CODER, team: T_CODER,
    description: 'Fix the lint gate', by: QA, at: AT, mint: () => '777777',
  })
  const doing = given.board
  assert.deepEqual(roleView(doing)[0], {
    agent: CODER, primary: 'coder', current: 'coder', doing: 'Fix the lint gate',
    since: AT, history: [], promotions: 0,
  })
  const accepted = acceptWork(doing, { id: given.id, agent: CODER, at: AT })
  const done = completeWork(accepted, { id: given.id, agent: CODER, at: AT })
  const after = roleView(done)[0]
  assert.equal(after.primary, 'coder')
  assert.equal(after.current, 'reviewer')
  assert.equal(after.doing, null)
  assert.equal(after.promotions, 1)
  assert.deepEqual(after.history,
    [{ from: 'coder', to: 'reviewer', goal: GOAL, work: given.id, at: AT, reason: 'next' }])
})

test('a researcher whose work is done is promoted to coder for that task', () => {
  const { board } = withGoal()
  const given = assignWork(board, {
    goal: GOAL, job: 'researcher', agent: CODER, team: T_CODER,
    description: 'Look at the parser', by: QA, at: AT, mint: () => '888888',
  })
  const done = completeWork(acceptWork(given.board, { id: given.id, agent: CODER, at: AT }), {
    id: given.id, agent: CODER, at: AT,
  })
  const role = roleView(done)[0]
  assert.equal(role.primary, 'researcher')
  assert.equal(role.current, 'coder')
})

test('teamSeats leaves a lead that a seat-move put on another team', async () => {
  const { teamSeats } = await import('./devops-board.mjs')
  const board = {
    allocations: {
      'sprint-1': { teams: [{ team: 'team-aaaaaa', lead: 'agent-lead00', goals: [] }] },
    },
    assignments: {},
    seatRoles: { 'agent-lead00': { team: 'team-bbbbbb', team_at: AT } },
  }
  assert.ok(!teamSeats(board, 'team-aaaaaa').has('agent-lead00'))
  assert.ok(teamSeats(board, 'team-bbbbbb').has('agent-lead00'))
})

test('teamSeats counts a seat only while its work on the team stands', async () => {
  const { teamSeats } = await import('./devops-board.mjs')
  const board = { allocations: {}, assignments: {} }
  const agentOf = state => `agent-${state.padEnd(6, '0').slice(0, 6)}`
  const row = state => ({ team: 'team-aaaaaa', agent: agentOf(state), state })
  for (const state of ['assigned', 'accepted', 'held', 'done', 'released', 'declined', 'carried']) {
    board.assignments[`work-${state}`] = row(state)
  }
  const seats = teamSeats(board, 'team-aaaaaa')
  for (const state of ['assigned', 'accepted', 'held', 'done']) {
    assert.ok(seats.has(row(state).agent), state)
  }
  for (const state of ['released', 'declined', 'carried']) {
    assert.ok(!seats.has(row(state).agent), state)
  }
})

const SECURITY_SEAT = 'agent-0d0d0d'
const T_SECURITY = 'team-5e5e5e'

function fromSecurity(board, kind, extra, waivers) {
  const payload = makeHandoff(kind, {
    item: 'item-3c9e41', goal: GOAL, signedBy: SECURITY_SEAT, fromAgent: SECURITY_SEAT,
    fromTeam: T_SECURITY, created: AT, reason: extra.reason ?? 'security pass', ...extra,
    securityReview: kind === 'security-signoff' ? securityReviewOf('item-3c9e41') : undefined,
    artifacts: ARTIFACTS,
  })
  const mint = () => (kind === 'security-signoff' ? '666666' : '555555')
  return sendHandoff(board, { payload, caller: SECURITY_SEAT, at: AT, mint, waivers })
}

/** The board once QA handed the item to `to` (`toAgent`, `toTeam`). */
function qaHandoff(board, to) {
  const payload = makeHandoff('qa-to-security', {
    item: 'item-3c9e41', goal: GOAL, signedBy: QA, fromAgent: QA, fromTeam: T_QA,
    ...to, reason: 'qa passed', created: AT,
    artifacts: ARTIFACTS,
  })
  const mint = () => `abc${String(Object.keys(board.handoffs).length).padStart(3, '0')}`
  return sendHandoff(board, { payload, caller: QA, at: AT, mint }).board
}

/** `board` (a fresh goal when absent) with QA's hand-off to the Security seat. */
function qaPassed(board) {
  return qaHandoff(board ?? withGoal().board, { toAgent: SECURITY_SEAT, toTeam: T_SECURITY })
}

/** The goal on the board with QA's unrouted hand-off of the item to `toTeam`. */
function qaPassedToTeam(toTeam) {
  return qaHandoff(withGoal().board, { toAgent: '', toTeam })
}

const BLOCKED = { result: 'blocked' }
const SEND_BACK = {
  toAgent: CODER, toTeam: T_CODER, reason: 'Token leaks', blame: { agent: CODER, team: T_CODER },
}

test('a blocked Security sign-off needs a send-back to the coder first', () => {
  const board = qaPassed()
  assert.throws(() => fromSecurity(board, 'security-signoff', BLOCKED),
    /needs a security-send-back to the coder first/)
  assert.doesNotThrow(() => fromSecurity(board, 'security-signoff', { result: 'clear' }))
  const sent = fromSecurity(board, 'security-send-back', SEND_BACK)
  assert.deepEqual(openSendBacks(sent.board, GOAL), [sent.id])
  assert.doesNotThrow(() => fromSecurity(sent.board, 'security-signoff', BLOCKED))
})

test('a send-back stays open until the coder resubmits or the addressee closes it', () => {
  const { board } = withGoal()
  const sent = fromSecurity(board, 'security-send-back', SEND_BACK)
  assert.deepEqual(openSendBacks(coderToReview(sent.board).board, GOAL), [])
  const acked = ackHandoff(sent.board, { id: sent.id, agent: CODER, at: AT })
  assert.deepEqual(openSendBacks(acked, GOAL), [sent.id])
  const closed = closeHandoff(acked, { id: sent.id, agent: CODER, at: AT })
  assert.deepEqual(openSendBacks(closed, GOAL), [])
})

test('the client\'s send-back waiver admits a blocked verdict, for that team and sprint', () => {
  const { sprint } = withGoal()
  const board = qaPassed()
  board.allocations[sprint] = { teams: [{ team: T_CODER, goals: [GOAL] }] }
  const waived = (team, inSprint) => addWaiver({ sprints: [sprint, 'sprint-0000ff'] }, {
    by: 'client', team, sprint: inSprint, gate: 'sendback', reason: 'known issue', at: AT,
  }).waivers
  const blocked = waivers => fromSecurity(board, 'security-signoff', BLOCKED, waivers)
  assert.throws(() => blocked(), /sprint-waive team-1a2b3c sprint-111111 sendback REASON/)
  assert.doesNotThrow(() => blocked(waived(T_CODER, sprint)))
  assert.throws(() => blocked(waived(T_QA, sprint)), /needs a security-send-back/)
  assert.throws(() => blocked(waived(T_CODER, 'sprint-0000ff')), /needs a security-send-back/)
})

/** An unrouted review request from the coder, its fields as the coder sent them. */
function unroutedReview(board, { review = REVIEW_FIXTURE } = {}) {
  const payload = makeHandoff('coder-to-review', {
    review, artifacts: ARTIFACTS, item: 'item-3c9e41', goal: GOAL,
    signedBy: CODER, fromAgent: CODER, fromTeam: T_CODER,
    toAgent: '', toTeam: T_REVIEW, reason: 'ready for review', created: AT,
  })
  return sendHandoff(board, { payload, caller: CODER, at: AT, mint: () => '444444' })
}

test('a review request is routed only once its team lead approved it', () => {
  const sent = unroutedReview(led(withGoal().board))
  const route = board => () => routeHandoff(board, {
    id: sent.id, agent: REVIEWER_SEAT, team: T_REVIEW, at: AT,
  })
  assert.throws(route(sent.board), /waits for its team lead's decision/)
  assert.deepEqual(inboxFor(sent.board, LEAD_SEAT).map(h => h.id), [sent.id])
  const decide = { id: sent.id, decision: 'approve', at: AT }
  const byCoder = () => leadReviewDecision(sent.board, { ...decide, by: CODER })
  assert.throws(byCoder, /only team-1a2b3c's lead/)
  const ok = leadReviewDecision(sent.board, { ...decide, by: LEAD_SEAT })
  assert.deepEqual(ok.handoffs[sent.id].lead_ok, { by: LEAD_SEAT, at: AT })
  assert.equal(ok.goals[GOAL].history.at(-1).event, 'lead_approved')
  assert.deepEqual(inboxFor(ok, LEAD_SEAT), [])
  assert.throws(() => leadReviewDecision(ok, { ...decide, by: LEAD_SEAT }), /not waiting/)
  assert.equal(route(ok)().handoffs[sent.id].state, 'sent')
})

test('a review request sent straight to a seat waits for the lead, as a routed one does', () => {
  const sent = directReview(led(withGoal().board))
  const wait = /waits for its team lead's decision/
  assert.deepEqual(inboxFor(sent.board, REVIEWER_SEAT), [])
  assert.deepEqual(inboxFor(sent.board, LEAD_SEAT).map(h => h.id), [sent.id])
  const ack = board => () => ackHandoff(board, { id: sent.id, agent: REVIEWER_SEAT, at: AT })
  assert.throws(ack(sent.board), wait)
  assert.throws(() => reviewToQa(sent.board, { qaTeam: T_QA }), wait)
  const ok = approved(sent)
  assert.deepEqual(inboxFor(ok, REVIEWER_SEAT).map(h => h.id), [sent.id])
  assert.deepEqual(inboxFor(ok, LEAD_SEAT), [])
  assert.equal(ack(ok)().handoffs[sent.id].state, 'acked')
  assert.doesNotThrow(() => reviewToQa(ok, { qaTeam: T_QA }))
  const back = leadReviewDecision(sent.board, {
    id: sent.id, by: LEAD_SEAT, decision: 'send-back', reason: 'Tests are missing', at: AT,
  })
  assert.deepEqual(inboxFor(back, REVIEWER_SEAT), [])
  assert.throws(ack(back), /sent back by its team lead/)
  assert.throws(() => reviewToQa(back, { qaTeam: T_QA }), /sent back by its team lead/)
})

test('a lead send-back needs feedback, blames the author and opens a send-back', () => {
  const sent = unroutedReview(led(withGoal().board))
  const back = { id: sent.id, by: LEAD_SEAT, decision: 'send-back', at: AT }
  assert.throws(() => leadReviewDecision(sent.board, { ...back, reason: ' ' }), /says why/)
  const done = leadReviewDecision(sent.board, { ...back, reason: 'Tests are missing' })
  assert.equal(done.handoffs[sent.id].state, 'sent_back')
  assert.deepEqual(done.blame.at(-1).blamed, { agent: CODER, team: T_CODER })
  assert.equal(done.blame.at(-1).kind, 'lead-send-back')
  assert.equal(done.goals[GOAL].history.at(-1).event, 'sent_back')
  assert.deepEqual(openSendBacks(done, GOAL), [sent.id])
  assert.equal(inboxFor(done, CODER)[0].id, sent.id)
  const route = () => routeHandoff(done, {
    id: sent.id, agent: REVIEWER_SEAT, team: T_REVIEW, at: AT,
  })
  assert.throws(route, /sent back by its team lead/)
  const resent = coderToReview(done).board
  assert.deepEqual(openSendBacks(resent, GOAL), [])
  assert.deepEqual(inboxFor(resent, CODER), [])
})

test('an author-lead cannot decide its own item; another member of the team may', () => {
  const byLead = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS, item: 'item-3c9e41', goal: GOAL,
    signedBy: LEAD_SEAT, fromAgent: LEAD_SEAT, fromTeam: T_CODER, toAgent: '',
    toTeam: T_REVIEW, reason: 'ready for review', created: AT,
  })
  const sent = sendHandoff(led(withGoal().board), {
    payload: byLead, caller: LEAD_SEAT, at: AT, mint: () => '454545',
  })
  const member = assignWork(sent.board, {
    goal: GOAL, job: 'researcher', agent: MEMBER_SEAT, team: T_CODER, description: 'look',
    by: 'orchestration', at: AT, mint: () => '565656',
  }).board
  const decide = by => () => leadReviewDecision(member, {
    id: sent.id, by, decision: 'approve', at: AT,
  })
  assert.throws(decide(LEAD_SEAT), /wrote goal-3c9e41; another member looks at it/)
  assert.throws(decide(REVIEWER_SEAT), /holds no assignment on team-1a2b3c/)
  assert.deepEqual(inboxFor(member, MEMBER_SEAT).map(h => h.id), [sent.id])
  assert.equal(decide(MEMBER_SEAT)().handoffs[sent.id].lead_ok.by, MEMBER_SEAT)
})

test('a lead holding a coder row on the goal hands the decision to another member', () => {
  const give = (board, agent, job, mint) => {
    const made = assignWork(board, {
      goal: GOAL, job, agent, team: T_CODER, description: job, by: 'orchestration', at: AT,
      mint: () => mint,
    })
    return acceptWork(made.board, { id: made.id, agent, at: AT })
  }
  const coded = give(led(withGoal().board), LEAD_SEAT, 'coder', '595959')
  const member = give(coded, MEMBER_SEAT, 'researcher', '5a5a5a')
  assert.ok(goalAuthors(member, GOAL).has(LEAD_SEAT))
  const sent = unroutedReview(member)
  const decide = by => () => leadReviewDecision(sent.board, {
    id: sent.id, by, decision: 'approve', at: AT,
  })
  assert.throws(decide(LEAD_SEAT), /wrote goal-3c9e41; another member looks at it/)
  assert.deepEqual(inboxFor(sent.board, LEAD_SEAT), [])
  assert.deepEqual(inboxFor(sent.board, MEMBER_SEAT).map(h => h.id), [sent.id])
  assert.equal(decide(MEMBER_SEAT)().handoffs[sent.id].lead_ok.by, MEMBER_SEAT)
})

test('when every seat of the team wrote the goal, a lent seat decides, never the lead', () => {
  const byLead = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS, item: 'item-3c9e41', goal: GOAL,
    signedBy: LEAD_SEAT, fromAgent: LEAD_SEAT, fromTeam: T_CODER, toAgent: '',
    toTeam: T_REVIEW, reason: 'ready for review', created: AT,
  })
  const sent = sendHandoff(led(withGoal().board), {
    payload: byLead, caller: LEAD_SEAT, at: AT, mint: () => '464646',
  })
  assert.deepEqual(inboxFor(sent.board, LEAD_SEAT), [])
  const decide = (board, by) => () => leadReviewDecision(board, {
    id: sent.id, by, decision: 'approve', at: AT,
  })
  const lend = /no seat of team-1a2b3c is free of goal-3c9e41: Orchestration lends the team/
  assert.throws(decide(sent.board, LEAD_SEAT), lend)
  const idle = structuredClone(sent.board)
  idle.seatRoles[MEMBER_SEAT] = { primary: 'researcher', current: 'researcher', history: [] }
  const loan = lendSigner(idle, { goal: GOAL, at: AT, mint: () => '575757' }).board
  assert.equal(loan.seatRoles[MEMBER_SEAT].temporary.goal, GOAL)
  const decideAs = by => leadReviewDecision(loan, {
    id: sent.id, by, members: [LEAD_SEAT], decision: 'approve', at: AT,
  })
  assert.equal(decideAs(MEMBER_SEAT).handoffs[sent.id].lead_ok.by, MEMBER_SEAT)
  assert.deepEqual(inboxFor(loan, MEMBER_SEAT).map(h => h.id), [sent.id])
  assert.throws(decide(loan, LEAD_SEAT), /wrote goal-3c9e41; another member looks at it/)
  assert.equal(decide(loan, MEMBER_SEAT)().handoffs[sent.id].lead_ok.by, MEMBER_SEAT)
})

test('the same-team skip of the lead reads the seat\'s team from the board', () => {
  const board = allowSameTeam(led(withGoal().board), {
    goal: GOAL, team: T_CODER, reason: 'Only one seat is free', at: AT,
  })
  const sent = directReview(board, { reviewerTeam: T_CODER })
  const ack = b => () => ackHandoff(b, { id: sent.id, agent: REVIEWER_SEAT, at: AT })
  assert.throws(ack(sent.board), /waits for its team lead's decision/)
  assert.deepEqual(inboxFor(sent.board, REVIEWER_SEAT), [])
  const onTeam = assignWork(sent.board, {
    goal: GOAL, job: 'reviewer', agent: REVIEWER_SEAT, team: T_CODER, description: 'Review',
    by: 'orchestration', at: AT, mint: () => '484848',
  }).board
  assert.equal(ack(onTeam)().handoffs[sent.id].state, 'acked')
})

test('a review request a newer one replaced cannot be decided or routed', () => {
  const old = unroutedReview(led(withGoal().board))
  const oldOk = approved(old)
  const payload = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS, item: 'item-3c9e41', goal: GOAL,
    signedBy: CODER, fromAgent: CODER, fromTeam: T_CODER, toAgent: '',
    toTeam: T_REVIEW, reason: 'ready for review', created: AT,
  })
  const send = board => sendHandoff(board, { payload, caller: CODER, at: AT, mint: () => '474747' })
  const newer = send(old.board)
  const decide = () => leadReviewDecision(newer.board, {
    id: old.id, by: LEAD_SEAT, decision: 'approve', at: AT,
  })
  assert.throws(decide, /replaced by a newer review request/)
  assert.deepEqual(inboxFor(newer.board, LEAD_SEAT).map(h => h.id), [newer.id])
  const route = () => routeHandoff(send(oldOk).board, {
    id: old.id, agent: REVIEWER_SEAT, team: T_REVIEW, at: AT,
  })
  assert.throws(route, /replaced by a newer review request/)
})

test('a seat that coded the goal cannot be routed its review, even once its work is done', () => {
  const sent = unroutedReview(withGoal().board)
  const made = assignWork(sent.board, {
    goal: GOAL, job: 'coder', agent: REVIEWER_SEAT, team: T_REVIEW, description: 'fix',
    by: 'orchestration', at: AT, mint: () => '787878',
  })
  const accepted = acceptWork(made.board, { id: made.id, agent: REVIEWER_SEAT, at: AT })
  const finished = completeWork(accepted, { id: made.id, agent: REVIEWER_SEAT, at: AT })
  const ready = approved({ id: sent.id, board: finished })
  const route = judge => () => routeHandoff(ready, {
    id: sent.id, agent: REVIEWER_SEAT, team: T_REVIEW, at: AT, mayJudge: judge,
  })
  assert.equal(mayJudge(ready, REVIEWER_SEAT, GOAL), false)
  for (const judge of [(b, seat, goal) => mayJudge(b, seat, goal), () => true]) {
    assert.throws(route(judge), /was assigned work on goal-3c9e41/)
  }
})

test('Security signs an item off only after QA handed it to Security', () => {
  const signOff = board => () => fromSecurity(board, 'security-signoff', { result: 'clear' })
  assert.throws(signOff(withGoal().board), /only after QA hands it to Security/)
  assert.throws(signOff(qaPassedToTeam(T_REVIEW)), /only after QA hands it/)
  assert.doesNotThrow(signOff(qaPassed()))
  const resent = coderToReview(qaPassed()).board
  assert.throws(signOff(resent), /review request handoff-333333 has no review-to-qa after it/)
  const payload = makeHandoff('security-signoff', {
    item: 'item-3c9e41', goal: GOAL, signedBy: SECURITY_SEAT, fromAgent: SECURITY_SEAT,
    fromTeam: T_SECURITY, created: AT, result: 'clear',
    securityReview: securityReviewOf('item-3c9e41'), artifacts: ARTIFACTS,
  })
  const onHost = host => () => sendHandoff(qaPassed(), {
    payload, caller: SECURITY_SEAT, at: AT, host,
  })
  assert.throws(onHost('cursor'), /method on this host is exactly \/review-security/)
  assert.throws(onHost('codex'), /method on this host is exactly no host command/)
  const rowOf = sent => Object.values(sent.board.handoffs).at(-1)
  assert.equal(rowOf(onHost('claude')()).host, 'claude')
  assert.equal(rowOf(onHost(undefined)()).host, UNKNOWN_HOST)
})

test('a QA hand-off from before a reopening does not let Security sign off', () => {
  const signOff = board => () => fromSecurity(board, 'security-signoff', { result: 'clear' })
  const reopened = qaPassed()
  reopened.goals[GOAL].judged_from = Object.keys(reopened.handoffs).length
  assert.throws(signOff(reopened), /only after QA hands it to Security/)
  assert.deepEqual(sinceResend(reopened, GOAL), [])
  assert.doesNotThrow(signOff(qaPassed(reopened)))
})

test('a review request keeps its fields on the payload once routed', () => {
  const sent = unroutedReview(withGoal().board)
  assert.equal(sent.board.handoffs[sent.id].state, 'unrouted')
  const routed = routeHandoff(approved(sent), {
    id: sent.id, agent: REVIEWER_SEAT, team: T_REVIEW, at: AT,
  })
  assert.deepEqual(routed.handoffs[sent.id].payload.review, REVIEW_FIXTURE)
})

test('a review request without its fields, or past their bounds, is refused', () => {
  const bare = makeHandoff('coder-to-review', {
    item: 'item-3c9e41', goal: GOAL, signedBy: CODER, fromAgent: CODER, fromTeam: T_CODER,
    toAgent: '', toTeam: T_REVIEW, created: AT,
  })
  assert.match(validateHandoff(bare).errors.join(), /review.files/)
  const long = { ...REVIEW_FIXTURE, files: Array.from({ length: 201 }, (_, i) => `f${i}.ts`) }
  assert.match(validateHandoff(makeHandoff('coder-to-review', {
    review: long, artifacts: ARTIFACTS, item: 'item-3c9e41', goal: GOAL,
    signedBy: CODER, fromAgent: CODER,
    fromTeam: T_CODER, toAgent: '', toTeam: T_REVIEW, created: AT,
  })).errors.join(), /review.files lists 1 to 200/)
  const badSha = { ...REVIEW_FIXTURE, commits: [{ sha: 'nothex', subject: 'x' }] }
  assert.throws(() => unroutedReview(withGoal().board, { review: badSha }), /review.commits/)
  const long2 = { ...REVIEW_FIXTURE, pr_description: 'x'.repeat(4001) }
  assert.throws(() => unroutedReview(withGoal().board, { review: long2 }), /pr_description/)
  for (const pr of ['', '  ']) {
    const empty = { ...REVIEW_FIXTURE, pr_description: pr }
    assert.throws(() => unroutedReview(withGoal().board, { review: empty }), /pr_description/)
  }
  const noHistory = { ...REVIEW_FIXTURE, commits: [] }
  assert.throws(() => unroutedReview(withGoal().board, { review: noHistory }),
    /review.commits lists 1 to 20/)
})

test('a seat with open work on the goal cannot be routed a review, its own judging row can', () => {
  const unapproved = unroutedReview(withGoal().board)
  const sent = { ...unapproved, board: approved(unapproved) }
  const busy = assignWork(sent.board, {
    goal: GOAL, job: 'coder', agent: REVIEWER_SEAT, team: T_REVIEW, description: 'fix',
    by: 'orchestration', at: AT, mint: () => '555555',
  }).board
  const route = board => () => routeHandoff(board, {
    id: sent.id, agent: REVIEWER_SEAT, team: T_REVIEW, at: AT,
  })
  assert.throws(route(busy), /holds open work on goal-3c9e41/)
  const judging = assignWork(sent.board, {
    goal: GOAL, job: 'reviewer', agent: REVIEWER_SEAT, team: T_REVIEW, description: 'review',
    by: 'orchestration', at: AT, mint: () => '666666',
  }).board
  assert.equal(route(judging)().handoffs[sent.id].state, 'sent')
})

test('only Orchestration may declare a team busy, never covering a seat with work', () => {
  const reviewed = coderToReview(withGoal().board).board
  const seat = { reason: BUSY_REASON, by: REVIEWER_SEAT, at: AT, goal: GOAL, team: T_CODER }
  assert.throws(() => allowSameTeam(reviewed, seat), /only Orchestration may declare a team busy/)
  assert.throws(() => allowSameTeam(reviewed, { ...seat, by: undefined }), /only Orchestration/)
  const padded = { ...seat, reason: ` ${BUSY_REASON} ` }
  assert.throws(() => allowSameTeam(reviewed, padded), /only Orchestration may declare/)
  const allowed = allowSameTeam(reviewed, { ...seat, by: 'orchestration' })
  assert.equal(allowed.exceptions[0].reason, BUSY_REASON)
  const researching = assignWork(allowed, {
    goal: GOAL, job: 'researcher', agent: RESEARCHER, team: T_CODER, description: 'look',
    by: 'orchestration', at: AT, mint: () => '777777',
  }).board
  const judged = (board, seatHash) => reviewToSeat(board, {
    qaTeam: T_CODER, qaSeat: seatHash, mint: 'ddd111',
  })
  assert.throws(() => judged(researching, RESEARCHER), /holds open work on goal-3c9e41/)
  assert.equal(judged(allowed, RESEARCHER).board.handoffs['handoff-ddd111'].state, 'sent')
})

test('a security sign-off without its review record is refused by the board itself', () => {
  const { board } = withGoal()
  const bare = makeHandoff('security-signoff', {
    item: 'item-3c9e41', goal: GOAL, signedBy: SECURITY_SEAT, fromAgent: SECURITY_SEAT,
    fromTeam: T_SECURITY, created: AT,
    artifacts: ARTIFACTS,
  })
  assert.throws(() => sendHandoff(board, { payload: bare, caller: SECURITY_SEAT, at: AT }),
    /security_review/)
})

test('only the client closes: a policy close stays active until the client signs', () => {
  assert.equal(isClosed({ closed: { by: 'policy' } }), false)
  assert.equal(isClosed({ closed: { by: 'client' } }), true)
  assert.equal(isClosed({ signoffs: [{ step: 'ba' }, { step: 'client' }] }), true)
  assert.equal(isClosed({ signoffs: [{ step: 'client' }, { step: 'lead' }] }), false)
  const board = emptyBoard()
  board.goals = {
    'goal-000001': { closed: { by: 'policy' } }, 'goal-000002': { archived: true },
    'goal-000003': { signoffs: [{ step: 'client' }] }, 'goal-000004': {},
  }
  assert.deepEqual(activeGoals(board).map(([id]) => id), ['goal-000001', 'goal-000004'])
})

test('releasing work clears doing or moves it to another open assignment', () => {
  const { board } = withGoal()
  const first = assignWork(board, {
    goal: GOAL, job: 'coder', agent: CODER, team: T_CODER,
    description: 'First piece', by: QA, at: AT, mint: () => 'aaaaaa',
  })
  const second = assignWork(first.board, {
    goal: GOAL, job: 'coder', agent: CODER, team: T_CODER,
    description: 'Second piece', by: QA, at: AT, mint: () => 'bbbbbb',
  })
  assert.equal(roleView(second.board)[0].doing, 'Second piece')
  const kept = releaseWork(second.board, {
    id: second.id, agent: CODER, team: T_CODER, by: QA, at: AT,
  })
  assert.equal(roleView(kept)[0].doing, 'First piece')
  assert.equal(roleView(kept)[0].promotions, 0)
  const cleared = releaseWork(kept, {
    id: first.id, agent: CODER, team: T_CODER, by: QA, at: AT,
  })
  assert.equal(roleView(cleared)[0].doing, null)
  assert.equal(roleView(cleared)[0].promotions, 0)
})

test('assigned work keeps its brief; a brief needs an objective and an output', () => {
  const { board } = withGoal()
  const base = {
    goal: GOAL, job: 'coder', agent: CODER, team: T_CODER,
    description: 'Do it', by: QA, at: AT, mint: () => '777777',
  }
  const brief = { objective: ' Fix the gate ', output: 'A commit SHA', tools: 'lint_check' }
  const made = assignWork(board, { ...base, brief })
  assert.deepEqual(made.board.assignments['work-777777'].brief,
    { objective: 'Fix the gate', output: 'A commit SHA', tools: 'lint_check' })
  assert.equal(assignWork(board, base).board.assignments['work-777777'].brief, undefined)
  assert.throws(() => assignWork(board, { ...base, brief: { objective: 'x' } }), /an output/)
  assert.throws(() => assignWork(board, { ...base, brief: { ...brief, extra: 'y' } }), /no extra/)
  assert.throws(() => assignWork(board, { ...base, brief: { ...brief, tools: ' ' } }), /not empty/)
})
