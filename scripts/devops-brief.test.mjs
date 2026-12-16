import assert from 'node:assert/strict'
import test from 'node:test'

import { SEAT, TEAM, makeProject } from './devops-acceptance-fixture.mjs'
import { meetingBrief } from './devops-brief.mjs'
import { commitChance } from './devops-capacity.mjs'
import { MEETING_KINDS } from './devops-scrum.mjs'
import { readBoard } from './devops-orchestrate.mjs'

/** The seeded project's board and the sprint TEAM is allocated to. */
function seeded() {
  const board = readBoard(makeProject().dest)
  const sprint = Object.keys(board.allocations)[0]
  return { board, sprint }
}

const SEATS = [{ agent: SEAT.lead, role: 'lead' }, { agent: SEAT.coder, role: 'coder' }]

const FIELDS = {
  capacity: ['shared', 'f', 'velocity', 'record', 'oversized'],
  planning: ['plan_points', 'backlog', 'capacity', 'multipliers', 'goals', 'commit'],
  daily: ['blockers', 'done_since', 'over_budget', 'chance_to_finish'],
  refinement: ['unsized', 'flagged', 'split_cutoff', 'far_from_estimate'],
  review: ['done', 'closed'],
  retro: ['done', 'items', 'far_from_estimate', 'measured'],
}

test('every meeting kind has a brief with its own fields', () => {
  const { board, sprint } = seeded()
  assert.deepEqual(Object.keys(FIELDS).sort(), [...MEETING_KINDS].sort())
  for (const kind of MEETING_KINDS) {
    const brief = meetingBrief(board, { kind, sprint, team: TEAM })
    assert.deepEqual(Object.keys(brief), ['kind', 'sprint', 'team', ...FIELDS[kind]], kind)
  }
})

test('the capacity brief previews the record for the seats given, with labelled figures', () => {
  const { board, sprint } = seeded()
  const bare = meetingBrief(board, { kind: 'capacity', sprint, team: TEAM })
  assert.equal(bare.record, null, 'no seats, no preview')
  assert.deepEqual([bare.f.value, bare.f.source], [0.8, 'placeholder'])
  const brief = meetingBrief(board, { kind: 'capacity', sprint, team: TEAM, seats: SEATS })
  assert.equal(brief.record.raw_points, 67.5)
  assert.equal(brief.record.capacity_points, 54)
  assert.equal(brief.record.sigma_source, 'placeholder')
})

test('S-16: the capacity brief flags a goal whose 85% budget is more than one seat can do', () => {
  const { board, sprint } = seeded()
  const [goal] = board.allocations[sprint].teams.find(t => t.team === TEAM).goals
  board.goals[goal].points = 4
  assert.deepEqual(meetingBrief(board, { kind: 'capacity', sprint, team: TEAM }).oversized, [])
  board.goals[goal].points = 30
  const [row] = meetingBrief(board, { kind: 'capacity', sprint, team: TEAM }).oversized
  assert.equal(row.goal, goal)
  assert.equal(row.limit, 34, 'a coder works 272 ticks a sprint')
  assert.ok(row.budget > 34)
  assert.equal(row.flag, 'split-or-spike')
})

test('the planning brief suggests a budget for each sized goal', () => {
  const { board, sprint } = seeded()
  const [goal] = board.allocations[sprint].teams.find(t => t.team === TEAM).goals
  board.goals[goal].points = 4
  const brief = meetingBrief(board, { kind: 'planning', sprint, team: TEAM })
  const row = brief.goals.find(g => g.goal === goal)
  assert.deepEqual(row.suggested, { amount: 5.03, low: 2.8, high: 7 })
  assert.ok(row.efficiency > 0 && row.efficiency < 1)
  assert.ok(row.buffer_limit > row.suggested.amount, 'the 85% budget still pays')
  assert.equal(brief.multipliers.source, 'placeholder')
  assert.equal(brief.commit, null, 'planning is not held yet')
})

test('a brief leaves the board as it was and refuses what it does not know', () => {
  const { board, sprint } = seeded()
  const before = JSON.stringify(board)
  meetingBrief(board, { kind: 'retro', sprint, team: TEAM })
  assert.equal(JSON.stringify(board), before)
  assert.throws(() => meetingBrief(board, { kind: 'standup', sprint, team: TEAM }), /one of/)
  assert.throws(() => meetingBrief(board, { kind: 'daily', sprint: 'sprint-000000', team: TEAM }),
    /unknown sprint/)
})

const ITEMS = [
  { low: 2, likely: 4, high: 9 }, { low: 1, likely: 2, high: 3 },
  { low: 3, likely: 5, high: 14 },
]
const RHO = 0.3

/** Opens one budgeted work row per range on TEAM and holds a capacity record of K points. */
function withOpenWork(board, sprint, k, ranges) {
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.meetings = { m1: { kind: 'capacity', state: 'held', sprint, team: TEAM,
    record: { raw_points: k, plan_points: k, sigma_c: 0 } } }
  board.assignments = Object.fromEntries(ranges.map((budget, i) => [`w${i}`,
    { goal, team: TEAM, state: 'accepted', budget: { unit: 'points', ...budget } }]))
}

test('the daily brief has no chance with no sized open work', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, [])
  assert.equal(meetingBrief(board, { kind: 'daily', sprint, team: TEAM }).chance_to_finish, null)
})

test('the daily chance is phi of (K - R) over the spread, in percent', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, ITEMS)
  const want = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS, rho: RHO }).pr_fits * 100
  const got = meetingBrief(board, { kind: 'daily', sprint, team: TEAM }).chance_to_finish
  assert.ok(Math.abs(got - want) < 1e-9, `${got} vs ${want}`)
  assert.ok(got > 80 && got < 94, 'between the rho 0 and rho 0.5 vectors')
})

/** One closed item of TEAM in `sprint` with the estimate given and `points` actual. */
function closed(board, sprint, points, estimate) {
  board.assignments = { c1: { goal: 'g', team: TEAM, state: 'done', actual: {
    ticks: 8, points, estimate, sprint, clock_sprint: 1, end: [1, 1] } } }
}

test('the review brief bands z above 1, below -1 and leaves null sigma unbanded', () => {
  const { board, sprint } = seeded()
  const range = { low: 2, likely: 3, high: 5, cold: false }
  const band = points => {
    closed(board, sprint, points, range)
    return meetingBrief(board, { kind: 'review', sprint, team: TEAM }).closed[0]
  }
  const late = band(8)
  assert.equal(late.actual, 8)
  assert.ok(late.z > 1 && late.te > 0 && late.sigma > 0)
  assert.equal(late.band, 'needs-attention')
  assert.equal(band(0.5).band, 'going-well')
  assert.equal(band(3).band, null)
  closed(board, sprint, 3, { low: 3, likely: 3, high: 3 })
  const flat = (
    meetingBrief(board, { kind: 'review', sprint, team: TEAM }).closed[0])
  assert.equal(flat.band, null)
})

test('the planning brief shows the MVT point, efficiency and past_stop per sized goal', () => {
  const { board, sprint } = seeded()
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.goals[goal].points = 5
  const row = meetingBrief(board, { kind: 'planning', sprint, team: TEAM })
    .goals.find(g => g.goal === goal)
  assert.equal(typeof row.mvt_point, 'number')
  assert.ok(row.mvt_point > 0 && row.mvt_point < row.buffer_limit * 2)
  assert.equal(row.past_stop, row.efficiency < 0.5)
})
