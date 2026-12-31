// Seat tokens are JWTs signed with Ed25519. Each token has its own key pair:
// the board keeps the public half and the private half is dropped at once, so
// nothing on disk can make a token. The change log has a separate HMAC key.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { projectPath, withLock } from './devops-store.mjs'

export const KEY_FILE = path.join('devops-skill', 'thoughts', 'non-final', 'seat-key.json')
const OWNER_ONLY = 0o600
const KEY_BYTES = 32
const JWT_PARTS = 3
const MS_PER_SECOND = 1000
const HEADER = Object.freeze({ alg: 'EdDSA', typ: 'JWT' })
const PUBLIC_FORM = Object.freeze({ type: 'spki', format: 'der' })

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')

const hmac = (key, text) => crypto.createHmac('sha256', key).update(text).digest('base64url')

/** True when the two strings match, compared in constant time. */
export function sameText(a, b) {
  const [left, right] = [Buffer.from(String(a)), Buffer.from(String(b))]
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}

/** The change log's signature of `text` under `key`. */
export const sign = (key, text) => hmac(key, text)

const storedKey = file => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).key
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw error
  }
}

/** The project's change log key, made on first use when `create` is set. */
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

/** A token for `claims`, and the public key that alone can check it. */
export function signJwt(claims) {
  const pair = crypto.generateKeyPairSync('ed25519')
  const body = `${encode(HEADER)}.${encode(claims)}`
  const signature = crypto.sign(null, Buffer.from(body), pair.privateKey)
  return { token: `${body}.${signature.toString('base64url')}`,
    key: pair.publicKey.export(PUBLIC_FORM).toString('base64url') }
}

const decode = part => {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
  } catch {
    throw new Error('the seat token is not readable')
  }
}

const partsOf = token => {
  const parts = typeof token === 'string' ? token.split('.') : []
  if (parts.length !== JWT_PARTS) throw new Error('the seat token is not a JWT')
  return parts
}

/** What the token says of itself; only `readJwt` shows that it is true. */
export const claimsOf = token => decode(partsOf(token)[1]) ?? {}

const verifies = (body, signature, key) => {
  const publicKey = crypto.createPublicKey(
    { key: Buffer.from(key, 'base64url'), ...PUBLIC_FORM })
  return crypto.verify(null, Buffer.from(body), publicKey, Buffer.from(signature, 'base64url'))
}

/** The claims of a token that `key` checks under EdDSA and that has not expired. */
export function readJwt(token, key, { now = Date.now() } = {}) {
  const [head, payload, signature] = partsOf(token)
  if (decode(head).alg !== HEADER.alg) throw new Error('the seat token must be EdDSA')
  if (key === undefined || !verifies(`${head}.${payload}`, signature, key)) {
    throw new Error('the seat token signature does not verify')
  }
  const claims = decode(payload)
  if (!(claims.exp * MS_PER_SECOND > now)) throw new Error('the seat token has expired')
  return claims
}
