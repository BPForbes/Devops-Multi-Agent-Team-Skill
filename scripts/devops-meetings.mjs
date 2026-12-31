// Pure rules. The caller persists and routes what this returns.

export const CHECKIN_STATUSES = Object.freeze(['ok', 'blocked', 'failed', 'done'])
export const CHECKIN_NEEDS = Object.freeze(['none', 'seat', 'manager', 'orchestrator', 'human'])
export const MAX_TURNS = 3
export const MAX_MEETING_TOKENS = 2000
export const STALL_TICKS = 3
export const ONE_ON_ONE_TOPICS = Object.freeze([
  'progress', 'blockers', 'workload', 'primary/secondary mix',
])

const SKIP_NO_CHANGE = 'no seat changed state since the last standup'
const SKIP_NO_WORK = 'no seat has open work or work finished since the last standup'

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

/** Each active seat's item and its state, as { seat, item, state } rows. */
function stateRows(assignments, items) {
  const stateOf = new Map(items.map(item => [item.id, item.state]))
  return assignments
    .filter(a => a.active)
    .map(a => ({ seat: a.seat, item: a.item, state: stateOf.get(a.item) ?? 'unknown' }))
}

/** What each seat is doing now, as sorted text. Unchanged means nothing moved. */
export function stateSignature(assignments, items) {
  return stateRows(assignments, items).map(r => `${pairKey(r)}:${r.state}`).sort().join('|')
}

/** The rows a state signature was made from; none for no signature. */
function signatureRows(signature) {
  if (!signature) return []
  return signature.split('|').map(text => {
    const [seat, item, ...state] = text.split(':')
    return { seat, item, state: state.join(':') }
  })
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

/** The seats with open work or work finished since the last standup. */
function invitedSeats(assignments, items, workDone) {
  const open = new Set(items.filter(item => item.state !== 'done').map(item => item.id))
  const seats = assignments.filter(a => a.active && open.has(a.item)).map(a => a.seat)
  return [...new Set([...seats, ...workDone.map(w => w.seat)])].sort()
}

/**
 * Decides whether a standup runs this tick. It is skipped, with the reason
 * logged, when no seat has open or newly finished work, or nothing changed
 * since the last one. Returns { kind: 'skipped', reason } or
 * { kind: 'invite', meeting }; the meeting lists `work_done`.
 */
export function openStandup({ tick, assignments, items, lastSignature }) {
  const workDone = finishedSince(stateRows(assignments, items), signatureRows(lastSignature))
  const attendees = invitedSeats(assignments, items, workDone)
  if (attendees.length === 0) return { kind: 'skipped', tick, reason: SKIP_NO_WORK }
  const signature = stateSignature(assignments, items)
  if (signature === lastSignature) return { kind: 'skipped', tick, reason: SKIP_NO_CHANGE }
  const meeting = {
    meeting_kind: 'standup',
    at_tick: tick,
    attendees,
    replies: {},
    updates: [],
    max_turns: MAX_TURNS,
    signature,
    work_done: workDone,
  }
  return { kind: 'invite', meeting }
}

/** The items a meeting lists as finished by `seat`. */
const doneBy = (meeting, seat) => (meeting.work_done ?? [])
  .filter(w => w.seat === seat).map(w => w.item)

/**
 * Records a seat's MeetingUpdate. Only an invited seat replies, once, and
 * its `did` names each item it finished since the last standup.
 */
export function recordUpdate(meeting, { seat, did, will_do: willDo, blocked }) {
  if (!meeting.attendees.includes(seat)) return { ok: false, reason: `${seat} is not invited` }
  if (meeting.replies[seat] === true) return { ok: false, reason: `${seat} already replied` }
  const finished = doneBy(meeting, seat)
  const named = item => (did ?? []).some(text => namesId(text, item))
  const missing = finished.find(item => !named(item))
  if (missing !== undefined) return { ok: false, reason: `${seat} must report ${missing} done` }
  const next = structuredClone(meeting)
  next.replies[seat] = true
  next.updates.push({ seat, did, will_do: willDo, blocked, work_done: finished })
  return { ok: true, meeting: next }
}

/** True once every invited seat has replied or the turn cap is reached. */
export function standupOver(meeting) {
  const replied = meeting.attendees.every(seat => meeting.replies[seat] === true)
  return replied || meeting.updates.length >= meeting.max_turns
}

/**
 * Ends a standup with its summary. Blocked work is listed for the manager,
 * finished work as `work_done`; `capped` is true when the turn cap ended
 * the meeting before every seat replied.
 */
export function closeStandup(meeting, nextTick) {
  const replied = meeting.attendees.every(seat => meeting.replies[seat] === true)
  const blocked = meeting.updates.flatMap(u => (u.blocked ?? []).map(text => ({
    seat: u.seat,
    text,
  })))
  return {
    decisions: blocked.map(b => `review ${b.seat}: ${b.text}`),
    action_items: [],
    next_meeting_tick: nextTick,
    capped: !replied,
    work_done: meeting.work_done ?? [],
  }
}

/** True when a seat's one-on-one is due: its lease lapsed or it stalled. */
export function oneOnOneDue({ assignment, lastChangeTick, tick }) {
  if (assignment.lease_expires_tick < tick) return { due: true, reason: 'lease expired' }
  if (tick - lastChangeTick >= STALL_TICKS) return { due: true, reason: 'stalled' }
  return { due: false, reason: 'on track' }
}

/** A one-on-one between the manager and one seat. */
export function oneOnOneInvite({ manager, seat, tick, reason }) {
  return {
    meeting_kind: 'one_on_one',
    at_tick: tick,
    attendees: [manager, seat].sort(),
    reason,
    topics: [...ONE_ON_ONE_TOPICS],
    replies: {},
    updates: [],
    max_turns: MAX_TURNS,
  }
}
