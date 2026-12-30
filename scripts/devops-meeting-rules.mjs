// Where and when each meeting kind sits in a sprint, and who attends. One
// table, so a new kind is a new row. No imports: the clock and the schedule
// both read it, so neither needs the other.

/** Meetings that take every team at once; held by any lead. */
export const JOINT = 'joint'

/** Refinement runs on the Wednesday of each virtual week, after the daily. */
export const REFINEMENT_DAYS = Object.freeze([3, 8])

/**
 * Meeting lengths in ticks: the daily is 1, refinement 4 (one virtual hour a
 * week), and planning, review and retro the Scrum timeboxes of a two-week
 * sprint (devops-scrum timebox: 120, 60 and 45 minutes a week).
 */
const CAPACITY_TICKS = 4
const PLANNING_TICKS = 16
const REFINEMENT_TICKS = 4
const REVIEW_TICKS = 8
const RETRO_TICKS = 6
export const MEETING_TICKS = Object.freeze({
  capacity: CAPACITY_TICKS, planning: PLANNING_TICKS, daily: 1, refinement: REFINEMENT_TICKS,
  review: REVIEW_TICKS,
  retro: RETRO_TICKS,
})

const FIRST_DAY = 1
const START_TICK = 1
const BOOKED_TICK = 2
/** The tick by which a lead forwards the notes of a meeting the BA or QA missed. */
export const FORWARD_DUE_TICK = 32

/**
 * Calendar versions. A sprint keeps the version it opened with (clock.json
 * `calendars`), so meetings already held keep their ids. Version 1 is the
 * calendar before capacity; version 2 opens day 1 with the 4-tick capacity
 * meeting, then planning at tick 5 and the daily at tick 21.
 */
export const LEGACY_CALENDAR = 1
export const CAPACITY_CALENDAR = 2
export const CALENDAR_VERSIONS = Object.freeze([LEGACY_CALENDAR, CAPACITY_CALENDAR])

const lastDay = config => config.daysPerSprint
const everyDay = config => Array.from({ length: config.daysPerSprint }, (_, i) => i + 1)
const planningTick = version =>
  (version >= CAPACITY_CALENDAR ? START_TICK + CAPACITY_TICKS : START_TICK)
/** The first daily follows planning; later dailies open the day. */
const dailyTick = (day, version) =>
  (day === FIRST_DAY ? planningTick(version) + PLANNING_TICKS : START_TICK)

/**
 * kind -> days, tick of a day (given the day and calendar version), whether
 * the meeting is joint, and which seats beyond the lead attend (`ba`, `qa`).
 * `since` is the first calendar version with the kind. `leadsOnly` marks a
 * meeting that only its lead and booked seats sit in: other seats of the team
 * keep working through it (capacity: coders keep their 272 ticks). A seat wanted by several teams at once
 * attends one of them; the other leads forward their notes. Planning,
 * refinement and retro list none: the client's table is silent on them, so
 * they keep today's behaviour (every team meets at once, nothing forwarded).
 */
export const MEETING_RULES = Object.freeze({
  capacity: {
    days: () => [FIRST_DAY], tick: () => START_TICK, attend: ['ba'], leadsOnly: true,
    since: CAPACITY_CALENDAR,
  },
  planning: { days: () => [FIRST_DAY], tick: (day, version) => planningTick(version), attend: [] },
  daily: { days: everyDay, tick: dailyTick, attend: ['ba', 'qa'] },
  refinement: { days: () => REFINEMENT_DAYS, tick: () => BOOKED_TICK, attend: [] },
  review: {
    days: config => [lastDay(config)], tick: () => BOOKED_TICK, joint: true, attend: ['ba', 'qa'],
  },
  retro: {
    days: config => [lastDay(config)], tick: () => BOOKED_TICK + MEETING_TICKS.review,
    attend: [],
  },
})
