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

test('farFromPeers needs 8 peers and flags only the outlier', () => {
  const peers = Array.from({ length: 9 }, (_, i) => ({ goal: `g${i}`, points: i % 2 ? 5 : 3 }))
  const flagged = engine.farFromPeers([...peers, { goal: 'big', points: 100 }])
  assert.deepEqual(flagged.map(row => row.goal), ['big'])
  assert.deepEqual(engine.farFromPeers(peers.slice(0, 5)), [])
})
