// The shared [day, tick] clock and its meeting calendar. Pure rules over a
// state object; the caller persists the state under the store lock.
import crypto from 'node:crypto'
import path from 'node:path'

import { STALL_TICKS } from './devops-meetings.mjs'
import {
  CALENDAR_VERSIONS, CAPACITY_CALENDAR, JOINT, LEGACY_CALENDAR, MEETING_RULES, MEETING_TICKS,
  REFINEMENT_DAYS,
} from './devops-meeting-rules.mjs'
import { isAgentId } from './devops-ids.mjs'
import { need } from './devops-store.mjs'

export const CLOCK_FILE = path.join('.devops', 'clock.json')

const MINUTES_PER_HOUR = 60
const HOURS_PER_DAY = 24
const TICK_MINUTES = 15
/** 9 to 5 at 15 minutes; 320 per sprint. */
const TICKS_PER_DAY = 32
/** Two virtual weeks, Monday to Friday. */
const DAYS_PER_SPRINT = 10
const DAYS_PER_WEEK = 5
/** One story point is 2 virtual hours of working time. */
const TICKS_PER_POINT = 8
const DAY_START_HOUR = 9

export const CLOCK_CONFIG = Object.freeze({
  tickMinutes: TICK_MINUTES,
  ticksPerDay: TICKS_PER_DAY,
  daysPerSprint: DAYS_PER_SPRINT,
  daysPerWeek: DAYS_PER_WEEK,
  ticksPerPoint: TICKS_PER_POINT,
  dayStartMinutes: DAY_START_HOUR * MINUTES_PER_HOUR,
})

export { JOINT, MEETING_TICKS, REFINEMENT_DAYS }
/**
 * The stops clock_advance reports: it moved as asked, or a person, meeting or
 * seat held it, or the team is paused until the person answers.
 */
export const CLOCK_STOPS = Object.freeze(['moved', 'person', 'meeting', 'waiting', 'paused'])
const [MOVED, PERSON, MEETING, WAITING, PAUSED] = CLOCK_STOPS

/** How many upcoming meetings clock_status lists. */
const NEXT_SHOWN = 3
/** The most working ticks one report may record, and how far ahead of the clock a seat may be. */
export const MAX_REPORT_TICKS = CLOCK_CONFIG.ticksPerDay
/** clock_advance moves at most one sprint per call. */
export const MAX_ADVANCE_TICKS = CLOCK_CONFIG.ticksPerDay * CLOCK_CONFIG.daysPerSprint
const MAX_LOG = 200
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']

const ticksPerSprint = config => config.ticksPerDay * config.daysPerSprint

/** Orders two [day, tick] clocks: negative, zero or positive like a subtraction. */
export function compareClock(a, b) {
  return a[0] - b[0] || a[1] - b[1]
}

/** Moves a [day, tick] clock forward by `ticks`; `newSprints` counts the sprints it starts. */
export function advanceClock([day, tick], ticks = 1, config = CLOCK_CONFIG) {
  need(Number.isInteger(ticks) && ticks >= 0, 'ticks is a whole number, zero or more')
  const index = (day - 1) * config.ticksPerDay + (tick - 1) + ticks
  const days = Math.floor(index / config.ticksPerDay)
  return {
    clock: [(days % config.daysPerSprint) + 1, (index % config.ticksPerDay) + 1],
    newSprints: Math.floor(days / config.daysPerSprint),
  }
}

/** Story points as ticks of working time: one point is 8 ticks. */
export const ticksForPoints = (points, config = CLOCK_CONFIG) => points * config.ticksPerPoint

/** Working ticks as story points. */
export const pointsForTicks = (ticks, config = CLOCK_CONFIG) => ticks / config.ticksPerPoint

const hhmm = minutes => `${String(Math.floor(minutes / MINUTES_PER_HOUR)).padStart(2, '0')}:`
  + String(minutes % MINUTES_PER_HOUR).padStart(2, '0')

/** "Thu 12:45-13:00" for a [day, tick], or null when the day is longer than 24 hours. */
export function calendarLabel([day, tick], config = CLOCK_CONFIG) {
  if (config.ticksPerDay * config.tickMinutes > HOURS_PER_DAY * MINUTES_PER_HOUR) return null
  const start = config.dayStartMinutes + (tick - 1) * config.tickMinutes
  const weekday = WEEKDAYS.at((day - 1) % WEEKDAYS.length)
  return `${weekday} ${hhmm(start)}-${hhmm(start + config.tickMinutes)}`
}

/**
 * The shared clock may move on only when every seat with work has finished the current tick.
 * agents: [{ id, idle?, doneThrough: [day, tick] }].
 */
export function canAdvance(clock, agents) {
  return agents.every(agent => agent.idle === true || compareClock(agent.doneThrough, clock) >= 0)
}

/** The sprint (from 1), day and tick of an absolute tick index (from 0). */
export function positionOf(index, config = CLOCK_CONFIG) {
  const perSprint = ticksPerSprint(config)
  const inSprint = index % perSprint
  const day = Math.floor(inSprint / config.ticksPerDay) + 1
  const tick = (inSprint % config.ticksPerDay) + 1
  return { sprint: Math.floor(index / perSprint) + 1, day, tick, clock: [day, tick] }
}

/** The absolute tick index of a sprint, day and tick. */
export function indexOf({ sprint, day, tick }, config = CLOCK_CONFIG) {
  return (sprint - 1) * ticksPerSprint(config) + (day - 1) * config.ticksPerDay + (tick - 1)
}

/** A fresh clock at sprint 1, day 1, tick 1. */
export function initialClock() {
  return {
    version: 1, now: 0, agents: {}, items: {}, held: {}, waived: {}, skipped: {}, forwarded: {},
    booked: {}, calendars: {}, human: null, carried: [], log: [],
  }
}

const SPRINT_KEY = /^[1-9]\d*$/

/**
 * A clock.json from before calendar versions: once its sprint has started (a
 * tick passed or a meeting was held or waived), that sprint keeps the old
 * calendar so its held ids still match. Later sprints get the new one.
 */
function legacyCalendars(state) {
  const now = state.now ?? 0
  const touched = [state.held, state.waived].some(facts => Object.keys(facts ?? {}).length > 0)
  return now > 0 || touched ? { [positionOf(now).sprint]: LEGACY_CALENDAR } : {}
}

/**
 * `calendars` of a stored clock: sprint -> known version, with the current
 * sprint stamped (the newest version when it has none), so the next write
 * keeps it on the calendar it opened with. Anything else fails closed.
 */
function calendarsOf(state) {
  const sprint = positionOf(state.now ?? 0).sprint
  const stored = state.calendars === undefined ? legacyCalendars(state) : checkCalendars(state)
  return { [sprint]: CAPACITY_CALENDAR, ...stored }
}

function checkCalendars(state) {
  const { calendars } = state
  need(isRecord(calendars), 'clock.json calendars must map a sprint to a calendar version')
  for (const [sprint, version] of Object.entries(calendars)) {
    need(SPRINT_KEY.test(sprint) && CALENDAR_VERSIONS.includes(version),
      `clock.json calendars: sprint ${sprint} has unknown calendar version ${version}`)
  }
  return { ...calendars }
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * Refuses a stored `held` that is not meeting -> fact, or a fact whose
 * `attended` is not a list of seat hashes: a hand-edited clock.json fails
 * closed instead of seating a stranger.
 */
function checkHeld(held) {
  if (held === undefined) return
  need(isRecord(held), 'clock.json held must map a meeting to its fact')
  for (const [id, fact] of Object.entries(held)) {
    need(isRecord(fact), `clock.json held: ${id} is not a fact`)
    const { attended } = fact
    need(attended === undefined || (Array.isArray(attended) && attended.every(isAgentId)),
      `clock.json held: ${id} attended is not a list of seat hashes`)
  }
}

/** The calendar version of `sprint`: as stamped in clock.json, else the newest. */
export const calendarOf = (state, sprint) => state.calendars?.[sprint] ?? CAPACITY_CALENDAR

/** A clock read from disk with the facts an older file lacks filled in. */
export function normalizeClock(state) {
  checkHeld(state.held)
  const whole = { ...initialClock(), ...state, calendars: calendarsOf(state) }
  const inside = whole.human?.meeting
  if (typeof inside === 'string' && SLOT_FORM.test(inside)) {
    whole.human = { ...whole.human, meeting: idOfSlot(inside) }
  }
  return whole
}

const entry = (kind, team, day, tick) => ({
  kind, team, day, tick, ticks: MEETING_TICKS[kind],
  leadsOnly: MEETING_RULES[kind].leadsOnly === true,
})

/**
 * One sprint's meetings by [day, tick], for the teams of its allocation, as
 * the MEETING_RULES table places them in calendar `version`. No team, no meeting.
 */
export function sprintCalendar(teams, config = CLOCK_CONFIG, version = CAPACITY_CALENDAR) {
  if (teams.length === 0) return []
  const rows = []
  const rules = Object.entries(MEETING_RULES).filter(([, rule]) => (rule.since ?? 1) <= version)
  for (const [kind, rule] of rules) {
    for (const day of rule.days(config)) {
      const owners = rule.joint ? [JOINT] : teams
      for (const team of owners) rows.push(entry(kind, team, day, rule.tick(day, version)))
    }
  }
  return rows.sort((a, b) => a.day - b.day || a.tick - b.tick || a.kind.localeCompare(b.kind)
    || a.team.localeCompare(b.team))
}

/** The slot of a calendar row in `sprint`: s1-d3t2-refinement-team-ab12cd. */
export const meetingSlot = (sprint, row) =>
  `s${sprint}-d${row.day}t${row.tick}-${row.kind}-${row.team}`

/** A slot-keyed record's migrated key: the slot with `meeting-` in front. */
export const migratedKey = slot => `meeting-${slot}`

const ID_HEX_LENGTH = 6

/** The id of a slot: `meeting-` and 6 hex of its sha256. */
const idOfSlot = slot =>
  `meeting-${crypto.createHash('sha256').update(slot).digest('hex').slice(0, ID_HEX_LENGTH)}`

/** The id of a calendar row: `meeting-` and 6 hex of the sha256 of its slot. */
export const meetingId = (sprint, row) => idOfSlot(meetingSlot(sprint, row))

const SLOT_FORM = /^s\d+-d\d+t\d+-/

/**
 * The fact stored for a row. Records written before ids were hashed sit under
 * the slot; read both for one release, write only under the id.
 * LEGACY_SLOT_KEYS: drop the slot fallback (here, in isMeeting and in the
 * `human.meeting` read of leave) next release.
 */
export const factFor = (facts, row) => facts?.[row.id] ?? facts?.[migratedKey(row.slot)]
  ?? facts?.[row.slot]

/** Throws when two rows of one sprint share an id: a hash collision must never go quiet. */
function assertUniqueIds(rows) {
  const seen = new Set()
  for (const { id, slot } of rows) {
    need(!seen.has(id), `meeting id ${id} (${slot}) is not unique in its sprint`)
    seen.add(id)
  }
}

/** The current sprint's calendar rows with their id, slot, absolute start and status. */
export function meetingsOf(state, teams, config = CLOCK_CONFIG) {
  const { sprint } = positionOf(state.now, config)
  const standing = sprintCalendar(teams, config, calendarOf(state, sprint))
    .map(row => ({ ...row, id: meetingId(sprint, row), slot: meetingSlot(sprint, row) }))
  const rows = [...standing, ...bookedOf(state, sprint)].map(row => {
    const start = indexOf({ sprint, day: row.day, tick: row.tick }, config)
    return { ...row, sprint, start, status: statusOf(state, row, start) }
  })
  assertUniqueIds(rows)
  return rows
}

/** Held, waived, due (started) or upcoming. */
function statusOf(state, row, start) {
  if (factFor(state.held, row) !== undefined) return 'held'
  if (factFor(state.waived, row) !== undefined) return 'waived'
  return start <= state.now ? 'due' : 'upcoming'
}

/**
 * S-06: the meetings a lead or the BA booked in `sprint`, as calendar rows.
 * A booked row takes only its own attendees (`users`).
 */
const bookedOf = (state, sprint) => Object.values(state.booked ?? {})
  .filter(row => row.sprint === sprint)
  .map(row => ({
    id: row.id, slot: row.slot, kind: row.kind, team: row.team, teams: row.teams,
    users: row.users, helpers: row.helpers, subject: row.subject, day: row.day, tick: row.tick,
    ticks: row.ticks,
    by: row.by, booked: true, leadsOnly: false,
  }))

/** The meetings due now: started and neither held nor waived, oldest first. */
export const dueMeetings = (state, teams, config = CLOCK_CONFIG) =>
  meetingsOf(state, teams, config).filter(m => m.status === 'due')

/** True when `members` puts `seat` on some team, and `team` is not one of them. */
const onlyElsewhere = (members, team, seat) => members !== undefined
  && !(members.get(team)?.has(seat) ?? false)
  && [...members.values()].some(seats => seats.has(seat))

/**
 * True when meeting `m` takes `seat`'s time. A leads-only meeting (capacity)
 * takes only the seats of its own team in `leads`, and any other team meeting
 * the seats of its team in `members` (each a Map of team -> Set of seats). A
 * seat on no team is held by every team meeting, as is any seat with no map
 * given. The joint review takes every seat; a booked meeting its attendees.
 */
export function takesSeat(m, seat, leads, members) {
  if (seat === undefined) return true
  if (m.booked) return m.users.includes(seat)
  if (m.leadsOnly && leads !== undefined) return leads.get(m.team)?.has(seat) ?? false
  return m.team === JOINT || !onlyElsewhere(members, m.team, seat)
}

const inside = (m, index) => m.start <= index && index < m.start + m.ticks

/** Tests whether a meeting held at `index` takes a seat. */
function heldAt(state, teams, index, { config, leads, members }) {
  const held = meetingsOf(state, teams, config).filter(m => m.status === 'held' && inside(m, index))
  return seat => held.some(m => takesSeat(m, seat, leads, members))
}

/**
 * The first tick at or after `from` outside every held meeting that takes
 * `seat`: no work is done in a meeting.
 */
function workStart(state, teams, from, { config, seat, leads, members }) {
  const held = meetingsOf(state, teams, config)
    .filter(m => m.status === 'held' && takesSeat(m, seat, leads, members))
  let start = from
  for (let inside = held.find(m => m.start <= start && start < m.start + m.ticks);
    inside !== undefined;
    inside = held.find(m => m.start <= start && start < m.start + m.ticks)) {
    start = inside.start + inside.ticks
  }
  return start
}

/**
 * The first meeting not waived that takes `seat`, starting at or after
 * `from`; undefined when none is left.
 */
function nextMeetingStart(state, teams, from, { config, seat, leads, members }) {
  const later = meetingsOf(state, teams, config)
    .filter(m => m.status !== 'waived' && m.start >= from && takesSeat(m, seat, leads, members))
    .map(m => m.start)
  const { sprint } = positionOf(from, config)
  const nextSprint = indexOf({ sprint: sprint + 1, day: 1, tick: 1 }, config)
  return later.length > 0 ? Math.min(...later) : (teams.length > 0 ? nextSprint : undefined)
}

function logged(state, event) {
  const log = [...state.log, { at: state.now, ...event }]
  return log.slice(-MAX_LOG)
}

const labelOf = (index, config) => {
  const p = positionOf(index, config)
  return `sprint ${p.sprint}, day ${p.day}, tick ${p.tick} (${calendarLabel(p.clock, config)})`
}

/** The teams of the virtual sprint the clock is in: `teams` is a list, or a function of the sprint. */
const teamsAt = (teams, state, config) =>
  (typeof teams === 'function' ? teams(positionOf(state.now, config).sprint) : teams)

/** What stops the clock at the current tick; undefined when nothing does. */
function blockerOf(next, { teams, working, config, pause, leads, members }) {
  if (pause !== undefined) {
    return { kind: PAUSED, detail: `the team waits for the person: ${pause}`, reason: pause }
  }
  if (next.human !== null) {
    const { meeting } = next.human
    return { kind: PERSON, detail: `the person is in ${meeting}`, meeting }
  }
  const due = dueMeetings(next, teams, config)
  if (due.length > 0) {
    return { kind: MEETING, detail: `${due.length} meeting(s) due`, meetings: due.map(m => m.id) }
  }
  const inMeeting = heldAt(next, teams, next.now, { config, leads, members })
  const behind = working.filter(seat => !inMeeting(seat)
    && (next.agents[seat]?.through ?? -1) < next.now)
  if (behind.length === 0) return undefined
  return { kind: WAITING, detail: `waiting on ${behind.join(', ')}`, seats: behind }
}

/**
 * The unfinished items: work open on the board, reported or not, and reported
 * items with no end that the board has not closed.
 */
function unfinished(items, { open: onBoard = [], closed = [] }) {
  const open = new Map(Object.entries(items)
    .filter(([work, item]) => item.end === undefined && !closed.includes(work))
    .map(([work, item]) => [work, { work, seat: item.seat, ticks: item.ticks }]))
  for (const { work, seat } of onBoard) {
    open.set(work, { work, seat, ticks: items[work]?.ticks ?? 0 })
  }
  return [...open.values()]
}

/** Records the unfinished items carried over each sprint boundary the clock crossed. */
function carryOver(next, fromSprint, board, config) {
  const carry = []
  for (let sprint = fromSprint; sprint < positionOf(next.now, config).sprint; sprint += 1) {
    const open = unfinished(next.items, board)
    next.carried.push({ from: sprint, to: sprint + 1, items: open })
    carry.push(...open)
  }
  return carry
}

/** The order a clock-stall firing quotes: what the seat was told and did not do. */
export const STALL_ORDER = 'Report your working ticks so the shared clock can move.'

/** The furthest tick any seat has worked through, never behind the clock. */
const frontOf = state =>
  Math.max(state.now - 1, ...Object.values(state.agents).map(row => row.through ?? -1))

/**
 * Marks `seat` active now: it logged work, asked, answered or circled back.
 * The mark is the team's front tick, since the clock itself stands still
 * while a seat holds it. It is the seat's lease: STALL_TICKS ticks of the
 * team's work later, with no new mark, the seat counts as idle.
 */
export function touch(state, seat) {
  need(typeof seat === 'string' && seat !== '', 'activity names its seat')
  const next = structuredClone(state)
  const row = next.agents[seat] ?? { through: -1, held: 0 }
  const active = frontOf(next)
  next.agents[seat] = { ...row, active, lease_expires_tick: active + STALL_TICKS }
  return next
}

/**
 * The longest a seat with an open turn may stay silent before it counts as
 * idle: a crashed or interrupted turn never closes, so it is bounded.
 */
export const THINKING_TICKS = STALL_TICKS * 2 * 2

/**
 * Opens or closes one turn of `seat` (S-23): `key` names the session's own
 * turn or one subagent's; closing with no key closes them all. `active` false
 * leaves the activity mark as it was.
 */
export function setTurn(state, seat, { key, open, active = true }) {
  const next = active ? touch(state, seat) : structuredClone(state)
  const row = next.agents[seat] ?? { through: -1, held: 0 }
  const others = key === undefined ? [] : (row.turns ?? []).filter(k => k !== key)
  const turns = open ? [...others, key] : others
  next.agents[seat] = { ...row, turns }
  if (turns.length === 0) delete next.agents[seat].turns
  return next
}

/** How many quiet ticks a seat is allowed: more while it has a turn open. */
const quietLimit = row => (row.turns?.length > 0 ? THINKING_TICKS : STALL_TICKS)

/**
 * The seats that held the clock: `held` is how many ticks the rest of the team
 * has worked (or waited, idle) past the tick the clock stopped at. Blocked calls
 * that move nothing add nothing. A seat is listed as delayed, with the fire
 * payload the BA sends, once it held the clock STALL_TICKS ticks and showed no
 * activity (see touch) for as long: a seat that is asking, answering or
 * logging is not idle. A seat with a turn open is thinking, so it is listed
 * only after THINKING_TICKS with no activity.
 */
function stalledSeats(next, seats, working, config) {
  const front = Math.max(-1, ...working.filter(s => !seats.includes(s))
    .map(s => next.agents[s]?.through ?? -1))
  const held = Math.max(0, front - (next.now - 1))
  const delayed = []
  for (const seat of seats) {
    next.agents[seat] = { ...(next.agents[seat] ?? { through: -1 }), held }
    const quiet = front - (next.agents[seat].active ?? -Infinity)
    if (held < STALL_TICKS || quiet < quietLimit(next.agents[seat])) continue
    const reason = `held the shared clock at ${labelOf(next.now, config)} `
      + `while the team worked ${held} ticks past it`
    delayed.push({ seat, held, fire: { seat, kind: 'delayed', reason, order: STALL_ORDER } })
  }
  return delayed
}

/** Brings the seats in a held meeting to the current tick. */
function attendTick(next, working, inMeeting) {
  for (const seat of working.filter(inMeeting)) {
    const row = next.agents[seat] ?? { through: -1, held: 0 }
    next.agents[seat] = { ...row, through: Math.max(row.through, next.now) }
  }
}

/**
 * The brief notes for the virtual weeks and sprints that ended as the clock
 * moved from tick index `from` to `to`, oldest first.
 */
export function timeNotes(from, to, config = CLOCK_CONFIG) {
  const notes = []
  const firstDay = Math.floor(from / config.ticksPerDay) + 1
  for (let day = firstDay; day <= Math.floor(to / config.ticksPerDay); day += 1) {
    const p = positionOf(day * config.ticksPerDay, config)
    if (p.day === 1) {
      notes.push(`Virtual sprint ${p.sprint - 1} is done; sprint ${p.sprint} starts.`)
    } else if ((p.day - 1) % config.daysPerWeek === 0) {
      const week = (p.day - 1) / config.daysPerWeek
      notes.push(`Virtual week ${week} of sprint ${p.sprint} is done.`)
    }
  }
  return notes
}

/**
 * Moves the clock forward up to `ticks` ticks. A tick passes only when the
 * team is not paused for the person (`pause` names why), no meeting is due,
 * the person is not in a meeting, and every seat with work has finished it,
 * or when it lies in a held meeting (its seats are brought to the present).
 * `teams` is a list, or a function of the virtual sprint so a rollover inside
 * one call uses the new sprint's teams. `leads` and `members` say which seats a
 * meeting takes (takesSeat); the other working seats keep lockstep through it.
 * `board` names the work still open and the work closed, for the carry-over.
 * Returns { state, moved, stop, delayed, carry, notes }; stop.kind is moved,
 * person, meeting, waiting or paused, and notes name the weeks and sprints
 * that ended.
 */
export function advance(state, {
  teams, working, ticks = 1, pause, leads, members, board = {}, config = CLOCK_CONFIG,
}) {
  need(Number.isInteger(ticks) && ticks >= 1 && ticks <= MAX_ADVANCE_TICKS,
    `ticks is a whole number from 1 to ${MAX_ADVANCE_TICKS}`)
  const next = structuredClone(state)
  const startSprint = positionOf(next.now, config).sprint
  const start = next.now
  let moved = 0
  let stop = { kind: MOVED, detail: `moved ${ticks} ticks` }
  for (; moved < ticks; moved += 1) {
    const now = teamsAt(teams, next, config)
    const blocker = blockerOf(next, { teams: now, working, config, pause, leads, members })
    if (blocker !== undefined) {
      stop = blocker
      break
    }
    attendTick(next, working, heldAt(next, now, next.now, { config, leads, members }))
    next.now += 1
  }
  const carry = carryOver(next, startSprint, board, config)
  const delayed = stop.kind === WAITING ? stalledSeats(next, stop.seats, working, config) : []
  if (moved > 0) next.log = logged(next, { event: 'advance', moved, stop: stop.kind })
  return { state: next, moved, stop, delayed, carry, notes: timeNotes(start, next.now, config) }
}

/**
 * A seat records working ticks on one work item (or points, at 8 ticks each),
 * or with `idle` ticks it spent waiting, which move it on but count as no work.
 * Its work starts where it left off, never before the current tick nor inside a
 * held meeting, and stops before the next meeting that is not waived or one day
 * ahead of the clock; ticks that do not fit are returned as `deferred`, and a
 * `done` with ticks deferred leaves the item open.
 * Refused while a meeting that takes the seat is due (see takesSeat for
 * `leads` and `members`). Returns { state, recorded, deferred, item }.
 */
export function report(state, {
  seat, work, ticks, done = false, idle = false, teams, leads, members, config = CLOCK_CONFIG,
}) {
  need(typeof seat === 'string' && seat !== '', 'a report names its seat')
  need(idle || (typeof work === 'string' && work !== ''), 'a report names its work item')
  need(!(idle && done), 'idle ticks finish no work item')
  need(Number.isInteger(ticks) && ticks >= 0 && ticks <= MAX_REPORT_TICKS,
    `ticks is a whole number from 0 to ${MAX_REPORT_TICKS}`)
  need(ticks > 0 || done, 'report at least one tick, or mark the work done')
  const due = dueMeetings(state, teams, config).filter(m => takesSeat(m, seat, leads, members))
  need(due.length === 0, `a meeting is due (${due.map(m => m.id).join(', ')}); `
    + 'hold it before recording more work')
  const next = structuredClone(state)
  const row = next.agents[seat] ?? { through: -1, held: 0 }
  const scope = { config, seat, leads, members }
  const start = workStart(next, teams, Math.max(row.through + 1, next.now), scope)
  need(ticks === 0 || start - next.now < config.ticksPerDay,
    `${seat} is already a day ahead of the clock; wait for the clock to catch up`)
  const limit = nextMeetingStart(next, teams, start, scope)
  const ahead = next.now + config.ticksPerDay - start
  const room = Math.max(0, Math.min(ahead, limit === undefined ? Infinity : limit - start))
  const recorded = Math.min(ticks, room)
  const through = recorded > 0 ? start + recorded - 1 : row.through
  if (idle) {
    next.agents[seat] = { ...row, through, held: 0 }
    next.log = logged(next, { event: 'idle', seat, ticks: recorded })
    return { state: next, recorded, deferred: ticks - recorded, item: undefined }
  }
  const item = next.items[work] ?? { seat, start: next.now, ticks: 0, spans: [] }
  if (recorded > 0 && item.ticks === 0) item.start = start
  if (recorded > 0) item.spans = [...(item.spans ?? []), [start, start + recorded - 1]]
  item.ticks += recorded
  item.seat = seat
  const finished = done && recorded === ticks
  settleEnd(item, { finished, recorded, through })
  next.items[work] = item
  next.agents[seat] = { ...row, through, held: 0, active: Math.max(row.active ?? -1, through) }
  next.log = logged(next, { event: 'report', seat, work, ticks: recorded, done: finished })
  return { state: next, recorded, deferred: ticks - recorded, item: itemView(work, item, config) }
}

/**
 * Moves an item's end after a report. An item closed by completion (see
 * closeItem) takes later ticks, and its own `done` makes the close final.
 */
function settleEnd(item, { finished, recorded, through }) {
  const moves = item.provisional ? recorded > 0 : finished
  if (moves) item.end = Math.max(through, item.start)
  if (finished) delete item.provisional
}

/**
 * S-20: ends an item whose work was completed with no `done` report, at its
 * last recorded tick. No tick is added, so an item that never started stays
 * open. The close is provisional: ticks reported later (deferred ones) count.
 */
export function closeItem(state, work) {
  const item = state.items[work]
  if (!(item?.ticks > 0) || item.end !== undefined) return state
  const next = structuredClone(state)
  const end = item.spans?.at(-1)?.[1] ?? item.start + item.ticks - 1
  next.items[work] = { ...item, end, provisional: true }
  next.log = logged(next, { event: 'close', seat: item.seat, work })
  return next
}

/**
 * The ticks the spans cover, each tick once: several seats working on one
 * item at the same time (S-31) are charged the elapsed ticks a single time.
 * A span is [first, last] tick index, inclusive.
 */
export function chargedTicks(spans) {
  const sorted = [...spans].sort((a, b) => a[0] - b[0])
  let total = 0
  let reach = -Infinity
  for (const [first, last] of sorted) {
    const from = Math.max(first, reach + 1)
    if (last >= from) total += last - from + 1
    reach = Math.max(reach, last)
  }
  return total
}

/** An item's record with its [day, tick] start and end and its points. */
export function itemView(work, item, config = CLOCK_CONFIG) {
  const at = index => (index === undefined ? undefined : positionOf(index, config))
  return {
    work, seat: item.seat, start: at(item.start), end: at(item.end), ticks: item.ticks,
    points: pointsForTicks(item.ticks, config),
    ...(item.provisional ? { provisional: true } : {}),
  }
}

const weekOf = (day, config) => Math.ceil(day / config.daysPerWeek)

/**
 * True when row `m` may be marked on virtual day `day`: a daily is never taken
 * from a later day, nor a refinement from a later week.
 */
function inTime(m, day, config) {
  if (m.kind === 'daily') return m.day <= day
  return m.kind !== 'refinement' || weekOf(m.day, config) <= weekOf(day, config)
}

/**
 * The standing row a hold would mark, or undefined. `on` is the virtual day
 * (from 0) the board meeting was held, so a late retry spends nothing newer.
 */
function openRow(state, { teams, kind, team, on, config }) {
  const who = kind === 'review' ? JOINT : team
  const today = positionOf(state.now, config)
  const held = on === undefined ? today : positionOf(on * config.ticksPerDay, config)
  if (held.sprint !== today.sprint) return undefined
  return meetingsOf(state, teams, config).find(m => !m.booked && m.kind === kind
    && m.team === who && (m.status === 'due' || m.status === 'upcoming')
    && inTime(m, held.day, config))
}

/** The clock meeting already marked for board meeting `board`, or undefined. */
const markedFor = (state, board) => Object.entries(state.held)
  .find(([, row]) => board !== undefined && row.board === board)?.[0]

/**
 * S-09, log then attend: why a meeting may not be held before it is due, or
 * undefined. Each attendee with open work has first logged every tick up to its
 * start; ticks inside a held meeting of theirs need no log.
 */
export function earlyHoldRefusal(state, {
  attendees, working, leads, members, board, config = CLOCK_CONFIG, ...which
}) {
  if (markedFor(state, board) !== undefined) return undefined
  const row = openRow(state, { ...which, config })
  if (row?.status !== 'upcoming') return undefined
  const from = seat => Math.max((state.agents[seat]?.through ?? -1) + 1, state.now)
  const behind = attendees.filter(seat => working.includes(seat)
    && workStart(state, which.teams, from(seat), { config, seat, leads, members }) < row.start)
  if (behind.length === 0) return undefined
  return `${row.id} is not due until day ${row.day}, tick ${row.tick}: ${behind.join(', ')} `
    + 'log work up to it first (clock_report), or hold it once it is due'
}

/**
 * Marks the calendar's meeting of `kind` for `team` held. A daily counts for
 * today or an overdue day only, a refinement for this virtual week or an
 * overdue one; other kinds may be held early (see earlyHoldRefusal). `board` is
 * the board meeting's id: a second call for it marks nothing new. `attended`
 * are the seats that sat in it, stored as agent hashes only. Returns
 * { state, meeting } where meeting is undefined when none matched.
 */
export function markHeld(state, { by, at, board, attended, config = CLOCK_CONFIG, ...which }) {
  const already = markedFor(state, board)
  if (already !== undefined) return { state, meeting: already }
  const meeting = openRow(state, { ...which, config })
  if (meeting === undefined) return { state, meeting: undefined }
  const next = structuredClone(state)
  next.held[meeting.id] = {
    by, at, clock: next.now, ...(board === undefined ? {} : { board }),
    ...(attended === undefined ? {} : { attended: attendedOf(attended, by) }),
  }
  next.log = logged(next, { event: 'held', meeting: meeting.id, by })
  return { state: next, meeting: meeting.id }
}

/** The seat hashes of a held meeting's attendees, each once; the lead must be one of them. */
function attendedOf(attended, by) {
  need(Array.isArray(attended) && attended.every(isAgentId)
    && attended.includes(by), 'attendees are agent hashes, the lead among them')
  return [...new Set(attended)]
}

/**
 * True when `key` names the row by its id or, for one release, by its slot:
 * bare, or in its migrated form with `meeting-` in front.
 */
export const isMeeting = (row, key) => row.id === key || row.slot === key
  || migratedKey(row.slot) === key

/**
 * The person waives a meeting of the current sprint, or every due meeting
 * with `meeting` 'due'. A waived meeting takes no clock time.
 */
export function waive(state, { teams, meeting, reason, at, config = CLOCK_CONFIG }) {
  need(typeof reason === 'string' && reason.trim() !== '', 'a waiver says why')
  const rows = meetingsOf(state, teams, config)
  const chosen = meeting === 'due' ? rows.filter(m => m.status === 'due')
    : rows.filter(m => isMeeting(m, meeting))
  need(chosen.length > 0, meeting === 'due' ? 'no meeting is due'
    : `unknown meeting in this sprint: ${meeting}`)
  for (const m of chosen) need(m.status !== 'held', `${m.id} was already held`)
  const next = structuredClone(state)
  for (const m of chosen) next.waived[m.id] = { by: 'client', reason: reason.trim(), at }
  next.log = logged(next, { event: 'waived', meetings: chosen.map(m => m.id) })
  return { state: next, waived: chosen.map(m => m.id) }
}

/** The person joins a meeting that has started: the clock waits until they leave. */
export function join(state, { teams, meeting, at, config = CLOCK_CONFIG }) {
  need(state.human === null, `the person is already in ${state.human?.meeting}`)
  const row = meetingsOf(state, teams, config).find(m => isMeeting(m, meeting))
  need(row !== undefined, `unknown meeting in this sprint: ${meeting}`)
  need(row.start <= state.now, `${meeting} has not started yet`)
  need(state.now < row.start + row.ticks || row.status === 'due', `${meeting} is over`)
  const next = structuredClone(state)
  next.human = { meeting: row.id, since: next.now, at }
  next.log = logged(next, { event: 'join', meeting: row.id })
  return { state: next }
}

/**
 * The person leaves: auto-advance restarts. The meeting's ticks pass once,
 * when the clock crosses its window, so time is never counted twice.
 */
export function leave(state, { at }) {
  need(state.human !== null, 'the person is not in a meeting')
  const next = structuredClone(state)
  next.log = logged(next, { event: 'leave', meeting: next.human.meeting, at })
  next.human = null
  return { state: next }
}

/** What clock_status shows: the one source of truth for the day and sprint. */
export function clockView(state, { teams, working = [], config = CLOCK_CONFIG }) {
  const p = positionOf(state.now, config)
  const rows = meetingsOf(state, teams, config)
  const show = m => ({
    id: m.id, slot: m.slot, kind: m.kind, team: m.team, day: m.day, tick: m.tick, ticks: m.ticks,
    status: m.status,
  })
  const waiting = working.filter(seat => (state.agents[seat]?.through ?? -1) < state.now)
  return {
    sprint: p.sprint, day: p.day, tick: p.tick, clock: p.clock,
    label: calendarLabel(p.clock, config),
    text: `Sprint ${p.sprint}, day ${p.day} of ${config.daysPerSprint}, tick ${p.tick} of `
      + `${config.ticksPerDay} (${calendarLabel(p.clock, config)})`,
    due: rows.filter(m => m.status === 'due').map(show),
    next: rows.filter(m => m.status === 'upcoming').slice(0, NEXT_SHOWN).map(show),
    person_in: state.human?.meeting ?? null,
    waiting_on: waiting,
    items: Object.entries(state.items).map(([work, item]) => itemView(work, item, config)),
  }
}

const MEETING_ID_SHAPE = /^[a-z0-9-]+$/

/** The clock as one line for a session; seats quote it and never state a day. */
export function clockLine(view) {
  const due = view.due.length > 0 ? ` Due now: ${view.due.map(m => m.id).join(', ')}.` : ''
  const person = !MEETING_ID_SHAPE.test(view.person_in ?? '')
    ? '' : ` The person is in ${view.person_in}; the clock waits for them.`
  return `Virtual clock (from clock_status): ${view.text}.${due}${person} `
    + 'Quote clock_status for the day and sprint; never state a day yourself.'
}
