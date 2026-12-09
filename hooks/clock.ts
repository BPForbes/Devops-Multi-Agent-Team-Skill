/**
 * The shared clock as one line for the session. It reads `.devops/clock.json` and turns its
 * absolute tick index into sprint, day and tick, with the same numbers as
 * scripts/devops-clock.mjs (CLOCK_CONFIG): 15-minute ticks, 32 a day from 9:00,
 * 10 weekdays a sprint. Meetings due need the board, so the line sends the seat to
 * clock_status for them.
 */
export const CLOCK_FILE = '.devops/clock.json'

const TICK_MINUTES = 15
const TICKS_PER_DAY = 32
const DAYS_PER_SPRINT = 10
const DAYS_PER_WEEK = 5
const DAY_START_MINUTES = 540
const MINUTES_PER_HOUR = 60
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']

export interface ClockPosition { sprint: number; day: number; tick: number; label: string }

const pad = (n: number): string => String(n).padStart(2, '0')
const hhmm = (minutes: number): string =>
  `${pad(Math.floor(minutes / MINUTES_PER_HOUR))}:${pad(minutes % MINUTES_PER_HOUR)}`

/** Sprint, day and tick (from 1) of an absolute tick index, with its weekday and quarter hour. */
export function clockPosition(now: number): ClockPosition {
  const perSprint = TICKS_PER_DAY * DAYS_PER_SPRINT
  const sprint = Math.floor(now / perSprint) + 1
  const inSprint = now % perSprint
  const day = Math.floor(inSprint / TICKS_PER_DAY) + 1
  const tick = (inSprint % TICKS_PER_DAY) + 1
  const start = DAY_START_MINUTES + (tick - 1) * TICK_MINUTES
  const weekday = WEEKDAYS[(day - 1) % DAYS_PER_WEEK]
  return { sprint, day, tick, label: `${weekday} ${hhmm(start)}-${hhmm(start + TICK_MINUTES)}` }
}

/** The session line for a stored clock file; undefined when there is none or it is unreadable. */
export function clockPromptLine(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string' || raw.trim() === '') return undefined
  let state: { now?: unknown; human?: { meeting?: unknown } | null }
  try {
    state = JSON.parse(raw)
  } catch {
    return undefined
  }
  const now = state?.now
  if (typeof now !== 'number' || !Number.isInteger(now) || now < 0) return undefined
  const p = clockPosition(now)
  const meeting = state.human?.meeting
  const person = typeof meeting === 'string' && /^[a-z0-9-]+$/.test(meeting)
    ? ` The person is in ${meeting}; the clock waits for them.` : ''
  return `Virtual clock (from ${CLOCK_FILE}): Sprint ${p.sprint}, day ${p.day} of `
    + `${DAYS_PER_SPRINT}, tick ${p.tick} of ${TICKS_PER_DAY} (${p.label}).${person} `
    + 'Call clock_status for meetings due; quote it for the day and sprint, '
    + 'never state a day yourself.'
}
