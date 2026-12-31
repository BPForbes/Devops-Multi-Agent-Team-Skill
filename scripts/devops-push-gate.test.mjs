import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { LOOP_FILE, startLoop } from './devops-loop.mjs'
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
  assert.deepEqual(JSON.parse(run.stdout), { permission: 'allow' })
})

test('the hook allows a push when the project has no loop', () => {
  const run = spawnSync(process.execPath, [SCRIPT, 'hook'], {
    input: JSON.stringify({ command: 'git push origin HEAD', cwd: process.cwd() }),
    encoding: 'utf8',
  })
  assert.equal(run.status, 0)
  assert.deepEqual(JSON.parse(run.stdout), { permission: 'allow' })
})

test('the hook answers input it cannot read as a hook call, since no output would block', () => {
  for (const input of ['', 'null', '[]', '{"command":7}', '{"cwd":null}', 'git status {']) {
    const run = spawnSync(process.execPath, [SCRIPT, 'hook'], { input, encoding: 'utf8' })
    assert.equal(run.status, 0, `${input}: ${run.stderr}`)
    assert.deepEqual(JSON.parse(run.stdout), { permission: 'allow' }, input)
  }
})

const RED = '2026-12-15T10:00:00Z | npm test | local | 1 | 1 | - | - | open\n'

function write(dir, file, text) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), text)
}

test('a red check refuses the fallback gate too', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devops-gate-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', dir])
  execFileSync('git', ['-C', dir, 'config', 'devops.publication', 'feat/x'])
  write(dir, LOOP_FILE, JSON.stringify(startLoop({ ba: 'agent-0b0b0b', at: '2026-12-15' })))
  write(dir, 'devops-skill/thoughts/non-final/check-ledger.md', RED)
  assert.match(pushRefusal(dir), /the check "npm test" is failing \(open\)/)
  const hook = command => spawnSync(process.execPath, [SCRIPT, 'hook'], {
    input: JSON.stringify({ command, cwd: dir }), encoding: 'utf8',
  })
  const denied = hook('git push origin HEAD')
  assert.equal(denied.status, 2)
  const answer = JSON.parse(denied.stdout)
  assert.equal(answer.permission, 'deny')
  assert.match(answer.user_message, /the check "npm test" is failing/)
  write(dir, LOOP_FILE, '{ broken')
  const broken = hook('git push origin HEAD')
  assert.equal(broken.status, 2, 'a push that cannot be checked is refused')
  assert.equal(JSON.parse(broken.stdout).permission, 'deny')
  assert.equal(JSON.parse(hook('git status').stdout).permission, 'allow')
})
