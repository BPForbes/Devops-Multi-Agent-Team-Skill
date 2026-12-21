import assert from 'node:assert/strict'
import test from 'node:test'
import * as calibration from './devops-calibration.mjs'
import * as capacity from './devops-capacity.mjs'
import * as confidence from './devops-confidence.mjs'
import * as engine from './math-engine/index.mjs'
import {
  Budget, Calibration, Capacity, ConfidenceBox, Estimator, RangeEstimate, StopRule,
  boxBudget, boxOf, bufferLimit, calibrationFor, capacityRecord, mvtPoint, pert, suggest,
} from './math-engine/index.mjs'

const RANGE = { low: 20, likely: 22.45, high: 24 }
const BOX = boxOf(RANGE)

test('every old module name is the engine function itself', () => {
  for (const old of [confidence, capacity, calibration]) {
    for (const [name, value] of Object.entries(old)) assert.equal(engine[name], value, name)
  }
})

test('the base type refuses an estimator that does not estimate', () => {
  assert.throws(() => new Estimator('empty').estimate(), /does not implement estimate/)
})

test('RangeEstimate gives the numbers of pert and budgetAt', () => {
  const estimate = new RangeEstimate(RANGE)
  assert.deepEqual(estimate.estimate(), pert(20, 22.45, 24))
  assert.equal(estimate.budgetAt(0.85), engine.budgetAt(RANGE, 0.85))
  const amount = Math.ceil(estimate.budgetAt(0.85) * 100) / 100
  assert.equal(suggest({ likely: 5, ...RANGE }).amount, amount)
})

test('ConfidenceBox, StopRule and Budget give the numbers of the functions', () => {
  const box = new ConfidenceBox(BOX)
  assert.deepEqual(box.at(22), engine.boxConfidence(22, BOX))
  assert.equal(box.efficiencyAt(22), engine.efficiency(22, BOX))
  assert.equal(box.capacityFor(0.85), engine.capacityFor(0.85, BOX))
  assert.deepEqual(new StopRule(BOX).estimate(), { buffer_limit: bufferLimit(BOX) })
  assert.deepEqual(new StopRule(BOX).mvtPoint(20, 24), mvtPoint(20, 24, BOX))
  assert.deepEqual(new Budget(BOX).estimate(), boxBudget(BOX))
})

test('Capacity and Calibration give the numbers of the functions', () => {
  const seats = [{ agent: 'agent-aaaaaa', role: 'lead' }, { agent: 'agent-bbbbbb', role: 'coder' }]
  const held = new Capacity({ seats })
  assert.deepEqual(held.estimate(), capacityRecord({ seats }))
  const items = [{ low: 1, likely: 2, high: 3 }]
  const record = capacityRecord({ seats })
  assert.deepEqual(held.commitChance(items), engine.commitChance({
    capacity: record.plan_points, sigmaC: record.sigma_c, items, rho: 0,
  }))
  const board = { assignments: {}, goals: {}, sprints: {}, meetings: {} }
  assert.deepEqual(new Calibration(board).estimate(), calibrationFor(board, {}))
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

test('capacityLeft is f times the ticks left over 8, 0 with no seats or f of 0', () => {
  const seats = [{ role: 'coder' }, { role: 'coder' }]
  const start = { day: 1, tick: 1 }
  assert.equal(engine.capacityLeft({ seats, f: 0.5 }, start), 0.5 * 2 * 272 / 8)
  assert.equal(engine.capacityLeft({ seats: [], f: 0.5 }, start), 0)
  assert.equal(engine.capacityLeft({ seats, f: 0 }, start), 0)
  assert.ok(Number.isNaN(engine.capacityLeft({ seats }, start)), 'the caller guards a missing f')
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
