import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { readLog } from './devops-log.mjs'
import { runWord } from './devops-orchestrate.mjs'

function project() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'recent-log-')))
}

test('a word run is recorded with how it ended, whether it succeeded or failed', () => {
  const dest = project()
  runWord(dest, 'log', {}, { roots: [dest] })
  const asPerson = { roots: [dest], person: true }
  assert.throws(() => runWord(dest, 'publication', { branch: 'bad..name' }, asPerson))
  const [first, second] = readLog(dest)
  assert.equal(first.word, 'log')
  assert.equal(first.ok, true)
  assert.equal(second.word, 'publication')
  assert.equal(second.ok, false)
  assert.match(second.error, /not a valid branch name/)
})

