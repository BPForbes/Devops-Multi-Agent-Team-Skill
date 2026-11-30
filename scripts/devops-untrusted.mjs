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

/** The fields that always hold text a seat or the repo wrote, whatever their value looks like. */
const FREE_TEXT_FIELDS = new Set([
  'description', 'body', 'topic', 'reason', 'summary', 'doing', 'note', 'notes', 'text',
  'objective', 'acceptance', 'expected', 'title', 'message', 'design', 'implementation', 'risk',
  'risks', 'client_feedback', 'decision_reason', 'fix', 'override', 'subject',
  'status_note', 'concern', 'demo', 'sprintGoal', 'feedback', 'detail', 'extra', 'comment',
])
/** The fields that name who wrote the object a free-text field sits in. */
const AUTHOR_FIELDS = ['agent', 'by', 'author', 'caller']
/** A repo id: a kind, a dash and hex digits (goal-3c9e41, report-abcabc). */
const ID_VALUE = /^[a-z]+-[0-9a-f]{6,}$/
/** A git object id. */
const HASH_VALUE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/
/** An ISO date or timestamp. */
const TIME_VALUE = /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/
/** One token (a state, kind, job, role, version or slug): no spaces, nothing to read. */
const TOKEN_VALUE = /^[a-z0-9][a-z0-9]*(?:[-_.][a-z0-9]+)*$/i
/** A clean git ref: path-like words with no spaces, so a seat can pass it on to git. */
const BRANCH_VALUE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/
const MAX_TOKEN = 40
const MAX_BRANCH = 100
const FIXED_SPEAKERS = new Set(['client', 'orchestration'])

/** True when a string is structure (an id, a hash, a time, one short token), not text to read. */
function isStructural(value) {
  return ID_VALUE.test(value) || HASH_VALUE.test(value) || TIME_VALUE.test(value)
    || FIXED_SPEAKERS.has(value)
    || (value.length <= MAX_BRANCH && BRANCH_VALUE.test(value))
    || (value.length <= MAX_TOKEN && TOKEN_VALUE.test(value))
}

/** The seat that wrote `owner`, from its own author field, when it names one. */
function authorOf(owner) {
  const field = AUTHOR_FIELDS.find(name => typeof owner[name] === 'string')
  return field === undefined ? undefined : owner[field]
}

/**
 * One value fenced. Every string is text to fence unless it is structure and
 * its key is not a free-text field; objects and lists are walked; numbers,
 * booleans and null stay.
 */
function fenceValue(value, key, seat) {
  if (typeof value === 'string') {
    const keep = value === '' || (!FREE_TEXT_FIELDS.has(key) && isStructural(value))
    return keep ? value : untrusted(value, { source: key ?? 'text', seat })
  }
  if (Array.isArray(value)) return value.map(item => fenceValue(item, key, seat))
  if (value === null || typeof value !== 'object') return value
  const owner = authorOf(value) ?? seat
  return Object.fromEntries(Object.entries(value)
    .map(([name, item]) => [name, fenceValue(item, name, owner)]))
}

/**
 * A copy of a result with every string fenced as untrusted data except
 * structure (ids, hashes, times, one-token enums). Used where one seat's text
 * is shown to another (tool results, resources); the stored board keeps the
 * original text.
 */
export function fenceFields(value) {
  return fenceValue(value, undefined, undefined)
}
