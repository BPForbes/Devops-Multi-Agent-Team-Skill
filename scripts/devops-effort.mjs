#!/usr/bin/env node
// Measured seat effort: active time and tokens between two points of a
// session transcript. These figures only calibrate: virtual time comes from
// story points on the clock (devops-clock.mjs), never from them.
import fs from 'node:fs'
import path from 'node:path'

import { CLOCK_CONFIG, CLOCK_FILE } from './devops-clock.mjs'
import { isAgentId } from './devops-ids.mjs'
import { argOf, isMain } from './devops-main.mjs'
import { need, projectPath } from './devops-store.mjs'

/** Where the stop hook appends its effort records, one JSON line each. */
export const EFFORT_FILE = path.join('.devops', 'effort.jsonl')

const MINUTE_MS = 60000
/** Gaps longer than this between transcript entries count as this long (the seat waited). */
export const GAP_CAP_MS = 2 * MINUTE_MS
/** Human-equivalent minutes per story point: 8 ticks of 15 minutes. */
export const POINT_MINUTES = CLOCK_CONFIG.ticksPerPoint * CLOCK_CONFIG.tickMinutes
/** The rolling ratio's smoothing and its clamp. */
export const RATIO_SMOOTHING = 0.3
export const RATIO_MIN = 1
export const RATIO_MAX = 100
const TOKEN_FIELDS = Object.freeze([
  'input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens',
])

/**
 * The transcript's entries with a time: { ms, id, usage }. Lines that are not
 * JSON, or carry no timestamp, are skipped. Fields read: `timestamp`,
 * `message.id` and `message.usage` of each JSONL line.
 */
export function parseTranscript(text) {
  const entries = []
  for (const line of String(text).split('\n')) {
    if (line.trim() === '') continue
    let row
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    const ms = Date.parse(row?.timestamp ?? '')
    if (Number.isNaN(ms)) continue
    entries.push({ ms, id: row.message?.id, usage: row.message?.usage })
  }
  return entries.sort((a, b) => a.ms - b.ms)
}

const inWindow = (entries, from, to) => entries.filter(e => e.ms >= from && e.ms <= to)

/** The four token counts in a window; a streamed reply (one message id) counts once. */
export function tokensBetween(entries, from, to) {
  const byId = new Map()
  for (const entry of inWindow(entries, from, to)) {
    if (entry.usage === undefined || entry.usage === null) continue
    const key = entry.id ?? `at-${entry.ms}`
    const seen = byId.get(key) ?? {}
    byId.set(key, Object.fromEntries(TOKEN_FIELDS.map(field =>
      [field, Math.max(seen[field] ?? 0, Number(entry.usage[field]) || 0)])))
  }
  const total = Object.fromEntries(TOKEN_FIELDS.map(field => [field, 0]))
  for (const usage of byId.values()) for (const field of TOKEN_FIELDS) total[field] += usage[field]
  return total
}

/** Active milliseconds in a window: the gaps between entries, each capped at GAP_CAP_MS. */
export function activeMsBetween(entries, from, to, cap = GAP_CAP_MS) {
  const times = inWindow(entries, from, to).map(e => e.ms)
  let total = 0
  for (let i = 1; i < times.length; i += 1) total += Math.min(cap, times[i] - times[i - 1])
  return total
}

/** One effort record for a window. */
export function effortBetween(entries, from, to) {
  need(to >= from, 'the window ends after it starts')
  return {
    from: new Date(from).toISOString(), to: new Date(to).toISOString(),
    active_ms: activeMsBetween(entries, from, to), tokens: tokensBetween(entries, from, to),
  }
}

/** Human-equivalent minutes for story points: 120 a point. */
export const humanMinutesFromPoints = points => points * POINT_MINUTES

/** Human minutes per seat minute; undefined when the seat spent no measured time. */
export function observedRatio(humanMinutes, agentMs) {
  if (!(agentMs > 0)) return undefined
  return humanMinutes / (agentMs / MINUTE_MS)
}

const clamp = value => Math.min(RATIO_MAX, Math.max(RATIO_MIN, value))

/** The rolling ratio moved toward an observation, smoothed and clamped. */
export function updateRatio(previous, observed) {
  if (observed === undefined || !Number.isFinite(observed)) return previous
  if (previous === undefined) return clamp(observed)
  return clamp(previous + RATIO_SMOOTHING * (observed - previous))
}

/** Seat time as human-equivalent minutes at `ratio`. */
export const virtualMinutes = (agentMs, ratio) => (agentMs / MINUTE_MS) * ratio

function usage(argv) {
  const file = argOf(argv, '--transcript')
  const from = Date.parse(argOf(argv, '--from') ?? '')
  const to = Date.parse(argOf(argv, '--to') ?? '')
  need(file !== undefined && !Number.isNaN(from) && !Number.isNaN(to),
    'usage: devops-effort usage --transcript FILE --from ISO --to ISO')
  return effortBetween(parseTranscript(fs.readFileSync(file, 'utf8')), from, to)
}

/** One effort line as an object; a damaged line reads as undefined and is skipped. */
function parsedLine(line) {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}

/** The end of the last record this session wrote to `file`, in ms; undefined when none. */
function lastStop(file, session) {
  if (!fs.existsSync(file)) return undefined
  const mine = fs.readFileSync(file, 'utf8').split('\n').filter(line => line.trim() !== '')
    .map(parsedLine).filter(row => row?.session === session)
  return mine.length === 0 ? undefined : Date.parse(mine.at(-1).to)
}

/**
 * The effort record for a Stop or SubagentStop hook input: tokens and active
 * time since the session's last record (or its first entry) up to its newest
 * transcript entry. Undefined when the transcript has nothing new.
 */
export function hookRecord(input, { since, seat } = {}) {
  const entries = parseTranscript(fs.readFileSync(input.transcript_path, 'utf8'))
  if (entries.length === 0) return undefined
  const from = since === undefined ? entries[0].ms : since
  const to = entries.at(-1).ms
  if (to <= from && since !== undefined) return undefined
  // The entry at the last stop was counted then: tokens start just after it.
  const tokens = tokensBetween(entries, since === undefined ? from : since + 1, to)
  return {
    session: input.session_id ?? input.conversation_id ?? null,
    event: input.hook_event_name ?? null,
    seat: seat ?? null, ...effortBetween(entries, from, to), tokens,
  }
}

/** The project a hook input is for. */
const destOf = (input, env = process.env) => input.cwd ?? env.CLAUDE_PROJECT_DIR ?? process.cwd()

/**
 * Appends one effort record for the hook input in `text` to the project's
 * effort file. Only a project that has started its clock is measured. These
 * figures calibrate; they never move the clock. Returns the record, or
 * undefined when nothing was written.
 */
export function recordStop(text, env = process.env) {
  const input = JSON.parse(text)
  const dest = destOf(input, env)
  if (!fs.existsSync(projectPath(dest, CLOCK_FILE))) return undefined
  const file = projectPath(dest, EFFORT_FILE)
  const since = lastStop(file, input.session_id ?? null)
  const record = hookRecord(input, { since, seat: env.DEVOPS_SEAT })
  if (record === undefined) return undefined
  fs.appendFileSync(file, `${JSON.stringify(record)}\n`)
  return record
}

/**
 * S-23: a turn that ended shows the seat was thinking, which no tool call
 * shows, so it renews the seat's activity mark on the clock. Only a seat hash
 * is marked, and a mark that fails never fails the stop.
 */
export async function markThinking(dest, record) {
  if (!isAgentId(record?.seat ?? '') || !(record.active_ms > 0)) return false
  try {
    const { clockTouch } = await import('./devops-orchestrate.mjs')
    clockTouch(dest, record.seat)
    return true
  } catch {
    return false
  }
}

/**
 * S-23: a tool call shows a bound seat is at work inside a long turn, so it
 * renews the seat's activity mark. A session with no bound seat marks nothing.
 */
export async function markToolCall(text, env = process.env) {
  if (!isAgentId(env.DEVOPS_SEAT ?? '')) return false
  const dest = destOf(JSON.parse(text), env)
  if (!fs.existsSync(projectPath(dest, CLOCK_FILE))) return false
  const { clockTouch } = await import('./devops-orchestrate.mjs')
  clockTouch(dest, env.DEVOPS_SEAT)
  return true
}

const TURN_OPENS = Object.freeze(['UserPromptSubmit', 'SubagentStart'])
const TURN_EVENTS = Object.freeze([
  ...TURN_OPENS, 'Stop', 'SubagentStop', 'StopFailure', 'SessionEnd',
])

/** The turn change a hook input stands for; SessionEnd closes every turn. */
function turnOf({ hook_event_name: event, agent_id: agent }) {
  const open = TURN_OPENS.includes(event)
  if (event === 'SessionEnd') return { open, active: false }
  return { open, key: agent ?? 'main' }
}

/**
 * S-23: thinking makes no tool call, so a bound seat's open turn is recorded
 * on the clock from the hook that starts it to the one that ends it.
 */
export async function markTurn(text, env = process.env) {
  const input = JSON.parse(text)
  if (!isAgentId(env.DEVOPS_SEAT ?? '')) return false
  if (!TURN_EVENTS.includes(input.hook_event_name)) return false
  const { clockTurn } = await import('./devops-orchestrate.mjs')
  clockTurn(destOf(input, env), env.DEVOPS_SEAT, turnOf(input))
  return true
}

/** The turn-only entry point: it prints nothing and never fails the session. */
async function turn() {
  try {
    await markTurn(fs.readFileSync(0, 'utf8'))
  } catch {
    // A clock that cannot take the turn leaves the shorter stall limit.
  }
}

/** The PostToolUse entry point: a mark that fails never fails the call. */
async function alive() {
  try {
    await markToolCall(fs.readFileSync(0, 'utf8'))
  } catch {
    // The tool already ran; a clock that cannot take the mark changes nothing.
  }
}

/** The hook entry point: it never blocks or fails the session it measures. */
async function hook() {
  try {
    const text = fs.readFileSync(0, 'utf8')
    // First, so a transcript that cannot be read still closes the turn.
    await markTurn(text)
    const record = recordStop(text)
    await markThinking(destOf(JSON.parse(text)), record)
  } catch {
    // A session that cannot be measured still stops normally.
  }
}

const USAGE = 'usage: devops-effort usage --transcript FILE --from ISO --to ISO'
  + ' | devops-effort hook | devops-effort alive | devops-effort turn'

if (isMain(import.meta.url)) {
  try {
    const [word, ...rest] = process.argv.slice(2)
    need(['usage', 'hook', 'alive', 'turn'].includes(word), USAGE)
    // Not awaited: the orchestrator imports this module, so awaiting deadlocks.
    if (word === 'hook') hook()
    else if (word === 'alive') alive()
    else if (word === 'turn') turn()
    else console.log(JSON.stringify(usage(rest)))
  } catch (error) {
    console.error(`devops-effort: ${error.message}`)
    process.exitCode = 2
  }
}
