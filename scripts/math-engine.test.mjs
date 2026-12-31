import assert from 'node:assert/strict'
import test from 'node:test'
import { meetingBrief } from './devops-brief.mjs'
import { refineFirst } from './devops-forecast.mjs'
import * as engine from './math-engine/index.mjs'
import {
  Budget, Calibration, Capacity, ConfidenceBox, Estimator, RangeEstimate, Refinement, Simulation,
  SprintCheck, StopRule, boxOf, capacityRecord, pert, planningCommit, roundTo, suggest,
} from './math-engine/index.mjs'

const RANGE = { low: 20, likely: 22.45, high: 24 }
const BOX = boxOf(RANGE)

/** Every number of `actual` is within 1e-12 of the one pinned; the rest is equal. */
function pinned(actual, expected) {
  if (typeof expected === 'number') assert.ok(Math.abs(actual - expected) < 1e-12, `${actual}`)
  else if (expected === null || typeof expected !== 'object') assert.equal(actual, expected)
  else {
    assert.deepEqual(Object.keys(actual), Object.keys(expected))
    for (const key of Object.keys(expected)) pinned(actual[key], expected[key])
  }
}

test('the base type refuses an estimator that does not estimate', () => {
  assert.throws(() => new Estimator('empty').estimate(), /does not implement estimate/)
})

test('RangeEstimate gives the numbers of pert, and suggest the budget it reaches', () => {
  const estimate = new RangeEstimate(RANGE)
  assert.deepEqual(estimate.estimate(), pert(20, 22.45, 24))
  pinned(estimate.budgetAt(0.85), 22.990955660357987)
  const amount = Math.ceil(estimate.budgetAt(0.85) * 100) / 100
  assert.equal(suggest({ likely: 5, ...RANGE }).amount, amount)
})

test('ConfidenceBox, StopRule and Budget keep their pinned numbers', () => {
  const box = new ConfidenceBox(BOX)
  pinned(box.at(22), {
    zbar: -0.45000000004499935, center: 0.32635524568018165, low: 0.3263552456964055,
    high: 0.3263552456964055, kind: 'lower bound',
  })
  pinned(box.efficiencyAt(22), 0.9037070778548962)
  pinned(box.capacityFor(0.85), 22.990955660288858)
  pinned(new StopRule(BOX).estimate(), { buffer_limit: 23.08494001493179 })
  pinned(new StopRule(BOX).mvtPoint(20, 24), {
    c: 21.416319030176783, roots: [21.416319030176783, 23.18368096982315],
    average: 0.24858337201342018,
  })
  pinned(new Budget(BOX).estimate(), {
    budget: 22.990955660288858, ticks: 184, confidence: 0.85, floor: 0.8499999999758228,
    ceiling: 0.8499999999758228, kind: 'upper bound', efficiency: 0.5844423173237887,
    buffer_limit: 23.08494001493179,
  })
})

test('Capacity gives the chance of its record, and Calibration labels every figure', () => {
  const seats = [{ agent: 'agent-aaaaaa', role: 'lead' }, { agent: 'agent-bbbbbb', role: 'coder' }]
  const board = { assignments: {}, goals: {}, sprints: {}, meetings: {} }
  const held = new Capacity(new Calibration(board).capacityRecord(seats))
  assert.deepEqual(held.estimate(), capacityRecord({ seats }))
  const items = [{ low: 1, likely: 2, high: 3 }]
  const record = capacityRecord({ seats })
  assert.deepEqual(held.commitChance(items), engine.commitChance({
    capacity: record.plan_points, sigmaC: record.sigma_c, items, rho: 0,
  }))
  const placeholder = (value, needs) => ({ value, source: 'placeholder', needs, have: 0 })
  assert.deepEqual(new Calibration(board).estimate(), {
    f: { ...placeholder(0.8, 1), unsized_sprints: 0 }, sigma_c: placeholder(null, 3),
    rho: placeholder(0.3, 3), split_cutoff: placeholder(0.35, 8),
    multipliers: { low: 0.7, high: 1.75, source: 'placeholder', needs: 8, have: 0 },
    ratio_by_job: {}, items: 0, unmeasured: 0,
  })
})

test('the briefs and the commit show the figures of the class each is built from', () => {
  const [goal, sprint, team] = ['goal-aaaaaa', 'sprint-aaaaaa', 'team-aaaaaa']
  const range = { low: 3, likely: 5, high: 12 }
  const record = { plan_points: 9, sigma_c: 1.5 }
  const held = (kind, what) => ({ kind, state: 'held', sprint, team, record: what })
  const board = {
    goals: { [goal]: { state: 'doing', sprint, points: 5 } }, sprints: { [sprint]: {} },
    allocations: { [sprint]: { teams: [{ team, goals: [goal] }] } },
    assignments: { 'work-aaaaaa': doneRow('coder', 8, 5, 1) },
    meetings: { m1: held('refinement', { items: [{ goal, points: 5, low: 3, high: 12 }] }),
      m2: held('capacity', record) },
  }
  const brief = kind => meetingBrief(board, { kind, sprint, team })
  const { simulated, commit_preview: preview } = brief('planning')
  const items = [{ id: goal, range }]
  const { fits } = new Simulation({ items, capacity: 9, sigmaC: 1.5 }).estimate()
  assert.equal(simulated.percent, Math.round(fits * 1000) / 10)
  assert.equal(preview.pr_fits, new Capacity(record).commitChance([range]).pr_fits)
  assert.deepEqual(brief('retro').check, new SprintCheck(board, { sprint, team }).estimate())
  const [first] = refineFirst([{ goal, range }])
  assert.equal(first.gain_high, roundTo(new Refinement(range).estimate().cut_high))
  const commit = planningCommit(board, { capacity: record, goals: [goal],
    estimates: [{ goal, ...range }] })
  assert.equal(commit.budgets[0].budget, new Budget(boxOf(range)).estimate().budget)
})

test('geometricMean is the exp of the mean log, and skips non-positive values', () => {
  assert.ok(Math.abs(engine.geometricMean([2, 8]) - 4) < 1e-9)
  assert.ok(Math.abs(engine.geometricMean([2, 0.5]) - 1) < 1e-9)
  assert.equal(engine.geometricMean([0, -1]), undefined)
})

/** A done work row of `job` that took `points` against a likely of `likely`. */
function doneRow(job, points, likely, end) {
  const estimate = { low: likely, likely, high: likely, cold: false }
  return { goal: 'g', team: 'team-aaaaaa', job, state: 'done', actual: {
    ticks: 8, points, estimate, sprint: 's1', clock_sprint: 1, end: [1, end] } }
}

test('ratioByJob gives one geometric mean per job, measured at 8 items', () => {
  const rows = {}
  for (let i = 1; i <= 8; i += 1) rows[`c${i}`] = doneRow('coder', i % 2 === 0 ? 4 : 1, 2, i)
  rows.r1 = doneRow('reviewer', 3, 3, 9)
  const out = engine.ratioByJob({ assignments: rows })
  assert.ok(Math.abs(out.coder.value - 1) < 1e-9, '2x and 0.5x cancel')
  assert.equal(out.coder.source, 'measured')
  assert.deepEqual([out.reviewer.value, out.reviewer.source], [1, 'placeholder'])
})

test('ratioByJob does not count a zero ratio toward measured', () => {
  const rows = {}
  for (let i = 1; i <= 8; i += 1) rows[`c${i}`] = doneRow('coder', i === 1 ? 0 : 2, 2, i)
  const out = engine.ratioByJob({ assignments: rows })
  assert.equal(out.coder.have, 7)
  assert.equal(out.coder.source, 'placeholder')
})

test('farFromPeers needs 8 peers and flags only the outlier', () => {
  const peers = Array.from({ length: 9 }, (_, i) => ({ goal: `g${i}`, points: i % 2 ? 5 : 3 }))
  const flagged = engine.farFromPeers([...peers, { goal: 'big', points: 100 }])
  assert.deepEqual(flagged.map(row => row.goal), ['big'])
  assert.deepEqual(engine.farFromPeers(peers.slice(0, 5)), [])
})

test('farFromPeers flags an outlier when every peer has the same points', () => {
  const same = Array.from({ length: 8 }, (_, i) => ({ goal: `g${i}`, points: 2 }))
  const flagged = engine.farFromPeers([...same, { goal: 'big', points: 200 }])
  assert.deepEqual(flagged.map(row => row.goal), ['big'])
  assert.equal(flagged[0].z, null, 'an infinite z is reported as null')
  assert.deepEqual(engine.farFromPeers(same), [])
})

test('farFromPeers on a spread peer set flags the outlier and no peer', () => {
  const sizes = [1, 4, 8, 13, 21, 7, 9, 11]
  const peers = sizes.map((points, i) => ({ goal: `p${i}`, points }))
  assert.deepEqual(engine.farFromPeers(peers.slice(0, 8)), [])
  const flagged = engine.farFromPeers([...peers, { goal: 'big', points: 200 }])
  assert.ok(flagged.some(row => row.goal === 'big'))
})

test('seatTicksLeft counts the sprint ticks and meetings still ahead', () => {
  assert.equal(engine.seatTicksLeft('coder', { day: 1, tick: 1 }), engine.seatTicks('coder'))
  assert.equal(engine.seatTicksLeft('lead', { day: 1, tick: 1 }), engine.seatTicks('lead'))
  assert.ok(engine.seatTicksLeft('coder', { day: 10, tick: 32 }) <= 1, 'the last tick')
  assert.equal(engine.seatTicksLeft('coder', { day: 99, tick: 1 }), 0, 'past the end is 0')
  assert.ok(engine.seatTicksLeft('coder', { day: 6, tick: 1 })
    < engine.seatTicksLeft('coder', { day: 2, tick: 1 }))
  assert.throws(() => engine.seatTicksLeft('cook', { day: 1, tick: 1 }), /unknown seat role/)
})

test('Capacity.left is f times the ticks left over 8, 0 with no seats or f of 0', () => {
  const seats = [{ role: 'coder' }, { role: 'coder' }]
  const start = { day: 1, tick: 1 }
  assert.equal(new Capacity({ seats, f: 0.5 }).left(start), 0.5 * 2 * 272 / 8)
  assert.equal(new Capacity({ seats: [], f: 0.5 }).left(start), 0)
  assert.equal(new Capacity({ seats, f: 0 }).left(start), 0)
  assert.ok(Number.isNaN(new Capacity({ seats }).left(start)), 'the caller guards a missing f')
})

test('sharedSeatBound is the product of two chances in [0, 1]', () => {
  assert.equal(engine.sharedSeatBound(0.5, 0.4), 0.2)
  assert.equal(engine.sharedSeatBound(1, 0), 0)
  assert.equal(engine.sharedSeatBound(1, 1), 1)
  assert.throws(() => engine.sharedSeatBound(1.2, 0.5), /chance from 0 to 1/)
  assert.throws(() => engine.sharedSeatBound(0.5, -1), /chance from 0 to 1/)
  assert.throws(() => engine.sharedSeatBound(Number.NaN, 0.5), /chance from 0 to 1/)
})

test('farFromPeers judges a goal only against 8 or more peers', () => {
  const peers = count => Array.from({ length: count }, (_, i) => ({ goal: `g${i}`, points: 2 }))
  const big = { goal: 'big', points: 200 }
  assert.deepEqual(engine.farFromPeers([...peers(7), big]), [], '7 peers: no flag')
  assert.deepEqual(engine.farFromPeers([...peers(8), big]).map(row => row.goal), ['big'],
    '8 peers: flagged')
})
