// Pure rules. The caller persists and routes what this returns.

export const CHECKIN_STATUSES = Object.freeze(['ok', 'blocked', 'failed', 'done'])
export const CHECKIN_NEEDS = Object.freeze(['none', 'seat', 'manager', 'orchestrator', 'human'])
export const MAX_TURNS = 3
export const MAX_MEETING_TOKENS = 2000
export const STALL_TICKS = 3

/** Checks a CheckIn body. Returns { ok, errors }. */
export function checkCheckIn(body) {
  const errors = []
  if (!CHECKIN_STATUSES.includes(body?.status)) {
    errors.push(`status must be one of ${CHECKIN_STATUSES.join(', ')}`)
  }
  if (!CHECKIN_NEEDS.includes(body?.needs)) {
    errors.push(`needs must be one of ${CHECKIN_NEEDS.join(', ')}`)
  }
  if (typeof body?.summary !== 'string' || body.summary.trim() === '') {
    errors.push('summary is required')
  }
  return { ok: errors.length === 0, errors }
}

/** The time `at` names, in milliseconds; 0 when it names none. */
export const timeOf = at => Date.parse(at ?? '') || 0

const pairKey = row => `${row.seat}:${row.item}`

const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g

/** True when `text` names the id `id` whole: `item-1` is not named by `item-10`. */
export function namesId(text, id) {
  const escaped = String(id).replace(REGEX_SPECIALS, '\\$&')
  return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`).test(String(text ?? ''))
}

/**
 * The { seat, item } pairs done in `rows` and not done in `baseline`. Both
 * are { seat, item, state } rows; a pair missing from the baseline was open.
 */
export function finishedSince(rows, baseline) {
  const before = new Set(baseline.filter(r => r.state === 'done').map(pairKey))
  return rows.filter(r => r.state === 'done' && !before.has(pairKey(r)))
    .map(({ seat, item }) => ({ seat, item }))
    .sort((a, b) => pairKey(a).localeCompare(pairKey(b)))
}

/**
 * Board work a team raises at its daily: assignments not yet raised, that is
 * not in `listed` and done after `since(seat)`. `onTeam(seat)` keeps the
 * team's current seats. Returns { seat, item }.
 */
export function boardWorkDone(assignments, { since, onTeam, listed = new Set() }) {
  const rows = Object.entries(assignments ?? {}).filter(([, w]) => onTeam(w.agent))
  const now = rows.map(([id, w]) => ({ seat: w.agent, item: id, state: w.state }))
  const raised = ([id, w]) => w.state === 'done'
    && (listed.has(id) || timeOf(w.done_at) <= timeOf(since(w.agent)))
  const before = rows.map(([id, w]) => ({
    seat: w.agent, item: id, state: raised([id, w]) ? 'done' : 'open',
  }))
  return finishedSince(now, before)
}
