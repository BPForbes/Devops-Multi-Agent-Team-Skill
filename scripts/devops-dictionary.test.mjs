import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { DICTIONARY, dictionaryTable, lookupPhrase } from './devops-dictionary.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const DOC = path.join(root, 'skills', 'devops-multi-agent-team', 'references',
  'business-dictionary.md')

test('every tool the dictionary starts is a real tool of the MCP server', () => {
  const server = fs.readFileSync(path.join(root, 'mcp', 'server.mjs'), 'utf8')
  const names = new Set([...server.matchAll(/^ {4}name: '([a-z_]+)',/gm)].map(m => m[1]))
  const phantom = DICTIONARY.filter(e => e.tool !== null && !names.has(e.tool)).map(e => e.tool)
  assert.deepEqual(phantom, [])
})

test('no phrase belongs to two entries, and every entry says what it starts', () => {
  const phrases = DICTIONARY.flatMap(e => e.phrases.map(p => p.toLowerCase()))
  assert.equal(new Set(phrases).size, phrases.length, 'a phrase is listed twice')
  assert.ok(DICTIONARY.every(e => e.means !== '' && e.starts !== '' && e.phrases.length > 0))
})

test('the rework ladder is reachable by its lingo', () => {
  const tools = text => lookupPhrase(text).map(e => e.tool)
  assert.deepEqual(tools('Can we circle back with the reviewer on this?'), ['thread_open'])
  assert.deepEqual(tools('do a quick research first'), ['rework_escalate'])
  assert.deepEqual(tools('I need to escalate this one'), ['deadlock_raise'])
})

test('a phrase matches whole and in any case; no match is an empty list', () => {
  assert.equal(lookupPhrase('CIRCLE BACK tomorrow')[0].phrase, 'circle back')
  assert.deepEqual(lookupPhrase('nothing to see here'), [])
  assert.deepEqual(lookupPhrase('the spiked drink'), [],
    'a phrase inside a longer word is no match')
  assert.deepEqual(lookupPhrase(undefined), [])
})

test('the reference file holds exactly the dictionary table', () => {
  assert.ok(fs.readFileSync(DOC, 'utf8').includes(dictionaryTable()),
    'regenerate it: node scripts/devops-dictionary.mjs table')
})

test('a trigger passes its context to the tool it starts', async () => {
  const { triggersFor } = await import('./devops-dictionary.mjs')
  const [hit] = triggersFor('I am stuck on the parser', { seat: 'agent-0a0a0a',
    item: 'work-000001' })
  assert.equal(hit.tool, 'blocker_note')
  assert.deepEqual(hit.context, { phrase: 'stuck', seat: 'agent-0a0a0a', item: 'work-000001' })
  assert.deepEqual(triggersFor('we need a package for this')[0].context,
    { phrase: 'need a package' })
  assert.equal(triggersFor('we need a package for this')[0].tool, 'package_request')
})
