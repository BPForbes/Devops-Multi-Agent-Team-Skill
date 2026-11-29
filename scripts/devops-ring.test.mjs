import assert from 'node:assert/strict'
import test from 'node:test'

import { RingBuffer } from './devops-ring.mjs'

test('a ring keeps the newest entries in order and overwrites the oldest when full', () => {
  const ring = new RingBuffer(3)
  assert.equal(ring.push('a'), undefined)
  ring.push('b')
  ring.push('c')
  assert.deepEqual(ring.toArray(), ['a', 'b', 'c'])
  assert.equal(ring.push('d'), 'a', 'the overwritten entry is returned')
  assert.deepEqual(ring.toArray(), ['b', 'c', 'd'])
  ring.push('e')
  ring.push('f')
  assert.deepEqual(ring.toArray(), ['d', 'e', 'f'])
  assert.equal(ring.size, 3)
})

test('a ring rebuilt from saved entries keeps only the newest ones', () => {
  const ring = RingBuffer.from(['a', 'b', 'c', 'd', 'e'], 3)
  assert.deepEqual(ring.toArray(), ['c', 'd', 'e'])
  assert.deepEqual(RingBuffer.from([], 2).toArray(), [])
})

test('a ring has a positive whole-number capacity', () => {
  assert.throws(() => new RingBuffer(0), /positive whole number/)
  assert.throws(() => new RingBuffer(2.5), /positive whole number/)
})
