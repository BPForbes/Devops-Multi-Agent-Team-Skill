// Test-only. With DEVOPS_RECORD_SHAPES=<file> set, the key kinds of every tool
// result are appended to <file> as JSON Lines, to check a tool's declared
// output against real results. Nothing is recorded otherwise.
import fs from 'node:fs'

const kindOf = value => {
  if (Array.isArray(value)) return 'array'
  return value !== null && typeof value === 'object' ? 'object' : 'scalar'
}

/** Records `{ tool, keys }` for a result that is an object; a null key records nothing. */
export function recordShape(tool, result, file = process.env.DEVOPS_RECORD_SHAPES) {
  if (!file || result === null || typeof result !== 'object' || Array.isArray(result)) return
  const keys = Object.fromEntries(Object.entries(result)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => [key, kindOf(value)]))
  try {
    fs.appendFileSync(file, `${JSON.stringify({ tool, keys })}\n`)
  } catch {
    // Recording is a test aid; a failed write must never fail the tool call.
  }
}

/** Merges recorded lines into one shape per tool; keys that differ in kind become `any`. */
export function mergeShapes(lines) {
  const merged = {}
  for (const { tool, keys } of lines) {
    const shape = merged[tool] ??= {}
    for (const [key, kind] of Object.entries(keys)) {
      shape[key] = shape[key] === undefined || shape[key] === kind ? kind : 'any'
    }
  }
  return merged
}
