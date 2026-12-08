// Project memory files: append-only JSON Lines under .devops/memory/.
// A log that reaches its size cap is rotated.
import fs from 'node:fs'
import path from 'node:path'
import { projectPath, withLock, writeAtomic } from './devops-store.mjs'
import { loadStandards } from './devops-standards.mjs'

export const MEMORY_DIR = path.join('.devops', 'memory')
export const FEEDBACK_FILE = 'feedback.jsonl'
export const LEARNED_FILE = 'learned.jsonl'
export const REJECTED_FILE = 'rejected.jsonl'
/** The rotated copies kept beside a full log: feedback.1.jsonl is the newest. */
export const ROTATED_KEEP = 2
const OWNER_ONLY = 0o600

/** What the standards' `memory` section says when a project does not set it. */
const DEFAULT_MAX_BYTES = 262144
const DEFAULT_BRIEF_CHARS = 800
const DEFAULT_FALSE_POSITIVES = 3
export const DEFAULT_SETTINGS = Object.freeze({
  share: false, maxBytes: DEFAULT_MAX_BYTES, briefChars: DEFAULT_BRIEF_CHARS,
  falsePositiveMin: DEFAULT_FALSE_POSITIVES,
})

/** The memory settings in force: the project's standards over the defaults, never a throw. */
export function memorySettings(dest) {
  try {
    return { ...DEFAULT_SETTINGS, ...loadStandards(dest).memory }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

/** The exclude entries the memory folder needs: none when `.devops/` is already local. */
export function memoryExcludes(dest, shareConfig) {
  return shareConfig && !memorySettings(dest).share ? ['.devops/memory/'] : []
}

/** The path of a memory file, refusing a symbolic link anywhere on the way. */
export function memoryPath(dest, name) {
  return projectPath(dest, path.join(MEMORY_DIR, name))
}

const rotatedName = (name, n) => name.replace(/\.jsonl$/, `.${n}.jsonl`)

/** Moves the full log to its first rotated name, pushing older copies down and dropping the last. */
function rotate(dest, name) {
  for (let n = ROTATED_KEEP; n >= 1; n -= 1) {
    const from = n === 1 ? memoryPath(dest, name) : memoryPath(dest, rotatedName(name, n - 1))
    if (fs.existsSync(from)) fs.renameSync(from, memoryPath(dest, rotatedName(name, n)))
  }
}

/** Appends one record as a line; a log past `maxBytes` is rotated first. */
export function appendRecord(dest, name, record, { maxBytes = DEFAULT_SETTINGS.maxBytes } = {}) {
  const file = memoryPath(dest, name)
  withLock(file, () => {
    const full = fs.existsSync(file) && fs.statSync(file).size >= maxBytes
    if (full) rotate(dest, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.appendFileSync(file, `${JSON.stringify(record)}\n`, { mode: OWNER_ONLY })
  })
}

/** The records of one file, oldest first; a line that is not JSON is skipped. */
function linesOf(file) {
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').split('\n').flatMap(line => {
    try {
      return line.trim() === '' ? [] : [JSON.parse(line)]
    } catch {
      return []
    }
  })
}

/** Every record of a log, the rotated copies first, so the oldest come first. */
export function readRecords(dest, name) {
  const older = []
  for (let n = ROTATED_KEEP; n >= 1; n -= 1) {
    older.push(...linesOf(memoryPath(dest, rotatedName(name, n))))
  }
  return [...older, ...linesOf(memoryPath(dest, name))]
}

/** Replaces a log with the records `change` returns for its current ones. */
export function rewriteRecords(dest, name, change) {
  const file = memoryPath(dest, name)
  return withLock(file, () => {
    const next = change(linesOf(file))
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const text = next.map(record => `${JSON.stringify(record)}\n`).join('')
    writeAtomic(file, text)
    return next
  })
}
