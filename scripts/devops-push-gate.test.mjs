import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { pushRefusal } from './devops-push-gate.mjs'

const SCRIPT = fileURLToPath(new URL('./devops-push-gate.mjs', import.meta.url))

test('pushRefusal allows a project with no loop', () => {
  assert.equal(pushRefusal(process.cwd()), undefined)
})

test('the hook allows a command that is not a push', () => {
  const run = spawnSync(process.execPath, [SCRIPT, 'hook'], {
    input: JSON.stringify({ command: 'git status' }), encoding: 'utf8',
  })
  assert.equal(run.status, 0)
})

test('the hook allows a push when the project has no loop', () => {
  const run = spawnSync(process.execPath, [SCRIPT, 'hook'], {
    input: JSON.stringify({ command: 'git push origin HEAD', cwd: process.cwd() }),
    encoding: 'utf8',
  })
  assert.equal(run.status, 0)
})
