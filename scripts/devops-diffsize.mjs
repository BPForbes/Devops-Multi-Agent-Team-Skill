// Diff size of a change, read with `git diff --numstat` (read-only).
import { readGit } from './devops-closure.mjs'

const NUMSTAT_LINE = /^(\d+|-)\t(\d+|-)\t(.+)$/
const NUMSTAT_FLAGS = ['--numstat', '--no-renames', '--no-ext-diff', '--no-textconv']

/** A numstat count: a binary file shows `-` and counts as no lines. */
const countOf = text => (text === '-' ? 0 : Number(text))

/** Files, added and removed lines, and binary files in `numstat` output. */
export function parseNumstat(numstat) {
  const size = { files: 0, added: 0, removed: 0, binary: 0 }
  for (const line of numstat.split('\n')) {
    const found = NUMSTAT_LINE.exec(line)
    if (found === null) continue
    size.files += 1
    size.added += countOf(found[1])
    size.removed += countOf(found[2])
    size.binary += found[1] === '-' ? 1 : 0
  }
  return { ...size, lines: size.added + size.removed }
}

/** The size of the change from `from` to `to`; two plain refs, nothing is written. */
export function diffSize(root, { from, to }, git = readGit) {
  return parseNumstat(git(root, ['diff', ...NUMSTAT_FLAGS, from, to]))
}
