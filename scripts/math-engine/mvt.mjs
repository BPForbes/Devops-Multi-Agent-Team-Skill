import { Estimator } from './estimator.mjs'
import { need } from '../devops-board.mjs'
import { TWO_PI, phi } from './normal.mjs'
import { isFlat, zLine } from './box.mjs'

/** The share of the best possible gain below which buffer stops paying (Z-bar 1.18). */
export const EFFICIENCY_FLOOR = 0.5

/** The budget past which each point buys less than `floor` of the best gain. */
export function bufferLimit(box, floor = EFFICIENCY_FLOOR) {
  need(floor > 0 && floor < 1, 'an efficiency floor is between 0 and 1')
  if (isFlat(box)) return box.m[0]
  const { a, s } = zLine(box)
  return (Math.sqrt(-2 * Math.log(floor)) - a) / s
}

/** mvtPoint of a certain time: its jump inside the window, else the nearer end. */
function certainMvt(lo, hi, value) {
  const c = Math.min(hi, Math.max(lo, value))
  const average = lo < value && value <= hi ? 1 / (hi - lo) : 0
  return { c, roots: [c], average }
}

/** The MVT point: the c in [lo, hi] where the instant gain equals the average gain. */
export function mvtPoint(lo, hi, box) {
  need(hi > lo, 'the window ends above where it starts')
  if (isFlat(box)) return certainMvt(lo, hi, box.m[0])
  const { a, s } = zLine(box)
  const average = (phi(a + s * hi) - phi(a + s * lo)) / (hi - lo)
  const z = Math.sqrt(-2 * Math.log(average * Math.sqrt(TWO_PI) / s))
  const roots = [(z - a) / s, (-z - a) / s].filter(c => c >= lo && c <= hi).sort((u, v) => u - v)
  return { c: roots[0], roots, average }
}

/** Where buffer stops paying: the efficiency floor and the MVT point. */
export class StopRule extends Estimator {
  constructor(box, floor = EFFICIENCY_FLOOR) {
    super('stop-rule')
    this.box = box
    this.floor = floor
  }

  estimate() {
    return { buffer_limit: bufferLimit(this.box, this.floor) }
  }

  mvtPoint(lo, hi) {
    return mvtPoint(lo, hi, this.box)
  }
}
