import {
  JUDGING_JOBS, OPEN_WORK_LIMIT, OPEN_WORK_STATES, addAuthor, assignWork, cleanText, need,
  normalizeBoard, ownWork, releaseWork,
} from './devops-board.mjs'
import { Calibration, checkItem, rangeOf } from './math-engine/index.mjs'
import { validateEnvelope } from './devops-envelopes.mjs'
import { isAgentId } from './devops-ids.mjs'
import { checkShare } from './devops-pointers.mjs'

export const BUDGET_UNITS = Object.freeze(['points', 'hours'])
export const MAX_LOG_HOURS = 24
export const MAX_LOG_POINTS = 1000
export const MAX_BUDGET = 100000
export const MAX_NOTE = 500
export const MAX_LOG_ENTRIES = 500

const SCALE = 100
const SCALE_TOLERANCE = 1e-6
const filled = value => String(value ?? '').trim() !== ''

/** `value` (above zero, at most `max`) in hundredths, so sums are exact integers. */
function hundredths(value, { what, max }) {
  need(Number.isFinite(value) && value > 0, `${what} is a number above zero`)
  need(value <= max, `${what} is at most ${max}`)
  const scaled = Math.round(value * SCALE)
  need(Math.abs(value * SCALE - scaled) < SCALE_TOLERANCE, `${what} has at most two decimals`)
  return scaled
}

function workRow(board, id) {
  const rows = normalizeBoard(board).assignments
  need(Object.hasOwn(rows, id), `unknown work: ${id}`)
  return rows[id]
}

const RANGE_FIELDS = Object.freeze(['low', 'likely', 'high'])

/**
 * The range stored beside `amount`; an old call (no range fields) stores none.
 * A cold start uses `multipliers`, measured from the board's closed items.
 */
function rangeFields({ low, likely, high, confidence }, multipliers) {
  const given = [low, likely, high, confidence].some(value => value !== undefined)
  if (!given) return {}
  need(likely !== undefined,
    'a range or a confidence needs likely, the middle value, or a goal with points')
  checkItem({ low, likely, high })
  const { cold, ...range } = rangeOf({ low, likely, high }, multipliers)
  for (const field of RANGE_FIELDS) hundredths(range[field], { what: field, max: MAX_BUDGET })
  if (cold) range.cold = true
  if (confidence === undefined) return range
  need(Number.isFinite(confidence) && confidence > 0 && confidence < 1,
    'a confidence is between 0 and 1')
  return { ...range, confidence }
}

/** M when the caller gives none: the points of the row's goal, for a budget in points. */
function goalPoints(board, work, unit) {
  const points = board.goals?.[workRow(board, work).goal]?.points
  return unit === 'points' && Number.isFinite(points) && points > 0 ? points : undefined
}

/**
 * Sets a work row's budget: `amount` in `unit`. M (likely) is the caller's,
 * else the goal's points; O and P are `low` and `high`, else the cold start.
 */
export function setBudget(board, args) {
  const { work, amount, unit = 'points', by, at } = args
  workRow(board, work)
  need(BUDGET_UNITS.includes(unit), `a budget is counted in ${BUDGET_UNITS.join(' or ')}`)
  hundredths(amount, { what: 'a budget', max: MAX_BUDGET })
  const likely = args.likely ?? goalPoints(board, work, unit)
  const range = rangeFields({ ...args, likely }, new Calibration(board).multipliers)
  const logged = (workRow(board, work).log ?? []).every(entry => entry[unit] !== undefined)
  need(logged, `the log holds entries in the other unit; the budget stays in the log's unit`)
  checkShare(board, { work, amount, unit })
  const next = normalizeBoard(structuredClone(board))
  next.assignments[work].budget = { unit, amount, ...range, set_by: by, set_at: at }
  return next
}

/** The work row a `work.estimate` item names: `item-xxxxxx` maps to `work-xxxxxx`. */
function workOfItem(board, item) {
  const rows = normalizeBoard(board).assignments
  if (Object.hasOwn(rows, item)) return item
  if (typeof item === 'string' && item.startsWith('item-')) {
    const work = `work-${item.slice('item-'.length)}`
    if (Object.hasOwn(rows, work)) return work
  }
  return Object.entries(rows).find(([, row]) => row.item === item)?.[0]
}

/**
 * Stores a validated `work.estimate` on the matching assignment through
 * `setBudget`, so `estimateOf` and `meetingBrief` read the stored points.
 * An invalid envelope, a missing row, or an owner who is not the assignee
 * is refused. A later estimate replaces the row's budget.
 */
export function storeEstimate(board, envelope, { by, at, bound } = {}) {
  const checked = validateEnvelope(envelope, bound)
  need(checked.ok, checked.errors.join('; '))
  need(envelope.kind === 'work.estimate', 'an estimate is a work.estimate envelope')
  const { item, owner, points, value, urgency, meeting } = envelope.body
  const work = workOfItem(board, item)
  need(work !== undefined, `no assignment for ${item}`)
  const row = normalizeBoard(board).assignments[work]
  need(row.agent === owner, `estimate owner ${owner} is not the assignee ${row.agent}`)
  const next = setBudget(board, {
    work, amount: points, unit: 'points', likely: points, by: by ?? owner, at,
  })
  next.assignments[work].item = item
  next.assignments[work].estimate = { item, owner, points, value, urgency, meeting }
  return next
}

/** A log entry's amounts: hours in (0, MAX_LOG_HOURS], points in (0, MAX_LOG_POINTS]. */
function logAmounts({ hours, points }) {
  const one = (hours === undefined) !== (points === undefined)
  need(one, 'a log entry carries hours or points, one of them')
  if (hours !== undefined) hundredths(hours, { what: 'hours', max: MAX_LOG_HOURS })
  if (points !== undefined) hundredths(points, { what: 'points', max: MAX_LOG_POINTS })
  return {
    ...(hours === undefined ? {} : { hours }), ...(points === undefined ? {} : { points }),
  }
}

/** The unit a row counts in: its budget's, or with no budget the unit of its first log entry. */
function unitOf(row) {
  if (row.budget !== undefined) return row.budget.unit
  const first = (row.log ?? [])[0]
  if (first === undefined) return undefined
  return first.hours === undefined ? 'points' : 'hours'
}

/** The assigned seat appends one entry to its work's log. The log is never edited. */
export function logWork(board, { work, agent, hours, points, note, at }) {
  const row = ownWork(board, work, agent)
  const open = OPEN_WORK_STATES.has(row.state)
  need(open, `work ${work} is ${row.state}; only open work takes a log entry`)
  const held = (row.log ?? []).length
  need(held < MAX_LOG_ENTRIES, `a work row's log holds ${MAX_LOG_ENTRIES} entries`)
  const amounts = logAmounts({ hours, points })
  const unit = unitOf(row)
  need(unit === undefined || amounts[unit] !== undefined,
    `work ${work} counts in ${unit}; log ${unit}, not the other unit`)
  const text = cleanText(note, { max: MAX_NOTE, what: 'a note' })
  const entry = { at, by: agent, ...amounts, note: text }
  const next = normalizeBoard(structuredClone(board))
  next.assignments[work].log = [...(row.log ?? []), entry]
  return next
}

/** The exact sum of a row's log in one unit, in hundredths. */
const centsIn = (row, unit) => (row.log ?? [])
  .reduce((sum, entry) => sum + Math.round((entry[unit] ?? 0) * SCALE), 0)

/** What a work row has logged in its unit (see unitOf) against its budget; the sums are exact. */
export function budgetOf(board, work) {
  const row = workRow(board, work)
  const unit = unitOf(row)
  const cents = unit === undefined ? 0 : centsIn(row, unit)
  const over = OPEN_WORK_STATES.has(row.state) && row.budget !== undefined
    && cents > Math.round(row.budget.amount * SCALE)
  const totals = { hours: centsIn(row, 'hours') / SCALE, points: centsIn(row, 'points') / SCALE }
  const budget = row.budget ?? null
  return { work, logged: cents / SCALE, unit: unit ?? null, totals, budget, over }
}

export const overBudget = (board, work) => budgetOf(board, work).over

/** A reassignment lists its seats: a non-empty set of distinct hashes. */
function checkSeats(agents) {
  const ok = Array.isArray(agents) && agents.length > 0 && agents.every(isAgentId)
  need(ok, 'name the seats as agent hashes')
  const dup = agents.find((agent, index) => agents.indexOf(agent) !== index)
  need(dup === undefined, `an agent is listed twice: ${dup}`)
}

/** A newcomer judges only if the duty check allows it; any other job, only if it never judged the goal. */
function checkNewcomer(board, row, agent, mayJudge) {
  if (JUDGING_JOBS.has(row.job)) {
    need(typeof mayJudge === 'function' && mayJudge(board, agent, row.goal) === true,
      `${agent} may not judge ${row.goal}: it wrote or judged it, or shares an authoring team`)
    return
  }
  const judged = Object.values(board.assignments)
    .some(w => w.goal === row.goal && w.agent === agent && JUDGING_JOBS.has(w.job))
  need(!judged, `${agent} judged ${row.goal}; it cannot also write it`)
}

/** A seat that takes a coding row on a goal is an author of it from then on. */
function recordAuthor(next, row, agent) {
  if (row.job === 'coder') addAuthor(next, row.goal, { agent, team: row.team })
}

/** The lead's reason, or the gate that allowed the reassignment when none is given. */
function whyOf(board, work, reason) {
  if (filled(reason)) return String(reason).trim()
  return overBudget(board, work) ? 'over budget' : 'stalled'
}

/** Hands an open work row to `agents`, the full set that holds it afterwards. */
export function reassignWork(board, args) {
  const { work, agents, by, reason, stalled = [], mayJudge, at, mint } = args
  const row = workRow(board, work)
  const open = OPEN_WORK_STATES.has(row.state)
  need(open, `work ${work} is ${row.state}; only open work is reassigned`)
  need(overBudget(board, work) || stalled.includes(row.goal),
    `work ${work} is neither over budget nor stalled; it is not reassigned`)
  checkSeats(agents)
  const why = whyOf(board, work, reason)
  const newcomers = agents.filter(a => a !== row.agent)
  for (const agent of newcomers) checkNewcomer(board, row, agent, mayJudge)
  const keeps = agents.includes(row.agent)
  let next = keeps ? board
    : releaseWork(board, { id: work, agent: row.agent, team: row.team, by, at })
  const assigned = []
  for (const agent of newcomers) {
    const description = `Reassigned from ${work}: ${why}`
    const made = assignWork(next, { goal: row.goal, job: row.job, agent, team: row.team,
      files: row.files,
      description, by, at, mint })
    need(!made.held, `${agent} already holds ${OPEN_WORK_LIMIT} open pieces of work; the row stays`)
    next = made.board
    assigned.push(made.id)
  }
  next = normalizeBoard(structuredClone(next))
  for (const agent of newcomers) recordAuthor(next, row, agent)
  if (!keeps) next.assignments[work].released_reason = why
  return { board: next, released: keeps ? [] : [work], assigned }
}
