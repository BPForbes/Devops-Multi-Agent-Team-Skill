// An LRU cache: a map plus a circular doubly linked list of nodes.
import { need } from './devops-board.mjs'

export class LruCache {
  constructor(capacity) {
    need(Number.isInteger(capacity) && capacity > 0, 'the capacity is a positive whole number')
    this.capacity = capacity
    this.index = new Map()
    this.sentinel = { key: undefined, value: undefined }
    this.sentinel.next = this.sentinel
    this.sentinel.prev = this.sentinel
  }

  get size() {
    return this.index.size
  }

  has(key) {
    return this.index.has(key)
  }

/** The value under key, made most recent; undefined when absent. */
  get(key) {
    const node = this.index.get(key)
    if (node === undefined) return undefined
    this.unlink(node)
    this.linkFront(node)
    return node.value
  }

/** Stores value as most recent; returns the evicted entry, if any. */
  put(key, value) {
    const old = this.index.get(key)
    if (old !== undefined) {
      this.unlink(old)
      this.index.delete(key)
    }
    let evicted
    if (old === undefined && this.index.size >= this.capacity) {
      const oldest = this.sentinel.prev
      this.unlink(oldest)
      this.index.delete(oldest.key)
      evicted = { key: oldest.key, value: oldest.value }
    }
    const node = { key, value }
    this.linkFront(node)
    this.index.set(key, node)
    return evicted
  }

  /** Removes `key`; true when it was there. */
  remove(key) {
    const node = this.index.get(key)
    if (node === undefined) return false
    this.unlink(node)
    this.index.delete(key)
    return true
  }

/** Removes every entry whose value passes test, most recent first. */
  removeWhere(test) {
    for (let node = this.sentinel.next; node !== this.sentinel;) {
      const next = node.next
      if (test(node.value)) {
        this.unlink(node)
        this.index.delete(node.key)
      }
      node = next
    }
  }

  /** The entries, most recent first, as { key, value }. */
  entries() {
    const out = []
    for (let node = this.sentinel.next; node !== this.sentinel; node = node.next) {
      out.push({ key: node.key, value: node.value })
    }
    return out
  }

/** A cache rebuilt from entries given most recent first. */
  static from(entries, capacity) {
    const cache = new LruCache(capacity)
    for (const { key, value } of [...entries].reverse()) cache.put(key, value)
    return cache
  }

  linkFront(node) {
    node.next = this.sentinel.next
    node.prev = this.sentinel
    this.sentinel.next.prev = node
    this.sentinel.next = node
  }

  unlink(node) {
    node.prev.next = node.next
    node.next.prev = node.prev
  }
}
