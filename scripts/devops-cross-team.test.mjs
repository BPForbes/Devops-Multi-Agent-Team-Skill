// S-67: work between teams, and item 16 cross-team help.
import assert from 'node:assert/strict'
import test from 'node:test'

import { TEAM } from './devops-acceptance-fixture.mjs'
import {
  ackHandoff, addGoal, createSprint, emptyBoard, routeHandoff, sendHandoff,
} from './devops-board.mjs'
import { meetingBrief } from './devops-brief.mjs'
import { dutyPlan, openNeeds } from './devops-duty.mjs'
import { validateEnvelope } from './devops-envelopes.mjs'
import { isCrossTeam, makeHandoff, validateHandoff } from './devops-handoff.mjs'
import { OTHER_TEAM_STEP, openRequest } from './devops-help.mjs'
import { commitChance, sharedSeatBound } from './math-engine/index.mjs'
import { ARTIFACTS } from './devops-review-fixture.mjs'
import { requiredOf } from './devops-schedule.mjs'
import { openBoard, receiveHandoffItem, teamIntake } from './devops-teams.mjs'
import { bookMeeting, scheduleView } from './devops-schedule.mjs'
import { initialClock } from './devops-clock.mjs'

const AT = '2026-12-21T10:00:00Z'
const GOAL = 'goal-3c9e41'
const ITEM = 'item-3c9e41'
const FROM = 'team-1a2b3c'
const TO = 'team-4d5e6f'
const UNKNOWN = 'team-999999'
const SENDER = 'agent-0a0a0a'
const RECEIVER = 'agent-0b0b0b'
const LEAD_TO = 'agent-1ead00'

function withAlloc() {
  const sprint = createSprint(emptyBoard(), { name: 'Sprint 1', at: AT, mint: () => '111111' })
  const board = addGoal(sprint.board, {
    goal: GOAL, title: 'Parser', sprint: sprint.id, at: AT,
  })
  board.goals[GOAL].points = 3
  board.allocations[sprint.id] = {
    teams: [
      { team: FROM, lead: SENDER, goals: [GOAL] },
      { team: TO, lead: LEAD_TO, goals: [] },
    ],
  }
  return { sprint: sprint.id, board }
}

function pass(overrides = {}) {
  return makeHandoff('research-to-coder', {
    item: ITEM, goal: GOAL, signedBy: SENDER, fromAgent: SENDER, fromTeam: FROM,
    toAgent: RECEIVER, toTeam: TO, reason: 'needs the other team coder', created: AT,
    artifacts: ARTIFACTS, ...overrides,
  })
}

function teamBoard(team, lead, member) {
  return openBoard({
    team,
    members: [
      { agent: lead, roles: ['manager'] },
      { agent: member, roles: ['coder'] },
    ],
  }).board
}

test('a cross-team hand-off reuses an existing kind and needs a reason', () => {
  const payload = pass()
  assert.equal(isCrossTeam(payload), true)
  assert.equal(validateHandoff(payload).ok, true)
  const silent = pass({ reason: '' })
  assert.match(validateHandoff(silent).errors.join(' '), /needs a reason/)
})

test('same-team research-to-coder still needs no reason', () => {
  const payload = makeHandoff('research-to-coder', {
    item: ITEM, goal: GOAL, signedBy: SENDER, fromAgent: SENDER, fromTeam: FROM,
    toAgent: RECEIVER, toTeam: FROM, created: AT, artifacts: ARTIFACTS,
  })
  assert.equal(isCrossTeam(payload), false)
  assert.equal(validateHandoff(payload).ok, true)
})

test('an unknown to.team is refused', () => {
  const { board } = withAlloc()
  const payload = pass({ toTeam: UNKNOWN })
  assert.throws(
    () => sendHandoff(board, { payload, caller: SENDER, at: AT }),
    /unknown team/,
  )
})

test('a cross-team hand-off is written to the receiving team board', () => {
  const { board } = withAlloc()
  const sent = sendHandoff(board, {
    payload: pass(), caller: SENDER, at: AT, mint: () => 'aaaaaa',
  })
  const receiving = teamBoard(TO, LEAD_TO, RECEIVER)
  const placed = receiveHandoffItem(receiving, sent.board, pass(), sent.id)
  assert.equal(placed.ok, true)
  assert.equal(placed.board.items[0].id, ITEM)
  assert.equal(placed.board.items[0].team, TO)
  assert.equal(placed.board.items[0].handoff, sent.id)
  const sending = teamBoard(FROM, SENDER, 'agent-0c0c0c')
  assert.equal(sending.items.length, 0)
  assert.equal(sent.board.threads && Object.keys(sent.board.threads).length, 0)
})

test('handoff_ack is an envelope with in_reply_to set to the hand-off id', () => {
  const { board } = withAlloc()
  const sent = sendHandoff(board, {
    payload: pass(), caller: SENDER, at: AT, mint: () => 'bbbbbb',
  })
  const acked = ackHandoff(sent.board, { id: sent.id, agent: RECEIVER, at: AT, role: 'coder' })
  const envelope = acked.handoffs[sent.id].ack
  assert.equal(envelope.kind, 'handoff.ack')
  assert.equal(envelope.in_reply_to, sent.id)
  assert.equal(validateEnvelope(envelope).ok, true)
})

function chanceBoard() {
  const { sprint, board } = withAlloc()
  board.allocations[sprint].teams[0].team = TEAM
  board.allocations[sprint].teams[0].lead = SENDER
  board.meetings = {
    m1: { kind: 'capacity', state: 'held', sprint, team: TEAM,
      record: { raw_points: 6, plan_points: 6, sigma_c: 0 } },
  }
  board.assignments = {
    w0: { goal: GOAL, team: TEAM, state: 'accepted',
      budget: { unit: 'points', low: 2, likely: 3, high: 5 } },
  }
  return { sprint, board }
}

test('the sender chance counts the receiver estimate as one more commitChance item', () => {
  const { board, sprint } = chanceBoard()
  const own = { low: 2, likely: 3, high: 5 }
  const extra = { low: 3, likely: 5, high: 8 }
  const before = meetingBrief(board, { kind: 'daily', sprint, team: TEAM }).chance_to_finish
  board.handoffs = {
    'handoff-cccccc': {
      state: 'sent',
      payload: {
        kind: 'research-to-coder', item: ITEM, goal: GOAL,
        from: { job: 'researcher', agent: SENDER, team: TEAM },
        to: { job: 'coder', agent: RECEIVER, team: TO },
        reason: 'needs the other team',
      },
    },
  }
  board.assignments.w1 = {
    goal: GOAL, item: ITEM, team: TO, state: 'accepted',
    budget: { unit: 'points', ...extra },
  }
  const after = meetingBrief(board, { kind: 'daily', sprint, team: TEAM }).chance_to_finish
  const wantBefore = commitChance({ capacity: 6, sigmaC: 0, items: [own] }).pr_fits * 100
  const wantAfter = commitChance({
    capacity: 6, sigmaC: 0, items: [own, extra],
  }).pr_fits * 100
  assert.ok(Math.abs(before - wantBefore) < 0.05, `${before} vs ${wantBefore}`)
  assert.ok(Math.abs(after - wantAfter) < 0.05, `${after} vs ${wantAfter}`)
  assert.notEqual(before, after)
})

test('a stored work.estimate on the board is accepted for the receiver item', () => {
  const { board, sprint } = chanceBoard()
  board.handoffs = {
    'handoff-dddddd': {
      state: 'sent',
      payload: {
        kind: 'research-to-coder', item: ITEM, goal: GOAL,
        from: { job: 'researcher', agent: SENDER, team: TEAM },
        to: { job: 'coder', agent: RECEIVER, team: TO },
        reason: 'needs the other team',
      },
    },
  }
  const without = meetingBrief(board, { kind: 'daily', sprint, team: TEAM }).chance_to_finish
  board.assignments.w1 = {
    goal: GOAL, item: ITEM, team: TO, state: 'accepted',
    estimate: {
      item: ITEM, owner: RECEIVER, points: 5, value: 5, urgency: 5,
      meeting: 'meeting-aaaaaa',
    },
    budget: { unit: 'points', amount: 5, likely: 5 },
  }
  const withEst = meetingBrief(board, { kind: 'daily', sprint, team: TEAM }).chance_to_finish
  assert.notEqual(without, withEst)
})

test('shared seats use pA times pB as the upper bound on both teams finishing', () => {
  const { board, sprint } = chanceBoard()
  board.meetings.m2 = {
    kind: 'capacity', state: 'held', sprint, team: TO,
    record: { raw_points: 6, plan_points: 6, sigma_c: 0 },
  }
  board.handoffs = {
    'handoff-ffffff': {
      state: 'sent',
      payload: {
        kind: 'research-to-coder', item: ITEM, goal: GOAL,
        from: { job: 'researcher', agent: SENDER, team: TEAM },
        to: { job: 'coder', agent: RECEIVER, team: TO },
        reason: 'needs the other team',
      },
    },
  }
  board.assignments.w0.agent = SENDER
  board.assignments.w1 = {
    goal: GOAL, item: ITEM, team: TO, agent: SENDER, state: 'accepted',
    budget: { unit: 'points', low: 3, likely: 5, high: 8 },
  }
  const brief = meetingBrief(board, { kind: 'daily', sprint, team: TEAM })
  const theirs = meetingBrief(board, { kind: 'daily', sprint, team: TO })
  const want = sharedSeatBound(brief.chance_to_finish / 100, theirs.chance_to_finish / 100) * 100
  assert.ok(Math.abs(brief.finish.shared_seat_bound - want) < 0.15)
  board.assignments.w1.agent = RECEIVER
  const apart = meetingBrief(board, { kind: 'daily', sprint, team: TEAM })
  assert.equal(apart.finish.shared_seat_bound, undefined)
})

test('asking another team for help does not make the helper required', () => {
  const asked = openRequest({
    item: ITEM, seat: SENDER, step: OTHER_TEAM_STEP, question: 'How is this parsed?',
    onlineQuery: 'parser empty config', prior: [], askedTo: RECEIVER,
  })
  assert.equal(asked.ok, true)
  assert.equal(asked.request.required, false)
  assert.equal(asked.request.asked_to, RECEIVER)
  const TEAMS = [FROM, TO]
  const roster = {
    lead: { [FROM]: SENDER, [TO]: LEAD_TO },
    ba: { [FROM]: 'agent-ba0001', [TO]: 'agent-ba0001' },
    qa: { [FROM]: 'agent-9a0001', [TO]: 'agent-9a0001' },
  }
  const members = new Map([[FROM, [SENDER]], [TO, [LEAD_TO, RECEIVER]]])
  const state = initialClock()
  const booking = {
    kind: 'daily', day: 6, tick: 20, users: [SENDER], teams: [FROM],
    helpers: [RECEIVER], subject: { goal: GOAL },
  }
  const rows = scheduleView(state, { teams: TEAMS, roster })
  const booked = bookMeeting(state, {
    rows, booking, by: SENDER, at: 'now', known: TEAMS, roster, members,
  })
  const row = booked.state.booked[booked.meeting]
  assert.deepEqual(requiredOf(row), [SENDER])
  assert.equal(requiredOf(row).includes(RECEIVER), false)
})

test('an idle move does not also fill a gap an open hand-off already asked for', () => {
  const { board } = withAlloc()
  board.goals[GOAL].state = 'in_progress'
  const before = openNeeds(board, [GOAL])
  assert.ok(before.some(entry => entry.goal === GOAL && entry.job === 'coder'))
  const sent = sendHandoff(board, {
    payload: pass(), caller: SENDER, at: AT, mint: () => 'eeeeee',
  })
  const after = openNeeds(sent.board, [GOAL])
  assert.equal(after.some(entry => entry.goal === GOAL && entry.job === 'coder'), false)
  const plan = dutyPlan(sent.board, [GOAL], { known: [] })
  assert.equal(plan.some(entry => entry.goal === GOAL && entry.job === 'coder'), false)
})

test('a member still adds items with teamIntake; a stranger does not', () => {
  const board = teamBoard(TO, LEAD_TO, RECEIVER)
  const body = {
    item: ITEM, goal: GOAL, job: 'coder', acceptance: ['tests pass'], points: 3,
  }
  assert.equal(teamIntake(board, 'agent-ffffff', body).ok, false)
  assert.equal(teamIntake(board, RECEIVER, body).ok, true)
})

test('routeHandoff refuses an unknown team', () => {
  const { board } = withAlloc()
  const sent = sendHandoff(board, {
    payload: pass({ toAgent: '' }), caller: SENDER, at: AT, mint: () => 'ffffff',
  })
  assert.throws(
    () => routeHandoff(sent.board, {
      id: sent.id, agent: RECEIVER, team: UNKNOWN, at: AT,
    }),
    /unknown team/,
  )
})
