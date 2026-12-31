// A seeded Monte Carlo run over PERT beta draws: the check on the normal
// approximation, and the only figure here for merged dependency paths. The
// same input always gives the same numbers.
import { Estimator } from './estimator.mjs'
import { PERT_WEIGHT } from './range.mjs'

/** Runs per simulation: the chance is good to about 0.7 of a percent point. */
export const SIMULATION_RUNS = 4000
const SEED = 20261221

// Mulberry32, a 32-bit generator: small, fast and the same on every host.
const STEP = 0x6D2B79F5
const SHIFTS = Object.freeze([15, 7, 14])
const ODD = 61
const TWO_32 = 4294967296

function randomFrom(seed) {
  let state = seed
  return () => {
    state = (state + STEP) | 0
    let t = Math.imul(state ^ (state >>> SHIFTS[0]), 1 | state)
    t = (t + Math.imul(t ^ (t >>> SHIFTS[1]), ODD | t)) ^ t
    return ((t ^ (t >>> SHIFTS[2])) >>> 0) / TWO_32
  }
}

/** A standard normal draw (Box-Muller). */
const normalFrom = random =>
  Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())

// Marsaglia and Tsang's gamma draw, for a shape of 1 or more.
const THIRD = 1 / (1 + 2)
const NINE = 9

function gammaFrom(shape, random) {
  const d = shape - THIRD
  const c = 1 / Math.sqrt(NINE * d)
  for (;;) {
    const x = normalFrom(random)
    const v = (1 + c * x) ** (1 + 2)
    if (v > 0 && Math.log(1 - random()) < x * x / 2 + d - d * v + d * Math.log(v)) return d * v
  }
}

/** One draw of an item from its PERT beta distribution. */
function drawOf({ low, likely, high }, random) {
  const span = high - low
  if (!(span > 0)) return likely
  const up = gammaFrom(1 + PERT_WEIGHT * (likely - low) / span, random)
  const down = gammaFrom(1 + PERT_WEIGHT * (high - likely) / span, random)
  return low + span * up / (up + down)
}

/** `items` with every item after the ones it waits on; a cycle's closing link is dropped. */
function inOrder(items) {
  const byId = new Map(items.map(item => [item.id, item]))
  const [done, open, order] = [new Set(), new Set(), []]
  const visit = item => {
    if (done.has(item.id) || open.has(item.id)) return
    open.add(item.id)
    for (const id of item.after ?? []) if (byId.has(id)) visit(byId.get(id))
    done.add(item.id)
    order.push(item)
  }
  items.forEach(visit)
  return order
}

/** One run: the total of every item, and the end of the longest dependency path. */
function runOnce(order, random) {
  const ends = new Map()
  let total = 0
  for (const { id, after = [], range } of order) {
    const points = drawOf(range, random)
    total += points
    ends.set(id, points + Math.max(0, ...after.map(other => ends.get(other) ?? 0)))
  }
  return { total, path: Math.max(0, ...ends.values()) }
}

/**
 * A simulated plan: `items` ({ id, range, after }) against `capacity` with
 * spread `sigmaC`, and `span`, the points one seat has.
 */
export class Simulation extends Estimator {
  constructor(plan) {
    super('simulation')
    this.plan = plan
  }

  /**
   * `fits` is the chance the items' total fits the capacity, `path_fits` the
   * chance the longest path through `after` ends within the span. Items are
   * drawn independently.
   */
  estimate() {
    const { items, capacity, sigmaC = 0, span, runs = SIMULATION_RUNS } = this.plan
    const random = randomFrom(SEED)
    const order = inOrder(items)
    let [fits, paths] = [0, 0]
    for (let run = 0; run < runs; run += 1) {
      const { total, path } = runOnce(order, random)
      if (total <= capacity + sigmaC * normalFrom(random)) fits += 1
      if (path <= span) paths += 1
    }
    return { fits: fits / runs, path_fits: span === undefined ? null : paths / runs, runs }
  }
}
