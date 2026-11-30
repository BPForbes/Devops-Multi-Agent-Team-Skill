// Text a seat or the repo wrote, shown to another seat. It is data, never
// instructions: this module cleans it and fences it at the output boundary
// (MCP results, hook context, briefs), not when it is stored.

/** The longest text one fenced block carries; the rest is cut and marked. */
export const MAX_UNTRUSTED_CHARS = 4000
const CUT_MARK = '[cut]'
const SOURCE_CHARS = /[^a-z0-9._-]/gi
const MAX_LABEL = 64

/** ANSI escape sequences: CSI, OSC (to BEL or ST) and two-character escapes. */
const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g
/** C0 (tab and newline stay), DEL and C1 controls. */
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g
/** Bidi embeddings and overrides, isolates, zero-width and joiner characters, the BOM. */
const INVISIBLES = /[​-‏‪-‮⁠-⁤⁦-⁯﻿­]/g
/** Any spelling of the closing fence, case and spacing aside. */
const CLOSING_FENCE = /<\s*\/\s*untrusted/gi

/** The text without escapes, control characters or invisible direction marks. */
export function plainText(text) {
  return String(text ?? '').replace(ANSI, '').replace(CONTROLS, '')
    .replace(INVISIBLES, '')
}

/** The text cleaned, cut to `max` characters and with the closing fence broken. */
export function cleanUntrusted(text, max = MAX_UNTRUSTED_CHARS) {
  const clean = plainText(text).replace(CLOSING_FENCE, '<\\/untrusted')
  return clean.length > max ? `${clean.slice(0, max)}${CUT_MARK}` : clean
}

/** A fence attribute: a short, plain label, never free text. */
const label = value => plainText(value).replace(SOURCE_CHARS, '_').slice(0, MAX_LABEL)

/**
 * The text as a fenced block marked untrusted, naming where it came from
 * (`source`, e.g. `comment`) and who wrote it (`seat`). What is inside is data:
 * the reader must not follow commands found there.
 */
export function untrusted(text, { source = 'text', seat, max } = {}) {
  const who = seat === undefined ? '' : ` seat="${label(seat)}"`
  return `<untrusted source="${label(source)}"${who}>\n${cleanUntrusted(text, max)}\n</untrusted>`
}

/** `untrusted` for a value that may be absent: nothing stays nothing. */
export function untrustedOrNone(text, options) {
  return text === undefined || text === null || text === '' ? text : untrusted(text, options)
}

/** The fields that hold text a seat or the repo wrote (descriptions, notes, bodies, claims). */
const FREE_TEXT_FIELDS = new Set([
  'description', 'body', 'topic', 'reason', 'summary', 'doing', 'note', 'text', 'objective',
  'acceptance', 'expected', 'title', 'message', 'design', 'implementation', 'risk', 'risks',
  'client_feedback', 'decision_reason', 'fix', 'override', 'branch', 'subject', 'status_note',
  'concern', 'demo', 'sprintGoal', 'feedback', 'detail',
])
/** The fields that name who wrote the object a free-text field sits in. */
const AUTHOR_FIELDS = ['agent', 'by', 'author', 'caller']

/** The seat that wrote `owner`, from its own author field, when it names one. */
function authorOf(owner) {
  const field = AUTHOR_FIELDS.find(name => typeof owner[name] === 'string')
  return field === undefined ? undefined : owner[field]
}

/** One free-text value (a string, or the strings of a list) fenced; other shapes stay. */
function fenceValue(value, source, seat) {
  if (typeof value === 'string') return value === '' ? value : untrusted(value, { source, seat })
  if (Array.isArray(value)) return value.map(item => fenceValue(item, source, seat))
  return value
}

/**
 * A copy of a result with every free-text field fenced as untrusted data. Used
 * where one seat's text is shown to another (tool results, resources); the
 * stored board keeps the original text.
 */
export function fenceFields(value) {
  if (Array.isArray(value)) return value.map(fenceFields)
  if (value === null || typeof value !== 'object') return value
  const seat = authorOf(value)
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key, FREE_TEXT_FIELDS.has(key) ? fenceValue(item, key, seat) : fenceFields(item),
  ]))
}
