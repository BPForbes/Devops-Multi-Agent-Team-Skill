#!/usr/bin/env node
// Measured seat effort: active time and tokens between two points of a
// session transcript. These figures only calibrate: virtual time comes from
// story points on the clock (devops-clock.mjs), never from them.
import fs from 'node:fs'

import { CLOCK_CONFIG } from './devops-clock.mjs'
import { argOf, isMain } from './devops-main.mjs'
import { need } from './devops-store.mjs'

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

if (isMain(import.meta.url)) {
  try {
    const [word, ...rest] = process.argv.slice(2)
    need(word === 'usage', 'usage: devops-effort usage --transcript FILE --from ISO --to ISO')
    console.log(JSON.stringify(usage(rest)))
  } catch (error) {
    console.error(`devops-effort: ${error.message}`)
    process.exitCode = 2
  }
}
