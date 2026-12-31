import { Estimator } from './estimator.mjs'
import { CLOCK_CONFIG } from '../devops-clock.mjs'
import { capacityFor, boxConfidence, efficiency, isFlat } from './box.mjs'
import { bufferLimit } from './mvt.mjs'
import { DEFAULT_CONFIDENCE, ROUND_UP_TOLERANCE } from './range.mjs'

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
