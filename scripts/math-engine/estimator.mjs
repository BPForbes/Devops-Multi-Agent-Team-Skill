/**
 * The base type of the Math engine. A subclass names itself and implements
 * `estimate()`, which returns a plain object; see docs/math-engine.md.
 */
export class Estimator {
  constructor(name) {
    this.name = name
  }

  estimate() {
    throw new Error(`${this.name} does not implement estimate()`)
  }
}
