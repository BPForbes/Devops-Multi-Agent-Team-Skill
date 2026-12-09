import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  GAP_CAP_MS, POINT_MINUTES, activeMsBetween, effortBetween, humanMinutesFromPoints,
  observedRatio, parseTranscript, tokensBetween, updateRatio, virtualMinutes,
} from './devops-effort.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const T0 = Date.parse('2026-12-09T09:00:00Z')
const at = seconds => new Date(T0 + seconds * 1000).toISOString()
const usage = (input, output) => ({
  input_tokens: input, output_tokens: output,
  cache_creation_input_tokens: 0, cache_read_input_tokens: 10,
})
const LINES = [
  { type: 'user', timestamp: at(0), message: { role: 'user' } },
  { type: 'assistant', timestamp: at(30), message: { id: 'msg_1', usage: usage(100, 5) } },
  { type: 'assistant', timestamp: at(31), message: { id: 'msg_1', usage: usage(100, 40) } },
  { type: 'assistant', timestamp: at(600), message: { id: 'msg_2', usage: usage(50, 20) } },
].map(row => JSON.stringify(row)).join('\n') + '\nnot json\n'

test('a transcript reads into timed entries; bad lines are skipped', () => {
  const entries = parseTranscript(LINES)
  assert.equal(entries.length, 4)
  assert.equal(entries[1].id, 'msg_1')
})

test('a streamed reply counts its tokens once', () => {
  const tokens = tokensBetween(parseTranscript(LINES), T0, T0 + 3600000)
  assert.deepEqual(tokens, {
    input_tokens: 150, output_tokens: 60,
    cache_creation_input_tokens: 0, cache_read_input_tokens: 20,
  })
})

test('active time caps each gap at two minutes', () => {
  const ms = activeMsBetween(parseTranscript(LINES), T0, T0 + 3600000)
  assert.equal(ms, 30000 + 1000 + GAP_CAP_MS)
  const record = effortBetween(parseTranscript(LINES), T0, T0 + 31000)
  assert.equal(record.active_ms, 31000)
  assert.throws(() => effortBetween([], T0, T0 - 1), /ends after/)
})

test('a point is 120 human minutes, and the ratio is smoothed and clamped', () => {
  assert.equal(POINT_MINUTES, 120)
  assert.equal(humanMinutesFromPoints(2), 240)
  assert.equal(observedRatio(120, 6 * 60000), 20)
  assert.equal(observedRatio(120, 0), undefined)
  assert.equal(updateRatio(undefined, 20), 20)
  assert.equal(updateRatio(20, 30), 23)
  assert.equal(updateRatio(20, 1000), 100, 'clamped')
  assert.equal(updateRatio(20, undefined), 20)
  assert.equal(virtualMinutes(3 * 60000, 20), 60)
})

test('the command line prints one effort record', () => {
  const dir = tempDir('effort-')
  const file = path.join(dir, 'session.jsonl')
  fs.writeFileSync(file, LINES)
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devops-effort.mjs')
  const ran = spawnSync(process.execPath, [script, 'usage', '--transcript', file,
    '--from', at(0), '--to', at(60)], { encoding: 'utf8' })
  assert.equal(ran.status, 0, ran.stderr)
  const record = JSON.parse(ran.stdout)
  assert.equal(record.active_ms, 31000)
  assert.equal(record.tokens.output_tokens, 40)
})
