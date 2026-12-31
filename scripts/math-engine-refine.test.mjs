// The refinement, retro and simulation estimators, against the worked
// numbers of the plan.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ConfidenceBox, Refinement, Simulation, SprintCheck, averageZ, bandOf, biasOf, boxOf, brierOf,
  budgetAdvice, commitChance, coverageBand, coverageOf, pert, phi, splitBuffer, zScore,
} from './math-engine/index.mjs'

const BOX = { o: [14, 16], m: [18, 20], p: [30, 40] }
const TAB = new ConfidenceBox(BOX)
const ITEMS = [
  { id: 'a', low: 2, likely: 4, high: 9 }, { id: 'b', low: 1, likely: 2, high: 3 },
  { id: 'c', low: 3, likely: 5, high: 14 },
]
const ACTUAL_TICKS = [40, 12, 90]

const near = (actual, expected, by, what) =>
  assert.ok(Math.abs(actual - expected) <= by, `${what ?? ''} ${actual} is not ${expected}`)

test('the partials match the plan and a finite difference', () => {
  const range = { low: 15, likely: 19, high: 35 }
  const out = new Refinement(range).sensitivityAt(24)
  near(out.likely, -0.2, 1e-9)
  near(out.high, -0.095, 1e-9)
  near(out.low, -0.005, 1e-9)
  const step = 1e-5
  for (const end of ['low', 'likely', 'high']) {
    const at = moved => zScore(24, ...['low', 'likely', 'high']
      .map(key => range[key] + (key === end ? moved : 0)))
    near(out[end], (at(step) - at(-step)) / (2 * step), 1e-6, end)
  }
  const flat = new Refinement({ low: 3, likely: 3, high: 3 })
  assert.deepEqual(flat.sensitivityAt(3), { low: 0, likely: 0, high: 0 })
})

test('narrowing goes to the end that can move the most', () => {
  assert.equal(new Refinement({ low: 15, likely: 19, high: 35 }).estimate(24).first, 'high')
  assert.equal(new Refinement({ low: 1, likely: 9, high: 10 }).estimate().first, 'likely')
  assert.equal(new Refinement({ low: 3, likely: 3, high: 3 }).estimate().first, null)
  assert.equal(new Refinement(ITEMS[0]).estimate().first, 'high')
})

test('the gain of more points is the exact difference', () => {
  near(TAB.gainOf(24, 0.5), 0.0365, 1e-4)
  near(TAB.gainOf(24), 0.0673, 1e-4)
  near(TAB.gainOf(24, 2), 0.1133, 1e-4)
})

test('the best budget is the peak of value less cost', () => {
  const { budget, confidence, net } = TAB.bestBudget({ value: 100, cost: 3 })
  near(budget, 26.4, 0.01)
  near(confidence, 0.953, 0.001)
  near(net, 16.1, 0.05)
  const netAt = x => 100 * phi(averageZ(x, BOX)) - 3 * x
  for (let x = 10; x <= 40; x += 0.1) assert.ok(netAt(x) <= net + 1e-6, `at ${x}`)
  assert.equal(TAB.bestBudget({ value: 1, cost: 5 }).budget, null)
  const sure = TAB.bestBudget({ value: 1e30, cost: 1 })
  assert.ok(Number.isFinite(sure.budget), 'a huge value still has a budget')
})

test('the buffer is shared by variance and adds up', () => {
  const { total, items } = splitBuffer(ITEMS)
  near(total, 14.95, 0.01)
  near(items[0].budget, 5.14, 0.01)
  near(items[1].budget, 2.05, 0.01)
  near(items[2].budget, 7.75, 0.01)
  near(items.reduce((sum, row) => sum + row.budget, 0), total, 1e-9)
  assert.equal(splitBuffer([{ id: 'x', low: 2, likely: 2, high: 2 }]).total, 2)
})

test('the retro figures match the plan', () => {
  const scores = ITEMS.map(({ low, likely, high }, i) => {
    const { te, sigma } = pert(low, likely, high)
    return (ACTUAL_TICKS[i] / 8 - te) / sigma
  })
  assert.deepEqual(scores.map(bandOf), ['on estimate', 'going-well', 'needs-attention'])
  near(biasOf(scores).value, 0.57, 0.01)
  assert.equal(biasOf(scores).verdict, 'underestimating')
  assert.equal(coverageOf(scores).verdict, 'too few items')
  near(brierOf(0.85, false), 0.7225, 1e-9)
  near(coverageBand(10).low, 0.31, 0.005)
  near(coverageBand(10).high, 0.91, 0.005)
  near(coverageBand(40).low, 0.46, 0.005)
  assert.equal(coverageOf(Array(10).fill(3)).verdict, 'ranges too narrow')
  assert.equal(coverageOf(Array(10).fill(0)).verdict, 'ranges too wide')
  assert.deepEqual([biasOf([]), coverageOf([]), bandOf(null)], [null, null, 'no spread'])
  assert.equal(biasOf([-1, -1]).verdict, 'padding')
})

test('a sprint check with no closed work and no commitment states nothing', () => {
  const out = new SprintCheck({ assignments: {}, goals: {} }, { sprint: 's', team: 't' })
  assert.deepEqual(out.estimate(), { bias: null, coverage: null, commitment: null })
})

const simulated = (capacity, extra = {}) => new Simulation({
  items: ITEMS.map(({ id, ...range }) => ({ id, range })), capacity, ...extra,
}).estimate()

test('the simulation lands on the plan\'s sampled chances', () => {
  near(simulated(14.95).fits, 0.836, 0.02)
  near(simulated(17).fits, 0.958, 0.02)
  const { pr_fits: formula } = commitChance({ capacity: 14.95, sigmaC: 1.6, items: ITEMS })
  near(simulated(14.95, { sigmaC: 1.6 }).fits, formula, 0.03)
  assert.deepEqual(simulated(15), simulated(15))
  assert.equal(simulated(15).path_fits, null, 'no path is judged without a span')
})

test('merged paths wait for the slower one, and a cycle does not hang', () => {
  const range = { low: 2, likely: 4, high: 9 }
  const pathOf = after => new Simulation({
    capacity: 100, span: 9.5, items: [
      { id: 'a', range }, { id: 'b', range }, { id: 'c', range, after },
    ],
  }).estimate().path_fits
  const [alone, chain, merged] = [[], ['a'], ['a', 'b']].map(pathOf)
  assert.ok(alone > chain && chain > merged, `${alone} ${chain} ${merged}`)
  const loop = { capacity: 9, span: 9, items: [
    { id: 'a', range, after: ['b'] }, { id: 'b', range, after: ['a', 'gone'] },
  ] }
  assert.ok(new Simulation(loop).estimate().path_fits > 0)
  const fixed = { id: 'x', range: { low: 3, likely: 3, high: 3 } }
  assert.equal(new Simulation({ items: [fixed], capacity: 3, span: 3 }).estimate().fits, 1)
})

test('budget advice says what the budget buys and refuses a bad range', () => {
  const plain = budgetAdvice({ low: 4, likely: 6, high: 14 })
  assert.deepEqual([plain.amount, plain.ticks], [8.73, 70])
  near(plain.next_point, new ConfidenceBox(boxOf(plain)).gainOf(8.73), 1e-9)
  assert.equal(budgetAdvice({ low: [14, 16], likely: 19, high: [30, 40] }).cold, false)
  assert.throws(() => budgetAdvice({ low: [5, 4], likely: 6, high: 9 }), /least, most/)
  assert.throws(() => budgetAdvice({ low: [4, 7], likely: [6, 6], high: 9 }), /at most likely/)
  assert.throws(() => budgetAdvice({ likely: [6, 7] }), /come together/)
  assert.throws(() => budgetAdvice({ likely: 6, value: 3 }), /value and cost come together/)
})
