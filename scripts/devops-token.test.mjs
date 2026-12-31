import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { tempDir } from './devops-test-tmp.mjs'
import { VERBS, needsPerson, verbOf } from './devops-permissions.mjs'
import {
  HOOK_KEY_ENV, HOOK_KEY_FILE, HOOK_SEEN_FILE, TOKEN_FILE, TOKEN_FLAG, TOKEN_TTL_MS,
  consumeToken, issueToken,
  personProof, registerHookKey, requireProof,
} from './devops-token.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(here, 'devops-token.mjs')
const GROUP_AND_OTHER_BITS = 0o100
const START = 1000
const tmp = () => tempDir('token-')
const KEY = 'k'.repeat(48)
const HOOK_ENV = { [HOOK_KEY_ENV]: KEY }
/** Registers the session key for `dest` once; a second registration by a live hook is refused. */
function keyed(dest) {
  if (!fs.existsSync(path.join(dest, HOOK_KEY_FILE))) {
    registerHookKey(dest, KEY, { pid: process.pid })
  }
}
const issue = (dest, options = {}) => {
  keyed(dest)
  return issueToken(dest, { env: HOOK_ENV, ...options })
}
const CLEAN_ENV = { PATH: process.env.PATH }

test('a token works once', () => {
  const dest = tmp()
  const token = issue(dest)
  assert.equal(consumeToken(dest, token), true)
  assert.equal(consumeToken(dest, token), false)
})

test('a wrong, empty or missing token is refused and does not spend the live one', () => {
  const dest = tmp()
  assert.equal(consumeToken(dest, 'x'), false)
  const token = issue(dest)
  for (const bad of [undefined, '', 'nope', token.slice(1), 7]) {
    assert.equal(consumeToken(dest, bad), false)
  }
  assert.equal(consumeToken(dest, token), true)
})

test('a token expires', () => {
  const dest = tmp()
  const token = issue(dest, { now: START })
  assert.equal(consumeToken(dest, token, { now: START + TOKEN_TTL_MS + 1 }), false)
})

test('a new token voids the earlier one', () => {
  const dest = tmp()
  const first = issue(dest)
  const second = issue(dest)
  assert.equal(consumeToken(dest, first), false)
  assert.equal(consumeToken(dest, second), true)
})

test('only the hash is stored, and the file is the owner only', () => {
  const dest = tmp()
  const token = issue(dest)
  const file = path.join(dest, TOKEN_FILE)
  assert.ok(!fs.readFileSync(file, 'utf8').includes(token))
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(file).mode % GROUP_AND_OTHER_BITS, 0)
  }
})

test('the command line carries the token as --person-token', () => {
  const dest = tmp()
  const token = issue(dest, { word: 'vision' })
  assert.equal(personProof(['vision', TOKEN_FLAG, 'bad'], dest, {}), false)
  assert.equal(personProof(['vision', TOKEN_FLAG, token], dest, {}), true)
  assert.throws(() => requireProof(false, 'satisfied'), /the person's/)
  assert.doesNotThrow(() => requireProof(true, 'satisfied'))
})

test('person-only is the permission table: client alone, setting forms only when set', () => {
  for (const word of ['vision', 'answer', 'satisfied', 'continue', 'publish-approve']) {
    assert.equal(needsPerson(word, {}), true)
  }
  assert.equal(needsPerson('closure', {}), false)
  assert.equal(needsPerson('closure', { level: 'bugs-evidenced' }), true)
  assert.equal(needsPerson('publication', {}), false)
  assert.equal(needsPerson('publication', { branch: 'x' }), true)
  assert.equal(needsPerson('messages', {}), false)
  assert.equal(needsPerson('messages', { action: 'batches' }), true)
  assert.equal(needsPerson('hours', {}), false)
  assert.equal(needsPerson('no-such-word', {}), false)
})

test('every setting form the table names is a row of the table', () => {
  const setting = [['publication', { branch: 'x' }], ['push-scope', { scope: 'x' }],
    ['documents', { request: true }], ['messages', { action: 'batches' }],
    ['closure', { level: 'all' }]]
  for (const [word, input] of setting) {
    assert.ok(VERBS[verbOf(word, input)] !== undefined, `${verbOf(word, input)} has a row`)
  }
})

/** The hook's `const NAME = new Set([...])` words. */
function hookSet(name) {
  const text = fs.readFileSync(path.join(here, '..', 'hooks', 'register.ts'), 'utf8')
  const body = text.match(new RegExp(`const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\)`))[1]
  return new Set([...body.matchAll(/'([a-z-]+)'/g)].map(m => m[1]))
}

test('the hook PERSON_WORDS equal the client-only words of the permission table', () => {
  const derived = new Set(Object.entries(VERBS)
    .filter(([name, { who }]) => !name.startsWith('chain.') && !name.includes('_')
      && who.join() === 'client')
    .map(([name]) => name.replace(/\.(set|request)$/, '')))
  assert.deepEqual([...hookSet('PERSON_WORDS')].sort(), [...derived].sort())
  const wholeWord = hookSet('HUMAN_ONLY_WORDS')
  for (const word of derived) {
    const setterOnly = word === 'closure' || word === 'strictness'
    if (!setterOnly) assert.ok(wholeWord.has(word), `${word} is person-only in the hook`)
  }
})

const cli = (args, env = { ...CLEAN_ENV, ...HOOK_ENV }) => {
  keyed(args[args.indexOf('--dest') + 1])
  return spawnSync('node', [script, ...args], { env, encoding: 'utf8' })
}

test('the command line issues and verifies, for the word it was issued for', () => {
  const dest = tmp()
  const token = cli(['issue', '--dest', dest, '--word', 'vision']).stdout.trim()
  assert.equal(cli(['verify', '--dest', dest, '--word', 'vision', TOKEN_FLAG, 'bad']).status, 2)
  assert.equal(cli(['verify', '--dest', dest, '--word', 'answer', TOKEN_FLAG, token]).status, 2)
  assert.equal(cli(['verify', '--dest', dest, '--word', 'vision', TOKEN_FLAG, token]).status, 0)
  assert.equal(cli(['verify', '--dest', dest, '--word', 'vision', TOKEN_FLAG, token]).status, 2)
})

test('issue refuses for any bound seat, orchestration included', () => {
  const dest = tmp()
  for (const seat of ['agent-0a0b0c', 'orchestration']) {
    const ran = cli(['issue', '--dest', dest], { ...CLEAN_ENV, DEVOPS_SEAT: seat })
    assert.equal(ran.status, 2)
    assert.equal(ran.stdout, '')
    assert.match(ran.stderr, /bound seat cannot issue/)
  }
  assert.equal(fs.existsSync(path.join(dest, TOKEN_FILE)), false)
  assert.throws(() => issueToken(dest, { env: { DEVOPS_SEAT: 'orchestration' } }), /bound seat/)
})

test('a token works only for the word it was issued for, and the miss does not spend it', () => {
  const dest = tmp()
  const token = issue(dest, { word: 'satisfied' })
  assert.equal(consumeToken(dest, token, { word: 'continue' }), false)
  assert.equal(consumeToken(dest, token), false)
  assert.equal(consumeToken(dest, token, { word: 'satisfied' }), true)
})

test('the lifetime is 60 seconds: one second inside is accepted, past it refused', () => {
  const dest = tmp()
  const SECOND = 1000
  const LIFETIME = 60 * SECOND
  assert.equal(TOKEN_TTL_MS, LIFETIME)
  const token = issue(dest, { now: START })
  assert.equal(consumeToken(dest, token, { now: START + LIFETIME + SECOND }), false)
  const again = issue(dest, { now: START })
  assert.equal(consumeToken(dest, again, { now: START + LIFETIME - SECOND }), true)
  const edge = issue(dest, { now: START })
  assert.equal(consumeToken(dest, edge, { now: START + LIFETIME }), true)
})

test('a token that differs only in its last character is refused and not spent', () => {
  const dest = tmp()
  const token = issue(dest)
  const last = token.at(-1) === '0' ? '1' : '0'
  assert.equal(consumeToken(dest, `${token.slice(0, -1)}${last}`), false)
  assert.equal(consumeToken(dest, token), true)
})

test('the file is owner-only from creation, whatever the umask', () => {
  const dest = tmp()
  const before = process.umask(0)
  try {
    issue(dest)
    const file = path.join(dest, TOKEN_FILE)
    assert.ok(fs.existsSync(file))
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(file).mode % 0o1000, 0o600)
      consumeToken(dest, 'wrong')
      assert.equal(fs.statSync(file).mode % 0o1000, 0o600)
    }
  } finally {
    process.umask(before)
  }
})

test('a stale lock from a dead writer is taken over', () => {
  const dest = tmp()
  const lock = `${path.join(dest, TOKEN_FILE)}.lock`
  fs.mkdirSync(path.dirname(lock), { recursive: true })
  const DEAD_PID = 2 ** 22 + 12345
  fs.writeFileSync(lock, JSON.stringify({ pid: DEAD_PID, at: Date.now() - 60000 }))
  const token = issue(dest)
  assert.equal(consumeToken(dest, token), true)
  assert.equal(fs.existsSync(lock), false)
})

test('a bound seat is never the person and does not spend the token', () => {
  const dest = tmp()
  const token = issue(dest, { word: 'vision' })
  const argv = ['vision', TOKEN_FLAG, token]
  assert.equal(personProof(argv, dest, { DEVOPS_SEAT: 'agent-0a0b0c' }), false)
  assert.equal(personProof(argv, dest, { DEVOPS_SEAT: 'orchestration' }), false)
  assert.equal(personProof(argv, dest, { DEVOPS_SEAT: '' }), true)
})

test('a refused token leaves the file owner-only', () => {
  const dest = tmp()
  issue(dest)
  consumeToken(dest, 'wrong')
  if (process.platform === 'win32') return
  assert.equal(fs.statSync(path.join(dest, TOKEN_FILE)).mode % GROUP_AND_OTHER_BITS, 0)
})

test('a token issued for one argument list is refused for another and stays live', () => {
  const dest = tmp()
  const token = issue(dest, { word: 'closure', args: ['all'] })
  assert.equal(consumeToken(dest, token, { word: 'closure', args: ['all-but-risky'] }), false)
  assert.equal(consumeToken(dest, token, { word: 'closure' }), false, 'no arguments at all')
  assert.equal(consumeToken(dest, token, { word: 'closure', args: ['all'] }), true)
  assert.equal(consumeToken(dest, token, { word: 'closure', args: ['all'] }), false, 'once')
})

test('personProof binds the argument list without the token flag, and the text after --', () => {
  const dest = tmp()
  const token = issue(dest, { word: 'closure', args: ['--dest', dest, 'all'] })
  const argv = level => ['closure', '--dest', dest, level, TOKEN_FLAG, token]
  assert.equal(personProof(argv('all-but-risky'), dest, {}), false)
  assert.equal(personProof(argv('all'), dest, {}), true)
  const later = issue(dest, { word: 'say', args: ['--dest', dest, 'hello'] })
  const say = ['say', '--dest', dest, TOKEN_FLAG, later]
  assert.equal(personProof(say, dest, {}, ['bye']), false)
  assert.equal(personProof(say, dest, {}, ['hello']), true)
})

test('issue fails closed without the registered session key', () => {
  const dest = tmp()
  assert.throws(() => issueToken(dest, { env: HOOK_ENV }), /session key/, 'nothing registered')
  registerHookKey(dest, KEY, { pid: process.pid })
  assert.throws(() => issueToken(dest, { env: {} }), /session key/, 'no key given')
  assert.throws(() => issueToken(dest, { env: { [HOOK_KEY_ENV]: 'x'.repeat(48) } }), /session key/)
  assert.equal(fs.existsSync(path.join(dest, TOKEN_FILE)), false)
  assert.equal(typeof issueToken(dest, { env: HOOK_ENV }), 'string')
})

test('a second registration is refused while the first hook lives, allowed once it is gone', () => {
  const dest = tmp()
  registerHookKey(dest, KEY, { pid: process.pid })
  assert.throws(() => registerHookKey(dest, 'z'.repeat(48), { pid: process.pid }), /already/)
  const file = path.join(dest, HOOK_KEY_FILE)
  const held = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...held, pid: 2 ** 22 + 12345 }))
  registerHookKey(dest, 'z'.repeat(48), { pid: process.pid })
  assert.throws(() => issueToken(dest, { env: HOOK_ENV }), /session key/, 'the old key is void')
  assert.ok(!fs.readFileSync(file, 'utf8').includes('z'.repeat(48)), 'only the hash is kept')
})

test('the command line registers from the environment and refuses a short key', () => {
  const dest = tmp()
  const ran = spawnSync('node', [script, 'register', '--dest', dest],
    { env: { ...CLEAN_ENV, ...HOOK_ENV }, encoding: 'utf8' })
  assert.equal(ran.status, 0, ran.stderr)
  const short = spawnSync('node', [script, 'register', '--dest', tmp()],
    { env: { ...CLEAN_ENV, [HOOK_KEY_ENV]: 'short' }, encoding: 'utf8' })
  assert.equal(short.status, 2)
})

test('a deleted key file is no free slot while the hook that registered it lives', () => {
  const dest = tmp()
  registerHookKey(dest, KEY, { pid: process.pid })
  fs.rmSync(path.join(dest, HOOK_KEY_FILE))
  assert.throws(() => registerHookKey(dest, 'z'.repeat(48), { pid: process.pid }), /vanished/)
  assert.throws(() => issueToken(dest, { env: HOOK_ENV }), /session key/)
})

test('after the hook is gone a vanished key file can be registered again', () => {
  const dest = tmp()
  registerHookKey(dest, KEY, { pid: process.pid })
  fs.rmSync(path.join(dest, HOOK_KEY_FILE))
  const seen = path.join(dest, HOOK_SEEN_FILE)
  const held = JSON.parse(fs.readFileSync(seen, 'utf8'))
  fs.writeFileSync(seen, JSON.stringify({ ...held, pid: 2 ** 22 + 12345 }))
  registerHookKey(dest, 'z'.repeat(48), { pid: process.pid })
  assert.equal(JSON.parse(fs.readFileSync(seen, 'utf8')).first, held.first, 'the first time stays')
})

test('a key file that does not match its tombstone is refused for register and issue', () => {
  const dest = tmp()
  registerHookKey(dest, KEY, { pid: process.pid })
  const file = path.join(dest, HOOK_KEY_FILE)
  const forged = { hash: 'f'.repeat(64), pid: 2 ** 22 + 12345 }
  fs.writeFileSync(file, JSON.stringify(forged))
  assert.throws(() => registerHookKey(dest, 'z'.repeat(48), { pid: process.pid }), /tombstone/)
  assert.throws(() => issueToken(dest, { env: HOOK_ENV }), /session key/)
})

test('a key file without its tombstone cannot issue a token', () => {
  const dest = tmp()
  registerHookKey(dest, KEY, { pid: process.pid })
  fs.rmSync(path.join(dest, HOOK_SEEN_FILE))
  assert.throws(() => issueToken(dest, { env: HOOK_ENV }), /session key/)
})

test('a failed tombstone write keeps the previous key so registration can be retried', () => {
  const dest = tmp()
  const dead = 2 ** 22 + 12345
  registerHookKey(dest, KEY, { pid: dead })
  const seen = path.join(dest, HOOK_SEEN_FILE)
  const file = path.join(dest, HOOK_KEY_FILE)
  const before = fs.readFileSync(file, 'utf8')
  fs.rmSync(seen)
  fs.mkdirSync(seen)
  assert.throws(() => registerHookKey(dest, 'z'.repeat(48), { pid: dead }))
  assert.equal(fs.readFileSync(file, 'utf8'), before)
  fs.rmSync(seen, { recursive: true })
  registerHookKey(dest, 'z'.repeat(48), { pid: process.pid })
  assert.equal(issueToken(dest, { env: { [HOOK_KEY_ENV]: 'z'.repeat(48) } }).length > 0, true)
})

const OTHER_KEY = 'o'.repeat(48)
const OTHER_ENV = { [HOOK_KEY_ENV]: OTHER_KEY }

test('a reloaded hook that keeps its key registers again and still issues for push-ok', () => {
  const dest = tmp()
  registerHookKey(dest, KEY, { pid: process.pid })
  registerHookKey(dest, KEY, { pid: process.pid })
  const token = issueToken(dest, { env: HOOK_ENV, word: 'push-ok', args: ['r'] })
  assert.equal(consumeToken(dest, token, { word: 'push-ok', args: ['r'] }), true)
})

test('a vanished key file is restored by the hook that holds its key, and only by it', () => {
  const dest = tmp()
  registerHookKey(dest, KEY, { pid: process.pid })
  fs.rmSync(path.join(dest, HOOK_KEY_FILE))
  assert.throws(() => registerHookKey(dest, OTHER_KEY, { pid: process.pid }), /vanished/)
  registerHookKey(dest, KEY, { pid: process.pid })
  assert.equal(typeof issueToken(dest, { env: HOOK_ENV }), 'string')
})

test('an agent with a key of its own cannot take the slot or issue while the hook lives', () => {
  const dest = tmp()
  registerHookKey(dest, KEY, { pid: process.pid })
  assert.throws(() => registerHookKey(dest, OTHER_KEY, { pid: process.pid }), /already/)
  assert.throws(() => issueToken(dest, { env: OTHER_ENV }), /session key/)
  assert.equal(typeof issueToken(dest, { env: HOOK_ENV }), 'string', 'the hook is unaffected')
})

/** The state files as text, to show a command left them alone. */
const slotText = dest => [HOOK_KEY_FILE, HOOK_SEEN_FILE]
  .map(name => fs.readFileSync(path.join(dest, name), 'utf8'))

const TERMINAL = spawnSync('script', ['--version'], { encoding: 'utf8' })
const NO_TERMINAL = TERMINAL.stdout?.includes('util-linux') ? false : 'no util-linux script'

test('a program with a terminal of its own cannot free the hook key', { skip: NO_TERMINAL }, () => {
  const dest = tmp()
  registerHookKey(dest, KEY, { pid: process.pid })
  const before = slotText(dest)
  spawnSync('script', ['-qec', `node '${script}' reset --dest '${dest}'`, '/dev/null'],
    { env: CLEAN_ENV, encoding: 'utf8' })
  assert.deepEqual(slotText(dest), before, 'the slot is untouched')
  assert.throws(() => registerHookKey(dest, OTHER_KEY, { pid: process.pid }), /already/)
  assert.throws(() => issueToken(dest, { env: OTHER_ENV, word: 'push-ok' }), /session key/)
  assert.equal(typeof issueToken(dest, { env: HOOK_ENV }), 'string', 'the hook is unaffected')
})

test('no command frees the hook key: reset is not a word of the script', () => {
  const dest = tmp()
  registerHookKey(dest, KEY, { pid: process.pid })
  const ran = spawnSync('node', [script, 'reset', '--dest', dest],
    { env: CLEAN_ENV, encoding: 'utf8' })
  assert.equal(ran.status, 2)
  assert.match(ran.stderr, /^usage: devops-token register\|issue\|verify --dest/)
})

test('the slot frees itself when the session that holds it ends', () => {
  const dest = tmp()
  const gone = spawnSync('node', ['-e', '0']).pid
  registerHookKey(dest, KEY, { pid: gone })
  const live = issueToken(dest, { env: HOOK_ENV, word: 'push-ok' })
  registerHookKey(dest, OTHER_KEY, { pid: process.pid })
  assert.throws(() => issueToken(dest, { env: HOOK_ENV }), /session key/, 'the old key is void')
  const token = issueToken(dest, { env: OTHER_ENV, word: 'push-ok' })
  assert.equal(consumeToken(dest, live, { word: 'push-ok' }), false, 'the old token is void')
  assert.equal(consumeToken(dest, token, { word: 'push-ok' }), true)
})
