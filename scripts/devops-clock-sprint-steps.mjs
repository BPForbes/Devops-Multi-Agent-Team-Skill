// Test helper: steps one sprint of the pure clock, recording each due meeting.
import {
  CLOCK_CONFIG, JOINT, advance, clockView, dueMeetings, markHeld, positionOf, report,
} from './devops-clock.mjs'

const DAY_TICKS = CLOCK_CONFIG.ticksPerDay
const LAST_DAY = CLOCK_CONFIG.daysPerSprint
const REFINEMENT_DAYS = [3, 8]
const PLANNING_TICK = 5
const FIRST_DAILY_TICK = 21
const RETRO_TICK = 10
const REVIEW_TICK = 2
const SEAT = 'agent-111111'

const labelsOf = due => due.map(m => `d${m.day}t${m.tick}:${m.kind}:${m.team}`)

function holdAll(state, teams, due) {
  return due.reduce((current, m) => {
    const team = m.team === JOINT ? teams[0] : m.team
    return markHeld(current, { teams, kind: m.kind, team, by: 'lead', at: 't' }).state
  }, state)
}

function catchUp(state, teams, work) {
  const made = report(state, { seat: SEAT, work, ticks: 1, done: true, teams })
  const seats = { ...made.state.agents, [SEAT]: { through: made.state.now, held: 0 } }
  return { ...made.state, agents: seats }
}

/**
 * Steps until the next sprint opens. Returns the meetings in the order they
 * came due, the ids the view and dueMeetings gave, and the end state.
 */
export function stepSprint(state, teams) {
  const order = []
  const viewed = []
  const ids = []
  const start = positionOf(state.now).sprint
  for (let guard = 0; guard < 2 * DAY_TICKS * DAY_TICKS; guard += 1) {
    const due = dueMeetings(state, teams)
    if (due.length > 0) {
      order.push(...labelsOf(due))
      viewed.push(...clockView(state, { teams, working: [SEAT] }).due.map(m => m.id))
      ids.push(...due.map(m => m.id))
      state = holdAll(state, teams, due)
      continue
    }
    const out = advance(state, { teams, working: [SEAT], ticks: DAY_TICKS })
    state = out.stop.kind === 'waiting' ? catchUp(out.state, teams, `work-${guard}`) : out.state
    if (positionOf(state.now).sprint > start) break
  }
  return { order, viewed, ids, state }
}

/** The meetings of one sprint (calendar version 2) in order; the review is joint. */
export function expectedOrder(teams) {
  const each = (day, tick, kind) => teams.map(t => `d${day}t${tick}:${kind}:${t}`)
  const order = [
    ...each(1, 1, 'capacity'), ...each(1, PLANNING_TICK, 'planning'),
    ...each(1, FIRST_DAILY_TICK, 'daily'),
  ]
  for (let day = 2; day <= LAST_DAY; day += 1) {
    order.push(...each(day, 1, 'daily'))
    if (REFINEMENT_DAYS.includes(day)) order.push(...each(day, 2, 'refinement'))
  }
  return [...order, `d${LAST_DAY}t${REVIEW_TICK}:review:${JOINT}`,
    ...each(LAST_DAY, RETRO_TICK, 'retro')]
}
