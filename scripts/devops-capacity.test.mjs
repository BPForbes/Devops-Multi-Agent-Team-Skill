import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FOCUS_PLACEHOLDER, capacityRecord, capacitySeats, commitChance, deliveredPoints, planAgainst,
  oversizedGoals, planningCommit, rawPoints, seatSprintPoints, sharedGoals,
  seatTicks, spreadOf, velocityOf,
} from './math-engine/index.mjs'

const TEAM_SEATS = [
  { agent: 'l', role: 'lead' }, { agent: 'c1', role: 'coder' },
  { agent: 'c2', role: 'coder' }, { agent: 'c3', role: 'coder' },
]
const CLOSE = 1e-9

test('lead 268 and coder 272 working ticks, read off the calendar; an unknown role throws', () => {
  assert.equal(seatTicks('lead'), 268)
  assert.equal(seatTicks('coder'), 272)
  assert.throws(() => seatTicks('qa'), /unknown seat role/)
})

test('one lead and three coders give R 135.5 and C 108.4, stored together', () => {
  assert.equal(rawPoints(TEAM_SEATS), 135.5)
  const record = capacityRecord({ seats: TEAM_SEATS })
  assert.equal(record.raw_points, 135.5)
  assert.ok(Math.abs(record.capacity_points - 108.4) < CLOSE)
  assert.equal(record.f, FOCUS_PLACEHOLDER)
  assert.equal(record.f_source, 'placeholder')
  assert.equal(record.plan_against, 'capacity')
  assert.equal(record.seats[0].working_ticks, 268)
})

function boardOf(deliveries) {
  const board = { goals: {}, sprints: {}, allocations: {} }
  deliveries.forEach((points, i) => {
    const id = `s${i + 1}`
    board.goals[`g${i}`] = { state: 'done', points, sprint: id }
    board.goals[`open${i}`] = { state: 'doing', points: 99 }
    board.sprints[id] = { status: 'closed' }
    board.allocations[id] = { teams: [{ team: 'A', goals: [`g${i}`, `open${i}`] }] }
  })
  return board
}

test('deliveredPoints counts only done goals of the team', () => {
  assert.equal(deliveredPoints(boardOf([30]), 's1', 'A'), 30)
  assert.equal(deliveredPoints(boardOf([30]), 's1', 'B'), 0)
})

test('a goal returned to the backlog and done in a later sprint counts there only', () => {
  const board = boardOf([30, 40])
  board.goals.late = { state: 'done', points: 5, sprint: 's2' }
  board.allocations.s1.teams[0].goals.push('late')
  board.allocations.s2.teams[0].goals.push('late')
  assert.equal(deliveredPoints(board, 's1', 'A'), 30)
  assert.equal(deliveredPoints(board, 's2', 'A'), 45)
})

test('the record takes a measured f with its label, and sigma_C from the velocity', () => {
  const measured = capacityRecord({ seats: TEAM_SEATS, focus: { value: 0.5, source: 'measured' } })
  assert.deepEqual([measured.f, measured.f_source], [0.5, 'measured'])
  assert.equal(measured.capacity_points, 67.75)
  assert.equal(measured.sigma_source, 'placeholder')
  const velocity = velocityOf(boardOf([20, 30, 40]), 'A')
  const record = capacityRecord({ seats: TEAM_SEATS, velocity })
  assert.deepEqual([record.sigma_c, record.sigma_source], [10, 'measured'])
})

test('the split flag follows the cutoff given, else the placeholder', () => {
  const item = { low: 2, points: 4, high: 9 }
  assert.equal(spreadOf(item).flag, undefined)
  assert.equal(spreadOf(item, 0.25).flag, 'split-or-spike')
  assert.equal(spreadOf({ points: 4 }), undefined)
})

test('velocity needs 3 closed sprints, has a sample sd, plans against the smaller', () => {
  assert.equal(velocityOf(boardOf([30, 40]), 'A'), null)
  const velocity = velocityOf(boardOf([20, 30, 40, 50]), 'A')
  assert.deepEqual(velocity.sprints, ['s2', 's3', 's4'])
  assert.equal(velocity.mean, 40)
  assert.equal(velocity.sd, 10)
  assert.equal(planAgainst(108.4, 40), 40)
  assert.equal(planAgainst(30, 40), 30)
  assert.equal(planAgainst(30, null), 30)
  const record = capacityRecord({ seats: TEAM_SEATS, velocity })
  assert.equal(record.plan_against, 'velocity')
  assert.equal(record.plan_points, 40)
})

const ITEMS = [
  { low: 2, likely: 4, high: 9 }, { low: 1, likely: 2, high: 3 },
  { low: 3, likely: 5, high: 14 },
]

test('commitChance follows the worked vector through the confidence module', () => {
  const none = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS })
  assert.ok(Math.abs(none.sum_te - 12.6667) < 1e-3)
  assert.ok(Math.abs(none.z - 1.515) < 2e-3)
  assert.ok(Math.abs(none.pr_fits - 0.935) < 1e-3)
  assert.equal(none.below_confidence, false)
  const spread = commitChance({ capacity: 16, sigmaC: 1.6, items: ITEMS })
  assert.ok(Math.abs(spread.z - 1.225) < 1e-3)
  assert.ok(Math.abs(spread.pr_fits - 0.890) < 1e-3)
  assert.equal(spread.below_confidence, false)
  assert.ok(Math.abs(spread.max_te - 13.18) < 1e-2)
  const tight = commitChance({ capacity: 13, sigmaC: 1.3, items: ITEMS })
  assert.equal(tight.below_confidence, true)
})

test('S-21: a measured rho widens the spread and lowers the chance; none changes nothing', () => {
  const none = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS })
  const tied = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS, rho: 0.5 })
  const sigmas = ITEMS.map(({ low, high }) => (high - low) / 6)
  const squares = sigmas.reduce((sum, s) => sum + s ** 2, 0)
  const total = sigmas.reduce((sum, s) => sum + s, 0)
  assert.ok(Math.abs(tied.sigma_i - Math.sqrt(0.5 * squares + 0.5 * total ** 2)) < 1e-9)
  assert.equal(none.rho, 0)
  assert.ok(tied.sigma_i > none.sigma_i && tied.pr_fits < none.pr_fits)
  const full = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS, rho: 1 })
  assert.ok(Math.abs(full.sigma_i - total) < 1e-9)
})

test('commitChance with no spread is certain when it fits and never NaN', () => {
  const empty = commitChance({ capacity: 0, sigmaC: 0, items: [] })
  assert.equal(empty.pr_fits, 1)
  assert.equal(empty.below_confidence, false)
  const over = commitChance({ capacity: 1, sigmaC: 0, items: [{ low: 2, likely: 2, high: 2 }] })
  assert.equal(over.pr_fits, 0)
  assert.equal(over.below_confidence, true)
})

test('capacity counts the team lead and its other seats, never the BA or another team', () => {
  const seats = [
    { agent: 'agent-lead01', team: 'team-a' }, { agent: 'agent-cod001', team: 'team-a' },
    { agent: 'agent-ba0001', team: 'team-a' }, { agent: 'agent-cod002', team: 'team-b' },
    { agent: 'agent-ba0002', team: 'team-a', roles: ['business-analyst'] },
  ]
  const out = capacitySeats(seats, { team: 'team-a', lead: 'agent-lead01', ba: 'agent-ba0001' })
  assert.deepEqual(out, [
    { agent: 'agent-lead01', role: 'lead' }, { agent: 'agent-cod001', role: 'coder' },
  ])
})

test('R7: a goal two teams share is listed for each, with the other team', () => {
  const board = { allocations: { s1: { teams: [
    { team: 'team-a', goals: ['goal-1', 'goal-2'] },
    { team: 'team-b', goals: ['goal-3'], judged_goals: ['goal-2'] },
  ] } } }
  assert.deepEqual(sharedGoals(board, 's1', 'team-a'), [{ goal: 'goal-2', with: ['team-b'] }])
  assert.deepEqual(sharedGoals(board, 's1', 'team-b'), [{ goal: 'goal-2', with: ['team-a'] }])
  assert.deepEqual(sharedGoals(board, 's1', 'team-c'), [])
})

test('planningCommit takes given ranges, else cold ranges on points; unsized goals listed', () => {
  const board = { goals: { 'goal-1': {}, 'goal-2': { points: 2 }, 'goal-3': {} } }
  const capacity = { plan_points: 16, sigma_c: 1.6 }
  const out = planningCommit(board, {
    capacity, goals: ['goal-1', 'goal-2', 'goal-3'],
    estimates: [{ goal: 'goal-1', low: 2, likely: 4, high: 9 }],
  })
  assert.deepEqual(out.unsized, ['goal-3'])
  assert.equal(out.capacity, 16)
  assert.equal(out.pr_fits, null, 'an unsized goal leaves the chance unknown, not 100%')
  assert.equal(out.below_confidence, true)
  const sized = planningCommit(board, {
    capacity, goals: ['goal-1', 'goal-2'],
    estimates: [{ goal: 'goal-1', low: 2, likely: 4, high: 9 }],
  })
  assert.ok(sized.pr_fits > 0.85 && sized.pr_fits < 1)
  assert.equal(typeof sized.max_te, 'number')
  assert.deepEqual(sized.budgets.map(b => b.goal), ['goal-1', 'goal-2'])
  const [first] = sized.budgets
  assert.ok(Math.abs(first.budget - (4.5 + 1.0364 * 7 / 6)) < 1e-3, 'S-16: TE + z sigma')
  assert.equal(first.ticks, Math.ceil(first.budget * 8))
})

test('planningCommit with every goal unsized never reports certainty', () => {
  const board = { goals: { 'goal-1': {} } }
  const out = planningCommit(board, {
    capacity: { plan_points: 16, sigma_c: 0 }, goals: ['goal-1'],
  })
  assert.equal(out.pr_fits, null)
  assert.deepEqual(out.unsized, ['goal-1'])
})

test('S-16: a goal whose 85% budget is more than one coder\'s sprint is flagged to split', () => {
  const board = { goals: { 'goal-1': { points: 4 }, 'goal-2': { points: 30 }, 'goal-3': {} } }
  assert.equal(seatSprintPoints(), 34, 'a coder works 272 ticks a sprint')
  const flagged = oversizedGoals(board, ['goal-1', 'goal-2', 'goal-3'])
  assert.deepEqual(flagged.map(row => [row.goal, row.flag]), [['goal-2', 'split-or-spike']])
  assert.ok(flagged[0].budget > 34)
})
