/**
 * Fences text that a seat or the repo wrote as untrusted data, rule for rule
 * as scripts/devops-untrusted.mjs does, because a hooks module imports only
 * its own files.
 */

/** The longest text one fenced block carries; the rest is cut and marked. */
export const MAX_UNTRUSTED_CHARS = 4000
const CUT_MARK = '[cut]'
const SOURCE_CHARS = /[^a-z0-9._-]/gi
const MAX_LABEL = 64

const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g
const INVISIBLES = /[​-‏‪-‮⁠-⁤⁦-⁯﻿­]/g
const CLOSING_FENCE = /<\s*\/\s*untrusted/gi

/** The text without escapes, control characters or invisible direction marks. */
export function plainText(text: unknown): string {
  return String(text ?? '').replace(ANSI, '').replace(CONTROLS, '').replace(INVISIBLES, '')
}

/** The text cleaned, cut to `max` characters and with the closing fence broken. */
export function cleanUntrusted(text: unknown, max: number = MAX_UNTRUSTED_CHARS): string {
  const clean = plainText(text).replace(CLOSING_FENCE, '<\\/untrusted')
  return clean.length > max ? `${clean.slice(0, max)}${CUT_MARK}` : clean
}

const label = (value: unknown): string =>
  plainText(value).replace(SOURCE_CHARS, '_').slice(0, MAX_LABEL)

/** The text as a fenced block marked untrusted, naming its source and, when known, its writer. */
export function untrusted(
  text: unknown, options: { source?: string; seat?: string; max?: number } = {},
): string {
  const { source = 'text', seat, max } = options
  const who = seat === undefined ? '' : ` seat="${label(seat)}"`
  return `<untrusted source="${label(source)}"${who}>\n${cleanUntrusted(text, max)}\n</untrusted>`
}

const ID_VALUE = /^[a-z]+-[0-9a-f]{6,}$/
const HASH_VALUE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/
const TIME_VALUE = /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/
const PLAIN_KEY = /^[A-Za-z0-9_][\w./@:-]*$/
const MAX_KEY = 40

/** One JSON value with every string fenced except an id, a hash or a time; keys are kept plain. */
function fenceJson(value: unknown, key: string | undefined): unknown {
  if (typeof value === 'string') {
    const structural = ID_VALUE.test(value) || HASH_VALUE.test(value) || TIME_VALUE.test(value)
    return value === '' || structural ? value : untrusted(value, { source: key ?? 'text' })
  }
  if (Array.isArray(value)) return value.map(item => fenceJson(item, key))
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([name, item]) => {
    const plain = name.length <= MAX_KEY && PLAIN_KEY.test(name)
    const cut = cleanUntrusted(name, MAX_KEY).replace(/\s+/g, ' ')
    const shown = plain ? name : `<untrusted source="key">${cut}</untrusted>`
    return [shown, fenceJson(item, name)]
  }))
}

/**
 * What a word printed, made safe to show a model: JSON keeps its shape with
 * its strings fenced; any other text is fenced whole.
 */
export function fencedOutput(out: string): string {
  try {
    return JSON.stringify(fenceJson(JSON.parse(out), undefined))
  } catch {
    return untrusted(out, { source: 'word-output' })
  }
}
