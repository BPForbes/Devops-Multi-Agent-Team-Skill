import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const made = []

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
