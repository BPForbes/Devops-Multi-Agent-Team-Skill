#!/usr/bin/env node
// The person token: the hook issues one per person word, and the script spends
// it once, within a minute, for the word and arguments it was issued for.
// `issue` also needs the hook's session key (DEVOPS_HOOK_KEY, in the child's
// environment only), registered once per live hook by `register`.
// A second sealed file (hook-key.seen) outlives the key file, so a deleted key
// file is not a free slot while the registering hook is alive.
// This raises the bar; the boundary is the OS user (references/permissions.md):
// code a same-user seat runs (python building the script path, /proc/PID/environ
// of the issue child) defeats the text guards. Not verified here: that the
// engine's process.run honours `env`, and which ppid `register` sees.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { BOARD_FILE, need } from './devops-board.mjs'
import { argOf, isMain } from './devops-main.mjs'
import { projectPath, readJson, withLock } from './devops-store.mjs'

export const TOKEN_FLAG = '--person-token'
export const TOKEN_FILE = path.join(path.dirname(BOARD_FILE), 'person-token.json')
export const TOKEN_TTL_MS = 60000
export const HOOK_KEY_FILE = path.join(path.dirname(BOARD_FILE), 'hook-key.json')
export const HOOK_SEEN_FILE = path.join(path.dirname(BOARD_FILE), 'hook-key.seen')
export const HOOK_KEY_ENV = 'DEVOPS_HOOK_KEY'
const TOKEN_BYTES = 24
const OWNER_ONLY = 0o600

const hashOf = token => crypto.createHash('sha256').update(token).digest('hex')

/**
 * A hash of a word's arguments: the stable JSON of the argument list, without
 * the token flag and its value. Issuing and spending compute it the same way.
 */
export function argsHash(args) {
  const list = args.filter((a, i) => a !== TOKEN_FLAG && args[i - 1] !== TOKEN_FLAG).map(String)
  return hashOf(JSON.stringify(list))
}
const fileOf = dest => projectPath(dest, TOKEN_FILE)
const LOCK_STALE_MS = 5000

const keyFileOf = dest => projectPath(dest, HOOK_KEY_FILE)
const seenFileOf = dest => projectPath(dest, HOOK_SEEN_FILE)
const checkOf = keyHash => hashOf(keyHash)

/** True when the process `pid` is running. */
function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/**
 * The refusal for a registration, or undefined. The key file may be taken over
 * only when its registering process is dead and the tombstone matches it; a
 * key file that vanished while the tombstone's process lives is not a free slot.
 */
function registerRefusal(held, seen) {
  if (held !== null) {
    if (alive(held.pid)) return 'a hook key is already registered'
    return seen !== null && seen.check !== checkOf(held.hash)
      ? 'the hook key file does not match its tombstone' : undefined
  }
  const vanished = seen !== null && alive(seen.pid)
  return vanished ? 'the hook key file vanished while its hook lives' : undefined
}

/**
 * Registers the hook's session key (only its hash is kept, with the hook's
 * process id) and writes the tombstone beside it.
 */
export function registerHookKey(dest, key, { pid = process.ppid } = {}) {
  need(typeof key === 'string' && key.length >= TOKEN_BYTES, 'the hook key is too short')
  const file = keyFileOf(dest)
  withLock(file, () => {
    const seen = readJson(seenFileOf(dest), null)
    const refusal = registerRefusal(readJson(file, null), seen)
    need(refusal === undefined, refusal)
    const hash = hashOf(key)
    writeOwnerOnly(file, `${JSON.stringify({ hash, pid })}\n`)
    const first = seen?.first ?? new Date().toISOString()
    writeOwnerOnly(seenFileOf(dest), `${JSON.stringify({ first, check: checkOf(hash), pid })}\n`)
  }, { staleMs: LOCK_STALE_MS })
}

/** True when `key` is the registered hook key and the tombstone agrees with the key file. */
function hookKeyOk(dest, key) {
  const held = readJson(keyFileOf(dest), null)
  const seen = readJson(seenFileOf(dest), null)
  if (typeof key !== 'string' || key === '' || held === null) return false
  if (seen !== null && seen.check !== checkOf(held.hash)) return false
  const a = Buffer.from(held.hash)
  const b = Buffer.from(hashOf(key))
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

/** Writes the file owner-only from the first byte: a 0600 temp file, then a rename. */
function writeOwnerOnly(file, text) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(TOKEN_BYTES).toString('hex')}.tmp`
  const fd = fs.openSync(tmp, 'wx', OWNER_ONLY)
  try {
    fs.writeSync(fd, text)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, file)
}

/** Reads the token record under the lock and stores what `change` returns, owner-only. */
function changeRecord(file, change) {
  withLock(file, () => writeOwnerOnly(file, `${JSON.stringify(change(readJson(file, null)))}\n`),
    { staleMs: LOCK_STALE_MS })
}

/**
 * Mints a token for the person's next word and stores its hash; any earlier
 * one is void. The token is for `word` and, when `args` (the argument list) is
 * given, for those arguments only. A process bound to a seat cannot
 * mint one: the person is the unbound terminal.
 */
export function issueToken(dest, options = {}) {
  const { now = Date.now(), word = null, args = null, env = process.env } = options
  need((env.DEVOPS_SEAT ?? '') === '', 'a bound seat cannot issue the person token')
  need(hookKeyOk(dest, env[HOOK_KEY_ENV]),
    'only the /devops hook, with its session key, issues a token')
  const token = crypto.randomBytes(TOKEN_BYTES).toString('hex')
  const bound = args === null ? null : argsHash(args)
  changeRecord(fileOf(dest), () => ({
    hash: hashOf(token), expires: now + TOKEN_TTL_MS, word, args: bound,
  }))
  return token
}

/** True when the token was issued for no argument list, or for exactly these `args`. */
const argsMatch = (bound, args) => (bound ?? null) === null
  || (args !== null && bound === argsHash(args))

/**
 * True and the token is spent when `token` is the live one issued for `word`
 * (and for `args`, when it was issued for an argument list). A mismatch
 * refuses and leaves the token live.
 */
export function consumeToken(dest, token, { now, word = null, args = null } = {}) {
  if (typeof token !== 'string' || token === '') return false
  const file = fileOf(dest)
  if (readJson(file, null) === null) return false
  let accepted = false
  changeRecord(file, current => {
    const held = Buffer.from(current?.hash ?? '')
    const given = Buffer.from(hashOf(token))
    const clock = now ?? Date.now()
    accepted = held.length === given.length && crypto.timingSafeEqual(held, given)
      && clock <= current.expires && (current.word ?? null) === word
      && argsMatch(current.args, args)
    return accepted ? null : current
  })
  return accepted
}

/**
 * Whether the command line carries the live person token (it is spent when so).
 * A process bound to a seat, `orchestration` included, is never the person: its
 * token is neither honoured nor spent. Person words are the unbound terminal's.
 */
export function personProof(argv, dest, env = process.env, after = []) {
  if ((env.DEVOPS_SEAT ?? '') !== '') return false
  const args = [...argv.slice(1), ...after]
  return consumeToken(dest, argOf(argv, TOKEN_FLAG), { word: argv[0], args })
}

/** Throws unless the person proved themself; `what` names the refused word. */
export function requireProof(proved, what) {
  if (!proved) {
    throw new Error(`${what} is the person's: it needs the token the /devops hook issues`)
  }
}

function main(argv) {
  const dest = argOf(argv, '--dest')
  const word = argOf(argv, '--word')
  const listed = argOf(argv, '--args')
  const args = listed === undefined ? null : JSON.parse(listed)
  if (argv[0] === 'issue' && dest !== undefined) {
    console.log(issueToken(dest, { word, args }))
    return 0
  }
  if (argv[0] === 'register' && dest !== undefined) {
    registerHookKey(dest, process.env[HOOK_KEY_ENV])
    return 0
  }
  if (argv[0] === 'verify' && dest !== undefined) {
    return consumeToken(dest, argOf(argv, TOKEN_FLAG), { word, args }) ? 0 : 2
  }
  console.error('usage: devops-token register|issue|verify --dest DIR [--word WORD] [--args JSON]'
    + ' [--person-token T]')
  return 2
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`devops-token: ${error.message}`)
    process.exitCode = 2
  }
}
