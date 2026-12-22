// What a model reads before it calls a tool: a title, a description and the
// meaning of every parameter, each within the length hosts keep.
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { mcpClient } from '../scripts/mcp-stdio-client.mjs'
import { tempDir } from '../scripts/devops-test-tmp.mjs'
import { documented, titleOf } from './parameter-docs.mjs'

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs')
/** Hosts cut a longer description of a tool they list up front. */
const MAX_DESCRIPTION = 4096
const MIN_DESCRIPTION = 80
/** The API's limits on the name of a tool and of a parameter. */
const MAX_TOOL_NAME = 128
const PARAMETER_NAME = /^[A-Za-z0-9_.-]{1,64}$/
const PLUGIN_PREFIX = 'mcp__plugin_devops-multi-agent-team_devops-multi-agent-team__'

/** Every property of `schema` with its dotted path. */
function propertiesOf(schema, at = []) {
  if (schema === null || typeof schema !== 'object') return []
  const own = Object.entries(schema.properties ?? {}).flatMap(([name, field]) => [
    { path: [...at, name].join('.'), name, field }, ...propertiesOf(field, [...at, name]),
  ])
  return [...own, ...propertiesOf(schema.items, at)]
}

async function listedTools(t) {
  const roots = tempDir('dmat-docs-', { real: true })
  const client = await mcpClient(process.execPath, [SERVER], { DEVOPS_MCP_ROOTS: roots })
  t.after(() => client.close())
  return (await client.rpc('tools/list', {})).result.tools
}

test('every tool says what it is, and what each of its parameters means', async t => {
  const tools = await listedTools(t)
  const bare = tools.flatMap(tool => propertiesOf(tool.inputSchema)
    .filter(({ field }) => !field.description).map(field => `${tool.name}.${field.path}`))
  assert.deepEqual(bare, [], 'add these to mcp/parameter-docs.mjs')
  for (const { name, title, description, annotations } of tools) {
    assert.ok(title.length > 0, name)
    assert.ok(description.length >= MIN_DESCRIPTION, `${name} says too little`)
    assert.equal(typeof annotations.readOnlyHint, 'boolean', name)
    assert.ok(annotations.readOnlyHint || typeof annotations.idempotentHint === 'boolean', name)
  }
})

test('names and descriptions fit what hosts and the API accept', async t => {
  for (const { name, description, inputSchema } of await listedTools(t)) {
    assert.ok(description.length <= MAX_DESCRIPTION, name)
    assert.ok(`${PLUGIN_PREFIX}${name}`.length <= MAX_TOOL_NAME, name)
    for (const field of propertiesOf(inputSchema)) assert.match(field.name, PARAMETER_NAME, name)
  }
})

test('a description in the schema wins, and the schema itself is not changed', () => {
  const schema = { type: 'object', properties: {
    goal: { type: 'string', description: 'Mine.' }, team: { type: 'string' },
  } }
  const { properties } = documented('board_add_goal', schema)
  assert.equal(properties.goal.description, 'Mine.')
  assert.match(properties.team.description, /Team hash/)
  assert.equal(schema.properties.team.description, undefined)
})

test('a title reads as words', () => {
  assert.deepEqual(
    ['get_language', 'board_add_goal', 'tag_pr', 'status'].map(titleOf),
    ['Get language', 'Board: add goal', 'Tag: PR', 'Status'],
  )
})
