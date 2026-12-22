// What the server answers to a malformed message and to a batch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import { tempDir } from '../scripts/devops-test-tmp.mjs'

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs')
const INVALID_REQUEST = -32600
const INVALID_PARAMS = -32602
/** A host may drop what is longer. */
const MAX_INSTRUCTIONS = 4096

const request = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params })
const toolCall = (id, name, args = {}) => request(id, 'tools/call', { name, arguments: args })

/** A server after `initialize` at `version`; `ask` sends one line and reads the next one. */
async function rawServer(t, version, capabilities = {}) {
  const child = spawn(process.execPath, [SERVER], {
    cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'inherit'],
    env: { PATH: process.env.PATH, DEVOPS_MCP_ROOTS: tempDir('dmat-protocol-', { real: true }) },
  })
  t.after(() => child.kill())
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const read = async () => JSON.parse((await lines.next()).value)
  const write = message => child.stdin.write(`${JSON.stringify(message)}\n`)
  const ask = message => { write(message); return read() }
  const clientInfo = { name: 'test', version: '0' }
  const start = { protocolVersion: version, capabilities, clientInfo }
  const { result } = await ask(request('init', 'initialize', start))
  assert.equal(result.protocolVersion, version)
  return { ask, read, write, init: result }
}

test('a line that is not a JSON object is refused and the server goes on', async t => {
  const { ask } = await rawServer(t, '2025-11-25')
  for (const line of [null, 1, 'text', true, [], [request(1, 'ping')]]) {
    const { id, error } = await ask(line)
    assert.equal(id, null)
    assert.equal(error.code, INVALID_REQUEST, JSON.stringify(line))
  }
  assert.deepEqual((await ask(request(1, 'ping'))).result, {})
})

test('params that are not an object are invalid params', async t => {
  const { ask, write } = await rawServer(t, '2025-11-25')
  for (const params of [null, [], 'text']) {
    const { id, error } = await ask(request(1, 'tools/call', params))
    assert.equal(id, 1)
    assert.equal(error.code, INVALID_PARAMS)
  }
  write({ jsonrpc: '2.0', method: 'notifications/cancelled', params: null })
  assert.equal((await ask(request(2, 'ping'))).id, 2, 'the notification got no answer')
})

test('a roots answer that is not a list leaves the server up', async t => {
  const { ask, read, write } = await rawServer(t, '2025-11-25', { roots: {} })
  write({ jsonrpc: '2.0', method: 'notifications/initialized' })
  const { id } = await read()
  write({ jsonrpc: '2.0', id, result: { roots: 1 } })
  assert.deepEqual((await ask(request(1, 'ping'))).result, {})
})

test('a 2025-03-26 batch is answered once, as one array', async t => {
  const { ask, write } = await rawServer(t, '2025-03-26')
  const answers = await ask([
    toolCall(1, 'gitdiagram_read', { repo: 'x' }), request('b', 'ping'), null,
    { jsonrpc: '2.0', method: 'notifications/cancelled' }, request(3, 'no/such'),
    toolCall(4, 'status'),
  ])
  const byId = new Map(answers.map(row => [row.id, row]))
  assert.equal(answers.length, 5)
  assert.ok(answers.every(row => row.jsonrpc === '2.0'))
  assert.equal(byId.get(1).result.isError, true)
  assert.deepEqual(byId.get('b').result, {})
  assert.equal(byId.get(null).error.code, INVALID_REQUEST)
  assert.equal(byId.get(3).error.code, -32601)
  assert.equal(byId.get(4).result.isError, undefined)
  write([{ jsonrpc: '2.0', method: 'notifications/cancelled' }])
  assert.equal((await ask([null]))[0].error.code, INVALID_REQUEST)
  assert.equal((await ask([])).error.code, INVALID_REQUEST)
  assert.equal((await ask(request(1, 'ping'))).id, 1, 'an id is free again after its batch')
})

test('the instructions fit the length hosts keep, and still state the limits', async t => {
  const { init: { instructions } } = await rawServer(t, '2025-11-25')
  assert.ok(instructions.length < MAX_INSTRUCTIONS, `${instructions.length} characters`)
  for (const kept of [
    'The server only writes', 'never runs project commands', 'tag tools never push',
    'devops://setup', 'apply=true only after the user agrees', 'Never install software',
    'never run it yourself', 'write only after the user agrees', 'named, never valued',
    'nothing is pushed',
  ]) assert.ok(instructions.includes(kept), kept)
})
