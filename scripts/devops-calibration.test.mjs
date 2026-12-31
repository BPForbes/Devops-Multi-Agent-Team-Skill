import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CUTOFF_FLOOR, FAR_Z, ITEMS_NEEDED, RHO_PLACEHOLDER, calibrationFor, capacitySpread, closedItems,
  correlation, estimateOf, focusFactor, percentile, rangeMultipliers, splitCutoff, sprintScoresOf,
  stampActual, unmeasuredCount,
} from './devops-calibration.mjs'
import { FOCUS_PLACEHOLDER, SPLIT_CUTOFF } from './devops-capacity.mjs'
import { COLD_HIGH, COLD_LOW } from './devops-confidence.mjs'
import { itemView } from './devops-clock.mjs'

const CLOSE = 1e-9
const near = (a, b) => assert.ok(Math.abs(a - b) < CLOSE, `${a} is not ${b}`)
const RANGE = { unit: 'points', amount: 5, low: 2, likely: 4, high: 6 }
const closedItem = ticks =>
  itemView('work-aaaaaa', { seat: 'agent-111111', start: 0, ticks, end: ticks })

function boardWith(budget, state = 'done') {
  return {
    goals: { 'goal-aaaaaa': { sprint: 'sprint-aaaaaa' } },
    assignments: { 'work-aaaaaa': { goal: 'goal-aaaaaa', team: 'team-aaaaaa', state, budget } },
  }
}

test('an estimate is in points: a range, an hours budget at 2 hours a point, an old amount', () => {
  assert.deepEqual(estimateOf({ budget: RANGE }),
    { unit: 'points', low: 2, likely: 4, high: 6, cold: false })
  const hours = estimateOf({ budget: { unit: 'hours', amount: 10, low: 4, likely: 8, high: 12 } })
  assert.deepEqual(hours, { unit: 'hours', low: 2, likely: 4, high: 6, cold: false })
  const old = estimateOf({ budget: { unit: 'points', amount: 4 } })
  assert.deepEqual(old, { unit: 'points', low: 2.8, likely: 4, high: 7, cold: true })
  assert.equal(estimateOf({}), null)
})

test('a closed item is stamped once with its ticks beside the estimate', () => {
  const board = boardWith(RANGE)
  const stamped = stampActual(board, { work: 'work-aaaaaa', item: closedItem(40) })
  const actual = stamped.assignments['work-aaaaaa'].actual
  assert.equal(actual.ticks, 40)
  assert.equal(actual.points, 5)
  assert.equal(actual.sprint, 'sprint-aaaaaa')
  assert.deepEqual(actual.end, [2, 9])
  assert.equal(actual.estimate.likely, 4)
  assert.equal(board.assignments['work-aaaaaa'].actual, undefined, 'the given board is untouched')
  const again = stampActual(stamped, { work: 'work-aaaaaa', item: closedItem(80) })
  assert.equal(again, stamped, 'the first close wins')
})

test('two seats on one goal at the same ticks are charged those ticks once', () => {
  const spans = [[0, 7], [0, 7]]
  const stamped = stampActual(boardWith(RANGE), {
    work: 'work-aaaaaa', item: closedItem(8), goalSpans: spans,
  })
  const actual = stamped.assignments['work-aaaaaa'].actual
  assert.equal(actual.goal_charged_ticks, 8, 'eight elapsed ticks, not sixteen')
  assert.equal(actual.ticks, 8, 'the seat keeps its own ticks')
})

test('an open item, or work the board does not know, stamps nothing', () => {
  const board = boardWith(RANGE)
  const open = itemView('work-aaaaaa', { seat: 'agent-111111', start: 0, ticks: 8 })
  assert.equal(stampActual(board, { work: 'work-aaaaaa', item: open }), board)
  assert.equal(stampActual(board, { work: 'work-bbbbbb', item: closedItem(8) }), board)
})

test('a closed item has TE, sigma and z; with no budget it has ticks only', () => {
  const board = stampActual(boardWith(RANGE), { work: 'work-aaaaaa', item: closedItem(40) })
  const [item] = closedItems(board)
  assert.equal(item.te, 4)
  near(item.sigma, 2 / 3)
  near(item.z, 1.5)
  near(item.ratio, 1.25)
  const bare = stampActual(boardWith(undefined), { work: 'work-aaaaaa', item: closedItem(8) })
  const [plain] = closedItems(bare)
  assert.equal(plain.ticks, 8)
  assert.equal(plain.z, undefined)
  assert.equal(unmeasuredCount(bare), 1)
  assert.equal(unmeasuredCount(board), 0)
})

test('percentiles interpolate linearly', () => {
  const values = [5, 1, 3, 2, 4]
  near(percentile(values, 0.1), 1.4)
  near(percentile(values, 0.75), 4)
  near(percentile(values, 0.9), 4.6)
  assert.equal(percentile([], 0.5), undefined)
})

const ratioItems = ratios => ratios.map(ratio => ({ ratio }))

test('range multipliers stay placeholders under 8 items, then are measured', () => {
  const seven = rangeMultipliers(ratioItems([0.5, 0.8, 0.9, 1, 1.1, 1.5, 2]))
  assert.deepEqual(seven,
    { low: COLD_LOW, high: COLD_HIGH, source: 'placeholder', needs: ITEMS_NEEDED, have: 7 })
  const eight = rangeMultipliers(ratioItems([0.5, 0.8, 0.9, 1, 1.1, 1.2, 1.5, 2]))
  assert.equal(eight.source, 'measured')
  near(eight.low, 0.71)
  near(eight.high, 1.65)
})

test('measured multipliers that do not straddle 1 are rejected', () => {
  const fast = rangeMultipliers(ratioItems([0.2, 0.3, 0.3, 0.4, 0.4, 0.5, 0.5, 0.6]))
  assert.equal(fast.source, 'placeholder')
  assert.equal(fast.low, COLD_LOW)
  assert.equal(fast.high, COLD_HIGH)
  near(fast.rejected.high, 0.53)
})

test('the split cutoff is the 75th percentile of given ranges, floored; cold left out', () => {
  const spread = value => ({ spread: value, cold: false })
  const few = splitCutoff([spread(0.9), { spread: 0.9, cold: true }])
  assert.deepEqual(few,
    { value: SPLIT_CUTOFF, source: 'placeholder', needs: ITEMS_NEEDED, have: 1 })
  const tight = splitCutoff(Array.from({ length: 8 }, () => spread(0.1)))
  assert.deepEqual(tight, { value: CUTOFF_FLOOR, source: 'measured', needs: 8, have: 8 })
  const wide = splitCutoff([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map(spread))
  near(wide.value, 0.625)
})

const zItems = sprints => sprints.flatMap((scores, i) =>
  scores.map(z => ({ sprint: `s${i}`, z })))

test('rho needs 3 sprints with two items or more, and is kept between 0 and 0.95', () => {
  assert.equal(correlation(zItems([[1, 1], [1, 1]])).value, RHO_PLACEHOLDER)
  assert.equal(correlation(zItems([[1, 1], [1, 1], [1]])).source, 'placeholder')
  assert.equal(correlation(zItems([[1, 1], [1, 1], [1, 1]])).value, 0.95)
  assert.equal(correlation(zItems([[1, -1], [1, -1], [1, -1]])).value, 0)
  const mixed = correlation(zItems([[1, 1], [1, -1], [0.5, 1.5, 1]]))
  near(mixed.value, (2 - 2 + 6) / (2 + 2 + 6))
  assert.equal(mixed.source, 'measured')
})

const capacityMeeting = (sprint, raw) => ({
  kind: 'capacity', state: 'held', sprint, team: 'A', record: { raw_points: raw },
})

/** A board of closed sprints for team A: [delivered, raw points] each; null skips the record. */
function sprintBoard(rows, open = []) {
  const board = { goals: {}, sprints: {}, allocations: {}, meetings: {}, assignments: {} }
  rows.forEach(([delivered, raw], i) => {
    const id = `s${i + 1}`
    board.goals[`g${i}`] = { state: 'done', points: delivered, sprint: id }
    board.sprints[id] = { status: open.includes(id) ? 'active' : 'closed' }
    board.allocations[id] = { teams: [{ team: 'A', goals: [`g${i}`] }] }
    if (raw !== null) board.meetings[`m${i}`] = capacityMeeting(id, raw)
  })
  return board
}

test('f is delivered over raw points, the mean of the last 3 sprints with a record', () => {
  const none = focusFactor(sprintBoard([]), { team: 'A' })
  assert.deepEqual(none,
    { value: FOCUS_PLACEHOLDER, source: 'placeholder', needs: 1, have: 0, unsized_sprints: 0 })
  const one = focusFactor(sprintBoard([[50, 100]]), { team: 'A' })
  assert.deepEqual(one, { value: 0.5, source: 'measured', needs: 1, have: 1, unsized_sprints: 0 })
  near(focusFactor(sprintBoard([[50, 100], [70, 100]]), { team: 'A' }).value, 0.6)
  const four = focusFactor(sprintBoard([[10, 100], [50, 100], [60, 100], [70, 100]]), { team: 'A' })
  near(four.value, 0.6)
  assert.equal(four.have, 3)
})

test('f skips a sprint with no record, floors at 0.05 and counts the open sprint named', () => {
  near(focusFactor(sprintBoard([[90, null], [40, 100]]), { team: 'A' }).value, 0.4)
  assert.equal(focusFactor(sprintBoard([[0, 100]]), { team: 'A' }).value, 0.05)
  const open = sprintBoard([[40, 100], [60, 100]], ['s2'])
  near(focusFactor(open, { team: 'A' }).value, 0.4)
  near(focusFactor(open, { team: 'A', sprint: 's2' }).value, 0.5)
  assert.equal(focusFactor(open, { team: 'B', sprint: 's2' }).source, 'placeholder')
})

test('a sprint with a done goal that was never sized does not measure f', () => {
  const board = sprintBoard([[50, 100], [0, 100]])
  delete board.goals.g1.points
  const f = focusFactor(board, { team: 'A' })
  assert.deepEqual([f.value, f.have, f.unsized_sprints], [0.5, 1, 1])
  delete board.goals.g0.points
  const none = focusFactor(board, { team: 'A' })
  assert.deepEqual([none.value, none.source, none.unsized_sprints],
    [FOCUS_PLACEHOLDER, 'placeholder', 2])
})

test('sigma_C is the deviation of 3 velocities, else the placeholder share of C', () => {
  const two = capacitySpread(sprintBoard([[20, 100], [30, 100]]), { team: 'A', capacity: 100 })
  assert.deepEqual(two, { value: 10, source: 'placeholder', needs: 3, have: 0 })
  const three = capacitySpread(sprintBoard([[20, 100], [30, 100], [40, 100]]),
    { team: 'A', capacity: 100 })
  assert.deepEqual(three, { value: 10, source: 'measured', needs: 3, have: 3 })
  assert.equal(capacitySpread(sprintBoard([]), { team: 'A' }).value, null, 'no capacity known')
})

test('the calibration bundle labels every figure and lists far items for the retro', () => {
  const board = stampActual(boardWith(RANGE), { work: 'work-aaaaaa', item: closedItem(64) })
  const measured = calibrationFor(board, { team: 'team-aaaaaa' })
  assert.equal(measured.f.source, 'placeholder')
  assert.equal(measured.rho.source, 'placeholder')
  assert.deepEqual([measured.sigma_c.value, measured.sigma_c.source], [null, 'placeholder'])
  assert.equal(measured.multipliers.have, 1)
  assert.equal(measured.split_cutoff.have, 1)
  assert.equal(measured.items, 1)
  const scores = sprintScoresOf(board, { team: 'team-aaaaaa', sprint: 'sprint-aaaaaa' })
  assert.ok(scores.items[0].z > FAR_Z)
  assert.deepEqual(scores.far_from_estimate, ['work-aaaaaa'])
  assert.deepEqual(sprintScoresOf(board, { team: 'team-bbbbbb', sprint: 'sprint-aaaaaa' }),
    { items: [], far_from_estimate: [] })
})

test('closed items keep the newest closes, not the newest assignments', () => {
  const row = (ticks, end) => ({
    goal: 'goal-a', team: 'team-a', state: 'done',
    actual: {
      ticks, points: 1, start: [1, 1], end, clock_sprint: 1, sprint: 'sprint-1', estimate: null,
    },
  })
  const board = {
    assignments: {
      'work-old-assignment': row(3, [2, 5]),
      'work-recent-close': row(4, [3, 1]),
      'work-early-close': row(2, [1, 2]),
    },
  }
  assert.deepEqual(closedItems(board).map(item => item.work),
    ['work-early-close', 'work-old-assignment', 'work-recent-close'])
})
