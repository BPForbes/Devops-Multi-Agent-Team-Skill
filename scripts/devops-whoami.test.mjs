import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { HOOK_KEY_ENV, TOKEN_FILE, issueToken, registerHookKey } from './devops-token.mjs'
import { identityOf, whoami, CLOSURE_CONFIG_KEY } from './devops-whoami.mjs'

const GROUP_WRITE = 0o770
const git = (dest, ...args) => execFileSync('git', ['-C', dest, ...args], { stdio: 'pipe' })

function repo() {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'whoami-'))
  git(dest, 'init', '-q')
  return dest
}

test('the caller is read from DEVOPS_SEAT: seat, orchestration, unbound, invalid', () => {
  const seat = 'agent-0a0b0c'
  assert.deepEqual(identityOf({ DEVOPS_SEAT: seat }), { kind: 'seat', seat })
  assert.equal(identityOf({ DEVOPS_SEAT: 'orchestration' }).kind, 'orchestration')
  assert.equal(identityOf({}).kind, 'unbound')
  assert.equal(identityOf({ DEVOPS_SEAT: '' }).kind, 'unbound')
  assert.equal(identityOf({ DEVOPS_SEAT: 'bob' }).kind, 'invalid')
})

test('the team is reported when set', () => {
  const dest = repo()
  assert.deepEqual(whoami({}, dest).team, { set: false })
  const team = 'team-0a0b0c'
  assert.deepEqual(whoami({ DEVOPS_TEAM: team }, dest).team, { set: true, value: team })
})

test('the token file is reported by mode only, never its content', () => {
  const dest = repo()
  assert.equal(whoami({}, dest).token.exists, false)
  const key = 'k'.repeat(48)
  registerHookKey(dest, key, { pid: process.pid })
  const token = issueToken(dest, { env: { [HOOK_KEY_ENV]: key } })
  const facts = whoami({}, dest)
  assert.equal(facts.token.exists, true)
  assert.ok(!JSON.stringify(facts).includes(token))
  const hash = JSON.parse(fs.readFileSync(path.join(dest, TOKEN_FILE), 'utf8')).hash
  assert.ok(!JSON.stringify(facts).includes(hash))
  if (process.platform === 'win32') return
  assert.equal(facts.token.groupOrOtherAccess, false)
  fs.chmodSync(path.join(dest, TOKEN_FILE), 0o644)
  assert.equal(whoami({}, dest).token.groupOrOtherAccess, true)
})

test('the three devops git config values are shown with the file they come from', () => {
  const dest = repo()
  assert.equal(whoami({}, dest).config['devops.closure'].value, null)
  git(dest, 'config', 'devops.publication', 'feat/x')
  git(dest, 'config', CLOSURE_CONFIG_KEY, 'bugs-evidenced')
  const { config } = whoami({}, dest)
  assert.equal(config['devops.publication'].value, 'feat/x')
  assert.equal(config['devops.closure'].value, 'bugs-evidenced')
  assert.ok(config['devops.closure'].origin.endsWith(path.join('.git', 'config')))
  assert.equal(config['devops.pushScope'].value, null)
})

test('a config file or .devops writable by group or other raises a warning', {
  skip: process.platform === 'win32',
}, () => {
  const dest = repo()
  fs.mkdirSync(path.join(dest, '.devops'))
  fs.chmodSync(path.join(dest, '.devops'), 0o755)
  fs.chmodSync(path.join(dest, '.git', 'config'), 0o644)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'))
  assert.deepEqual(whoami({ HOME: home }, dest).warnings, [])
  fs.chmodSync(path.join(dest, '.devops'), GROUP_WRITE)
  fs.chmodSync(path.join(dest, '.git', 'config'), 0o666)
  const warnings = whoami({ HOME: home }, dest).warnings
  assert.equal(warnings.length, 2)
  assert.ok(warnings.some(w => w.includes('.devops')))
  assert.ok(warnings.some(w => w.includes('config')))
})

test('each sealed path says whether it exists and whether this process may write it', () => {
  const dest = repo()
  const sealed = whoami({}, dest).sealed
  const config = sealed.find(f => f.path.endsWith(path.join('.git', 'config')))
  assert.equal(config.exists, true)
  assert.equal(config.writable, true)
  const board = sealed.find(f => f.path.endsWith('board.json'))
  assert.deepEqual(board, { path: board.path, exists: false })
  assert.ok(sealed.some(f => f.path === '.devops'))
})

test('whoami changes nothing', () => {
  const dest = repo()
  const before = git(dest, 'status', '--short').toString() + fs.readdirSync(dest).join()
  whoami({ DEVOPS_SEAT: 'agent-0a0b0c' }, dest)
  assert.equal(git(dest, 'status', '--short').toString() + fs.readdirSync(dest).join(), before)
})

test('a folder that is not a repository still answers, saying what it cannot know', () => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'plain-'))
  const facts = whoami({}, dest)
  assert.equal(facts.config['devops.publication'].value, null)
  assert.ok(facts.unverified.every(line => line.includes('(unverified)')))
})

test('every sealed file the diagnostic lists is one the hook guard refuses to a seat', async t => {
  // Plain Node cannot load the hooks' .ts files or their extensionless
  // imports; hooks/guard.test.ts holds the same file list for the plugin
  // runner.
  const guard = await import('../hooks/guard.ts').catch(e => e)
  const unloadable = ['ERR_UNKNOWN_FILE_EXTENSION', 'ERR_MODULE_NOT_FOUND']
  if (unloadable.includes(guard.code)) return t.skip('this Node cannot load the hook files')
  const { isProtectedPath } = guard
  const { SEALED_FILES } = await import('./devops-whoami.mjs')
  for (const file of SEALED_FILES) {
    assert.equal(isProtectedPath(file), true, `${file} is protected in hooks/guard.ts`)
  }
  assert.equal(isProtectedPath('devops-skill/thoughts/non-final/push-agent-0a0a0a.json'), false)
  assert.equal(isProtectedPath('.devops/stories/DM-1.md'), false)
})
