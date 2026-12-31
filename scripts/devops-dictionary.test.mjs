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

test('the dictionary has one row per id, and the rows the client named', () => {
  assert.ok(DICTIONARY.length > 0)
  assert.equal(new Set(DICTIONARY.map(e => e.id)).size, DICTIONARY.length)
  const phrases = DICTIONARY.flatMap(e => e.phrases)
  for (const phrase of ['done', 'feature', 'ETA', 'SME', 'RCA', 'UAT', 'PR', 'ship it',
    'scope change', 'due date', 'most likely', 'contingency', 'bandwidth', 'objective']) {
    assert.ok(phrases.includes(phrase), phrase)
  }
  assert.deepEqual(lookupPhrase('details are in the metadata of the sprint'), [],
    'a short phrase matches a whole word, never part of one')
})

test('pushes and client questions keep their approvals: no phrase starts a person-only step',
  async () => {
  const { VERBS, verbOf } = await import('./devops-permissions.mjs')
  const personOnly = e => {
    const who = VERBS[verbOf(e.tool)]?.who ?? []
    return who.length === 1 && who[0] === 'client'
  }
  assert.equal(personOnly({ tool: 'publish-approve' }), true, 'the check sees a person-only step')
  assert.deepEqual(DICTIONARY.filter(e => e.tool !== null && personOnly(e)).map(e => e.id), [])
  const server = fs.readFileSync(path.join(root, 'mcp', 'server.mjs'), 'utf8')
  const lookup = server.slice(server.indexOf("name: 'dictionary_lookup'"),
    server.indexOf("name: 'list_languages'"))
  assert.match(lookup, /readOnlyHint: true/, 'looking a phrase up starts nothing')
  assert.doesNotMatch(lookup, /writeJson|saveBoard|changedBoard/)
  const pushes = DICTIONARY.filter(e => /push|publish|tag_|release_version/.test(e.tool ?? ''))
  assert.deepEqual(pushes.map(e => e.id), [], 'no phrase starts a push, a tag or a release')
  for (const text of ['time to release', 'ship it now', 'go-live on Friday']) {
    assert.deepEqual(lookupPhrase(text).map(e => e.tool), [null], text)
  }
  const [client] = lookupPhrase('the stakeholder wants more')
  assert.equal(client.tool, 'client_message', 'the BA gets it; nobody answers for the client')
  assert.deepEqual(VERBS.client_message.who, ['orch'])
})

/** The lines of the first markdown table in `text`, joined as one block. */
function firstTable(text) {
  const lines = text.split('\n')
  const start = lines.findIndex(line => line.startsWith('|'))
  const end = lines.findIndex((line, at) => at > start && !line.startsWith('|'))
  return lines.slice(start, end === -1 ? undefined : end).join('\n')
}

/**
 * The number of dictionary entries. Change it when a row is added or removed on purpose: the
 * doc table and the code are compared with each other, so only this pin catches a row deleted
 * from both.
 */
const DICTIONARY_ROWS = 39

test('the reference file table is exactly the dictionary table, row for row', () => {
  const doc = firstTable(fs.readFileSync(DOC, 'utf8'))
  assert.equal(DICTIONARY.length, DICTIONARY_ROWS,
    'a dictionary row was added or removed; update DICTIONARY_ROWS on purpose')
  assert.equal(doc.split('\n').length, DICTIONARY_ROWS + 2, 'one row per entry and a header')
  assert.equal(doc, dictionaryTable(), 'regenerate it: node scripts/devops-dictionary.mjs table')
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

test('a phrase outside the team allocation starts no tool', async () => {
  const { triggersFor } = await import('./devops-dictionary.mjs')
  const [hit] = triggersFor('I am stuck on goal-3c9e41', {
    seat: 'agent-0a0a0a', item: 'goal-3c9e41',
    scope: { team: 'team-1a2b3c', goals: ['goal-aaaaaa'], work: [] },
  })
  assert.equal(hit.tool, null)
  assert.match(hit.starts, /Out of this team allocation/)
})
