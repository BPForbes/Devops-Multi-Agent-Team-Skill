import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { tempDir } from './devops-test-tmp.mjs'
import { BOARD_FILE } from './devops-board.mjs'
import { LOG_FILE, outcomeOf, readLog, recordLog, stuckCallers } from './devops-log.mjs'
import { inputFor, runWord } from './devops-orchestrate.mjs'
import { projectPath } from './devops-store.mjs'

function project() {
  return tempDir('recent-log-', { real: true })
}

test('the recent log keeps the newest entries and stays the same size', () => {
  const dest = project()
  for (let i = 0; i < 7; i += 1) {
    recordLog(dest, { word: `w${i}`, caller: null, ok: true }, { capacity: 3 })
  }
  const words = readLog(dest).map(entry => entry.word)
  assert.deepEqual(words, ['w4', 'w5', 'w6'])
  assert.equal(readLog(dest, { limit: 2 }).length, 2)
  assert.match(fs.readFileSync(projectPath(dest, LOG_FILE), 'utf8'), /"w6"/)
})

test('a log that cannot be written does not stop the word', () => {
  const dest = project()
  const blocker = projectPath(dest, LOG_FILE)
  fs.mkdirSync(path.dirname(blocker), { recursive: true })
  fs.mkdirSync(blocker)
  assert.doesNotThrow(() => recordLog(dest, { word: 'x', ok: true }))
})

test('a damaged log is set aside under a new name each time, never overwriting one', () => {
  const dest = project()
  const file = projectPath(dest, LOG_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, 'first {damage')
  recordLog(dest, { word: 'a', ok: true })
  fs.writeFileSync(file, '{"entries": "not a list"}')
  recordLog(dest, { word: 'b', ok: true })
  assert.equal(fs.readFileSync(`${file}.damaged`, 'utf8'), 'first {damage')
  assert.equal(fs.readFileSync(`${file}.damaged.1`, 'utf8'), '{"entries": "not a list"}')
  assert.deepEqual(readLog(dest).map(entry => entry.word), ['b'])
})

test('an entries value that is not a list reads as an empty log', () => {
  const dest = project()
  const file = projectPath(dest, LOG_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{"entries": {"a": 1}}')
  assert.deepEqual(readLog(dest), [])
})

test('an unparsable --input is logged with a fixed message, not the file text', () => {
  const dest = project()
  const input = path.join(dest, 'in.json')
  fs.writeFileSync(input, '{"secret": tok-12345')
  assert.throws(() => inputFor(['log', '--dest', dest, '--input', input]),
    error => error.message === '--input is not valid JSON')
  const board = projectPath(dest, BOARD_FILE)
  fs.mkdirSync(path.dirname(board), { recursive: true })
  fs.writeFileSync(board, '{"a": tok-12345')
  assert.throws(() => runWord(dest, 'scan', {}, [dest]), SyntaxError)
  const [entry] = readLog(dest)
  assert.equal(entry.error, 'the input could not be parsed')
  assert.ok(!JSON.stringify(readLog(dest)).includes('tok-12345'))
})

test('the outcome of a word is read from the log: applied, refused or unknown', () => {
  const entries = [
    { at: '2026-12-14T10:00:00.000Z', word: 'continue', ok: true },
    { at: '2026-12-14T10:05:00.000Z', word: 'limits', ok: false,
      error: 'the sprint limit is 1 to 100' },
  ]
  const since = '2026-12-14T09:59:00.000Z'
  assert.deepEqual(outcomeOf(entries, { word: 'continue', since }),
    { word: 'continue', outcome: 'applied', at: '2026-12-14T10:00:00.000Z' })
  assert.equal(outcomeOf(entries, { word: 'limits', since }).outcome, 'refused')
  assert.equal(outcomeOf(entries, { word: 'satisfied', since }).outcome, 'unknown')
  assert.equal(outcomeOf(entries, { word: 'continue', since: '2026-12-14T10:01:00.000Z' }).outcome,
    'unknown', 'an older run of the same word does not count')
})

test('a caller refused the same way three times in a row is stuck; one success ends it', () => {
  const refused = (caller, word = 'blocker-note', error = 'no such work') =>
    ({ caller, word, ok: false, error })
  const loop = Array.from({ length: 3 }, () => refused('agent-0a0a0a'))
  assert.deepEqual(stuckCallers(loop), [
    { caller: 'agent-0a0a0a', word: 'blocker-note', error: 'no such work', count: 3 },
  ])
  const mixed = [refused('agent-0a0a0a'), refused('agent-0b0b0b'), refused('agent-0a0a0a'),
    refused('agent-0b0b0b', 'status'), refused('agent-0a0a0a')]
  assert.deepEqual(stuckCallers(mixed).map(s => s.caller), ['agent-0a0a0a'])
  assert.deepEqual(stuckCallers([...loop, { caller: 'agent-0a0a0a', word: 'x', ok: true }]), [])
  assert.deepEqual(stuckCallers([refused('agent-0a0a0a'), refused('agent-0a0a0a', 'other')]), [])
  const differs = [refused('a'), refused('a', 'blocker-note', 'other'), refused('a')]
  assert.deepEqual(stuckCallers(differs), [])
})
