// The server answers an async tool with its real value, and an agreed-format mismatch after a
// tool ran is shown as a warning, not turned into an error.
import assert from 'node:assert/strict'
import test from 'node:test'

import { SEAT, makeProject } from '../scripts/devops-acceptance-fixture.mjs'
import { openServer } from './mcp-test-client.mjs'
import { withFormatWarning } from './output-shapes.mjs'

test('gitdiagram_read awaits its run: bad arguments are an error, the server stays up', async () => {
  const { dest } = makeProject()
  const server = await openServer(dest, SEAT.coder)
  try {
    const empty = await server.call('gitdiagram_read', {})
    assert.equal(empty.isError, true)
    assert.match(empty.text, /either repository or search/)
    const valid = await server.call('gitdiagram_read', { search: 'hello-world' })
    assert.equal(valid.isError, false)
    assert.notDeepEqual(valid.structured, {})
    assert.equal(typeof valid.structured.available, 'boolean')
    assert.equal((await server.call('strictness_show', {})).isError, false)
  } finally {
    server.close()
  }
})

test('config_get returns whole objects, nested objects and scalars', async () => {
  const { dest } = makeProject()
  const server = await openServer(dest, SEAT.coder)
  try {
    const all = await server.call('config_get', { dest })
    assert.equal(all.isError, false, all.text)
    assert.equal(typeof all.structured.value, 'object')
    const lint = await server.call('config_get', { dest, path: 'lint' })
    assert.equal(lint.isError, false, lint.text)
    const scalar = await server.call('config_get', { dest, path: 'defaults.lineLength.code' })
    assert.equal(scalar.isError, false, scalar.text)
    assert.equal(typeof scalar.structured.value, 'number')
  } finally {
    server.close()
  }
})

test('a format mismatch after a tool ran is a warning beside the result, not an error', () => {
  const logged = []
  const shown = withFormatWarning('goal_done', { id: { nested: true } }, m => logged.push(m))
  assert.deepEqual(shown.id, { nested: true })
  assert.match(shown.formatWarning, /the call ran/)
  assert.equal(logged.length, 1)
  assert.equal(withFormatWarning('goal_done', { id: 'x' }, m => logged.push(m)).formatWarning,
    undefined)
  assert.equal(logged.length, 1)
})
