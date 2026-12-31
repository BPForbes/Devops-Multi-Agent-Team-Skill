// A signed record of every board change made while seat tokens are on: who,
// how they were known, what they ran, on which goal, and the board that
// resulted. A board edited by hand no longer matches the last record.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { sameText, sealKey, sign } from './devops-jwt.mjs'
import { callNote, provenSeat } from './devops-proof.mjs'
import { projectPath } from './devops-store.mjs'

export const CHANGES_FILE = path.join(
  'devops-skill', 'thoughts', 'non-final', 'seat-changes.jsonl')
const OWNER_ONLY = 0o600

/** The hash of the file as it is now; empty when there is none. */
export const digest = file => {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  } catch (error) {
    if (error.code === 'ENOENT') return ''
    throw error
  }
}

const linesOf = file => {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(line => line !== '')
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

const parsed = line => {
  try {
    return JSON.parse(line)
  } catch {
    return {}
  }
}

function howKnown() {
  const { seat, pointer } = callNote()
  if (seat !== undefined) return 'token'
  if (pointer === true) return 'pointer'
  return provenSeat() === undefined ? 'typed' : 'bound'
}

/** Who made the running change, and how they were known. */
function known() {
  const { actor, what = 'unnamed', goal, work } = callNote()
  const proven = provenSeat()
  const by = proven ?? actor ?? 'orchestration'
  const how = howKnown()
  return { by, how, what, goal, work }
}

/**
 * Appends the record of the change that left `boardFile` as it now is. `before`
 * is its hash as the change found it, so an edit made between calls stays seen.
 */
export function recordChange(dest, boardFile, { before, now = new Date() }) {
  const key = sealKey(dest)
  if (key === undefined) return
  const file = projectPath(dest, CHANGES_FILE)
  const lines = linesOf(file)
  const record = {
    seq: lines.length + 1, at: now.toISOString(), ...known(),
    before, board: digest(boardFile), prev: parsed(lines.at(-1) ?? '{}').sig ?? '',
  }
  const text = JSON.stringify(record)
  const signed = `${text.slice(0, -1)},"sig":"${sign(key, text)}"}\n`
  fs.appendFileSync(file, signed, { mode: OWNER_ONLY })
}

/** The first record that fails, as a sentence, or undefined. */
function broken(records, key) {
  let prev = ''
  for (const [index, { sig, ...record }] of records.entries()) {
    const at = `record ${index + 1}`
    if (!sameText(sig ?? '', sign(key, JSON.stringify(record)))) return `${at} was altered`
    if (record.seq !== index + 1 || record.prev !== prev) return `${at} is out of order`
    prev = sig
  }
  return undefined
}

const ACCEPT_WORD = 'token-accept'

/**
 * The first record whose change found a board no record had left, past the
 * last one the person accepted.
 */
function edited(records) {
  const accepted = records.map(record => record.what).lastIndexOf(ACCEPT_WORD)
  const at = records.findIndex((record, index) =>
    index > Math.max(accepted, 0) && record.before !== records[index - 1].board)
  return at === -1 ? undefined
    : `the board changed outside a recorded call before record ${at + 1}`
}

/** Whether the records verify and the board is the one the last record saw. */
export function auditChanges(dest, boardFile) {
  const key = sealKey(dest)
  const records = linesOf(projectPath(dest, CHANGES_FILE)).map(parsed)
  if (key === undefined) return { ok: records.length === 0, records: records.length }
  const failed = broken(records, key) ?? edited(records)
    ?? (records.length > 0 && records.at(-1).board !== digest(boardFile)
      ? 'the board changed outside a recorded call' : undefined)
  return { ok: failed === undefined, records: records.length,
    ...(failed === undefined ? {} : { problem: failed }) }
}
