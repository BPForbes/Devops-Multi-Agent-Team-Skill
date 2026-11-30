import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { readLog } from './devops-log.mjs'
import { callerOf, inputFor } from './devops-orchestrate.mjs'
import { HOOK_KEY_ENV, TOKEN_FLAG, issueToken, registerHookKey } from './devops-token.mjs'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devops-orchestrate.mjs')
const BA = 'agent-0b0b0b'
const OTHER = 'agent-0c0c0c'

test('a seat bound with DEVOPS_SEAT acts only as itself', () => {
  assert.equal(callerOf(undefined, BA), BA)
  assert.equal(callerOf(BA, BA), BA)
  assert.throws(() => callerOf(OTHER, BA), /bound to agent-0b0b0b; it cannot act as agent-0c0c0c/)
})

test('with no seat bound, --as names the seat the person speaks for', () => {
  assert.equal(callerOf(BA, undefined), BA)
  assert.equal(callerOf(BA, ''), BA)
  assert.equal(callerOf(undefined, undefined), undefined)
})

const projectDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'caller-proj-'))

test('the command line takes its caller from the seat or --as, not from an input file', () => {
  const dest = projectDir()
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'caller-')), 'input.json')
  fs.writeFileSync(file, JSON.stringify({ caller: BA, title: 'x' }))
  const argv = ['allocate', '--dest', dest, '--input', file]
  assert.equal(inputFor(argv, {}).input.caller, undefined, 'a caller in the file is ignored')
  assert.equal(inputFor(argv, { DEVOPS_SEAT: OTHER }).input.caller, OTHER)
  assert.throws(() => inputFor([...argv, '--as', BA], { DEVOPS_SEAT: OTHER }), /cannot act as/)
})

const KEY = 'k'.repeat(48)
function issueHooked(dest, options) {
  registerHookKey(dest, KEY, { pid: process.pid })
  return issueToken(dest, { env: { [HOOK_KEY_ENV]: KEY }, ...options })
}

test('a typed --as from an unbound caller is the person\'s: it needs the token', () => {
  const dest = projectDir()
  const argv = ['allocate', '--dest', dest, '--as', BA]
  assert.throws(() => inputFor(argv, {}), /a typed --as needs the person token/)
  const token = issueHooked(dest, { word: 'allocate' })
  const proved = inputFor([...argv, TOKEN_FLAG, token], {})
  assert.equal(proved.input.caller, BA)
  assert.equal(proved.person, true)
})

test('a bound seat, Orchestration included, never spends the person token', () => {
  const dest = projectDir()
  const token = issueHooked(dest, { word: 'allocate' })
  const argv = ['allocate', '--dest', dest, TOKEN_FLAG, token]
  for (const seat of [OTHER, 'orchestration']) {
    assert.equal(inputFor(argv, { DEVOPS_SEAT: seat }).person, false)
  }
  assert.equal(inputFor(argv, {}).person, true, 'the token was not spent by the bound seats')
})

test('a refused command line is written to the recent log with the claimed caller', () => {
  const dest = projectDir()
  const run = () => spawnSync('node', [script, 'allocate', '--dest', dest, '--as', BA],
    { encoding: 'utf8', env: { PATH: process.env.PATH } })
  assert.equal(run().status, 2)
  const [entry] = readLog(dest)
  assert.deepEqual([entry.word, entry.caller, entry.ok], ['allocate', BA, false])
  assert.match(entry.error, /person token/)
})

test('an input file must hold a JSON object', () => {
  const dest = projectDir()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caller-'))
  for (const text of ['null', '"text"', '[1]', '7']) {
    const file = path.join(dir, 'input.json')
    fs.writeFileSync(file, text)
    assert.throws(() => inputFor(['log', '--dest', dest, '--input', file], {}), /JSON object/)
  }
})
