// Pure helpers for the memory words and records.
// The hook runs scripts/devops-memory.mjs.

export const MEMORY_SCRIPT = 'devops-memory.mjs'
const OVERRIDE_FLAGS = ['--case', '--of', '--rule', '--file', '--approach', '--reason']
const MAX_LINT_ROWS = 10
const MEMORY_READS = new Set(['show', 'flags', 'learned'])

export const OVERRIDE_USAGE = 'Usage: /devops override REASON [--case CASE] '
  + '[--of qa|security|reviewer|lint|ci] [--approach THE_REJECTED_APPROACH] [--rule R] [--file F]'
export const MEMORY_USAGE = 'Usage: /devops memory show | flags | learned | forget ID'

type Finding = { file: string; rule?: string; remark: string }

/** The script arguments of a typed override: flags as typed, free words become the reason. */
export function overrideArgs(words: string[]): string[] | undefined {
  const flags: string[] = []
  const free: string[] = []
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] ?? ''
    if (OVERRIDE_FLAGS.includes(word)) {
      flags.push(word, words[i + 1] ?? '')
      i += 1
    } else {
      free.push(word)
    }
  }
  if (flags.includes('--reason')) return flags
  return free.length === 0 ? undefined : [...flags, '--reason', free.join(' ')]
}

/** The command a typed `/devops memory` runs: a read, or the person's forget. */
export function memoryCommand(words: string[]): string[] | undefined {
  const [first = 'show', id] = words
  if (first === 'forget') return id === undefined ? undefined : ['forget', id]
  if (!MEMORY_READS.has(first)) return undefined
  return [first === 'show' ? 'list' : first, '--limit', '20']
}

/** The findings of a refused commit as the JSON `record-lint` takes. */
export function lintRows(findings: Finding[]): string {
  const rows = findings.slice(0, MAX_LINT_ROWS)
    .map(f => ({ rule: f.rule, file: f.file, finding: f.remark }))
  return JSON.stringify(rows)
}

type Said = { entry?: { id?: string }; flags?: { text?: string }[]; flag?: { text?: string } }

function parsed(out: string | undefined): Said | undefined {
  try {
    return JSON.parse(out ?? '') as Said
  } catch {
    return undefined
  }
}

/** What the person is told after an override: where it was recorded and what the seats do. */
export function overrideText(out: string | undefined): string {
  const id = parsed(out)?.entry?.id
  if (id === undefined) return out ?? 'The override could not be recorded.'
  return `Override recorded (${id}). Seats state a risk once, then follow it and do not `
    + 'reopen it; an approach you named is not proposed again for that case.'
}

/** A note for the person when reported false positives reached the threshold, else empty. */
export function flagNote(out: string | undefined): string {
  const flags = parsed(out)?.flags ?? []
  const lines = flags.map(f => f.text).filter((t): t is string => typeof t === 'string')
  return lines.length === 0 ? '' : `\nFor the person: ${lines.join('; ')}.`
}
