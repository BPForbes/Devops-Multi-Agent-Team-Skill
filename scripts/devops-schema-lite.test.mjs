import assert from 'node:assert/strict'
import test from 'node:test'

import { checkShape } from './devops-schema-lite.mjs'

const SCHEMA = {
  type: 'object',
  properties: {
    note: { type: 'string', maxLength: 5 },
    list: { type: 'array', maxItems: 2, items: { type: 'string', maxLength: 3 } },
    inner: {
      type: 'object', properties: { n: { type: 'integer' } }, additionalProperties: false,
    },
  },
  required: ['note'],
  additionalProperties: false,
}
const check = args => checkShape(SCHEMA, args, 'tool')

test('arguments inside the limits pass', () => {
  check({ note: 'hello', list: ['a', 'bcd'], inner: { n: 1 } })
})

test('an unbounded array, a long text and an unknown property are refused', () => {
  assert.throws(() => check({ note: 'hello', list: ['a', 'b', 'c'] }), /list has more than 2 items/)
  assert.throws(() => check({ note: 'toolong' }), /note is longer than 5 characters/)
  assert.throws(() => check({ note: 'x', list: ['abcd'] }), /list\[0\] is longer than 3/)
  assert.throws(() => check({ note: 'x', extra: 1 }), /unknown property: extra/)
  assert.throws(() => check({ note: 'x', inner: { m: 1 } }), /unknown property: m/)
})

test('maxLength counts Unicode code points', () => {
  assert.doesNotThrow(() => check({ note: '👍👍👍' }))
  assert.throws(() => check({ note: '👍👍👍👍👍👍' }), /note is longer than 5 characters/)
})

test('a missing required field, a wrong type and a non-object are refused', () => {
  assert.throws(() => check({}), /needs note/)
  assert.throws(() => check({ note: 5 }), /note must be string/)
  assert.throws(() => check({ note: 'x', inner: { n: 1.5 } }), /n must be integer/)
  assert.throws(() => check([]), /arguments must be object/)
})

test('a strict check also refuses a value outside its enum, pattern or minimum', () => {
  const schema = {
    type: 'object',
    properties: {
      gate: { type: 'string', enum: ['advisory', 'blocking'] },
      id: { type: 'string', pattern: '^[a-z]+$' },
      order: { type: 'integer', minimum: 1 },
    },
  }
  const strict = args => checkShape(schema, args, 'roles', { strict: true })
  strict({ gate: 'blocking', id: 'qa', order: 1 })
  checkShape(schema, { gate: 'other' }, 'roles')
  assert.throws(() => strict({ gate: 'other' }), /gate must be one of: advisory, blocking/)
  assert.throws(() => strict({ id: 'Q1' }), /id does not match/)
  assert.throws(() => strict({ order: 0 }), /order is below 1/)
})
