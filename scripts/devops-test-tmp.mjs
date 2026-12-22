import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const made = []
const RADIX = 16
const ID_DIGITS = 6

/** Removes every folder tempDir made in this process. */
export function removeTempDirs() {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
}

process.on('exit', removeTempDirs)

/**
 * A fresh folder under the system temp folder, removed when the process
 * exits. `real` resolves symlinks in the returned path.
 */
export function tempDir(prefix, { real = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  made.push(dir)
  return real ? fs.realpathSync(dir) : dir
}

/** A mint of six-digit hex ids counting up from 1, its own for each call. */
export function counterMint() {
  let n = 0
  return () => (++n).toString(RADIX).padStart(ID_DIGITS, '0')
}

/** Writes `value` as JSON at `rel` under `dest`, making its folders. */
export function put(dest, rel, value) {
  fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true })
  fs.writeFileSync(path.join(dest, rel), JSON.stringify(value))
}

/** The JSON at `rel` under `dest`. */
export const readJson = (dest, rel) => JSON.parse(fs.readFileSync(path.join(dest, rel), 'utf8'))
