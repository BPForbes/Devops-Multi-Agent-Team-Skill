import assert from 'node:assert/strict'
import test from 'node:test'

import {
  MAX_OBJECTS, checkObject, emptyPassing, retryPass, sendPass,
} from './devops-passing.mjs'

const AT = '2026-12-15T10:00:00Z'
const A = 'agent-0a0a0a'
const B = 'agent-0b0b0b'
const ITEM = 'work-000001'
const SEATS = [A, B]
const send = (state, by, kind, object = { ids: ['goal-3c9e41'] }) =>
  sendPass(state, { item: ITEM, by, kind, object, seats: SEATS, at: AT })

test('an object holds ids and ranges only', () => {
  assert.doesNotThrow(() => checkObject({ ids: [A, 'work-00000a'], ranges: [[1, 4]] }))
  assert.throws(() => checkObject({ ids: [A], text: 'hello' }), /ids and ranges only/)
  assert.throws(() => checkObject({ ids: ['please fix it'] }), /an id is/)
  assert.throws(() => checkObject({ ranges: [[4, 1]] }), /a range is/)
  assert.throws(() => checkObject({}), /at least one/)
})

test('SYN and ACK alternate between two seats, three passes at most', () => {
  let held = emptyPassing()
  assert.throws(() => send(held, A, 'ack'), /next pass is syn/)
  for (let pass = 0; pass < 3; pass += 1) {
    held = send(held, A, 'syn')
    assert.throws(() => send(held, A, 'ack'), /does not answer its own/)
    held = send(held, B, 'ack')
  }
  const exchange = held.exchanges[ITEM]
  assert.equal(exchange.objects.length, MAX_OBJECTS)
  assert.equal(exchange.state, 'complete')
  assert.throws(() => send(held, A, 'syn'), /is complete/)
})

test('only a seat on the item may pass', () => {
  assert.throws(() => sendPass(emptyPassing(), { item: ITEM, by: 'agent-0c0c0c', kind: 'syn',
    object: { ids: [A] }, seats: SEATS, at: AT }), /only a seat on the item/)
})

test('a missing ACK is retried within the limit, then reported', () => {
  const held = send(emptyPassing(), A, 'syn')
  const first = retryPass(held, { item: ITEM, limit: 2, at: AT })
  assert.equal(first.retry, 1)
  const second = retryPass(first.state, { item: ITEM, limit: 2, at: AT })
  assert.equal(second.report, null)
  const third = retryPass(second.state, { item: ITEM, limit: 2, at: AT })
  assert.match(third.report.note, /no ACK on work-000001 after 2 retries/)
  assert.equal(third.state.exchanges[ITEM].state, 'unanswered')
  assert.throws(() => retryPass(third.state, { item: ITEM, limit: 2, at: AT }), /no open exchange/)
})

test('an ACK ends the wait: nothing to retry once answered', () => {
  const answered = send(send(emptyPassing(), A, 'syn'), B, 'ack')
  assert.throws(() => retryPass(answered, { item: ITEM, limit: 2, at: AT }), /only a SYN/)
})
