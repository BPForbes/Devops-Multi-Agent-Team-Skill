// The engine's figures reach the meetings, the hand-offs, the ideas and the
// dashboard through the server's tools and the orchestrator's words.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { openServer } from '../mcp/mcp-test-client.mjs'
import {
  GOAL, GOAL_B, OTHER_TEAM, SEAT, TEAM, call, makeProject, readBoard,
} from './devops-acceptance-fixture.mjs'
import { goalConfidence, meetingBrief } from './devops-brief.mjs'
import { renderDashboard } from './devops-dashboard.mjs'
import { EFFORT_FILE } from './devops-effort.mjs'
import { openSideWork } from './devops-idle.mjs'
import { boardChange } from './devops-orchestrate.mjs'
import { gates } from './devops-receive.mjs'
import { ARTIFACTS } from './devops-review-fixture.mjs'
import { enterStory } from './devops-story-board.mjs'

const AT = '2026-01-01T00:00:00.000Z'
const LATER = '2026-01-01T02:00:00.000Z'
const ID = 'handoff-0b0b01'
const ITEM = 'item-0b0b01'
const RANGE = { low: 1, likely: 2, high: 6 }
const POINTS = 5

const passTo = (team, agent, kind = 'research-to-coder') => ({
  state: 'sent', sent_at: AT, ack_at: null, done_at: null,
  payload: {
    kind, goal: GOAL, item: ITEM, signed_by: SEAT.coder2,
    from: { job: 'researcher', agent: SEAT.coder2, team: TEAM },
    to: { job: 'coder', agent, team },
    reason: 'the other team builds it', blame: null, created: AT, artifacts: ARTIFACTS,
  },
})

const capacityHeld = (sprint, team) => ({
  kind: 'capacity', state: 'held', sprint, team, held_at: AT,
  record: { raw_points: 20, plan_points: 16, capacity_points: 16, sigma_c: 2, f: 0.8 },
})

/** A project with sized goals, capacity for both teams and one sent hand-off. */
function project(row = passTo(OTHER_TEAM, SEAT.coder3)) {
  const { dest, work } = makeProject()
  const sprint = Object.keys(readBoard(dest).allocations)[0]
  boardChange(dest, board => {
    for (const goal of [GOAL, GOAL_B]) board.goals[goal].points = POINTS
    board.handoffs[ID] = row
    for (const team of [TEAM, OTHER_TEAM]) {
      board.meetings[`meeting-${team.slice(-6)}`] = capacityHeld(sprint, team)
    }
    board.assignments[work.main].budget = { unit: 'points', amount: 4, ...RANGE }
    return { board }
  })
  return { dest, work, sprint }
}

const brief = (dest, sprint, kind, team = TEAM) =>
  meetingBrief(readBoard(dest), { kind, sprint, team })

/** One tool call as `seat`, through a server of its own. */
async function ask(dest, seat, name, args) {
  const server = await openServer(dest, seat)
  try {
    return await server.call(name, args)
  } finally {
    await server.close?.()
  }
}

test('work from another team is accepted only with the receiving team\'s estimate', async () => {
  const { dest } = project()
  const ack = { id: ID, agent: SEAT.coder3 }
  const refused = await ask(dest, SEAT.coder3, 'handoff_ack', ack)
  assert.equal(refused.isError, true)
  assert.match(refused.text, /needs the estimate of team-000002/)
  assert.equal(readBoard(dest).handoffs[ID].state, 'sent', 'a refusal changes nothing')
  const wrong = await ask(dest, SEAT.coder3, 'handoff_ack', {
    ...ack, estimate: { low: 3, likely: 2, high: 6 },
  })
  assert.match(wrong.text, /low is at most likely/)
  const taken = await ask(dest, SEAT.coder3, 'handoff_ack', { ...ack, estimate: RANGE })
  assert.notEqual(taken.isError, true, taken.text)
  const row = readBoard(dest).handoffs[ID]
  assert.deepEqual([row.state, row.estimate], ['acked', RANGE])
})

test('a budget on the receiving team\'s own work is its estimate', async () => {
  const { dest, work } = project()
  boardChange(dest, board => {
    Object.assign(board.assignments[work.other], {
      team: OTHER_TEAM, goal: GOAL, budget: { unit: 'points', amount: 4, ...RANGE },
    })
    return { board }
  })
  const taken = await ask(dest, SEAT.coder3, 'handoff_ack', { id: ID, agent: SEAT.coder3 })
  assert.notEqual(taken.isError, true, taken.text)
})

test('a send-back, a sign-off and work inside the team need no estimate', async () => {
  assert.equal(gates(passTo(OTHER_TEAM, SEAT.coder3)), true)
  assert.equal(gates(passTo(TEAM, SEAT.coder)), false)
  assert.equal(gates(passTo(OTHER_TEAM, SEAT.coder3, 'review-send-back')), false)
  const signOff = passTo(OTHER_TEAM, SEAT.ba, 'security-signoff')
  signOff.payload.to.job = 'ba'
  assert.equal(gates(signOff), false)
  const { dest } = project(passTo(TEAM, SEAT.coder))
  const taken = await ask(dest, SEAT.coder, 'handoff_ack', { id: ID, agent: SEAT.coder })
  assert.notEqual(taken.isError, true, taken.text)
})

test('the daily gives pA × pB for a gating hand-off and what one more point buys', () => {
  const { dest, work, sprint } = project()
  const alone = brief(dest, sprint, 'daily')
  assert.equal(alone.handoffs[0].estimate, null)
  assert.equal(alone.handoffs[0].both, null, 'no chance is stated for a team with no work')
  boardChange(dest, board => {
    board.handoffs[ID].estimate = RANGE
    Object.assign(board.assignments[work.other], {
      team: OTHER_TEAM, budget: { unit: 'points', amount: 14, low: 8, likely: 13, high: 20 },
    })
    return { board }
  })
  const daily = brief(dest, sprint, 'daily')
  const [row] = daily.handoffs
  const theirs = brief(dest, sprint, 'daily', OTHER_TEAM).chance_to_finish
  assert.equal(row.their_chance, theirs)
  assert.ok(Math.abs(row.both - daily.chance_to_finish * theirs / 100) < 0.1)
  assert.deepEqual([row.to, row.shared_seat, row.estimate.te], [OTHER_TEAM, false, 2.5])
  assert.ok(daily.next_point >= 0)
  assert.ok(brief(dest, sprint, 'daily', OTHER_TEAM).next_point > 0)
})

test('planning shares the buffer and simulates the commit and its longest path', () => {
  const { dest, sprint } = project()
  boardChange(dest, board => {
    board.allocations[sprint].teams[0].goals = [GOAL, GOAL_B]
    board.goals[GOAL_B].depends_on = [GOAL]
    return { board }
  })
  const { buffer, simulated, commit_preview: commit } = brief(dest, sprint, 'planning')
  const sum = buffer.goals.reduce((total, row) => total + row.budget, 0)
  assert.ok(Math.abs(sum - buffer.total) < 0.02, 'the parts add up to the total')
  assert.ok(Math.abs(simulated.percent / 100 - commit.pr_fits) < 0.04, 'close to the formula')
  assert.ok(simulated.longest_path > 0 && simulated.longest_path <= 100)
  assert.deepEqual(brief(dest, sprint, 'planning').simulated, simulated, 'the same each time')
})

test('the range refinement gave reaches the planning, capacity and refinement briefs', () => {
  const { dest, sprint } = project()
  const cold = brief(dest, sprint, 'planning').goals.find(row => row.goal === GOAL)
  boardChange(dest, board => {
    board.meetings['meeting-0c0c01'] = {
      kind: 'refinement', state: 'held', sprint, team: TEAM, held_at: AT,
      record: { items: [{ goal: GOAL, low: 1, points: POINTS, high: 13 }] },
    }
    return { board }
  })
  const wide = brief(dest, sprint, 'planning').goals.find(row => row.goal === GOAL)
  assert.ok(wide.sigma > cold.sigma)
  const [first] = brief(dest, sprint, 'refinement').refine_first
  assert.deepEqual([first.goal, first.sigma, first.narrow_first], [GOAL, 2, 'high'])
  assert.ok(first.gain_high > first.gain_likely)
  assert.deepEqual(first.per_point, { high: 0.17, likely: 0.33 })
  boardChange(dest, board => {
    board.goals[GOAL].points = 3
    return { board }
  })
  const resized = brief(dest, sprint, 'refinement').refine_first.find(row => row.goal === GOAL)
  assert.ok(resized.sigma < 2, 'a range for points that no longer stand is not used')
})

/** Closes `work` with `points` of actual effort against RANGE. */
function closeWork(dest, work, sprint, points) {
  const estimate = { ...RANGE, cold: false }
  const actual = { ticks: points * 8, points, sprint, estimate }
  const closed = { state: 'done', accepted_at: AT, done_at: LATER, actual }
  boardChange(dest, board => {
    Object.assign(board.assignments[work], closed)
    return { board }
  })
}

test('the retro checks bias, coverage, the commitment and the seat time', () => {
  const { dest, work, sprint } = project()
  closeWork(dest, work.main, sprint, 5)
  boardChange(dest, board => {
    board.meetings['meeting-0c0c02'] = {
      kind: 'planning', state: 'held', sprint, team: TEAM, held_at: AT,
      record: { commit: { pr_fits: 0.85, budgets: [{ goal: GOAL }] } },
    }
    return { board }
  })
  const minutes = 60000
  const record = { seat: SEAT.coder, to: LATER, active_ms: 30 * minutes }
  fs.writeFileSync(path.join(dest, EFFORT_FILE),
    `${JSON.stringify(record)}\nnot json\n${JSON.stringify({ ...record, seat: SEAT.qa })}\n`)
  const retro = call(dest, 'meeting-brief', SEAT.lead, { kind: 'retro', team: TEAM, sprint })
  assert.equal(retro.check.bias.verdict, 'underestimating')
  assert.equal(retro.check.coverage.verdict, 'too few items')
  assert.equal(retro.check.commitment.delivered, false)
  assert.ok(Math.abs(retro.check.commitment.brier - 0.7225) < 1e-9)
  assert.deepEqual(retro.effort_by_job.coder,
    { value: 20, have: 1, needs: 8, source: 'placeholder' })
})

test('an idea\'s estimate sizes its spike; without one its goal\'s range does', async () => {
  const { dest } = project()
  const wide = { low: 1, likely: 4, high: 13 }
  const raise = (goal, extra) => ask(dest, SEAT.coder, 'idea_raise', {
    goal, text: 'use a queue', ...extra,
  })
  const bare = await raise(GOAL, {})
  assert.notEqual(bare.isError, true, bare.text)
  const sized = await raise(GOAL, { estimate: wide })
  assert.notEqual(sized.isError, true, sized.text)
  const spikes = openSideWork(readBoard(dest)).filter(item => item.kind === 'spike')
  assert.equal(spikes.length, 2)
  assert.equal(spikes[0].sigma, 2, 'the widest spike comes first')
  assert.ok(spikes[1].sigma > 0, 'the other takes the spread of its goal')
})

test('budget_suggest takes an uncertain range and a price', async () => {
  const { dest } = project()
  const out = await ask(dest, SEAT.lead, 'budget_suggest', {
    low: [14, 16], likely: [18, 20], high: [30, 40], value: 100, cost: 3,
  })
  assert.notEqual(out.isError, true, out.text)
  const advice = out.structured
  assert.equal(advice.amount, 24.32)
  assert.equal(advice.bound, 'upper bound')
  assert.ok(advice.floor < 0.85 && advice.ceiling > 0.85)
  assert.ok(Math.abs(advice.best.budget - 26.4) < 0.01)
})

test('the dashboard shows each goal budget with the confidence it buys', () => {
  const { dest } = project()
  const board = readBoard(dest)
  const rows = goalConfidence(board)
  const mine = rows.find(row => row.goal === GOAL)
  assert.deepEqual([mine.budget, mine.set], [4, true], 'the budget set on the work is used')
  const other = rows.find(row => row.goal === GOAL_B)
  assert.deepEqual([other.set, other.percent], [false, 85])
  assert.match(renderDashboard({ board, ledger: {} }), /## Goal budgets and confidence/)
})

test('a story with only a likely value takes the measured multipliers', () => {
  const { dest, work } = project()
  const board = readBoard(dest)
  const ratios = [0.8, 0.8, 0.9, 1, 1.2, 1.4, 1.5, 1.5]
  ratios.forEach((ratio, i) => {
    board.assignments[`work-0d0d0${i}`] = {
      ...board.assignments[work.main], state: 'done',
      actual: {
        ticks: 8, points: 2 * ratio, sprint: '', end: [1, i + 1],
        estimate: { ...RANGE, cold: false },
      },
    }
  })
  const epic = enterStory(board, { by: SEAT.ba, title: 'an epic', level: 'epic', at: AT })
  const made = enterStory(epic.board, {
    by: SEAT.ba, title: 'a story', parent: epic.id, estimate: { likely: 10 }, at: AT,
  })
  const { low, high, cold } = made.board.stories[made.id].estimate
  assert.deepEqual([low, high, cold], [8, 15, true])
})

test('a dictionary match carries the clock position', async () => {
  const { dest } = project()
  const out = await ask(dest, SEAT.lead, 'dictionary_lookup', { dest, text: 'capacity' })
  assert.notEqual(out.isError, true, out.text)
  assert.deepEqual(out.structured.matches[0].context.clock, call(dest, 'clock').clock)
})
