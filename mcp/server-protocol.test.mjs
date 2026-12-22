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

/** A server that was sent nothing yet; `ask` sends one line and reads the next one. */
function startServer(t) {
  const child = spawn(process.execPath, [SERVER], {
    cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'inherit'],
    env: { PATH: process.env.PATH, DEVOPS_MCP_ROOTS: tempDir('dmat-protocol-', { real: true }) },
  })
  t.after(() => child.kill())
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const read = async () => JSON.parse((await lines.next()).value)
  const write = message => child.stdin.write(`${JSON.stringify(message)}\n`)
  const ask = message => { write(message); return read() }
  return { ask, read, write }
}

/** A server after `initialize` at `version`. */
async function rawServer(t, version, capabilities = {}) {
  const { ask, read, write } = startServer(t)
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

const MODERN = '2026-07-28'
const KEY = 'io.modelcontextprotocol/'
const CACHED = ['tools/list', 'prompts/list', 'resources/list', 'resources/templates/list']

/** A request of the revision without a handshake; `meta` replaces parts of its `_meta`. */
const modern = (id, method, params = {}, meta = {}) => request(id, method, {
  ...params,
  _meta: { [`${KEY}protocolVersion`]: MODERN, [`${KEY}clientCapabilities`]: {}, ...meta },
})

test('2026-07-28: discover answers without a handshake and says what the server speaks', async t => {
  const { ask } = startServer(t)
  const { id, result } = await ask(modern('d', 'server/discover'))
  assert.equal(id, 'd')
  assert.equal(result.resultType, 'complete')
  assert.deepEqual(result.supportedVersions.slice(0, 2), [MODERN, '2025-11-25'])
  assert.ok(result.capabilities.tools && result.capabilities.resources && result.capabilities.prompts)
  assert.ok(result.instructions.length > 0)
  assert.ok(result.ttlMs > 0)
  assert.equal(result.cacheScope, 'public')
  assert.equal(result._meta[`${KEY}serverInfo`].name, 'devops-multi-agent-team')
})

test('2026-07-28: a request that does not name its version or capabilities is refused', async t => {
  const { ask } = startServer(t)
  assert.equal((await ask(request(1, 'server/discover'))).error.code, INVALID_PARAMS)
  const bare = await ask(modern(2, 'tools/list', {}, { [`${KEY}clientCapabilities`]: undefined }))
  assert.equal(bare.error.code, INVALID_PARAMS)
  const { error } = await ask(modern(3, 'tools/list', {}, { [`${KEY}protocolVersion`]: '2099-01-01' }))
  assert.equal(error.code, -32022)
  assert.equal(error.data.requested, '2099-01-01')
  assert.ok(error.data.supported.includes(MODERN))
})

test('2026-07-28: lists carry their cache hints, a tool call works, removed methods do not', async t => {
  const { ask } = startServer(t)
  for (const method of CACHED) {
    const { result } = await ask(modern(method, method))
    assert.equal(result.resultType, 'complete', method)
    assert.ok(Number.isInteger(result.ttlMs) && result.ttlMs >= 0, method)
    assert.ok(['public', 'private'].includes(result.cacheScope), method)
  }
  const board = await ask(modern(1, 'resources/read', { uri: 'devops://languages' }))
  assert.equal(board.result.ttlMs, 0)
  const called = await ask(modern(2, 'tools/call', { name: 'status', arguments: {} }))
  assert.equal(called.result.resultType, 'complete')
  assert.equal(called.result.isError, undefined)
  for (const method of ['ping', 'logging/setLevel', 'resources/subscribe']) {
    assert.equal((await ask(modern(3, method))).error.code, -32601, method)
  }
  const unknown = await ask(modern(4, 'resources/read', { uri: 'devops://no-such' }))
  assert.equal(unknown.error.code, INVALID_PARAMS)
})

test('2026-07-28: a listen request is acknowledged, pushed to, and ended by a cancel', async t => {
  const { ask, read, write } = startServer(t)
  const seat = 'agent-0a0a0a'
  const uri = `devops://inbox/${seat}`
  const goal = 'goal-3c9e41'
  const call = (id, name, args) => ask(modern(id, 'tools/call', { name, arguments: args }))
  await call(1, 'board_add_goal', { goal, title: 'Lint gate' })
  const notifications = { resourceSubscriptions: [uri, 'devops://board'] }
  const ack = await ask(modern('sub', 'subscriptions/listen', { notifications }))
  assert.equal(ack.method, 'notifications/subscriptions/acknowledged')
  assert.equal(ack.params._meta[`${KEY}subscriptionId`], 'sub')
  assert.deepEqual(ack.params.notifications, { resourceSubscriptions: [uri] })
  const work = { goal, job: 'coder', agent: seat, team: 'team-1a2b3c', description: 'Fix it' }
  assert.equal((await call(2, 'work_assign', work)).id, 2)
  const pushed = await read()
  assert.equal(pushed.method, 'notifications/resources/updated')
  assert.equal(pushed.params.uri, uri)
  assert.equal(pushed.params._meta[`${KEY}subscriptionId`], 'sub')
  write({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'sub' } })
  assert.equal((await call(3, 'status', {})).id, 3, 'the cancel itself got no answer')
})

test('the same server still serves a client that opens with initialize', async t => {
  const { ask } = await rawServer(t, '2025-11-25')
  const { result } = await ask(request(1, 'tools/list'))
  assert.equal(result.resultType, undefined)
  assert.equal(result.ttlMs, undefined)
  assert.equal((await ask(request(2, 'resources/read', { uri: 'devops://no-such' }))).error.code, -32002)
})
