#!/usr/bin/env node
// The person token: the hook issues one per person word and passes it as
// `--person-token`; the script spends it once, within a minute. Only the hash
// is stored. It proves "typed through the hook", not "is the person": a shell
// of the same OS user can read the file and the argument or run `issue`.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { BOARD_FILE, need } from './devops-board.mjs'
import { argOf, isMain } from './devops-main.mjs'
import { projectPath, readJson, withLock } from './devops-store.mjs'

export const TOKEN_FLAG = '--person-token'
export const TOKEN_FILE = path.join(path.dirname(BOARD_FILE), 'person-token.json')
export const TOKEN_TTL_MS = 60000
const TOKEN_BYTES = 24
const OWNER_ONLY = 0o600

/** Whether a word needs the person: the permission table's own answer (devops-permissions.mjs). */
export { needsPerson as requiresPerson } from './devops-permissions.mjs'

const hashOf = token => crypto.createHash('sha256').update(token).digest('hex')
const fileOf = dest => projectPath(dest, TOKEN_FILE)
const LOCK_STALE_MS = 5000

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
 * one is void. The token is for `word` only. A process bound to a seat cannot
 * mint one: the person is the unbound terminal.
 */
export function issueToken(dest, { now = Date.now(), word = null, env = process.env } = {}) {
  need((env.DEVOPS_SEAT ?? '') === '', 'a bound seat cannot issue the person token')
  const token = crypto.randomBytes(TOKEN_BYTES).toString('hex')
  changeRecord(fileOf(dest), () => ({ hash: hashOf(token), expires: now + TOKEN_TTL_MS, word }))
  return token
}

/** True and the token is spent when `token` is the live one issued for `word`. */
export function consumeToken(dest, token, { now = Date.now(), word = null } = {}) {
  if (typeof token !== 'string' || token === '') return false
  const file = fileOf(dest)
  if (readJson(file, null) === null) return false
  let accepted = false
  changeRecord(file, current => {
    const held = Buffer.from(current?.hash ?? '')
    const given = Buffer.from(hashOf(token))
    accepted = held.length === given.length && crypto.timingSafeEqual(held, given)
      && now <= current.expires && (current.word ?? null) === word
    return accepted ? null : current
  })
  return accepted
}

/**
 * Whether the command line carries the live person token (it is spent when so).
 * A process bound to a seat, `orchestration` included, is never the person: its
 * token is neither honoured nor spent. Person words are the unbound terminal's.
 */
export function personProof(argv, dest, env = process.env) {
  if ((env.DEVOPS_SEAT ?? '') !== '') return false
  return consumeToken(dest, argOf(argv, TOKEN_FLAG), { word: argv[0] })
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
  if (argv[0] === 'issue' && dest !== undefined) {
    console.log(issueToken(dest, { word }))
    return 0
  }
  if (argv[0] === 'verify' && dest !== undefined) {
    return consumeToken(dest, argOf(argv, TOKEN_FLAG), { word }) ? 0 : 2
  }
  console.error('usage: devops-token issue|verify --dest DIR [--word WORD] [--person-token T]')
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
