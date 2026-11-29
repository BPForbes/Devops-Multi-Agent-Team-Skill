// The recent log: the last words run on the project and how each ended. It
// is a ring buffer on disk, so the file stays the same size however long the
// project runs. Logging never stops a word: a failed write is dropped.
import path from 'node:path'

import { BOARD_FILE } from './devops-board.mjs'
import { RingBuffer } from './devops-ring.mjs'
import { projectPath, readJson, UNFENCED, updateJson } from './devops-store.mjs'

/** The recent log, beside the board. */
export const LOG_FILE = path.join(path.dirname(BOARD_FILE), 'recent-log.json')
/** The most entries the recent log keeps; older ones are overwritten. */
export const LOG_CAPACITY = 200

const fileOf = dest => projectPath(dest, LOG_FILE)

/** Adds an entry as the newest. When the log is full, the oldest entry is overwritten. */
export function recordLog(dest, entry, {
  at = new Date().toISOString(), capacity = LOG_CAPACITY,
} = {}) {
  try {
    updateJson(fileOf(dest), { entries: [] }, current => {
      const ring = RingBuffer.from(current.entries ?? [], capacity)
      ring.push({ at, ...entry })
      return { entries: ring.toArray() }
    }, UNFENCED)
  } catch {
    // A log that cannot be written must not stop the word it records.
  }
}

/** The newest `limit` entries, oldest first. */
export function readLog(dest, { limit = LOG_CAPACITY } = {}) {
  const saved = readJson(fileOf(dest), { entries: [] })
  return (saved.entries ?? []).slice(-limit)
}
