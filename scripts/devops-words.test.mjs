import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { tempDir } from './devops-test-tmp.mjs'
import { hasWord, runWord, WORD_NAMES, wordOf } from './devops-orchestrate.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** The quoted names in one of the hook's word sets. */
function hookWords(name) {
  const text = fs.readFileSync(path.join(root, 'hooks', 'register.ts'), 'utf8')
  const match = text.match(new RegExp(`const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\)`))
  assert.ok(match, `${name} is in hooks/register.ts`)
  return [...match[1].matchAll(/'([a-z-]+)'/g)].map(m => m[1])
}

test('every word the hook routes to the orchestrator runs something there', () => {
  const routed = [...hookWords('ORCHESTRATION_WORDS'), ...hookWords('PERSON_WORDS')]
  const missing = routed.filter(word => !hasWord(word))
  assert.deepEqual(missing, [], 'the hook routes words the script does not know')
})

test('the short words resolve to their loop and deadlock words', () => {
  assert.equal(wordOf('advance'), 'loop-advance')
  assert.equal(wordOf('scan'), 'deadlock-scan')
  assert.equal(wordOf('publish-sign'), 'publish-sign')
  const dest = tempDir('words-')
  assert.deepEqual(runWord(dest, 'scan', {}), { reworkLimit: 3, stalled: [] })
})

/** Words only the MCP server runs; the hook has no typed form for them. */
const MCP_ONLY = ['status', 'loop-status', 'goal-vision', 'rework-escalate']

/** The WORDS keys the hook can reach: its sets, with short words mapped to their keys. */
function hookReach() {
  const sets = ['ORCHESTRATION_WORDS', 'PERSON_WORDS', 'HUMAN_ONLY_WORDS', 'CHAIN_WORDS']
  return new Set(sets.flatMap(hookWords).map(wordOf))
}

test('every word of the orchestrator is reachable from a hook set or is MCP-only', () => {
  const reach = hookReach()
  const lost = WORD_NAMES.filter(word => !reach.has(word) && !MCP_ONLY.includes(word))
  assert.deepEqual(lost, [], 'these words are in no hook set: classify them in hooks/register.ts')
})

test('each MCP-only word is run by a tool in the MCP server', () => {
  const server = fs.readFileSync(path.join(root, 'mcp', 'server.mjs'), 'utf8')
  const unused = MCP_ONLY.filter(word => !server.includes(`runWord(projectDir(args), '${word}'`))
  assert.deepEqual(unused, [], 'the MCP-only list names a word no tool runs')
  assert.deepEqual(MCP_ONLY.filter(word => !hasWord(word)), [], 'a listed word does not exist')
})
