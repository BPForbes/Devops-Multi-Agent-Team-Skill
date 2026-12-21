// Who may judge a goal: another team first, else a free member of the same.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  acceptWork, addGoal, assignWork, completeWork, createSprint, emptyBoard, isExempt, releaseWork,
} from './devops-board.mjs'
import {
  fallbackReason, lendIdle, mayJudgeAllowed, temporaryWork, withFallback,
} from './devops-duty.mjs'

const AT = '2026-11-23T10:00:00Z'
const ORCH = 'orchestration'
const JUDGING = ['reviewer', 'qa', 'security']
const GOAL_A = 'goal-0000a1'
const GOAL_B = 'goal-0000b1'
const TEAM_A = 'team-0000a0'
const TEAM_B = 'team-0000b0'
const QA_TEAM = 'team-0000c0'
const CODER_A = 'agent-0000a1'
const FREE_A = 'agent-0000a2'
const SPARE_A = 'agent-0000a3'
const LEAD_A = 'agent-0000af'
const CODER_B = 'agent-0000b1'
const FREE_B = 'agent-0000b2'
const LEAD_B = 'agent-0000bf'
const QA_SEAT = 'agent-0000c1'
let counter = 0
const mint = () => (counter += 1).toString(16).padStart(6, '0')

const seat = (agent, team, role) => ({ agent, team, teams: [team], roles: [role], lead: false })
const leadSeat = (agent, team) => ({ ...seat(agent, team, 'coder'), lead: true })
const KNOWN = [
  seat(CODER_A, TEAM_A, 'coder'), seat(FREE_A, TEAM_A, 'coder'),
  leadSeat(LEAD_A, TEAM_A),
  seat(CODER_B, TEAM_B, 'coder'), seat(FREE_B, TEAM_B, 'coder'),
  leadSeat(LEAD_B, TEAM_B),
]

function did(board, { goal, job, agent, team }) {
  const made = assignWork(board, { goal, job, agent, team, description: 'w', by: ORCH, at: AT,
    mint })
  const accepted = acceptWork(made.board, { id: made.id, agent, at: AT })
  return completeWork(accepted, { id: made.id, agent, at: AT })
}

/** Team A built GOAL_A, in review; team B's GOAL_B is in `stateB`. */
function twoTeams(stateB = 'review', more = []) {
  const { id: sprint, board: open } = createSprint(emptyBoard(), { name: 's', at: AT, mint })
  let board = open
  for (const goal of [GOAL_A, GOAL_B]) board = addGoal(board, { goal, title: goal, sprint, at: AT })
  board.allocations[sprint] = { teams: [
    { team: TEAM_A, lead: LEAD_A, goals: [GOAL_A] },
    { team: TEAM_B, lead: LEAD_B, goals: [GOAL_B] }, ...more,
  ] }
  board = did(board, { goal: GOAL_A, job: 'coder', agent: CODER_A, team: TEAM_A })
  board = did(board, { goal: GOAL_B, job: 'coder', agent: CODER_B, team: TEAM_B })
  const wrote = (goal, state, team, agent) =>
    Object.assign(board.goals[goal], { state, authors: [team], author_agents: [agent] })
  wrote(GOAL_A, 'review', TEAM_A, CODER_A)
  wrote(GOAL_B, stateB, TEAM_B, CODER_B)
  return board
}

const ask = (agent, team, job = 'reviewer', goal = GOAL_A) => ({ agent, team, job, goal, at: AT })
const lend = (board, agent, job = 'reviewer', known = KNOWN) => temporaryWork(board,
  { seat: agent, job, goal: GOAL_A, description: 'judge', by: ORCH, at: AT, mint, known })

/** The goal, seat and team of every review row. */
const reviewsOn = board => Object.values(board.assignments)
  .filter(row => row.job === 'reviewer').map(row => [row.goal, row.agent, row.team]).sort()

test('a finished team has an idle seat: it judges, and the same team may not', () => {
  const board = twoTeams('done')
  for (const job of JUDGING) {
    assert.equal(fallbackReason(board, ask(FREE_A, TEAM_A, job), KNOWN), undefined)
    assert.throws(() => lend(board, FREE_A, job), /cannot judge/)
  }
  const made = lend(board, FREE_B)
  assert.equal(made.board.assignments[made.id].team, TEAM_B)
  assert.deepEqual(made.board.exceptions, [], 'nothing to record')
  const lent = lendIdle(board, { known: KNOWN, at: AT, mint })
  assert.deepEqual(reviewsOn(lent.board).map(([goal, , team]) => [goal, team]), [[GOAL_A, TEAM_B]])
})

test('no other team can: a free member of the same team judges, on the record', () => {
  for (const job of JUDGING) {
    const made = lend(twoTeams(), FREE_A, job)
    const [row] = made.board.exceptions
    assert.deepEqual([row.fallback, row.goal, row.team, row.judge, row.job, row.at],
      [true, GOAL_A, TEAM_A, FREE_A, job, AT])
    assert.match(row.reason, new RegExp(`no team is allocated its ${job} work`))
    assert.equal(isExempt(made.board, GOAL_A, { team: TEAM_A, agent: FREE_A, job }), true)
    assert.equal(isExempt(made.board, GOAL_A, { team: TEAM_A, agent: SPARE_A, job }), false,
      'for that seat only')
  }
})

test('the author, the lead and any seat ever assigned the goal are refused in the fallback', () => {
  const board = twoTeams()
  const none = agent => {
    assert.equal(fallbackReason(board, ask(agent, TEAM_A), KNOWN), undefined)
    assert.equal(withFallback(board, ask(agent, TEAM_A), KNOWN), board)
  }
  none(CODER_A)
  none(LEAD_A)
  assert.throws(() => lend(board, CODER_A), /cannot judge/)
  const researched = did(board, { goal: GOAL_A, job: 'researcher', agent: FREE_A, team: TEAM_A })
  assert.throws(() => lend(researched, FREE_A), /cannot judge/)
  const given = assignWork(board, { goal: GOAL_A, job: 'researcher', agent: FREE_A, team: TEAM_A,
    description: 'w', by: ORCH, at: AT, mint })
  const released = releaseWork(given.board, { id: given.id, agent: FREE_A, at: AT })
  assert.equal(released.assignments[given.id].state, 'released')
  assert.equal(fallbackReason(released, ask(FREE_A, TEAM_A), KNOWN), undefined,
    'even once released')
  assert.equal(mayJudgeAllowed(released, FREE_A, GOAL_A, { known: KNOWN, team: TEAM_A }), false,
    'the manual exemption does not relax it either')
})

test('one seat does not judge the same goal twice by the fallback', () => {
  const reviewed = did(lend(twoTeams(), FREE_A).board,
    { goal: GOAL_B, job: 'reviewer', agent: SPARE_A, team: TEAM_A })
  assert.equal(fallbackReason(reviewed, ask(FREE_A, TEAM_A, 'qa'), KNOWN), undefined)
})

test('a busy allocated judging team is waited for; one with no live seat is not', () => {
  const qaRow = { team: QA_TEAM, goals: [], qa_goals: [GOAL_A, GOAL_B] }
  const known = [...KNOWN, seat(QA_SEAT, QA_TEAM, 'qa')]
  const busy = assignWork(twoTeams('review', [qaRow]), { goal: GOAL_B, job: 'qa', agent: QA_SEAT,
    team: QA_TEAM, description: 'w', by: ORCH, at: AT, mint }).board
  assert.equal(fallbackReason(busy, ask(FREE_A, TEAM_A, 'qa'), known), undefined)
  assert.throws(() => lend(busy, FREE_A, 'qa', known), /does the work of team-0000a0 first/)
  const reason = fallbackReason(twoTeams('review', [qaRow]), ask(FREE_A, TEAM_A, 'qa'), KNOWN)
  assert.match(reason, new RegExp(`${QA_TEAM} has no live seat that may judge it as qa`))
})

test('the judge that did the job before a send-back still counts as its team\'s seat', () => {
  const qaRow = { team: QA_TEAM, goals: [], qa_goals: [GOAL_A] }
  const again = did(twoTeams('review', [qaRow]),
    { goal: GOAL_A, job: 'qa', agent: QA_SEAT, team: QA_TEAM })
  assert.equal(fallbackReason(again, ask(FREE_A, TEAM_A, 'qa'), KNOWN), undefined)
})

test('two unfinished teams with no judging team both get their goals reviewed', () => {
  const { board } = lendIdle(twoTeams(), { known: KNOWN, at: AT, mint })
  assert.deepEqual(reviewsOn(board), [[GOAL_A, FREE_A, TEAM_A], [GOAL_B, FREE_B, TEAM_B]])
  assert.deepEqual(board.exceptions.map(row => [row.goal, row.judge]).sort(),
    [[GOAL_A, FREE_A], [GOAL_B, FREE_B]])
})
