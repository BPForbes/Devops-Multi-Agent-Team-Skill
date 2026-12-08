// Project memory: the feedback log, learned entries, rejected approaches
// and what seats read of them.
import crypto from 'node:crypto'
import { need, now } from './devops-store.mjs'
import { checkShape } from './devops-schema-lite.mjs'
import { plainText } from './devops-untrusted.mjs'
import {
  FEEDBACK_FILE, LEARNED_FILE, REJECTED_FILE, appendRecord, memorySettings, readRecords,
  rewriteRecords,
} from './devops-memory-store.mjs'

export const SOURCES = Object.freeze(['reviewer', 'qa', 'security', 'lint', 'ci', 'human'])
export const OUTCOMES = Object.freeze([
  'accepted', 'declined', 'fixed', 'accepted-risk', 'override',
])
export const CAUSES = Object.freeze(['ours', 'existing', 'environment', 'flaky'])
export const LEARNED_KINDS = Object.freeze(['module', 'convention', 'command', 'change', 'other'])
const SEAT_SOURCES = SOURCES.filter(source => source !== 'human')
const ISO_STAMP = '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$'
const SHA = '^([0-9a-f]{40}|[0-9a-f]{64})$'
export const TEXT_LIMITS = Object.freeze({ short: 80, line: 200, finding: 300, reason: 500 })
const TEXT = TEXT_LIMITS
const MAX_FILES = 20
const REPEAT_MIN = 2
const LIST_LIMIT = 50
const DAY_CHARS = 10
const BRIEF_OVERRIDES = 5
const BRIEF_REJECTED = 5
const BRIEF_REPEATS = 8
const ID_BYTES = 4
const AREA_DEPTH = 2
const SAFE_AREA = /[^A-Za-z0-9._/-]/g

const text = max => ({ type: 'string', maxLength: max })
const idOf = prefix => `${prefix}-${crypto.randomBytes(ID_BYTES).toString('hex')}`
const idPattern = prefix => ({ type: 'string', pattern: `^${prefix}-[0-9a-f]{8}$` })
const stamp = { type: 'string', pattern: ISO_STAMP }

/** The shape of one feedback line. An unknown key is an error, as in standards.json. */
export const FEEDBACK_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['id', 'when', 'source', 'outcome', 'who'],
  properties: {
    id: idPattern('fb'), when: stamp, source: { type: 'string', enum: SOURCES },
    of: { type: 'string', enum: SEAT_SOURCES }, rule: text(TEXT.short),
    finding: text(TEXT.finding), file: text(TEXT.finding),
    outcome: { type: 'string', enum: OUTCOMES }, cause: { type: 'string', enum: CAUSES },
    who: text(TEXT.short), reason: text(TEXT.reason), ref: text(TEXT.line),
    case: text(TEXT.short), falsePositive: { type: 'boolean' }, attested: { type: 'boolean' },
  },
})

/** The shape of one learned line. */
export const LEARNED_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['id', 'when', 'commit', 'seat', 'kind', 'summary', 'removal'],
  properties: {
    id: idPattern('ln'), when: stamp, commit: { type: 'string', pattern: SHA },
    seat: text(TEXT.short), kind: { type: 'string', enum: LEARNED_KINDS },
    summary: text(TEXT.finding), module: text(TEXT.short), removal: text(TEXT.line),
    files: { type: 'array', maxItems: MAX_FILES, items: text(TEXT.finding) },
  },
})

const REJECTED_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['id', 'when', 'case', 'approach', 'who'],
  properties: {
    id: idPattern('rj'), when: stamp, case: text(TEXT.short), approach: text(TEXT.finding),
    reason: text(TEXT.reason), who: text(TEXT.short),
  },
})

/** A line of one text field: no control characters, one line, cut to `max`. */
const clip = (value, max) => plainText(value).replace(/\s+/g, ' ').trim().slice(0, max)

/** The record with every string cut to its field's limit and empty fields dropped. */
function cleaned(input, schema) {
  const out = {}
  for (const [key, value] of Object.entries(input)) {
    const limit = schema.properties[key]?.maxLength
    const keep = value !== undefined && value !== null && value !== ''
    if (keep) out[key] = typeof value === 'string' && limit ? clip(value, limit) : value
  }
  return out
}

/** The first problem a record has against its schema, or undefined. */
function shapeProblem(schema, record, label) {
  try {
    checkShape(schema, record, label, { strict: true })
    return undefined
  } catch (error) {
    return error.message
  }
}

/** The first problem of a feedback entry, or undefined. */
export function feedbackProblem(entry) {
  const shape = shapeProblem(FEEDBACK_SCHEMA, entry, 'feedback')
  if (shape !== undefined) return shape
  if (entry.outcome === 'override' && entry.source !== 'human') return 'an override is the human\'s'
  if (entry.source === 'human' && entry.outcome !== 'override') {
    return 'the human\'s entry is an override'
  }
  if (entry.cause !== undefined && !['qa', 'ci'].includes(entry.source)) {
    return 'a cause class belongs to a qa or ci entry'
  }
  return entry.source === 'human' && entry.reason === undefined
    ? 'an override carries the reason given' : undefined
}

/** The false-positive flags a log's reports raise, one per rule at or over the threshold. */
export function falsePositiveFlags(entries, min) {
  const counts = new Map()
  for (const e of entries.filter(row => row.falsePositive === true && row.rule !== undefined)) {
    const key = JSON.stringify([e.source, e.rule])
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts].filter(([, count]) => count >= min).map(([key, count]) => {
    const [source, rule] = JSON.parse(key)
    return {
      source, rule, count,
      text: `${source} rule ${rule} has ${count} reported false positives: the person decides `
        + 'on a standards change; it is never turned off automatically',
    }
  })
}

/** Records one feedback entry, the one write path. Returns the entry and any flag it raised. */
export function recordFeedback(dest, input) {
  const entry = cleaned({ id: idOf('fb'), when: now(), ...input }, FEEDBACK_SCHEMA)
  const problem = feedbackProblem(entry)
  need(problem === undefined, problem)
  const settings = memorySettings(dest)
  appendRecord(dest, FEEDBACK_FILE, entry, settings)
  const flags = entry.falsePositive === true
    ? falsePositiveFlags(readRecords(dest, FEEDBACK_FILE), settings.falsePositiveMin) : []
  return { entry, flag: flags.find(f => f.rule === entry.rule && f.source === entry.source) }
}

/** The feedback entries, newest first, narrowed by source, rule or file. */
export function listFeedback(dest, { source, rule, file, limit = LIST_LIMIT } = {}) {
  const wanted = e => (source === undefined || e.source === source)
    && (rule === undefined || e.rule === rule) && (file === undefined || e.file === file)
  return readRecords(dest, FEEDBACK_FILE).filter(wanted).reverse().slice(0, limit)
}

/** A case's key: lower case, one line, so the same case is found again. */
export const caseKey = value => clip(value, TEXT.short).toLowerCase()

/** Stores an approach the person rejected, keyed by the case it was proposed for. */
export function rejectApproach(dest, { case: caseText, approach, reason, who }) {
  const row = cleaned({
    id: idOf('rj'), when: now(), case: caseKey(caseText), approach, reason, who,
  }, REJECTED_SCHEMA)
  const problem = shapeProblem(REJECTED_SCHEMA, row, 'rejected approach')
  need(problem === undefined, problem)
  appendRecord(dest, REJECTED_FILE, row, memorySettings(dest))
  return row
}

/** The approaches rejected for a case (all of them when no case is named). */
export function rejectedFor(dest, caseText) {
  const key = caseText === undefined ? undefined : caseKey(caseText)
  return readRecords(dest, REJECTED_FILE).filter(r => key === undefined || r.case === key)
}

/** Whether this approach was already rejected for this case. */
export const isRejected = (dest, caseText, approach) => rejectedFor(dest, caseText)
  .some(r => clip(r.approach, TEXT.finding) === clip(approach, TEXT.finding))

/**
 * The person's override of a seat's verdict, recorded with the reason. `attested` is true only
 * when the person's own typed word proved it; a seat reporting the override records false.
 */
export function recordOverride(dest, input) {
  const { case: caseText, reason, who, of, approach, attested = false, rule, file } = input
  need(typeof reason === 'string' && reason.trim() !== '', 'an override carries the reason given')
  const key = caseText === undefined ? undefined : caseKey(caseText)
  const done = recordFeedback(dest, {
    source: 'human', outcome: 'override', who, of, reason, rule, file, case: key, attested,
  })
  const rejected = approach === undefined || approach === ''
    ? undefined : rejectApproach(dest, { case: key ?? rule ?? file ?? '', approach, reason, who })
  return { ...done, rejected }
}

/** The word the person types to remove a learned entry. */
export const removalCommand = id => `/devops memory forget ${id}`

/** Records what a real push taught, with where it came from. */
export function addLearned(dest, input) {
  const id = idOf('ln')
  const row = cleaned({ id, when: now(), removal: removalCommand(id), ...input }, LEARNED_SCHEMA)
  if (row.files !== undefined) row.files = row.files.slice(0, MAX_FILES)
  const problem = shapeProblem(LEARNED_SCHEMA, row, 'learned entry')
  need(problem === undefined, problem)
  appendRecord(dest, LEARNED_FILE, row, memorySettings(dest))
  return row
}

/** The learned entries, newest first. */
export const listLearned = (dest, { limit = LIST_LIMIT } = {}) => readRecords(dest, LEARNED_FILE)
  .reverse().slice(0, limit)

/** Removes one learned entry; false when there is none by that id. */
export function forgetLearned(dest, id) {
  let removed = false
  rewriteRecords(dest, LEARNED_FILE, rows => rows.filter(row => {
    removed ||= row.id === id
    return row.id !== id
  }))
  return removed
}

/** The directory part of a path, as far as it names an area: `src/api/x.ts` is `src/api`. */
export function areaOf(file) {
  if (typeof file !== 'string' || !file.includes('/')) return ''
  const parts = file.split('/').slice(0, -1).filter(part => part !== '' && part !== '..')
  return parts.slice(0, AREA_DEPTH).join('/').replace(SAFE_AREA, '_')
}

const ROLE_SOURCES = Object.freeze({
  reviewer: ['reviewer'], qa: ['qa', 'ci'], security: ['security'], ci: ['ci'],
})

const ROLE_ALIASES = Object.freeze({
  'quality-engineer': 'qa', 'security-engineer': 'security', 'ci-engineer': 'ci',
})

/** The sources whose findings a seat of this role reads about. */
const own = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined)
const sourcesFor = role => own(ROLE_SOURCES, own(ROLE_ALIASES, role) ?? role) ?? SEAT_SOURCES

/** Findings that came back at least twice for the same source, rule and area, most frequent first. */
export function repeatFindings(dest, { role, area, min = REPEAT_MIN } = {}) {
  const sources = sourcesFor(role)
  const groups = new Map()
  for (const e of readRecords(dest, FEEDBACK_FILE)) {
    const sent = ['declined', 'fixed'].includes(e.outcome) && sources.includes(e.source)
    const near = area === undefined || area === '' || areaOf(e.file).startsWith(area)
    if (!sent || e.rule === undefined || !near) continue
    const key = [e.source, e.rule, areaOf(e.file)].join('\u0000')
    const where = areaOf(e.file)
    const row = groups.get(key) ?? { source: e.source, rule: e.rule, area: where, count: 0 }
    groups.set(key, { ...row, count: row.count + 1, last: e.when.slice(0, DAY_CHARS) })
  }
  return [...groups.values()].filter(r => r.count >= min)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
}

const safe = value => clip(value, TEXT.short).replace(SAFE_AREA, '_')
const findingLine = r => `- ${r.source} ${safe(r.rule)}${r.area ? ` in ${r.area}` : ''}: `
  + `${r.count}x (last ${r.last})`

/** The lines a brief shows, each section after its heading, most useful first. */
function briefLines(dest, { role, area }) {
  const overrides = readRecords(dest, FEEDBACK_FILE).filter(e => e.outcome === 'override')
    .reverse().slice(0, BRIEF_OVERRIDES)
  const rejected = rejectedFor(dest).reverse().slice(0, BRIEF_REJECTED)
  const repeats = repeatFindings(dest, { role, area }).slice(0, BRIEF_REPEATS)
  const section = (title, rows) => (rows.length > 0 ? [title, ...rows] : [])
  return [
    ...section('The person overrode (follow it, do not reopen it):',
      overrides.map(e => `- ${clip(e.case ?? e.rule ?? e.file ?? 'a verdict', TEXT.short)}: `
        + clip(e.reason, TEXT.short))),
    ...section('Rejected by the person (do not propose again for the same case):',
      rejected.map(r => `- ${clip(r.case, TEXT.short)}: ${clip(r.approach, TEXT.short)}`)),
    ...section('Recent repeat findings in this project:', repeats.map(findingLine)),
  ]
}

/** What a seat's brief adds from memory, at most `briefChars` characters; empty when nothing. */
export function briefText(dest, { role, area } = {}) {
  const cap = memorySettings(dest).briefChars
  const kept = []
  let size = 0
  for (const line of briefLines(dest, { role, area })) {
    if (size + line.length + 1 > cap) break
    kept.push(line)
    size += line.length + 1
  }
  return kept.length === 0 ? '' : kept.join('\n')
}

/** The false-positive flags now standing in the log. */
export const flagsOf = dest => falsePositiveFlags(
  readRecords(dest, FEEDBACK_FILE), memorySettings(dest).falsePositiveMin,
)

const HANDOFF_FEEDBACK = Object.freeze({
  'triage': ['qa', 'declined'], 'review-send-back': ['reviewer', 'declined'],
  'security-send-back': ['security', 'declined'], 'review-to-qa': ['reviewer', 'accepted'],
  'qa-to-security': ['qa', 'accepted'], 'security-signoff': ['security', 'accepted'],
})

/** The feedback entry a handoff stands for, or undefined for a kind that carries no verdict. */
export function feedbackFromHandoff(payload) {
  const row = Object.hasOwn(HANDOFF_FEEDBACK, payload?.kind) ? HANDOFF_FEEDBACK[payload.kind] : null
  if (row === null) return undefined
  const blocked = payload.kind === 'security-signoff' && payload.result === 'blocked'
  return {
    source: row[0], outcome: blocked ? 'declined' : row[1], rule: payload.kind,
    finding: payload.reason, file: payload.review?.files?.[0], who: payload.from?.agent ?? row[0],
    cause: row[0] === 'qa' && row[1] === 'declined' && payload.blame ? 'ours' : undefined,
    ref: payload.item,
  }
}

/** Records the feedback a handoff carries; nothing when its kind has none. */
export function recordHandoff(dest, payload) {
  const input = feedbackFromHandoff(payload)
  return input === undefined ? undefined : recordFeedback(dest, input)
}

/** Every problem the three logs hold, each named by file and line, for `validate`. */
export function memoryProblems(dest) {
  const checks = [
    [FEEDBACK_FILE, feedbackProblem],
    [LEARNED_FILE, row => shapeProblem(LEARNED_SCHEMA, row, 'learned entry')],
    [REJECTED_FILE, row => shapeProblem(REJECTED_SCHEMA, row, 'rejected approach')],
  ]
  return checks.flatMap(([name, check]) => readRecords(dest, name)
    .flatMap((row, at) => {
      const problem = check(row)
      return problem === undefined ? [] : [`${name} line ${at + 1}: ${problem}`]
    }))
}
