import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

/** The value after `name` in argv, or undefined. */
export function argOf(argv, name) {
  const at = argv.indexOf(name)
  return at === -1 ? undefined : argv[at + 1]
}

/**
 * Whether the module at `metaUrl` is the program node was started with. npm links a package's
 * bins (global installs, npx) as symlinks, so both sides are compared as real paths.
 */
export function isMain(metaUrl) {
  if (!process.argv[1]) return false
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(metaUrl))
  } catch {
    return false
  }
}

/** The hook input as an object, or undefined when it is not one. */
export function parseInput(text) {
  try {
    const value = JSON.parse(text)
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}
