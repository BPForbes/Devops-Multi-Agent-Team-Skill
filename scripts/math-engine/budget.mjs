import { CLOCK_CONFIG } from '../devops-clock.mjs'
import { need } from '../devops-board.mjs'
import { ConfidenceBox, boxOf } from './box.mjs'
import { StopRule } from './mvt.mjs'
import {
  DEFAULT_CONFIDENCE, ROUND_UP_TOLERANCE, checkRange, pointsOf, suggest, ticksOf,
} from './range.mjs'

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

/** A suggested budget over a box: the averaged Z decides the amount. */
function suggestOverBox({ low, likely, high, confidence = DEFAULT_CONFIDENCE, unit = 'points' }) {
  need(low !== undefined && high !== undefined, 'low and high come together')
  const amount = upTo(new ConfidenceBox(boxOfEnds({ low, likely, high })).capacityFor(confidence))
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
  const budget = new Budget(paired ? boxOfEnds(made) : boxOf(made))
  const buys = budget.flat ? {} : budget.buys(made.amount)
  const best = value === undefined ? {} : { best: budget.bestBudget({ value, cost }) }
  return { ...made, ...buys, ...best }
}

/** The budget at a confidence over a box, and what a budget buys. */
export class Budget extends ConfidenceBox {
  constructor(box, confidence = DEFAULT_CONFIDENCE) {
    super(box, 'budget')
    this.confidence = confidence
  }

  estimate() {
    const budget = this.capacityFor(this.confidence)
    const at = this.at(budget)
    return {
      budget, ticks: Math.ceil(budget * CLOCK_CONFIG.ticksPerPoint - ROUND_UP_TOLERANCE),
      confidence: this.flat ? 1 : this.confidence,
      floor: at.low, ceiling: at.high, kind: at.kind,
      efficiency: this.efficiencyAt(budget), ...new StopRule(this.box).estimate(),
    }
  }

  /** What a budget of `amount` buys, in shares from 0 to 1. */
  buys(amount) {
    const at = this.at(amount)
    return {
      floor: at.low, ceiling: at.high, bound: at.kind, efficiency: this.efficiencyAt(amount),
      ...new StopRule(this.box).estimate(), next_point: this.gainOf(amount),
    }
  }
}
