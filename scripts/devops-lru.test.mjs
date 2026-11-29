import assert from 'node:assert/strict'
import test from 'node:test'

import { LruCache } from './devops-lru.mjs'

/** Walks the circular list both ways and checks every link is mirrored. */
function linksOk(cache) {
  const forward = []
  for (let n = cache.sentinel.next; n !== cache.sentinel; n = n.next) {
    assert.equal(n.next.prev, n, 'next.prev is the node')
    forward.push(n.key)
  }
  const backward = []
  for (let n = cache.sentinel.prev; n !== cache.sentinel; n = n.prev) backward.push(n.key)
  assert.deepEqual(backward.reverse(), forward)
  assert.equal(forward.length, cache.size)
  return forward
}

test('the most recent entry is first; a put or a get makes an entry most recent', () => {
  const cache = new LruCache(3)
  cache.put('a', 1)
  cache.put('b', 2)
  cache.put('c', 3)
  assert.deepEqual(linksOk(cache), ['c', 'b', 'a'])
  assert.equal(cache.get('a'), 1)
  assert.deepEqual(linksOk(cache), ['a', 'c', 'b'])
  cache.put('b', 20)
  assert.deepEqual(linksOk(cache), ['b', 'a', 'c'])
  assert.equal(cache.get('b'), 20)
})

test('a full cache evicts the least recently used entry, and only that one', () => {
  const cache = new LruCache(2)
  cache.put('a', 1)
  cache.put('b', 2)
  cache.get('a')
  const evicted = cache.put('c', 3)
  assert.deepEqual(evicted, { key: 'b', value: 2 })
  assert.deepEqual(linksOk(cache), ['c', 'a'])
  assert.equal(cache.has('b'), false)
})

test('removing an entry relinks its neighbours; removeWhere drops every match', () => {
  const cache = new LruCache(4)
  for (const key of ['a', 'b', 'c', 'd']) cache.put(key, key.charCodeAt(0))
  assert.equal(cache.remove('c'), true)
  assert.equal(cache.remove('c'), false)
  assert.deepEqual(linksOk(cache), ['d', 'b', 'a'])
  cache.removeWhere(value => value >= 'b'.charCodeAt(0))
  assert.deepEqual(linksOk(cache), ['a'])
})

test('a cache rebuilt from its saved order keeps the same recency', () => {
  const cache = new LruCache(3)
  cache.put('x', 1)
  cache.put('y', 2)
  cache.get('x')
  const saved = cache.entries()
  const again = LruCache.from(saved, 3)
  assert.deepEqual(linksOk(again), ['x', 'y'])
  assert.deepEqual(again.entries(), saved)
})

test('capacity must be a positive whole number', () => {
  assert.throws(() => new LruCache(0), /positive whole number/)
  assert.throws(() => new LruCache(1.5), /positive whole number/)
})
