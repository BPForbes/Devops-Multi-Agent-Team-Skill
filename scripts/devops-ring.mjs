// A fixed-size ring buffer: a push over capacity overwrites the oldest.
import { need } from './devops-board.mjs'

export class RingBuffer {
  constructor(capacity) {
    need(Number.isInteger(capacity) && capacity > 0, 'the capacity is a positive whole number')
    this.capacity = capacity
    this.slots = new Array(capacity)
    this.first = 0
    this.count = 0
  }

  get size() {
    return this.count
  }

/** Adds an entry as the newest; returns the entry it overwrote, if any. */
  push(entry) {
    if (this.count < this.capacity) {
      this.slots[(this.first + this.count) % this.capacity] = entry
      this.count += 1
      return undefined
    }
    const overwritten = this.slots[this.first]
    this.slots[this.first] = entry
    this.first = (this.first + 1) % this.capacity
    return overwritten
  }

  /** The entries, oldest first. */
  toArray() {
    return Array.from({ length: this.count }, (_, i) => {
      return this.slots[(this.first + i) % this.capacity]
    })
  }

/** A buffer of the newest entries, trimmed to capacity. */
  static from(entries, capacity) {
    const ring = new RingBuffer(capacity)
    for (const entry of entries) ring.push(entry)
    return ring
  }
}
