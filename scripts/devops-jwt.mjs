// Seat tokens are JWTs signed with HS256 by a key only this machine holds. The
// key file is owner-only and sealed by the hooks; a token is never stored.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { projectPath, withLock } from './devops-store.mjs'

export const KEY_FILE = path.join('devops-skill', 'thoughts', 'non-final', 'seat-key.json')
const OWNER_ONLY = 0o600
const KEY_BYTES = 32
const JWT_PARTS = 3
const MS_PER_SECOND = 1000
const HEADER = Object.freeze({ alg: 'HS256', typ: 'JWT' })

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')

const hmac = (key, text) => crypto.createHmac('sha256', key).update(text).digest('base64url')

/** True when the two strings match, compared in constant time. */
export function sameText(a, b) {
  const [left, right] = [Buffer.from(String(a)), Buffer.from(String(b))]
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}

/** The signature of `text` under `key`. */
export const sign = (key, text) => hmac(key, text)

const storedKey = file => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).key
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw error
  }
}

/** The project's signing key, made on first use when `create` is set. */
export function sealKey(dest, { create = false } = {}) {
  const file = projectPath(dest, KEY_FILE)
  if (!create) return storedKey(file)
  return withLock(file, () => {
    const found = storedKey(file)
    if (found !== undefined) return found
    const key = crypto.randomBytes(KEY_BYTES).toString('base64url')
    fs.writeFileSync(file, `${JSON.stringify({ key })}\n`, { mode: OWNER_ONLY, flag: 'wx' })
    return key
  })
}

export function signJwt(claims, key) {
  const body = `${encode(HEADER)}.${encode(claims)}`
  return `${body}.${hmac(key, body)}`
}

const decode = part => {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
  } catch {
    throw new Error('the seat token is not readable')
  }
}

/** The claims of a token signed with `key` under HS256 and not expired. */
export function readJwt(token, key, { now = Date.now() } = {}) {
  const parts = typeof token === 'string' ? token.split('.') : []
  if (parts.length !== JWT_PARTS) throw new Error('the seat token is not a JWT')
  const [head, payload, signature] = parts
  if (decode(head).alg !== HEADER.alg) throw new Error('the seat token must be HS256')
  if (key === undefined || !sameText(signature, hmac(key, `${head}.${payload}`))) {
    throw new Error('the seat token signature does not verify')
  }
  const claims = decode(payload)
  if (!(claims.exp * MS_PER_SECOND > now)) throw new Error('the seat token has expired')
  return claims
}
