import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { CLOCK_FILE, initialClock } from './devops-clock.mjs'
import {
  EFFORT_FILE, GAP_CAP_MS, POINT_MINUTES, activeMsBetween, effortBetween, hookRecord,
  humanMinutesFromPoints, markThinking, observedRatio, parseTranscript, recordStop, tokensBetween,
  updateRatio,
  virtualMinutes,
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

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devops-effort.mjs')

/** A project folder with a transcript; `started` gives it a clock file. */
function hookProject({ started = true } = {}) {
  const dir = tempDir('effort-hook-')
  const transcript = path.join(dir, 'session.jsonl')
  fs.writeFileSync(transcript, LINES)
  if (started) {
    fs.mkdirSync(path.join(dir, '.devops'))
    fs.writeFileSync(path.join(dir, CLOCK_FILE), '{}')
  }
  const input = {
    session_id: 's1', transcript_path: transcript, cwd: dir, hook_event_name: 'Stop',
  }
  return { dir, transcript, input, file: path.join(dir, EFFORT_FILE) }
}

test('a stop hook input gives one record from the first entry to the newest', () => {
  const { input } = hookProject()
  const record = hookRecord(input, { seat: 'agent-111111' })
  assert.deepEqual([record.session, record.event, record.seat], ['s1', 'Stop', 'agent-111111'])
  assert.deepEqual([record.from, record.to], [at(0), at(600)])
  assert.equal(record.tokens.output_tokens, 60)
  assert.equal(record.active_ms, 30000 + 1000 + GAP_CAP_MS)
})

test('each stop measures only what is new since the session\'s last record', () => {
  const { input, transcript, file } = hookProject()
  assert.equal(recordStop(JSON.stringify(input), {}).tokens.output_tokens, 60)
  assert.equal(recordStop(JSON.stringify(input), {}), undefined, 'nothing new, nothing written')
  const more = { type: 'assistant', timestamp: at(660), message: { id: 'm3', usage: usage(7, 9) } }
  fs.appendFileSync(transcript, `${JSON.stringify(more)}\n`)
  const second = recordStop(JSON.stringify(input), { DEVOPS_SEAT: 'agent-222222' })
  assert.deepEqual([second.from, second.to, second.seat], [at(600), at(660), 'agent-222222'])
  assert.equal(second.tokens.output_tokens, 9, 'the entry at the last stop is not counted twice')
  assert.equal(second.active_ms, 60000)
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 2)
})

test('a project that never started its clock is not measured', () => {
  const { input, file } = hookProject({ started: false })
  assert.equal(recordStop(JSON.stringify(input), {}), undefined)
  assert.equal(fs.existsSync(file), false)
})

test('the hook command never fails the session: bad input and a missing transcript exit 0', () => {
  const { input, file } = hookProject()
  const run = stdin =>
    spawnSync(process.execPath, [SCRIPT, 'hook'], { input: stdin, encoding: 'utf8' })
  assert.equal(run('not json').status, 0)
  assert.equal(run(JSON.stringify({ ...input, transcript_path: '/nowhere.jsonl' })).status, 0)
  assert.equal(fs.existsSync(file), false, 'neither wrote a record')
  assert.equal(run(JSON.stringify(input)).status, 0)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).session, 's1')
})

test('a seat whose turn ended is marked active on the clock (thinking is not idle)', async () => {
  const { dir, input } = hookProject()
  fs.writeFileSync(path.join(dir, CLOCK_FILE), JSON.stringify(initialClock()))
  const record = recordStop(JSON.stringify(input), { DEVOPS_SEAT: 'agent-333333' })
  assert.equal(await markThinking(dir, record), true)
  const clock = JSON.parse(fs.readFileSync(path.join(dir, CLOCK_FILE), 'utf8'))
  assert.equal(typeof clock.agents['agent-333333'].active, 'number')
  assert.equal(await markThinking(dir, { ...record, seat: 'not-a-seat' }), false)
  assert.equal(await markThinking(dir, { ...record, active_ms: 0 }), false, 'no time, no mark')
})

test('S-22: the plugin registers the effort hook on Stop and SubagentStop', () => {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
  const { hooks } = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8'))
  for (const event of ['Stop', 'SubagentStop']) {
    const commands = hooks[event].flatMap(entry => entry.hooks.map(hook => hook.command))
    assert.ok(commands.some(command => /devops-effort\.mjs" hook$/.test(command)), event)
  }
})
