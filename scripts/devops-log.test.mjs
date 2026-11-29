import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { LOG_FILE, readLog, recordLog } from './devops-log.mjs'
import { projectPath } from './devops-store.mjs'

function project() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'recent-log-')))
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
