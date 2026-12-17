// The server answers an async tool with its real value. A format mismatch
// after a tool ran is a warning, not an error.
import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import test, { mock } from 'node:test'

import { SEAT, makeProject } from '../scripts/devops-acceptance-fixture.mjs'
import { openServer } from './mcp-test-client.mjs'
import { withFormatWarning } from './output-shapes.mjs'
import { TOOLS, serve } from './server.mjs'

const OBJECT_NO_ARGS = { type: 'object', properties: {}, additionalProperties: false }

/** Adds a read-only tool that fails in an unusual way, for the length of one test. */
const addTool = (name, run) => TOOLS.push({
  name, description: name, run, inputSchema: OBJECT_NO_ARGS, annotations: { readOnlyHint: true },
})

test('a tool that rejects with null or throws a string is answered, not fatal', async () => {
  addTool('test_reject_null', () => Promise.reject(null))
  addTool('test_throw_string', () => { throw 'plain text' })
  const written = []
  const realWrite = process.stdout.write.bind(process.stdout)
  mock.method(process.stdout, 'write', chunk => {
    if (!String(chunk).startsWith('{"jsonrpc"')) return realWrite(chunk)
    written.push(JSON.parse(chunk))
    return true
  })
  const input = new PassThrough()
  serve(input)
  const ask = (id, name) => input.write(`${JSON.stringify({
    jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: {} } })}\n`)
  try {
    ask(1, 'test_reject_null')
    ask(2, 'test_throw_string')
    ask(3, 'test_reject_null')
    await new Promise(resolve => setTimeout(resolve, 200))
  } finally {
    mock.restoreAll()
    TOOLS.splice(-2)
  }
  assert.deepEqual(written.map(m => m.id).sort(), [1, 2, 3])
  assert.ok(written.every(m => m.result.isError === true))
  assert.match(written.find(m => m.id === 2).result.content[0].text, /plain text/)
})

test('a rejection that cannot become a string is answered with a fixed text', async () => {
  const hostile = { toString() { throw new Error('no text') } }
  addTool('test_reject_bare', () => Promise.reject(Object.create(null)))
  addTool('test_reject_hostile', () => Promise.reject(hostile))
  const written = []
  const realWrite = process.stdout.write.bind(process.stdout)
  mock.method(process.stdout, 'write', chunk => {
    if (!String(chunk).startsWith('{"jsonrpc"')) return realWrite(chunk)
    written.push(JSON.parse(chunk))
    return true
  })
  const input = new PassThrough()
  serve(input)
  const ask = (id, name) => input.write(`${JSON.stringify({
    jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: {} } })}\n`)
  try {
    ask(1, 'test_reject_bare')
    ask(2, 'test_reject_hostile')
    await new Promise(resolve => setTimeout(resolve, 200))
  } finally {
    mock.restoreAll()
    TOOLS.splice(-2)
  }
  assert.deepEqual(written.map(m => m.id).sort(), [1, 2])
  for (const answer of written) {
    assert.equal(answer.result.isError, true)
    assert.match(answer.result.content[0].text, /cannot be shown/)
  }
})

test('gitdiagram_read awaits its run: bad arguments error, the server stays up', async () => {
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
