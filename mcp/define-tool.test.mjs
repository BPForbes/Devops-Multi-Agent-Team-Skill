// S-48: every MCP tool lists an output shape; defineTool and buildTools.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { tempDir } from '../scripts/devops-test-tmp.mjs'
import { SEAT, makeProject } from '../scripts/devops-acceptance-fixture.mjs'
import { NO_RESULT, buildTools, defineTool, isDefined } from './define-tool.mjs'
import { shapeOf } from './output-shapes.mjs'
import { openServer } from './mcp-test-client.mjs'
import { mergeShapes, recordShape } from './record-shapes.mjs'
import { TOOLS } from './server.mjs'

/** The tools that return an object with no keys, by design: each is declared NO_RESULT. */
const RETURNS_NO_KEYS = Object.freeze([
  'board_add_goal', 'board_allow_same_team', 'board_move_goal', 'bug_filed', 'deadlock_forward',
  'deadlock_resolve', 'goal_merge', 'goal_raise', 'goal_scan', 'handoff_ack', 'handoff_close',
  'handoff_lead_decide', 'handoff_route', 'report_forward', 'report_new_approach',
  'report_prepare', 'thread_mark_read', 'thread_resolve', 'work_accept', 'work_complete',
])

async function liveTools() {
  const { dest } = makeProject()
  const server = await openServer(dest, SEAT.coder)
  try {
    return (await server.rpc('tools/list', {})).result.tools
  } finally {
    server.close()
  }
}

const keysOf = tool => Object.keys(tool.outputSchema.properties ?? {})

test('every tool lists its result keys, or is declared to return none', async () => {
  const tools = await liveTools()
  const missing = tools.filter(tool => keysOf(tool).length === 0
    && !RETURNS_NO_KEYS.includes(tool.name)).map(tool => tool.name)
  assert.deepEqual(missing, [], 'these tools list no output shape')
  const named = tools.filter(tool => RETURNS_NO_KEYS.includes(tool.name))
  assert.ok(named.every(tool => keysOf(tool).length === 0), 'a no-key tool names no keys')
  assert.equal(named.length, RETURNS_NO_KEYS.length, 'each allowed name is a live tool')
})

test('every live tool is defined; a tool without a shape is the no-key kind', async () => {
  const live = (await liveTools()).map(tool => tool.name)
  assert.deepEqual(TOOLS.filter(tool => !isDefined(tool)).map(tool => tool.name), [])
  assert.deepEqual(TOOLS.map(tool => tool.name).sort(), [...live].sort())
  const unlisted = live.filter(name => Object.keys(shapeOf(name) ?? {}).length === 0)
  assert.deepEqual(unlisted.sort(), [...RETURNS_NO_KEYS].sort())
})

test('check_toolchain returns an object, and its declared format names the tools key', async () => {
  const { dest } = makeProject()
  const server = await openServer(dest, SEAT.coder)
  try {
    const result = await server.call('check_toolchain', { dest, ids: ['javascript'] })
    assert.equal(result.isError, false, result.text)
    assert.ok(Array.isArray(result.structured.tools))
    assert.equal(result.structured.tools[0].id, 'javascript')
    assert.deepEqual(shapeOf('check_toolchain'), { tools: 'array' })
  } finally {
    server.close()
  }
})

test('defineTool needs a name, a run function and an output; buildTools refuses a repeat', () => {
  const run = () => ({})
  assert.throws(() => defineTool({ name: 'x', run }), /output/)
  assert.throws(() => defineTool({ name: 'x', run, output: ['key'] }), /output/)
  assert.throws(() => defineTool({ name: 'x', output: NO_RESULT }), /run function/)
  const one = defineTool({ name: 'one', run, output: NO_RESULT })
  const two = defineTool({ name: 'two', run, output: { key: 'scalar' } })
  assert.deepEqual(buildTools([one, two]).map(tool => tool.name), ['one', 'two'])
  assert.throws(() => buildTools([one, { name: 'one', run }]), /two tools are named one/)
  assert.throws(() => buildTools([{ name: 'no_shape_tool', run }]), /lists no output shape/)
})

test('recording merges results by union, and a key of two kinds becomes any', () => {
  const dir = tempDir('shapes-')
  const file = path.join(dir, 'shapes.jsonl')
  recordShape('t', { a: 'x', b: [], c: null }, file)
  recordShape('t', { a: 'y', b: {}, d: 1 }, file)
  recordShape('t', [1], file)
  recordShape('u', { e: {} }, null)
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(JSON.parse)
  assert.deepEqual(mergeShapes(lines), { t: { a: 'scalar', b: 'any', d: 'scalar' } })
  assert.equal(fs.readdirSync(dir).length, 1)
})
