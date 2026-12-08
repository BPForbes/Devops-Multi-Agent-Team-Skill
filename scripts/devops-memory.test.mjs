import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { tempDir } from './devops-test-tmp.mjs'
import { HOOK_KEY_ENV, TOKEN_FLAG, issueToken, registerHookKey } from './devops-token.mjs'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devops-memory.mjs')
const KEY = 'm'.repeat(48)
const CLEAN = { PATH: process.env.PATH, HOME: process.env.HOME }

function repo() {
  const dir = tempDir('memory-cli-', { real: true })
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c',
    'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' })
  git('init', '-q')
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'export const a = 1\n')
  git('add', '.')
  git('commit', '-q', '-m', 'add module a')
  return dir
}

function memory(dir, args, env = {}) {
  const ran = spawnSync('node', [SCRIPT, ...args, '--dest', dir], {
    encoding: 'utf8', env: { ...CLEAN, ...env },
  })
  const json = () => JSON.parse(ran.stdout)
  return { status: ran.status, out: ran.stdout, err: ran.stderr, json }
}

test('record, list and brief work from the command line', () => {
  const dir = repo()
  for (const file of ['src/api/a.js', 'src/api/b.js']) {
    const ran = memory(dir, ['record', '--source', 'lint', '--outcome', 'declined',
      '--rule', 'long-line', '--file', file], { DEVOPS_SEAT: 'agent-aaaaaa' })
    assert.equal(ran.status, 0, ran.err)
    assert.equal(ran.json().entry.who, 'agent-aaaaaa')
  }
  assert.equal(memory(dir, ['list', '--source', 'lint']).json().length, 2)
  const brief = memory(dir, ['brief', '--role', 'coder']).json().text
  assert.match(brief, /lint long-line in src\/api: 2x/)
  assert.deepEqual(memory(dir, ['validate']).json(), { problems: [] })
})

test('a bad entry fails with the problem and stores nothing', () => {
  const dir = repo()
  const ran = memory(dir, ['record', '--source', 'robot', '--outcome', 'fixed'])
  assert.equal(ran.status, 2)
  assert.match(ran.err, /feedback: source must be one of: reviewer/)
  assert.deepEqual(memory(dir, ['list']).json(), [])
})

test('learn records HEAD with its provenance; forget removes it; no index is no problem', () => {
  const dir = repo()
  const ran = memory(dir, ['learn', '--seat', 'agent-bbbbbb', '--kind', 'module'])
  assert.equal(ran.status, 0, ran.err)
  const { learned } = ran.json()
  assert.equal(learned.seat, 'agent-bbbbbb')
  assert.equal(learned.summary, 'add module a')
  assert.deepEqual(learned.files, ['src/a.js'])
  assert.match(learned.commit, /^[0-9a-f]{40}$/)
  assert.equal(memory(dir, ['learned']).json().length, 1)
  const refused = memory(dir, ['forget', learned.id])
  assert.equal(refused.status, 2, 'forgetting is the person\'s word')
  assert.match(refused.err, /needs the token/)
  assert.equal(memory(dir, ['learned']).json().length, 1)
  registerHookKey(dir, KEY, { pid: process.pid })
  const token = issueToken(dir, {
    env: { [HOOK_KEY_ENV]: KEY }, word: 'forget', args: [learned.id, '--dest', dir],
  })
  assert.equal(memory(dir, ['forget', learned.id, TOKEN_FLAG, token]).json().removed, true)
  assert.deepEqual(memory(dir, ['learned']).json(), [])
  assert.equal(memory(dir, ['touch']).status, 0)
})

test('an override is the person\'s: without the hook\'s token it is refused', () => {
  const dir = repo()
  const ran = memory(dir, ['override', '--reason', 'ship it'])
  assert.equal(ran.status, 2)
  assert.match(ran.err, /needs the token the \/devops hook issues/)
  const seat = memory(dir, ['override', '--reason', 'ship it', TOKEN_FLAG, 'forged'],
    { DEVOPS_SEAT: 'agent-aaaaaa' })
  assert.equal(seat.status, 2)
  assert.deepEqual(memory(dir, ['list']).json(), [])
})

test('with the token the hook issued, the override is logged as attested', () => {
  const dir = repo()
  registerHookKey(dir, KEY, { pid: process.pid })
  const args = ['--reason', 'ship it', '--case', 'cache', '--approach', 'skip cache']
  const token = issueToken(dir, {
    env: { [HOOK_KEY_ENV]: KEY }, word: 'override', args: [...args, '--dest', dir],
  })
  const ran = memory(dir, ['override', ...args, TOKEN_FLAG, token])
  assert.equal(ran.status, 0, ran.err)
  const { entry } = ran.json()
  assert.deepEqual([entry.who, entry.attested, entry.outcome], ['person', true, 'override'])
  assert.equal(memory(dir, ['rejected', '--case', 'cache']).json().length, 1)
  const again = memory(dir, ['override', ...args, TOKEN_FLAG, token])
  assert.equal(again.status, 2, 'a token is spent once')
})

test('record-lint stores one declined entry per finding and reports raised flags', () => {
  const dir = repo()
  fs.mkdirSync(path.join(dir, '.devops'))
  fs.writeFileSync(path.join(dir, '.devops', 'standards.json'),
    JSON.stringify({ schemaVersion: 1, memory: { falsePositiveMin: 1 } }))
  const rows = [{ rule: 'long-line', file: 'a.js', finding: 'too long' }, { file: 'b.js' }]
  const ran = memory(dir, ['record-lint', '--findings', JSON.stringify(rows)])
  assert.equal(ran.status, 0, ran.err)
  assert.equal(ran.json().recorded, 2)
  assert.deepEqual(memory(dir, ['list']).json().map(e => e.outcome), ['declined', 'declined'])
  memory(dir, ['record', '--source', 'lint', '--outcome', 'declined', '--rule', 'long-line',
    '--false-positive'])
  assert.equal(memory(dir, ['flags']).json()[0].rule, 'long-line')
})

test('learn and touch read the pushed commit from --repo when the checkout is elsewhere', () => {
  const project = tempDir('memory-root-', { real: true })
  const checkout = repo()
  const ran = memory(project, ['learn', '--repo', checkout])
  assert.equal(ran.status, 0, ran.err)
  assert.equal(ran.json().learned.summary, 'add module a')
  assert.equal(memory(project, ['touch', '--repo', checkout]).status, 0)
})
