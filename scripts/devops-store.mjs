// Atomic writes, locks and an idempotent event log (design: sections 4.3, 9).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const LOCK_WAIT_MS = 5000
const RETRY_MS = 20
const UUID_BYTES = 4
const INT32_BYTES = 4

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(INT32_BYTES)), 0, 0, ms)
}

/**
 * The path of `rel` inside the project folder `root`. Refuses a symbolic link
 * on the way, so a read or write cannot be redirected outside the project.
 */
export function projectPath(root, rel) {
  let at = fs.realpathSync(root)
  for (const part of rel.split(path.sep)) {
    at = path.join(at, part)
    if (fs.existsSync(at) && fs.lstatSync(at).isSymbolicLink()) {
      throw new Error(`refusing to use a symbolic link for the board: ${at}`)
    }
  }
  return at
}

/** Writes text to a temp file beside `file`, then renames it over `file`. */
export function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(UUID_BYTES).toString('hex')}.tmp`
  fs.writeFileSync(tmp, text)
  fs.renameSync(tmp, file)
}

/** The parsed JSON in `file`, or `fallback` when there is no such file. */
export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw error
  }
}

/**
 * Takes the lock by exclusive create. By default a lock is never broken
 * automatically: a second writer waits, and if the lock is still held after
 * LOCK_WAIT_MS it fails with the lock path, so a person can remove it once no
 * writer runs. With `staleMs`, a lock older than that whose writer process is
 * gone is taken over, so a crashed writer cannot block everyone.
 */
function acquire(lock, file, staleMs, id) {
  const deadline = Date.now() + LOCK_WAIT_MS
  while (!tryCreate(lock, id)) {
    if (staleMs !== undefined && takeOverIfStale(lock, staleMs)) continue
    if (Date.now() > deadline) {
      throw new Error(`the lock for ${file} is held; if no writer runs, remove ${lock}`)
    }
    sleep(RETRY_MS)
  }
}

const MAX_CLAIMS = 64
const KEY_LENGTH = 16

function writerAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** The takeover file for stale lock content `raw`, attempt `n`: one per stale lock, never reused. */
export function guardPath(lock, raw, n) {
  const key = crypto.createHash('sha256').update(raw).digest('hex').slice(0, KEY_LENGTH)
  return `${lock}.takeover.${key}.${n}`
}

/**
 * Removes a stale lock and says whether it did. A contender first claims a
 * takeover file named for that exact stale lock. A claim is never removed by
 * anyone else: a contender that finds one held by a live process waits, and
 * one that finds it held by a dead process claims the next attempt number. So
 * at most one live contender holds a claim on a given stale lock, and only
 * that one removes it; a fresh lock has different content and other names.
 */
function takeOverIfStale(lock, staleMs) {
  let raw
  try {
    raw = fs.readFileSync(lock, 'utf8')
    const { pid, at } = JSON.parse(raw)
    if (Date.now() - at <= staleMs || writerAlive(pid)) return false
  } catch {
    return false
  }
  const claim = claimTakeover(lock, raw)
  if (!claim) return false
  try {
    if (fs.readFileSync(lock, 'utf8') !== raw) return false
    fs.rmSync(lock, { force: true })
    return true
  } catch {
    return false
  } finally {
    fs.rmSync(claim, { force: true })
  }
}

/** Claims the first free takeover attempt for this stale lock; null while a live process holds one. */
function claimTakeover(lock, raw) {
  for (let n = 0; n < MAX_CLAIMS; n++) {
    const file = guardPath(lock, raw, n)
    if (tryCreate(file)) return file
    try {
      if (writerAlive(JSON.parse(fs.readFileSync(file, 'utf8')).pid)) return null
    } catch {
      return null
    }
  }
  return null
}

/** Creates the lock file holding this holder's id; false when it exists. */
function tryCreate(lock, id = '') {
  try {
    const fd = fs.openSync(lock, 'wx')
    fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now(), id }))
    fs.closeSync(fd)
    return true
  } catch (error) {
    if (error.code === 'EEXIST') return false
    throw error
  }
}

/** Removes the lock only when it still carries `id`, so a holder never frees another's. */
function release(lock, id) {
  try {
    if (JSON.parse(fs.readFileSync(lock, 'utf8')).id === id) fs.rmSync(lock, { force: true })
  } catch {
    // Already gone or replaced.
  }
}

/** Runs fn while holding the lock file for `file`; `staleMs` lets a dead writer's old lock be taken over. */
export function withLock(file, fn, { staleMs } = {}) {
  const lock = `${file}.lock`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const id = crypto.randomUUID()
  acquire(lock, file, staleMs, id)
  try {
    return fn()
  } finally {
    release(lock, id)
  }
}

/**
 * The fence for a write that is not a leader's, so no epoch applies. Every
 * write must name its fence; a write without one is refused, so an unchecked
 * leader write cannot happen by omission.
 */
/** Throws `message` unless `ok` holds. */
export function need(ok, message) {
  if (!ok) throw new Error(message)
}

/** The current time as an ISO string, the stamp each record carries. */
export const now = () => new Date().toISOString()

export const UNFENCED = Object.freeze({ unfenced: true })

function requireFence(fence) {
  if (fence === undefined) {
    throw new TypeError('every write declares its fence: pass { leaderFile, epoch } or UNFENCED')
  }
  return fence
}

/**
 * Runs fn under a fence: the leader file's lock is held across fn, and fn runs
 * only while that file's epoch is still `fence.epoch`. A takeover takes the
 * same lock, so it cannot land between the check and the write. With no fence,
 * fn just runs.
 */
export function withFence(fence, fn) {
  if (fence === UNFENCED) return fn()
  return withLock(fence.leaderFile, () => {
    const held = fs.existsSync(fence.leaderFile)
      ? JSON.parse(fs.readFileSync(fence.leaderFile, 'utf8')).epoch
      : 0
    if (held !== fence.epoch) {
      throw new Error(`epoch ${fence.epoch} is fenced out (leader is ${held})`)
    }
    return fn()
  })
}

/**
 * Reads a JSON file (or `fallback` when it does not exist), passes a copy to
 * `change`, and writes the result back under the lock. If `change` throws,
 * nothing is written. With `fence`, the write is refused unless the fence holds.
 */
export function updateJson(file, fallback, change, fence) {
  return withFence(requireFence(fence), () => withLock(file, () => {
    const current = fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, 'utf8'))
      : structuredClone(fallback)
    const next = change(structuredClone(current))
    writeAtomic(file, `${JSON.stringify(next, null, 2)}\n`)
    return next
  }))
}

/** Reads a JSON Lines event log. A bad line is an error, with its number. */
export function readEvents(logFile) {
  if (!fs.existsSync(logFile)) return []
  return fs.readFileSync(logFile, 'utf8').split('\n').filter(line => line.trim() !== '')
    .map((line, index) => {
      try {
        return JSON.parse(line)
      } catch {
        throw new Error(`event log ${logFile} line ${index + 1} is not JSON`)
      }
    })
}

const keyOf = event => `${event.from?.agent}/${event.id}`

const bare = ({ chain, ...rest }) => rest
const lastLink = events => (events.length === 0 ? 'genesis' : events.at(-1).chain ?? 'genesis')

/**
 * Appends an event unless the log already holds it. With `link`, the stored
 * event is link(previousLink, event): the link is computed under the lock,
 * from the last stored link, so concurrent writers cannot fork a chain.
 * Returns { appended }.
 */
export function appendEvent(logFile, event, { link = null, fence } = {}) {
  return withFence(requireFence(fence), () => withLock(logFile, () => {
    const key = keyOf(event)
    const events = readEvents(logFile)
    const existing = events.find(e => keyOf(e) === key)
    if (existing !== undefined) {
      if (JSON.stringify(bare(existing)) === JSON.stringify(event)) return { appended: false }
      throw new Error(`event ${key} already exists with different content`)
    }
    const stored = link ? link(lastLink(events), event) : event
    fs.mkdirSync(path.dirname(logFile), { recursive: true })
    fs.appendFileSync(logFile, `${JSON.stringify(stored)}\n`)
    return { appended: true }
  }))
}

/** Folds events into state with a pure reducer. */
export function replay(events, reduce, initial) {
  return events.reduce((state, event) => reduce(state, event), structuredClone(initial))
}
