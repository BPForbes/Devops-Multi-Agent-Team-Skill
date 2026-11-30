// The recent log: the last words run on the project and how each ended. It
// is a ring buffer on disk, so the file stays the same size however long the
// project runs. Logging never stops a word: a failed write is dropped.
import fs from 'node:fs'
import path from 'node:path'

import { BOARD_FILE } from './devops-board.mjs'
import { RingBuffer } from './devops-ring.mjs'
import { projectPath, readJson, withLock, writeAtomic } from './devops-store.mjs'

/** The recent log, beside the board. */
export const LOG_FILE = path.join(path.dirname(BOARD_FILE), 'recent-log.json')
/** The most entries the recent log keeps; older ones are overwritten. */
export const LOG_CAPACITY = 200

const fileOf = dest => projectPath(dest, LOG_FILE)

/** A name beside `file` that no earlier damaged log holds. */
function damagedName(file) {
  let name = `${file}.damaged`
  for (let n = 1; fs.existsSync(name); n += 1) name = `${file}.damaged.${n}`
  return name
}

/**
 * Moves a damaged log aside, keeping every earlier one, so the next write
 * starts fresh.
 */
function quarantine(file) {
  try {
    fs.renameSync(file, damagedName(file))
  } catch {
    // Already gone: the retry starts clean.
  }
}

/**
 * The saved entries; a file that is not JSON is set aside (the caller holds the
 * lock).
 */
function savedEntries(file) {
  if (!fs.existsSync(file)) return []
  const text = fs.readFileSync(file, 'utf8')
  try {
    const { entries = [] } = JSON.parse(text) ?? {}
    if (Array.isArray(entries)) return entries
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
  }
  quarantine(file)
  return []
}

/**
 * Finding a damaged log, setting it aside and appending all happen under one
 * lock.
 */
function appendEntry(file, entry, capacity) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  withLock(file, () => {
    const ring = RingBuffer.from(savedEntries(file), capacity)
    ring.push(entry)
    writeAtomic(file, `${JSON.stringify({ entries: ring.toArray() }, null, 2)}\n`)
  })
}

/**
 * Adds an entry as the newest. When the log is full, the oldest entry is
 * overwritten.
 */
export function recordLog(dest, entry, {
  at = new Date().toISOString(), capacity = LOG_CAPACITY,
} = {}) {
  try {
    appendEntry(fileOf(dest), { at, ...entry }, capacity)
  } catch {
    // A log that cannot be written must not stop the word it records.
  }
}

/** The newest `limit` entries, oldest first; a damaged log reads as empty. */
export function readLog(dest, { limit = LOG_CAPACITY } = {}) {
  if (limit <= 0) return []
  try {
    const { entries } = readJson(fileOf(dest), { entries: [] }) ?? {}
    return Array.isArray(entries) ? entries.slice(-limit) : []
  } catch {
    return []
  }
}
