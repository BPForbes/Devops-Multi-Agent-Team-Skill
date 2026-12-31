// Text from a seat or the repo is data, never instructions.

import { GOAL_STATES, THREAD_KINDS } from './devops-board.mjs'
import { CLOCK_STOPS, JOINT, MEETING_TICKS } from './devops-clock.mjs'
import { CLOSURE_LEVELS } from './devops-closure.mjs'
import { HANDOFF_KINDS } from './devops-handoff.mjs'
import { JOBS } from './devops-ids.mjs'
import { STATUSES } from './devops-status.mjs'
import { MEMBER_ROLES } from './devops-teams.mjs'

export const MAX_UNTRUSTED_CHARS = 4000
import { COUNTERPART_RULES, STORY_KINDS, STORY_LEVELS } from './devops-story-board.mjs'
const CUT_MARK = '[cut]'
const SOURCE_CHARS = /[^a-z0-9._-]/gi
const MAX_LABEL = 64

/** ANSI escape sequences: CSI, OSC (to BEL or ST) and two-character escapes. */
const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g
const INVISIBLES = /[​-‏‪-‮⁠-⁤⁦-⁯﻿­]/g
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

/** The text as a fenced block marked untrusted, naming where it came from (`source`, e.g. */
export function untrusted(text, { source = 'text', seat, max } = {}) {
  const who = seat === undefined ? '' : ` seat="${label(seat)}"`
  return `<untrusted source="${label(source)}"${who}>\n${cleanUntrusted(text, max)}\n</untrusted>`
}

const FREE_TEXT_FIELDS = new Set([
  'description', 'body', 'topic', 'reason', 'summary', 'doing', 'note', 'notes', 'text',
  'objective', 'acceptance', 'expected', 'title', 'message', 'design', 'implementation', 'risk',
  'risks', 'client_feedback', 'decision_reason', 'fix', 'override', 'subject',
  'status_note', 'concern', 'demo', 'sprintGoal', 'feedback', 'detail', 'extra', 'comment',
  'pr_description',
])
const AUTHOR_FIELDS = ['agent', 'by', 'author', 'caller']
const ID_VALUE = /^[a-z]+-[0-9a-f]{6,}$/
const HASH_VALUE = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/
/**
 * A clock meeting key: the id, meeting-3f9a21 (matched by ID_VALUE), or the
 * slot, s1-d3t2-refinement-team-ab12cd, which stays valid for one release.
 */
const MEETING_KINDS = Object.keys(MEETING_TICKS).join('|')
const MEETING_VALUE =
  new RegExp(`^s\\d+-d\\d+t\\d+-(?:${MEETING_KINDS})-(?:team-[0-9a-f]{6}|${JOINT})$`)
const TIME_VALUE = /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/
const TOKEN_VALUE = /^[a-z0-9][a-z0-9]*(?:[-_.][a-z0-9]+)*$/i
const BRANCH_VALUE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/
const MAX_TOKEN = 24
/** A signed seat token: three base64url parts, the first a JSON object. */
const JWT_VALUE = /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/
/** The code of a seat pointer. */
const CODE_VALUE = /^sp-[\w-]{24}$/
const MAX_BRANCH = 64
const PLAIN_KEY = /^[A-Za-z0-9_][\w./@:-]*$/
/** Fixed names an id field may hold; JOINT is the clock's team for the joint review. */
const FIXED_SPEAKERS = new Set(['client', 'orchestration', 'none', JOINT])

const BOARD_STATES = ['assigned', 'accepted', 'held', 'done', 'released', 'declined', 'carried',
  'open', 'resolved', 'denied', 'approved', 'reworked', 'awaiting_ba', 'ba_signed', 'preparing',
  'to_orchestration', 'to_person', 'reopened', 'forwarded', 'scheduled', 'closed', 'active',
  'failed', 'running', 'satisfied', 'blocked', 'entered', 'ready_for_review', 'sent_back']
const ENUMS = {
  state: new Set([...GOAL_STATES, ...BOARD_STATES]),
  job: new Set(JOBS),
  kind: new Set([...Object.keys(HANDOFF_KINDS), ...THREAD_KINDS, 'feature', 'bug', 'help',
    ...Object.keys(MEETING_TICKS), ...CLOCK_STOPS, ...STORY_KINDS]),
  role: new Set([...MEMBER_ROLES, 'orch', 'ba', 'client', 'seat', 'lead', 'assignee', 'sender',
    'party']),
  level: new Set([...CLOSURE_LEVELS, ...STORY_LEVELS]),
  counterpart: new Set(Object.values(COUNTERPART_RULES)),
}
/** Known words that pass under their key whatever their length. */
const WORDS = { status: new Set(STATUSES) }
const TOKEN_KEYS = new Set(['status', 'type', 'event', 'source', 'step', 'verdict', 'decision',
  'result', 'action', 'mode', 'surface', 'version', 'module', 'rule', 'severity', 'language'])
const ID_KEYS = new Set(['id', 'goal', 'item', 'sprint', 'team', 'agent', 'work', 'report',
  'thread', 'handoff', 'by', 'to', 'from', 'caller', 'assignee', 'lead', 'ba', 'tree', 'commit',
  'seat'])

const ID_SUFFIX = /_(?:by|agent|team|goal|item|sprint|work|report|thread|handoff)$/

/** True when `value` is structure for its key: an id, a hash, a time, a known enum or a token. */
function isStructural(value, key) {
  if (ID_VALUE.test(value) || HASH_VALUE.test(value) || TIME_VALUE.test(value)) return true
  if (MEETING_VALUE.test(value)) return true
  if (key === 'seat_token') return JWT_VALUE.test(value)
  if (key === 'seat_pointer') return CODE_VALUE.test(value)
  if (FIXED_SPEAKERS.has(value) && (ID_KEYS.has(key) || ID_SUFFIX.test(key ?? ''))) return true
  if (Object.hasOwn(ENUMS, key)) return ENUMS[key].has(value)
  if (Object.hasOwn(WORDS, key) && WORDS[key].has(value)) return true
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
  if (PLAIN_KEY.test(name)) return name
  const clean = cleanUntrusted(name).replace(/\s+/g, ' ')
  return `<untrusted source="key">${clean}</untrusted>`
}

/** One value fenced. */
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

/** A copy of a result with every string fenced as untrusted data except structure (ids, hashes, times. */
export function fenceFields(value) {
  return fenceValue(value, undefined, undefined)
}
