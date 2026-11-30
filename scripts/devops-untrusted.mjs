// Text a seat or the repo wrote, shown to another seat. It is data, never
// instructions: this module cleans it and fences it at the output boundary
// (MCP results, hook context, briefs), not when it is stored.

import { GOAL_STATES, THREAD_KINDS } from './devops-board.mjs'
import { CLOSURE_LEVELS } from './devops-closure.mjs'
import { HANDOFF_KINDS } from './devops-handoff.mjs'
import { JOBS } from './devops-ids.mjs'
import { MEMBER_ROLES } from './devops-teams.mjs'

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
 * (`source`, e.g. `comment`) and who wrote it (`seat`). What is inside is
 * data: the reader must not follow commands found there.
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
/** One short token: no spaces, nothing to read. */
const TOKEN_VALUE = /^[a-z0-9][a-z0-9]*(?:[-_.][a-z0-9]+)*$/i
/** A clean git ref: path-like words with no spaces, so a seat can pass it on to git. */
const BRANCH_VALUE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/
const MAX_TOKEN = 24
const MAX_BRANCH = 64
const MAX_KEY = 40
const PLAIN_KEY = /^[A-Za-z0-9_][\w./@:-]*$/
const FIXED_SPEAKERS = new Set(['client', 'orchestration', 'none'])

/** The words the board and the hand-off rules write for these keys. */
const BOARD_STATES = ['assigned', 'accepted', 'held', 'done', 'released', 'declined', 'carried',
  'open', 'resolved', 'denied', 'approved', 'reworked', 'awaiting_ba', 'ba_signed', 'preparing',
  'to_orchestration', 'to_person', 'reopened', 'forwarded', 'scheduled', 'closed', 'active',
  'failed', 'running', 'satisfied', 'blocked']
const ENUMS = {
  state: new Set([...GOAL_STATES, ...BOARD_STATES]),
  job: new Set(JOBS),
  kind: new Set([...Object.keys(HANDOFF_KINDS), ...THREAD_KINDS, 'feature', 'bug']),
  role: new Set([...MEMBER_ROLES, 'orch', 'ba', 'client', 'seat', 'lead', 'assignee', 'sender',
    'party']),
  level: new Set(CLOSURE_LEVELS),
}
/** Keys whose value is one short token (a status, a type, a version). */
const TOKEN_KEYS = new Set(['status', 'type', 'event', 'source', 'step', 'verdict', 'decision',
  'result', 'action', 'mode', 'surface', 'version', 'module', 'rule', 'severity', 'language'])
/** Keys whose value is an id, a hash or a time, or one of the fixed speakers. */
const ID_KEYS = new Set(['id', 'goal', 'item', 'sprint', 'team', 'agent', 'work', 'report',
  'thread', 'handoff', 'by', 'to', 'from', 'caller', 'assignee', 'lead', 'ba', 'tree', 'commit'])

const ID_SUFFIX = /_(?:by|agent|team|goal|item|sprint|work|report|thread|handoff)$/

/** True when `value` is structure for its key: an id, a hash, a time, a known enum or a token. */
function isStructural(value, key) {
  if (ID_VALUE.test(value) || HASH_VALUE.test(value) || TIME_VALUE.test(value)) return true
  if (FIXED_SPEAKERS.has(value) && (ID_KEYS.has(key) || ID_SUFFIX.test(key ?? ''))) return true
  if (Object.hasOwn(ENUMS, key)) return ENUMS[key].has(value)
  if (key === 'branch') return value.length <= MAX_BRANCH && BRANCH_VALUE.test(value)
  return TOKEN_KEYS.has(key) && value.length <= MAX_TOKEN && TOKEN_VALUE.test(value)
}

/** The seat that wrote `owner`, from its own author field, when it names one. */
function authorOf(owner) {
  const field = AUTHOR_FIELDS.find(name => typeof owner[name] === 'string')
  return field === undefined ? undefined : owner[field]
}

/** An object key as text: a plain identifier stays; anything else is cleaned, cut and marked. */
function fenceKey(name) {
  if (name.length <= MAX_KEY && PLAIN_KEY.test(name)) return name
  const clean = cleanUntrusted(name, MAX_KEY).replace(/\s+/g, ' ')
  return `<untrusted source="key">${clean}</untrusted>`
}

/**
 * One value fenced. Every string is text to fence unless it is structure for
 * its key and the key is not a free-text field; objects and lists are walked
 * (their keys too); numbers, booleans and null stay.
 */
function fenceValue(value, key, seat) {
  if (typeof value === 'string') {
    const keep = value === '' || (!FREE_TEXT_FIELDS.has(key) && isStructural(value, key))
    return keep ? value : untrusted(value, { source: key ?? 'text', seat })
  }
  if (Array.isArray(value)) return value.map(item => fenceValue(item, key, seat))
  if (value === null || typeof value !== 'object') return value
  const owner = authorOf(value) ?? seat
  return Object.fromEntries(Object.entries(value)
    .map(([name, item]) => [fenceKey(name), fenceValue(item, name, owner)]))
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
