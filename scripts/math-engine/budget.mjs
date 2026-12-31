import { Estimator } from './estimator.mjs'
import { CLOCK_CONFIG } from '../devops-clock.mjs'
import { need } from '../devops-board.mjs'
import { boxConfidence, boxOf, capacityFor, efficiency, isFlat } from './box.mjs'
import { bufferLimit } from './mvt.mjs'
import {
  DEFAULT_CONFIDENCE, ROUND_UP_TOLERANCE, checkRange, pointsOf, suggest, ticksOf,
} from './range.mjs'
import { bestBudget, gainOf } from './refine.mjs'

/**
 * The budget at `confidence` over a box, with what it buys: its percent, the
 * corner floor and ceiling, and the efficiency of the next point.
 */
export function boxBudget(box, confidence = DEFAULT_CONFIDENCE) {
  const budget = capacityFor(confidence, box)
  const at = boxConfidence(budget, box)
  return {
    budget, ticks: Math.ceil(budget * CLOCK_CONFIG.ticksPerPoint - ROUND_UP_TOLERANCE),
    confidence: isFlat(box) ? 1 : confidence,
    floor: at.low, ceiling: at.high, kind: at.kind,
    efficiency: efficiency(budget, box), buffer_limit: bufferLimit(box),
  }
}

const endsOf = value => (Array.isArray(value) ? value : [value, value])

/** The box of a low, likely and high that are each a number or a [least, most] pair. */
export function boxOfEnds({ low, likely, high }) {
  const [o, m, p] = [low, likely, high].map(endsOf)
  for (const pair of [o, m, p]) {
    need(pair.length === 2 && pair[0] <= pair[1], 'a range is [least, most]')
  }
  o.forEach((least, i) => checkRange({ low: least, likely: m[i], high: p[i] }))
  need(p[0] > o[1], 'high is above low')
  return { o, m, p }
}

const SCALE = 100
const upTo = value => Math.ceil(value * SCALE - ROUND_UP_TOLERANCE) / SCALE

/** What a budget of `amount` buys over `box`, in shares from 0 to 1. */
function buysOf(amount, box) {
  const at = boxConfidence(amount, box)
  return {
    floor: at.low, ceiling: at.high, bound: at.kind, efficiency: efficiency(amount, box),
    buffer_limit: bufferLimit(box), next_point: gainOf(amount, box),
  }
}

/** A suggested budget over a box: the averaged Z decides the amount. */
function suggestOverBox({ low, likely, high, confidence = DEFAULT_CONFIDENCE, unit = 'points' }) {
  need(low !== undefined && high !== undefined, 'low and high come together')
  const amount = upTo(capacityFor(confidence, boxOfEnds({ low, likely, high })))
  return {
    unit, amount, points: pointsOf(amount, unit), ticks: ticksOf(amount, unit),
    percent: Math.round(confidence * SCALE * SCALE) / SCALE, low, likely, high, cold: false,
    confidence,
  }
}

/**
 * A suggested budget and what it buys (S-16, S-17). Low, likely and high are
 * numbers, or [least, most] pairs when the ends are not certain themselves.
 * With `value` and `cost` it adds the budget worth the most.
 */
export function budgetAdvice({ value, cost, ...args }, multipliers) {
  need((value === undefined) === (cost === undefined), 'value and cost come together')
  const paired = [args.low, args.likely, args.high].some(Array.isArray)
  const made = paired ? suggestOverBox(args) : suggest(args, multipliers)
  const box = paired ? boxOfEnds(made) : boxOf(made)
  const buys = made.high === made.low ? {} : buysOf(made.amount, box)
  const best = value === undefined ? {} : { best: bestBudget({ value, cost }, box) }
  return { ...made, ...buys, ...best }
}

/** The budget at a confidence over a box, with what it buys. */
export class Budget extends Estimator {
  constructor(box, confidence = DEFAULT_CONFIDENCE) {
    super('budget')
    this.box = box
    this.confidence = confidence
  }

  estimate() {
    return boxBudget(this.box, this.confidence)
  }
}
