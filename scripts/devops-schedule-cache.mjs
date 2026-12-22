// S-08: keeps what a long-running server built from state files while those
// files are unchanged. The staleness check compares the files' bytes, not
// their times or sizes, so no write is missed, whichever process made it.
import fs from 'node:fs'

const kept = new Map()

/** The bytes of `file`, or undefined when there is no such file. */
function bytesOf(file) {
  try {
    return fs.readFileSync(file)
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw error
  }
}

const same = (a, b) => (a === undefined || b === undefined ? a === b : a.equals(b))

/**
 * The value `build(read)` made for `key`, built again once any file it read
 * differs. `read(rel)` gives the parsed JSON, or undefined with no file, from
 * the very bytes later lookups compare. `locate(rel)` gives the file's path
 * and runs on every lookup, so what it refuses stays refused.
 */
export function keptWhileUnchanged(key, locate, build) {
  const held = kept.get(key)
  const unchanged = ([rel, bytes]) => same(bytesOf(locate(rel)), bytes)
  if (held !== undefined && [...held.files].every(unchanged)) return held.value
  const files = new Map()
  const read = rel => {
    if (!files.has(rel)) files.set(rel, bytesOf(locate(rel)))
    const bytes = files.get(rel)
    return bytes === undefined ? undefined : JSON.parse(bytes.toString('utf8'))
  }
  const value = build(read)
  kept.set(key, { files, value })
  return value
}
