import assert from 'node:assert/strict'
import test from 'node:test'

import { SEAT, TEAM, makeProject } from './devops-acceptance-fixture.mjs'
import { meetingBrief, replanWidest, stopOf, widestOpenItem } from './devops-brief.mjs'
import { commitChance, goalBudget, pert } from './devops-capacity.mjs'
import { boxOf, capacityFor, mvtPoint, rangeOf } from './devops-confidence.mjs'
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
  planning: ['plan_points', 'backlog', 'capacity', 'multipliers', 'goals', 'commit',
    'commit_preview', 'buffer', 'simulated'],
  daily: ['blockers', 'done_since', 'over_budget', 'chance_to_finish', 'finish',
    'previous_chance', 'replan', 'open_items', 'handoffs', 'next_point'],
  refinement: ['unsized', 'flagged', 'split_cutoff', 'far_from_estimate', 'far_from_peers',
    'widest_first', 'refine_first'],
  review: ['done', 'closed'],
  retro: ['done', 'items', 'far_from_estimate', 'measured', 'far_from_peers',
    'check', 'effort_by_job'],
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
const MEASURED_RHO = 0.95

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

const dailyChance = (board, sprint, seats) =>
  meetingBrief(board, { kind: 'daily', sprint, team: TEAM, seats }).chance_to_finish

test('the daily chance is phi of (K - R) over the spread, with rho 0 until measured', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, ITEMS)
  const want = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS }).pr_fits * 100
  const got = dailyChance(board, sprint)
  assert.ok(Math.abs(got - want) < 0.05, `${got} vs ${want}`)
  assert.ok(Math.abs(got - 93.5) < 0.1, 'the worked vector, Pr 0.935')
})

test('the daily chance takes the measured rho once 3 sprints with 2 items measure it', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, ITEMS)
  const estimate = { low: 2, likely: 3, high: 5, cold: false }
  for (const id of ['s1', 's2', 's3']) {
    for (const n of [1, 2]) {
      board.assignments[`${id}-${n}`] = { goal: 'g', team: TEAM, state: 'done', actual: {
        ticks: 8, points: 8, estimate, sprint: id, clock_sprint: 1, end: [1, n] } }
    }
  }
  const want = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS, rho: MEASURED_RHO })
  assert.ok(Math.abs(dailyChance(board, sprint) - want.pr_fits * 100) < 0.05)
})

test('the daily chance falls back to the capacity preview, and is null with neither', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, ITEMS)
  board.meetings = {}
  assert.equal(dailyChance(board, sprint), null, 'no record and no seats')
  const preview = meetingBrief(board, { kind: 'capacity', sprint, team: TEAM, seats: SEATS })
    .record
  const want = commitChance({ capacity: preview.capacity_points, sigmaC: preview.sigma_c,
    items: ITEMS }).pr_fits * 100
  assert.ok(Math.abs(dailyChance(board, sprint, SEATS) - want) < 0.05)
})

/** One closed item of TEAM in `sprint` with the estimate given and `points` actual. */
function closed(board, sprint, points, estimate) {
  board.assignments = { c1: { goal: 'g', team: TEAM, state: 'done', actual: {
    ticks: 8, points, estimate, sprint, clock_sprint: 1, end: [1, 1] } } }
}

test('the review brief bands z above 1, below -1, on estimate, and no spread without sigma', () => {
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
  assert.equal(band(3).band, 'on estimate')
  const { te, sigma } = band(3)
  assert.equal(band(te + sigma).band, 'on estimate', 'z of exactly 1 is not above 1')
  assert.equal(band(te - sigma).band, 'on estimate', 'z of exactly -1 is not below -1')
  closed(board, sprint, 3, { low: 3, likely: 3, high: 3 })
  const flat = (
    meetingBrief(board, { kind: 'review', sprint, team: TEAM }).closed[0])
  assert.equal(flat.z, null)
  assert.equal(flat.band, 'no spread')
})

/** The MVT window of a single range: its 50% budget to its 85% budget. */
function windowOf(range) {
  return { low: capacityFor(0.5, boxOf(range)), high: goalBudget(range).budget }
}

test('the planning brief gives the MVT point between the 50% and 85% budgets', () => {
  const { board, sprint } = seeded()
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.goals[goal].points = 5
  const row = meetingBrief(board, { kind: 'planning', sprint, team: TEAM })
    .goals.find(g => g.goal === goal)
  const range = rangeOf({ likely: 5 })
  const { low, high } = windowOf(range)
  assert.equal(row.mvt_point, mvtPoint(low, high, boxOf(range)).c)
  assert.ok(row.mvt_point >= low && row.mvt_point <= high)
  assert.equal(row.past_stop, false, 'the next point at the commit budget is above the floor')
})

test('the planning brief takes efficiency from the stored planning budget', () => {
  const { board, sprint } = seeded()
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.goals[goal].points = 5
  const stored = { goal, budget: 9, efficiency: 0.4, buffer_limit: 7 }
  board.meetings = { p1: { kind: 'planning', state: 'held', sprint, team: TEAM,
    record: { commit: { budgets: [stored] } } } }
  const row = meetingBrief(board, { kind: 'planning', sprint, team: TEAM })
    .goals.find(g => g.goal === goal)
  assert.equal(row.efficiency, 0.4)
  assert.equal(row.buffer_limit, 7)
  assert.equal(row.past_stop, true)
})

test('the plan worked example: the MVT point of the window [20, 24] is 22.45', () => {
  const box = { o: [14, 16], m: [18, 20], p: [30, 40] }
  const out = stopOf(box, { low: 20, high: 24, buffer_limit: 30, efficiency: 0.64 })
  assert.ok(Math.abs(out.mvt_point - 22.45) < 0.01)
})

test('past_stop is true under the efficiency floor and false above it', () => {
  const range = rangeOf({ likely: 5 })
  const given = { ...windowOf(range), buffer_limit: goalBudget(range).buffer_limit }
  assert.equal(stopOf(boxOf(range), { ...given, efficiency: 0.49 }).past_stop, true)
  assert.equal(stopOf(boxOf(range), { ...given, efficiency: 0.5 }).past_stop, false)
  assert.equal(stopOf(boxOf(range), { ...given, efficiency: 0.9 }).past_stop, false)
})

test('the MVT point falls back to [0, buffer_limit] and is null when no window has one', () => {
  const range = rangeOf({ likely: 5 })
  const box = boxOf(range)
  const { buffer_limit: limit } = goalBudget(range)
  const fallback = stopOf(box, { low: 0, high: 0, buffer_limit: limit, efficiency: 0.6 })
  assert.equal(fallback.mvt_point, mvtPoint(0, limit, box).c)
  const flat = boxOf({ low: 1, likely: 1, high: 1 })
  assert.equal(stopOf(flat, { low: 1, high: 3, buffer_limit: 4, efficiency: 0.6 }).mvt_point, null)
  assert.equal(stopOf(box, { low: 0, high: 0, buffer_limit: 0, efficiency: 0.6 }).mvt_point, null)
})

test('the review brief lists every team closed items of the sprint, each with its team', () => {
  const { board, sprint } = seeded()
  const estimate = { low: 2, likely: 3, high: 5, cold: false }
  const row = team => ({ goal: 'g', team, state: 'done', actual: {
    ticks: 8, points: 3, estimate, sprint, clock_sprint: 1, end: [1, 1] } })
  board.assignments = { c1: row(TEAM), c2: row('another-team') }
  const rows = meetingBrief(board, { kind: 'review', sprint, team: TEAM }).closed
  assert.deepEqual(rows.map(r => r.team).sort(), ['another-team', TEAM].sort())
})

test('the daily brief returns finish with its Z beside the percent', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, ITEMS)
  const brief = meetingBrief(board, { kind: 'daily', sprint, team: TEAM })
  const want = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS })
  assert.equal(brief.finish.percent, brief.chance_to_finish)
  assert.ok(Math.abs(brief.finish.z - want.z) < 0.005, `${brief.finish.z} vs ${want.z}`)
})

test('a review band changes at one sigma, not two: 1.5 needs attention, -1.5 goes well', () => {
  const { board, sprint } = seeded()
  const estimate = { low: 2, likely: 3, high: 5, cold: false }
  const at = z => {
    closed(board, sprint, 3, estimate)
    const { te, sigma } = meetingBrief(board, { kind: 'review', sprint, team: TEAM }).closed[0]
    closed(board, sprint, te + z * sigma, estimate)
    return meetingBrief(board, { kind: 'review', sprint, team: TEAM }).closed[0]
  }
  assert.equal(at(1.01).band, 'needs-attention')
  assert.equal(at(1.5).band, 'needs-attention')
  assert.equal(at(0.99).band, 'on estimate')
  assert.equal(at(-1.01).band, 'going-well')
  assert.equal(at(-1.5).band, 'going-well')
  assert.equal(at(-0.99).band, 'on estimate')
})

test('the daily chance is rounded to one decimal: not the raw value, not a whole number', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, ITEMS)
  const raw = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS }).pr_fits * 100
  const got = dailyChance(board, sprint)
  assert.equal(got, Math.round(raw * 10) / 10)
  assert.notEqual(got, raw, 'not left unrounded')
  assert.notEqual(got, Math.round(raw), 'not rounded to a whole percent')
})

test('the commit budget leaves efficiency near 0.58, between the 0.5 floor and 0.6', () => {
  const { board, sprint } = seeded()
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.goals[goal].points = 5
  const row = meetingBrief(board, { kind: 'planning', sprint, team: TEAM })
    .goals.find(g => g.goal === goal)
  assert.ok(row.efficiency > 0.58 && row.efficiency < 0.59, `${row.efficiency}`)
})

/** Holds a planning record whose estimate gives `goal` a wide range. */
function withEstimate(board, sprint, goal, range) {
  const record = { estimates: [{ goal, ...range }] }
  board.meetings = { p1: { kind: 'planning', state: 'held', sprint, team: TEAM, record } }
  board.assignments = {}
}

const WIDE = { low: 8.42, likely: 20, high: 31.58 }

test('S-62: the planning brief uses the range estimate, window 20 to 24, MVT point inside', () => {
  const { board, sprint } = seeded()
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.goals[goal].points = 20
  withEstimate(board, sprint, goal, WIDE)
  const row = meetingBrief(board, { kind: 'planning', sprint, team: TEAM })
    .goals.find(g => g.goal === goal)
  const { low, high } = windowOf(rangeOf(WIDE))
  assert.ok(Math.abs(low - 20) < 0.01 && Math.abs(high - 24) < 0.01)
  assert.equal(row.mvt_point, mvtPoint(low, high, boxOf(rangeOf(WIDE))).c)
  assert.ok(row.mvt_point > 22 && row.mvt_point < 23, `${row.mvt_point}`)
  assert.equal(row.past_stop, false, 'no budget set past the stop')
  assert.equal(row.set_budget, null)
})

test('S-62: past_stop is true when the budget set on the work rows buys under the floor', () => {
  const { board, sprint } = seeded()
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.goals[goal].points = 20
  withEstimate(board, sprint, goal, WIDE)
  const brief = () => meetingBrief(board, { kind: 'planning', sprint, team: TEAM })
    .goals.find(g => g.goal === goal)
  board.assignments = { w1: { goal, team: TEAM, state: 'accepted',
    budget: { unit: 'points', amount: 22 } } }
  assert.equal(brief().past_stop, false, 'inside the window')
  board.assignments.w1.budget.amount = 30
  assert.equal(brief().past_stop, true, 'a buffer past the stop')
  assert.equal(brief().set_budget, 30)
  assert.ok(brief().efficiency < 0.5)
})

test('S-62: a budget far below the estimate is not past the stop', () => {
  const { board, sprint } = seeded()
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.goals[goal].points = 20
  withEstimate(board, sprint, goal, WIDE)
  const brief = amount => {
    board.assignments = { w1: { goal, team: TEAM, state: 'accepted',
      budget: { unit: 'points', amount } } }
    return meetingBrief(board, { kind: 'planning', sprint, team: TEAM })
      .goals.find(g => g.goal === goal)
  }
  for (const small of [2, 8, 12]) assert.equal(brief(small).past_stop, false, `x=${small}`)
  const limit = brief(2).buffer_limit
  assert.equal(brief(limit - 0.1).past_stop, false)
  assert.equal(brief(limit + 0.1).past_stop, true)
})

test('S-62: only open work rows count toward the set budget', () => {
  const { board, sprint } = seeded()
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.goals[goal].points = 20
  withEstimate(board, sprint, goal, WIDE)
  board.assignments = {
    w1: { goal, team: TEAM, state: 'accepted', budget: { unit: 'points', amount: 5 } },
    w2: { goal, team: TEAM, state: 'done', budget: { unit: 'points', amount: 40 } },
  }
  const row = meetingBrief(board, { kind: 'planning', sprint, team: TEAM })
    .goals.find(g => g.goal === goal)
  assert.equal(row.set_budget, 5)
  assert.equal(row.past_stop, false)
})

/** A held capacity record of one coder with focus 0.8, as the capacity meeting stores it. */
function withSeatRecord(board, sprint) {
  withOpenWork(board, sprint, 16, ITEMS)
  board.meetings.m1.record = { raw_points: 34, plan_points: 16, sigma_c: 0, f: 0.8,
    seats: [{ agent: SEAT.coder, role: 'coder' }] }
}

const dailyAt = (board, sprint, position) =>
  meetingBrief(board, { kind: 'daily', sprint, team: TEAM, position }).finish

test('S-60: K is f times the working ticks left over 8 when the clock position is known', () => {
  const { board, sprint } = seeded()
  withSeatRecord(board, sprint)
  const start = dailyAt(board, sprint, { day: 1, tick: 1 })
  const k = 0.8 * 272 / 8
  assert.equal(start.percent, Math.round(
    commitChance({ capacity: k, sigmaC: 0, items: ITEMS }).pr_fits * 1000) / 10)
  const later = dailyAt(board, sprint, { day: 6, tick: 1 })
  assert.ok(later.percent < start.percent, 'less time left, less chance')
})

test('S-60: with no clock position K stays the plan points less the points delivered', () => {
  const { board, sprint } = seeded()
  withSeatRecord(board, sprint)
  const fallback = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS }).pr_fits * 100
  assert.ok(Math.abs(dailyAt(board, sprint, undefined).percent - fallback) < 0.05)
})

test('Phase 3: the refinement brief flags a goal far from its peers on the log scale', () => {
  const { board, sprint } = seeded()
  const peers = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`g${i}`,
    { points: i % 2 === 0 ? 3 : 5, state: 'open' }]))
  board.goals = { ...board.goals, ...peers, big: { points: 100, state: 'open' } }
  board.allocations[sprint].teams.find(t => t.team === TEAM).goals.push('big', 'g0')
  const far = meetingBrief(board, { kind: 'refinement', sprint, team: TEAM }).far_from_peers
  assert.deepEqual(far.map(row => row.goal), ['big'])
  assert.ok(far[0].z > 2)
})

test('Phase 3: fewer than 8 peers flag nothing', () => {
  const { board, sprint } = seeded()
  board.goals = { a: { points: 1 }, b: { points: 100 } }
  assert.deepEqual(meetingBrief(board, { kind: 'refinement', sprint, team: TEAM })
    .far_from_peers, [])
})

test('Phase 3: an outlier of another team is not listed in this team\'s brief', () => {
  const { board, sprint } = seeded()
  const peers = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`g${i}`,
    { points: 3, state: 'open' }]))
  board.goals = { ...board.goals, ...peers, big: { points: 100, state: 'open' } }
  const far = meetingBrief(board, { kind: 'refinement', sprint, team: TEAM }).far_from_peers
  assert.deepEqual(far, [])
})

test('S-60: a closed sprint, a clock of another sprint or a bad tick falls back to points', () => {
  const { board, sprint } = seeded()
  withSeatRecord(board, sprint)
  const fallback = dailyAt(board, sprint, undefined).percent
  const fromTicks = dailyAt(board, sprint, { day: 1, tick: 1 }).percent
  assert.notEqual(fromTicks, fallback, 'the ticks form is in use')
  assert.equal(dailyAt(board, sprint, { day: 1 }).percent, fallback, 'a missing tick')
  assert.equal(dailyAt(board, sprint, { day: Number.NaN, tick: 1 }).percent, fallback)
  board.sprints[sprint].clock_sprint = 2
  assert.equal(dailyAt(board, sprint, { sprint: 3, day: 1, tick: 1 }).percent, fallback)
  assert.equal(dailyAt(board, sprint, { sprint: 2, day: 1, tick: 1 }).percent, fromTicks)
  board.sprints[sprint].status = 'closed'
  assert.equal(dailyAt(board, sprint, { sprint: 2, day: 1, tick: 1 }).percent, fallback)
})

test('S-60: a record with no f falls back to points, never NaN', () => {
  const { board, sprint } = seeded()
  withSeatRecord(board, sprint)
  delete board.meetings.m1.record.f
  const got = dailyAt(board, sprint, { day: 1, tick: 1 })
  assert.ok(Number.isFinite(got.percent))
})

test('S-70: the daily brief gives the same chance as the engine', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, ITEMS)
  const brief = meetingBrief(board, { kind: 'daily', sprint, team: TEAM })
  const want = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS })
  assert.ok(Math.abs(brief.chance_to_finish - want.pr_fits * 100) < 0.05)
  assert.ok(Math.abs(brief.finish.z - want.z) < 0.005)
})

test('S-70: a daily whose chance fell names the widest open item', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, ITEMS)
  const widest = ITEMS
    .map((item, i) => ({ i, sigma: pert(item.low, item.likely, item.high).sigma }))
    .sort((a, b) => b.sigma - a.sigma)[0]
  const named = widestOpenItem(board, { team: TEAM })
  assert.equal(named.work, `w${widest.i}`)
  const held = replanWidest(board, { sprint, team: TEAM, previous: 99 })
  assert.equal(held.fell, true)
  assert.equal(held.item.work, named.work)
  assert.equal(held.brief.chance_to_finish,
    meetingBrief(board, { kind: 'daily', sprint, team: TEAM }).chance_to_finish)
})

test('S-70: a daily whose chance did not fall names no item', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, ITEMS)
  const chance = meetingBrief(board, { kind: 'daily', sprint, team: TEAM }).chance_to_finish
  const held = replanWidest(board, { sprint, team: TEAM, previous: chance - 1 })
  assert.equal(held.fell, false)
  assert.equal(held.item, null)
})

test('S-70: with no previous chance, below the commit confidence still re-plans', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 8, ITEMS)
  const brief = meetingBrief(board, { kind: 'daily', sprint, team: TEAM })
  assert.ok(brief.chance_to_finish < 85)
  const held = replanWidest(board, { sprint, team: TEAM, brief })
  assert.equal(held.fell, true)
  assert.ok(held.item !== null)
})

test('S-70: no sized open work names nothing to re-plan', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, [])
  assert.equal(widestOpenItem(board, { team: TEAM }), null)
  const held = replanWidest(board, { sprint, team: TEAM, previous: 90 })
  assert.equal(held.item, null)
})
