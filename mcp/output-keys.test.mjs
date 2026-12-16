// S-48 step 5: a real result never holds a key its tool's format does
// not name. The live output schema stays tolerant of extra keys; only
// this test is strict.
import assert from 'node:assert/strict'
import test from 'node:test'

import { GOAL, makeProject } from '../scripts/devops-acceptance-fixture.mjs'
import { openServer } from './mcp-test-client.mjs'
import { unnamedKeys } from './output-shapes.mjs'

const NEW_GOAL = 'goal-a0ffff'

/** Tools that read, with the arguments a fixture project accepts. */
const READS = [
  ['strictness_show', {}], ['status', {}], ['goal_status', {}], ['clock_status', {}],
  ['packages_list', {}], ['config_get', {}], ['config_get', { path: 'lint' }],
  ['check_toolchain', { ids: ['javascript'] }], ['ideas_list', {}], ['blockers_list', {}],
  ['schedule_status', {}], ['loop_status', {}], ['needs_attention', {}],
  ['dictionary_lookup', { phrase: 'circle back' }], ['list_services', {}],
  ['get_service', { id: 'docker' }], ['roles_balance', {}], ['mindmap_status', {}],
]

/** Tools that write and name no result key. */
const WRITES = [
  ['board_add_goal', { goal: NEW_GOAL, title: 'first' }],
  ['board_move_goal', { goal: NEW_GOAL, state: 'ready' }],
]

test('unnamedKeys reports only the keys a format does not name', () => {
  assert.deepEqual(unnamedKeys('strictness_show', { zzz: 1 }), ['zzz'])
  assert.deepEqual(unnamedKeys('no_such_tool', { zzz: 1 }), [])
  assert.deepEqual(unnamedKeys('strictness_show', 'text'), [])
})

test('the real results of the tools that run in a fixture project name every key', async () => {
  const { dest } = makeProject()
  const server = await openServer(dest)
  const extra = []
  const ran = []
  try {
    for (const [name, args] of [...READS, ...WRITES]) {
      const out = await server.call(name, { dest, ...args })
      if (out.isError) continue
      ran.push(name)
      const written = WRITES.some(([write]) => write === name)
      const keys = written ? Object.keys(out.structured) : unnamedKeys(name, out.structured)
      if (keys.length > 0) extra.push(`${name}: ${keys}`)
    }
  } finally {
    server.close()
  }
  assert.deepEqual(extra, [])
  assert.ok(ran.length >= READS.length / 2, `too few tools ran: ${ran}`)
  assert.ok(ran.includes('board_add_goal') && GOAL !== NEW_GOAL)
})
