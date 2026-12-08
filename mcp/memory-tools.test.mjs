// The memory_* tools: a seat adds feedback and reports overrides as itself, anyone reads.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { ORCHESTRATION, SEAT, makeProject } from '../scripts/devops-acceptance-fixture.mjs'
import { mcpClient } from '../scripts/mcp-stdio-client.mjs'
import { listFeedback, listLearned, addLearned } from '../scripts/devops-memory-log.mjs'
import { afterHandoff } from './memory-tools.mjs'

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs')

async function asSeat(dest, seat, body) {
  const c = await mcpClient('node', [SERVER], { DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: seat })
  try {
    await body(c)
  } finally {
    await c.close()
  }
}

const call = (c, name, args = {}) => c.rpc('tools/call', { name, arguments: args })
const failed = result => result.result.isError === true

test('a seat adds feedback as itself; a typed identity is not accepted', async () => {
  const { dest } = makeProject()
  await asSeat(dest, SEAT.coder, async c => {
    const added = await call(c, 'memory_feedback_add', {
      source: 'lint', outcome: 'fixed', rule: 'magic-number', file: 'src/api/a.js',
    })
    assert.equal(failed(added), false, added.result.content[0].text)
    const typed = await call(c, 'memory_feedback_add', {
      source: 'lint', outcome: 'fixed', who: 'agent-ffffff',
    })
    assert.equal(failed(typed), true)
    const [row] = listFeedback(dest)
    assert.equal(row.who, SEAT.coder)
    assert.equal(listFeedback(dest).length, 1)
  })
})

test('a seat cannot write the person\'s voice into the log as a plain feedback entry', async () => {
  const { dest } = makeProject()
  await asSeat(dest, SEAT.coder, async c => {
    assert.equal(failed(await call(c, 'memory_feedback_add', { source: 'human', outcome: 'fixed' })), true)
    assert.equal(failed(await call(c, 'memory_feedback_add', { source: 'qa', outcome: 'override' })), true)
    assert.equal(failed(await call(c, 'memory_feedback_add', { source: 'qa', outcome: 'fixed', x: 1 })), true)
    assert.deepEqual(listFeedback(dest), [])
  })
})

test('a seat\'s override report is logged as not typed by the person', async () => {
  const { dest } = makeProject()
  await asSeat(dest, SEAT.coder, async c => {
    const done = await call(c, 'memory_override_record', {
      reason: 'the person said ship it', case: 'retry', approach: 'sleep loop',
    })
    assert.equal(failed(done), false, done.result.content[0].text)
  })
  const [row] = listFeedback(dest)
  assert.deepEqual([row.source, row.outcome, row.attested, row.who],
    ['human', 'override', false, SEAT.coder])
  assert.ok(fs.existsSync(path.join(dest, '.devops', 'memory', 'rejected.jsonl')))
})

test('the log and the learned entries are read by anyone, with flags and rejected approaches', async () => {
  const { dest } = makeProject()
  addLearned(dest, { commit: 'a'.repeat(40), seat: SEAT.coder, kind: 'module', summary: 'x' })
  await asSeat(dest, SEAT.qa, async c => {
    await call(c, 'memory_feedback_add', { source: 'qa', outcome: 'declined', cause: 'flaky' })
  })
  await asSeat(dest, ORCHESTRATION, async c => {
    const feedback = await call(c, 'memory_feedback_list', { source: 'qa', case: 'x' })
    assert.equal(failed(feedback), false)
    const body = JSON.parse(feedback.result.content[0].text)
    assert.equal(body.entries.length, 1)
    assert.deepEqual(body.flags, [])
    const learned = JSON.parse((await call(c, 'memory_learned_list')).result.content[0].text)
    assert.equal(learned.learned.length, 1)
  })
  assert.equal(listLearned(dest).length, 1)
})

test('a sent handoff puts its verdict in the log; a kind with none adds nothing', () => {
  const { dest } = makeProject()
  const payload = kind => ({ kind, item: 'item-aaaaaa', reason: 'bad naming', from: { agent: SEAT.coder } })
  afterHandoff(dest, payload('review-send-back'))
  afterHandoff(dest, payload('coder-to-review'))
  afterHandoff(dest, undefined)
  assert.deepEqual(listFeedback(dest).map(e => [e.source, e.outcome]), [['reviewer', 'declined']])
})
