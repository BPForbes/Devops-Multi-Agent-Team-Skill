import fs from 'node:fs'
import path from 'node:path'

import { BOARD_FILE } from './devops-board.mjs'
import { RingBuffer } from './devops-ring.mjs'
import { projectPath, readJson, withLock, writeAtomic } from './devops-store.mjs'

export const LOG_FILE = path.join(path.dirname(BOARD_FILE), 'recent-log.json')
export const LOG_CAPACITY = 200

const fileOf = dest => projectPath(dest, LOG_FILE)

/** A name beside `file` that no earlier damaged log holds. */
function damagedName(file) {
  let name = `${file}.damaged`
  for (let n = 1; fs.existsSync(name); n += 1) name = `${file}.damaged.${n}`
  return name
}

/** Moves a damaged log aside so the next write starts fresh. */
function quarantine(file) {
  try {
    fs.renameSync(file, damagedName(file))
  } catch {
    // Already gone: the retry starts clean.
  }
}

/** The saved entries; a file that is not JSON is set aside. */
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

/** Appends an entry, with any damaged log set aside, under one lock. */
function appendEntry(file, entry, capacity) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  withLock(file, () => {
    const ring = RingBuffer.from(savedEntries(file), capacity)
    ring.push(entry)
    writeAtomic(file, `${JSON.stringify({ entries: ring.toArray() }, null, 2)}\n`)
  })
}

/** Adds an entry as the newest; the oldest is overwritten when full. */
export function recordLog(dest, entry, {
  at = new Date().toISOString(), capacity = LOG_CAPACITY,
} = {}) {
  try {
    appendEntry(fileOf(dest), { at, ...entry }, capacity)
  } catch {
    // A log that cannot be written must not stop the word it records.
  }
}

/**
 * What the log says became of `word` since `since` (an ISO time): `applied`,
 * `refused` with its error, or `unknown` when no entry records it.
 */
export function outcomeOf(entries, { word, since }) {
  const entry = entries.findLast(e => e.word === word && String(e.at) >= String(since))
  if (entry === undefined) return { word, outcome: 'unknown' }
  return entry.ok === true
    ? { word, outcome: 'applied', at: entry.at }
    : { word, outcome: 'refused', at: entry.at, ...(entry.error ? { error: entry.error } : {}) }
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

/** Identical refusals in a row by one caller that mark it as going round in circles. */
export const STUCK_RUNS = 3

/**
 * The callers whose newest entries are the same refused word with the same
 * error, `runs` times in a row: a loop going nowhere. Their other entries
 * between do not count, and one success ends the run.
 */
export function stuckCallers(entries, { runs = STUCK_RUNS } = {}) {
  const byCaller = new Map()
  for (const entry of entries.filter(e => e.caller)) {
    byCaller.set(entry.caller, [...(byCaller.get(entry.caller) ?? []), entry])
  }
  const stuck = []
  for (const [caller, own] of byCaller) {
    const last = own.at(-1)
    if (last.ok === true) continue
    const run = own.slice(-runs)
    const same = run.length === runs
      && run.every(e => e.word === last.word && e.ok !== true && e.error === last.error)
    if (same) stuck.push({ caller, word: last.word, error: last.error ?? '', count: runs })
  }
  return stuck
}
