import { need } from '../devops-board.mjs'
import { TWO_PI, phi } from './normal.mjs'
import { ConfidenceBox } from './box.mjs'

/** The share of the best possible gain below which buffer stops paying (Z-bar 1.18). */
export const EFFICIENCY_FLOOR = 0.5

/** mvtPoint of a certain time: its jump inside the window, else the nearer end. */
function certainMvt(lo, hi, value) {
  const c = Math.min(hi, Math.max(lo, value))
  const average = lo < value && value <= hi ? 1 / (hi - lo) : 0
  return { c, roots: [c], average }
}

/** Where buffer over a box stops paying: the efficiency floor and the MVT point. */
export class StopRule extends ConfidenceBox {
  constructor(box, floor = EFFICIENCY_FLOOR) {
    super(box, 'stop-rule')
    this.floor = floor
  }

  estimate() {
    return { buffer_limit: this.bufferLimit() }
  }

  /** The budget past which each point buys less than `floor` of the best gain. */
  bufferLimit() {
    need(this.floor > 0 && this.floor < 1, 'an efficiency floor is between 0 and 1')
    if (this.flat) return this.box.m[0]
    return (Math.sqrt(-2 * Math.log(this.floor)) - this.line.a) / this.line.s
  }

  /** The MVT point: the c in [lo, hi] where the instant gain equals the average gain. */
  mvtPoint(lo, hi) {
    need(hi > lo, 'the window ends above where it starts')
    if (this.flat) return certainMvt(lo, hi, this.box.m[0])
    const { a, s } = this.line
    const average = (phi(a + s * hi) - phi(a + s * lo)) / (hi - lo)
    const z = Math.sqrt(-2 * Math.log(average * Math.sqrt(TWO_PI) / s))
    const roots = [(z - a) / s, (-z - a) / s].filter(c => c >= lo && c <= hi).sort((u, v) => u - v)
    return { c: roots[0], roots, average }
  }

  /**
   * S-62: the MVT point over [low, high] (the 50% and 85% budgets), else over
   * [0, buffer_limit] when that window holds none; null when neither does.
   * A goal is past_stop when its next point buys under the floor.
   */
  stopAt({ low, high, buffer_limit: limit, efficiency }) {
    // A certain size is a step: no window has a point where buffer stops.
    const windows = this.flat ? [] : [[low, high], [0, limit]].filter(([lo, hi]) => hi > lo)
    const found = windows.map(([lo, hi]) => this.mvtPoint(lo, hi).c).find(c => c !== undefined)
    return { mvt_point: found ?? null, past_stop: efficiency < this.floor }
  }
}
