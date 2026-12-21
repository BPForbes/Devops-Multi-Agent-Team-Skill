// Read-only meeting briefs (S-19): the numbers a lead walks in with, one
// shape per meeting kind. Pure: the board is passed in and nothing is written.
import {
  OPEN_WORK_STATES, activeGoals, need, normalizeBoard, teamRowOf,
} from './devops-board.mjs'
import { openSideWork } from './devops-idle.mjs'
import {
  bufferPlan, effortByJob, hundredths, percentOf, refineFirst, simulatedCommit, spreadFigures,
} from './devops-forecast.mjs'
import { isCrossTeam, isLend } from './devops-handoff.mjs'
import { gates, handoffRange, receivingEstimate } from './devops-receive.mjs'
import { budgetOf } from './devops-budget.mjs'
import {
  EFFICIENCY_FLOOR, bandOf, boxConfidence, boxOf, calibrationFor, capacityFor,
  capacityLeft, capacityRecord, closedItems, commitChance, deliveredPoints,
  efficiency as efficiencyAt, estimateOf,
  farFromPeers, focusFactor, gateCost, goalBudget, isFlat, itemEstimate, measuredRho,
  mvtPoint, oversizedGoals, planningCommit, COMMIT_CONFIDENCE, pert, pointsOf,
  rangeMultipliers, rangeOf, refinedRanges, sharedGoals, sharedSeatBound, splitCutoff,
  sprintCheck, sprintScoresOf, suggest, velocityOf,
} from './math-engine/index.mjs'
import { pointsForTicks } from './devops-clock.mjs'
import { MEETING_KINDS, agendaOf, heldMeetings } from './devops-scrum.mjs'

const PERCENT = 100

/** The record of the team's first held meeting of `kind` in the sprint, if any. */
const heldRecord = (board, { sprint, team }, kind) =>
  heldMeetings(board, { sprint, team, kinds: [kind] })[0]?.record ?? null

/** What the capacity record would hold for `seats` today; null with no seats. */
function capacityPreview(board, { sprint, team }, seats) {
  if (!Array.isArray(seats) || seats.length === 0) return null
  const record = capacityRecord({
    seats, focus: focusFactor(board, { team }), velocity: velocityOf(board, team),
    shared: sharedGoals(board, sprint, team),
  })
  const { raw_points: raw, capacity_points: capacity, sigma_c: sigma } = record
  return {
    raw_points: raw, capacity_points: capacity, sigma_c: sigma,
    sigma_source: record.sigma_source, plan_points: record.plan_points,
    plan_against: record.plan_against, f: record.f, seats: record.seats,
  }
}

/** The confidence at the low end of the MVT window: the 50% budget. */
const WINDOW_LOW_CONFIDENCE = 0.5

/**
 * S-62: the MVT point of a box over [low, high] (the 50% and 85% budgets),
 * else over [0, buffer_limit] when that window holds none; null when neither
 * does. A goal is past_stop when its next point buys under EFFICIENCY_FLOOR.
 */
export function stopOf(box, { low, high, buffer_limit: limit, efficiency }) {
  // A certain size is a step: no window has a point where buffer stops paying.
  const windows = isFlat(box) ? [] : [[low, high], [0, limit]].filter(([lo, hi]) => hi > lo)
  const found = windows.map(([lo, hi]) => mvtPoint(lo, hi, box).c).find(c => c !== undefined)
  return { mvt_point: found ?? null, past_stop: efficiency < EFFICIENCY_FLOOR }
}

/** The budget the planning meeting stored for `goal`, if it was held with one. */
const storedBudget = (board, where, goal) =>
  heldRecord(board, where, 'planning')?.commit?.budgets?.find(row => row.goal === goal)

/** The goal's range: the planning's estimate, else refinement's, else its points. */
function rangeFor(board, where, goal, multipliers) {
  const given = heldRecord(board, where, 'planning')?.estimates?.find(e => e.goal === goal)
  const [refined] = refinedRanges(board, [goal])
  return rangeOf(given ?? refined ?? { likely: board.goals[goal].points }, multipliers)
}

/** Points of the budgets on the open work rows of `goal`; 0 when none is set. */
const workBudgetOf = (board, goal) => Object.values(board.assignments)
  .filter(row => row.goal === goal && row.budget !== undefined
    && OPEN_WORK_STATES.has(row.state))
  .reduce((sum, row) => sum + pointsOf(row.budget.amount, row.budget.unit), 0)

/**
 * The stop figures of one sized goal. Its range is the planning estimate
 * (else the cold start). Efficiency is read at the budget set on its work
 * rows, so past_stop turns true when the buffer set goes past the stop; with
 * none set it is the stored planning budget's, else the range's.
 */
function stopFigures(board, where, goal, multipliers) {
  const range = rangeFor(board, where, goal, multipliers)
  const budget = goalBudget(range)
  const used = storedBudget(board, where, goal) ?? budget
  const box = boxOf(range)
  const set = workBudgetOf(board, goal)
  const efficiency = set > 0 ? efficiencyAt(set, box) : used.efficiency
  const window = { low: capacityFor(WINDOW_LOW_CONFIDENCE, box), high: budget.budget }
  const stop = stopOf(box, { ...window, ...used, efficiency })
  // A set budget is past the stop only above the limit: a small one is not.
  const past = set > 0 ? set > used.buffer_limit : stop.past_stop
  return {
    efficiency, buffer_limit: used.buffer_limit, set_budget: set > 0 ? set : null,
    ...stop, past_stop: past,
  }
}

/**
 * The team's goals of the sprint not yet done, each with a suggested budget when sized
 * and the stop figures of its range estimate (S-62).
 */
function candidates(board, where, multipliers) {
  const row = (board.allocations[where.sprint]?.teams ?? []).find(t => t.team === where.team)
  return (row?.goals ?? []).filter(goal => board.goals[goal]?.state !== 'done').map(goal => {
    const points = board.goals[goal]?.points
    if (points === undefined) return { goal, points: null, suggested: null }
    const { amount, low, high } = suggest({ likely: points }, multipliers)
    return {
      goal, points, suggested: { amount, low, high },
      ...spreadFigures(rangeFor(board, where, goal, multipliers)),
      ...stopFigures(board, where, goal, multipliers),
    }
  })
}

/** Every goal of the board that has points, for the peer comparison. */
const sizedGoals = board => Object.entries(board.goals ?? {})
  .filter(([, goal]) => goal.points !== undefined)
  .map(([goal, row]) => ({ goal, points: row.points }))

/** The team's goals that sit far from the peers of every sized goal. */
function teamFlags(board, where) {
  const row = (board.allocations[where.sprint]?.teams ?? []).find(t => t.team === where.team)
  const mine = new Set(row?.goals ?? [])
  return farFromPeers(sizedGoals(board)).filter(flag => mine.has(flag.goal))
}

/** The team's open goals of the sprint. */
const openGoals = (board, { sprint, team }) =>
  ((board.allocations[sprint]?.teams ?? []).find(t => t.team === team)?.goals ?? [])
    .filter(goal => board.goals[goal]?.state !== 'done')

/**
 * S-61: every item closed in the sprint, all teams (the review is one joint
 * meeting), with the retro's scores and band.
 */
const closedScores = (board, { sprint }) => closedItems(board)
  .filter(item => item.sprint === sprint)
  .map(({ work, goal, team, points, te, sigma, z: score }) => {
    const z = score ?? null
    return {
      work, goal, team, actual: points, te: te ?? null, sigma: sigma ?? null, z,
      band: bandOf(z),
    }
  })

/** The clock position is whole and belongs to the open sprint being briefed. */
function clockFits(board, sprint, position) {
  if (position === undefined || !Number.isFinite(position.day)) return false
  if (!Number.isFinite(position.tick)) return false
  const row = board.sprints?.[sprint]
  if (row === undefined || row.status === 'closed') return false
  return row.clock_sprint === undefined || position.sprint === undefined
    || row.clock_sprint === position.sprint
}

/**
 * The points already logged on the open items, each capped at its TE, so an
 * item's expected points left never go below zero.
 */
const loggedPoints = (open, onClock) => open.reduce((sum, [work, { low, likely, high }]) => {
  const done = pointsForTicks(onClock?.[work]?.ticks ?? 0)
  return sum + Math.min(done, pert(low, likely, high).te)
}, 0)

/**
 * K, the capacity left, in points: f times the seats' working ticks left over
 * 8 when the clock `position` and the record's seats are known; else the
 * record's plan_points (or capacity_points) less the points already done.
 * K from the clock has lost the ticks logged on open items, so `logged` is
 * added back: the same as taking it off R.
 */
function capacityLeftOf(board, where, record, { position, logged }) {
  const fallback = (record.plan_points ?? record.capacity_points)
    - deliveredPoints(board, where.sprint, where.team)
  const seats = record.seats ?? []
  const usable = seats.length > 0 && clockFits(board, where.sprint, position)
    && Number.isFinite(record.f)
  if (!usable) return fallback
  const left = capacityLeft({ seats, f: record.f }, position)
  return Number.isFinite(left) ? left + logged : fallback
}

/** Open cross-team hand-offs this team sent, as one more commitChance item each. */
function handoffItems(board, team) {
  return Object.values(board.handoffs ?? {})
    .filter(row => row.state !== 'done' && !isLend(row) && isCrossTeam(row.payload)
      && row.payload.from.team === team)
    .map(row => handoffRange(board, row))
    .filter(range => range !== null)
}

/**
 * S-60: the chance in percent, with its Z, that the team's open sized work
 * fits the capacity left (capacityLeftOf). R is the expected points left: the
 * TE of the open work rows with a budget less the ticks logged; sigma_C and rho are the record's and the measured
 * ones. Null with no capacity or no sized open work.
 */
function chanceToFinish(board, where, { seats, position, onClock, extra = 0 }) {
  const record = heldRecord(board, where, 'capacity') ?? capacityPreview(board, where, seats)
  const open = Object.entries(board.assignments)
    .filter(([, row]) => row.team === where.team && OPEN_WORK_STATES.has(row.state))
    .map(([work, row]) => [work, estimateOf(row)]).filter(([, estimate]) => estimate !== null)
  const own = open.map(([, estimate]) => estimate)
  const items = [...own, ...handoffItems(board, where.team)]
  if (record === null || items.length === 0) return null
  const rho = measuredRho(closedItems(board)) ?? 0
  const logged = loggedPoints(open, onClock)
  const capacity = capacityLeftOf(board, where, record, { position, logged })
  const { pr_fits: fits, z } = commitChance({
    capacity: capacity + extra, sigmaC: record.sigma_c ?? 0, items, rho,
  })
  return { percent: percentOf(fits), z: Number.isFinite(z) ? hundredths(z) : null }
}

/** Agents with a work row on `team`. */
function agentsOf(board, team) {
  return new Set(Object.values(board.assignments ?? {})
    .filter(row => row.team === team && row.agent)
    .map(row => row.agent))
}

/** Whether `team` and `other` share a seat. */
function sharesSeat(board, team, other) {
  const mine = agentsOf(board, team)
  return [...agentsOf(board, other)].some(agent => mine.has(agent))
}

/**
 * The team's open hand-offs that gate it, each with the receiving team's
 * estimate, its chance to finish and `both`: pA × pB, the chance both teams
 * finish. When the teams share a seat their delays move together, and `both`
 * is an upper bound (`shared_seat`).
 */
function gatingHandoffs(board, where, options, finish) {
  return Object.entries(board.handoffs ?? {})
    .filter(([, row]) => row.state !== 'done' && gates(row)
      && row.payload.from.team === where.team)
    .map(([id, row]) => {
      const { item, goal, to } = row.payload
      const range = receivingEstimate(board, row)
      const theirs = chanceToFinish(board, { ...where, team: to.team }, options)?.percent ?? null
      const both = finish === null || theirs === null ? null
        : percentOf(sharedSeatBound(finish.percent / PERCENT, theirs / PERCENT))
      return {
        handoff: id, to: to.team, item, goal, estimate: range && spreadFigures(range),
        their_chance: theirs, both, shared_seat: sharesSeat(board, where.team, to.team),
      }
    })
}

/** pA × pB with the first receiving team that shares a seat; null with none. */
const sharedBoundOf = rows => rows.find(row => row.shared_seat && row.both !== null)?.both ?? null

/** The team's open work that is over its budget. */
const overBudgetOf = (board, team) => Object.entries(board.assignments)
  .filter(([id, row]) => row.team === team && OPEN_WORK_STATES.has(row.state)
    && budgetOf(board, id).over)
  .map(([id]) => id)

/**
 * The commit block planning would store for the team's open goals now, with
 * their refined or cold-start ranges; null once planning is held, or with no capacity.
 */
function commitPreview(board, where, multipliers) {
  const capacity = heldRecord(board, where, 'capacity')
  const goals = openGoals(board, where)
  if (capacity === null || goals.length === 0) return null
  if (heldRecord(board, where, 'planning') !== null) return null
  const rho = measuredRho(closedItems(board))
  const estimates = refinedRanges(board, goals)
  const { budgets, ...commit } = planningCommit(board, {
    capacity, goals, estimates, multipliers, rho,
  })
  return commit
}

/** The team's last chance on record, and the item to re-plan if it fell. */
function replanFigures(board, { sprint, team }, chance) {
  const last = heldMeetings(board, { sprint, team, kinds: ['daily'] }).at(-1)
  const previous = last?.record?.chance_to_finish ?? null
  const brief = { kind: 'daily', team, chance_to_finish: chance }
  const { item } = replanWidest(board, { previous, brief })
  const replan = item && { work: item.work, goal: item.goal, ...spreadFigures(item.estimate) }
  return { previous_chance: previous, replan }
}

/** The team's open sized work: each row's budget in points, TE and sigma. */
const openItems = (board, team) => sizedOpenWork(board, team)
  .map(({ work, goal, estimate }) => {
    const { agent, budget } = board.assignments[work]
    const points = pointsOf(budget.amount ?? budget.likely, budget.unit)
    return { work, goal, agent, budget: points, ...spreadFigures(estimate) }
  })

/** The team's open sized goals of the sprint, each with the range it is planned with. */
function sizedRanges(board, where, multipliers) {
  return openGoals(board, where).filter(goal => board.goals[goal]?.points !== undefined)
    .map(goal => ({ goal, range: rangeFor(board, where, goal, multipliers) }))
}

/**
 * Each active sized goal with its spread, the budget in force (the one set on
 * its open work, else the 85% budget) and what that budget buys, for the
 * dashboard.
 */
export function goalConfidence(given) {
  const board = normalizeBoard(given)
  const multipliers = rangeMultipliers(closedItems(board))
  return activeGoals(board).filter(([, goal]) => goal.points !== undefined).map(([id, goal]) => {
    const where = { sprint: goal.sprint, team: teamRowOf(board, id)?.team }
    const range = rangeFor(board, where, id, multipliers)
    const box = boxOf(range)
    const set = workBudgetOf(board, id)
    const budget = set > 0 ? set : goalBudget(range).budget
    const { center, low, high } = boxConfidence(budget, box)
    return {
      goal: id, ...spreadFigures(range), budget: hundredths(budget), set: set > 0,
      percent: percentOf(center), floor: percentOf(low), ceiling: percentOf(high),
      efficiency: hundredths(efficiencyAt(budget, box)),
    }
  })
}

/** The percent points one more point of capacity adds to the chance to finish. */
function nextPointOf(board, where, options, finish) {
  if (finish === null) return null
  const more = chanceToFinish(board, where, { ...options, extra: 1 })
  return percentOf((more.percent - finish.percent) / PERCENT)
}

const BRIEFS = {
  capacity: (board, where, { seats }) => ({
    f: focusFactor(board, where), velocity: velocityOf(board, where.team),
    record: capacityPreview(board, where, seats),
    oversized: oversizedGoals(board, openGoals(board, where),
      rangeMultipliers(closedItems(board)), refinedRanges(board, openGoals(board, where))),
  }),
  planning(board, where) {
    const multipliers = rangeMultipliers(closedItems(board))
    const capacity = heldRecord(board, where, 'capacity')
    const sized = sizedRanges(board, where, multipliers)
    return {
      capacity, multipliers,
      goals: candidates(board, where, multipliers),
      commit: heldRecord(board, where, 'planning')?.commit ?? null,
      commit_preview: commitPreview(board, where, multipliers),
      buffer: bufferPlan(sized), simulated: simulatedCommit(board, capacity, sized),
    }
  },
  daily(board, where, options) {
    const finish = chanceToFinish(board, where, options)
    const handoffs = gatingHandoffs(board, where, options, finish)
    const bound = sharedBoundOf(handoffs)
    return {
      over_budget: overBudgetOf(board, where.team),
      chance_to_finish: finish?.percent ?? null,
      finish: finish === null || bound === null ? finish : { ...finish, shared_seat_bound: bound },
      ...replanFigures(board, where, finish?.percent ?? null),
      open_items: openItems(board, where.team), handoffs,
      next_point: nextPointOf(board, where, options, finish),
    }
  },
  refinement: (board, where) => ({
    split_cutoff: splitCutoff(closedItems(board)),
    far_from_estimate: sprintScoresOf(board, where).far_from_estimate,
    far_from_peers: teamFlags(board, where), widest_first: openSideWork(board),
    refine_first: refineFirst(sizedRanges(board, where, rangeMultipliers(closedItems(board)))),
  }),
  review: (board, where) => ({ closed: closedScores(board, where) }),
  retro: (board, where, { effort }) => ({
    measured: calibrationFor(board, where), far_from_peers: teamFlags(board, where),
    check: sprintCheck(board, where), effort_by_job: effortByJob(board, effort ?? []),
  }),
}

/**
 * The brief for a meeting of `kind` held by `team` in `sprint`: the items of
 * concern (agendaOf) and the figures that kind works with. `seats` are the
 * team's capacity seats, for the capacity preview; `position` is the clock's
 * { day, tick }, for the daily brief's capacity left; `effort` the recorded
 * seat time, for the retro.
 */
export function meetingBrief(given, what) {
  const { kind, sprint, team, seats, position, onClock, effort } = what
  need(MEETING_KINDS.includes(kind), `a meeting is one of: ${MEETING_KINDS.join(', ')}`)
  const board = normalizeBoard(given)
  need(board.sprints?.[sprint] !== undefined, `unknown sprint: ${sprint}`)
  const where = { sprint, team }
  return {
    kind, sprint, team, ...agendaOf(board, { kind, ...where }),
    ...BRIEFS[kind](board, where, { seats, position, onClock, effort }),
  }
}

/** Width of an open item: sigma of the stored estimate, from the engine's `pert`. */
function widthOf(estimate) {
  if (estimate === null) return null
  return pert(estimate.low, estimate.likely, estimate.high).sigma
}

/**
 * The team's open sized work, widest first. Width is sigma of the stored
 * range from `estimateOf`; TE comes from the engine's `pert`.
 */
const sizedOpenWork = (board, team) => Object.entries(board.assignments)
  .filter(([, row]) => row.team === team && OPEN_WORK_STATES.has(row.state))
  .map(([work, row]) => {
    const estimate = estimateOf(row)
    const width = widthOf(estimate)
    return width === null ? null : { work, goal: row.goal, width, estimate }
  })
  .filter(row => row !== null)
  .sort((a, b) => b.width - a.width || a.work.localeCompare(b.work))

/** The team's widest open sized item, or null. */
export const widestOpenItem = (given, { team }) =>
  sizedOpenWork(normalizeBoard(given), team)[0] ?? null

/**
 * S-70: a daily whose chance to finish fell names the widest open item to
 * re-plan. Calls `meetingBrief` (or reads a daily brief it already returned)
 * and `estimateOf`; does not recompute phi. `previous` is the chance percent
 * from the last daily; with none, a chance below the commit confidence counts
 * as fallen.
 */
export function replanWidest(board, { previous, brief, ...where } = {}) {
  const daily = brief?.kind === 'daily'
    ? brief
    : meetingBrief(board, { ...where, kind: 'daily' })
  const now = daily.chance_to_finish
  const target = COMMIT_CONFIDENCE * PERCENT
  const fell = Number.isFinite(now) && (Number.isFinite(previous) ? now < previous : now < target)
  if (!fell) return { fell: false, brief: daily, item: null }
  return { fell: true, brief: daily, item: widestOpenItem(board, { team: daily.team }) }
}

/**
 * The other teams that wait on `goal`: they build an open goal that depends
 * on it, share it, or handed work on it to `team`.
 */
function waitingTeams(board, { sprint, team }, goal) {
  const dependents = Object.entries(board.goals)
    .filter(([, row]) => row.state !== 'done' && (row.depends_on ?? []).includes(goal))
    .map(([id]) => teamRowOf(board, id)?.team)
  const sharing = sharedGoals(board, sprint, team).find(row => row.goal === goal)?.with ?? []
  const senders = Object.values(board.handoffs ?? {})
    .filter(({ state, payload }) => state !== 'done' && isCrossTeam(payload)
      && payload.goal === goal && payload.to.team === team)
    .map(row => row.payload.from.team)
  const others = [...dependents, ...sharing, ...senders]
  return [...new Set(others)].filter(other => other !== undefined && other !== team).sort()
}

/**
 * S-70: a team's `blockers`, the costliest to other teams first. Each gains
 * the teams `waiting` on its goal, its TE and the engine's `gateCost`. One
 * with no estimate has no cost; those keep their order after the rest.
 */
export function weighBlockers(given, { sprint, team, ...options }, blockers) {
  const board = normalizeBoard(given)
  const percent = chanceToFinish(board, { sprint, team }, options)?.percent
  const finish = percent === undefined ? null : percent / PERCENT
  return blockers.map(blocker => {
    const goal = board.assignments[blocker.item]?.goal ?? blocker.item
    const waiting = waitingTeams(board, { sprint, team }, goal)
    const te = itemEstimate(board, blocker.item)?.te ?? null
    const { gate_chance: gate, cost } = gateCost({ te, finish, waits: waiting.length > 0 })
    return {
      ...blocker, waiting, te: te === null ? null : hundredths(te),
      gate_chance: hundredths(gate), cost: cost === null ? null : hundredths(cost),
    }
  }).sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1))
}
