// Pure rules; the server and the mod persist the board.
import { mintId, teamRowOf } from './devops-board.mjs'
import { timeOf } from './devops-meetings.mjs'
import { heldMeetings } from './devops-scrum.mjs'
import { need } from './devops-store.mjs'

export const STALL_STANDUPS = 2
export const FEEDBACK_MEETINGS = ['daily', 'refinement']
/** The send-backs a goal may take before the lead climbs the ladder below (the loop may set its own). */
export const REWORK_LIMIT = 3
export const MAX_REWORK_LIMIT = 10
/**
 * What happens after the limit, in order: a temporary research, a circle back with other agents
 * (zero ticks), then the deadlock chain (the lead raises, the BA reads the vision, the client).
 * The loop does not end here: only the client's sign-off ends it.
 */
export const LADDER = Object.freeze(['research', 'circle-back', 'raise'])
const LEAD_RUNGS = LADDER.slice(0, -1)
export const VISION_SOURCES = Object.freeze(['client', 'ba', 'lead'])

const filled = text => typeof text === 'string' && text.trim() !== ''

/** The newest vision note on a goal, or undefined. */
export const latestVision = goal => (goal?.vision ?? []).at(-1)

/** Adds a vision note: the client's words, or the BA's or lead's reading of them. */
export function addVisionNote(board, { goal, text, source, by, at }) {
  const next = structuredClone(board)
  const row = next.goals[goal]
  need(row !== undefined, `goal is not on the board: ${goal}`)
  need(VISION_SOURCES.includes(source), `vision source is one of ${VISION_SOURCES.join(', ')}`)
  need(filled(text), 'a vision note needs its text')
  row.vision = [...(row.vision ?? []), { text: text.trim(), source, by, at }]
  row.history = [...(row.history ?? []), { at, event: 'vision', by, source }]
  return next
}

/** The last time anything changed on a goal: its newest history entry. */
export function lastChangeOf(goal) {
  const times = (goal.history ?? []).map(event => event.at).filter(Boolean)
  return times.length === 0 ? '' : times.reduce((a, b) => (timeOf(b) > timeOf(a) ? b : a))
}

/** The team an allocated goal is built by, or undefined. */
export const teamOfGoal = (board, goal) => teamRowOf(board, goal)?.team

/** Feedback meetings of one team held after a time. */
function standupsAfter(board, team, at) {
  const kinds = FEEDBACK_MEETINGS
  return heldMeetings(board, { team, kinds }).filter(m => timeOf(m.held_at) > timeOf(at)).length
}

/** The send-backs a loop allows before the ladder: its own `reworkLimit`, else the default. */
export function reworkLimitOf(loop) {
  const limit = loop?.reworkLimit ?? REWORK_LIMIT
  need(Number.isInteger(limit) && limit >= 1 && limit <= MAX_REWORK_LIMIT,
    `the rework limit is a whole number from 1 to ${MAX_REWORK_LIMIT}`)
  return limit
}

const returnsOf = row => (row.history ?? []).filter(e => e.event === 'returned').length

/** The next rung for a goal: the first one its lead has not recorded, then the deadlock chain. */
export function nextRung(row) {
  const done = new Set((row.history ?? []).filter(e => e.event === 'escalated').map(e => e.rung))
  return LEAD_RUNGS.find(rung => !done.has(rung)) ?? 'raise'
}

/** The goals that have stopped moving: unchanged across `standups` held standups of their team. */
export function stalledGoals(board, { standups = STALL_STANDUPS,
  reworkLimit = REWORK_LIMIT } = {}) {
  const open = new Set(Object.values(board.deadlocks ?? {})
    .filter(d => d.state !== 'forwarded').map(d => d.goal))
  const found = []
  for (const [goal, row] of Object.entries(board.goals)) {
    if (row.state === 'done' || open.has(goal)) continue
    const team = teamOfGoal(board, goal)
    const reasons = []
    const since = lastChangeOf(row)
    if (team !== undefined && standupsAfter(board, team, since) >= standups) {
      reasons.push(`unchanged across ${standups} standups`)
    }
    const returns = returnsOf(row)
    const reworked = returns >= reworkLimit
    if (reworked) reasons.push(`sent back ${returns} times`)
    const next = reworked ? nextRung(row) : 'raise'
    if (reasons.length > 0) found.push({ goal, team: team ?? null, reasons, next })
  }
  return found
}

/**
 * The team lead records a rung of the ladder for a goal sent back `limit` times or more: a
 * temporary research, then a circle back with other agents. The rungs go in order, once each; the
 * last one, raise, is `raiseDeadlock`.
 */
export function escalateGoal(board, { goal, rung, by, limit, note, at }) {
  const next = structuredClone(board)
  const row = next.goals[goal]
  need(row !== undefined, `goal is not on the board: ${goal}`)
  need(LEAD_RUNGS.includes(rung),
    `the rung is one of ${LEAD_RUNGS.join(', ')}; the last rung is deadlock_raise`)
  const returns = returnsOf(row)
  need(returns >= limit, `${goal} was sent back ${returns} times; the limit is ${limit}`)
  const wanted = nextRung(row)
  need(rung === wanted, `the next rung for ${goal} is ${wanted}`)
  need(filled(note), 'a rung says what was asked or found')
  row.history = [...(row.history ?? []), { at, event: 'escalated', rung, by, note: note.trim() }]
  return next
}

/**
 * The team lead raises a stalled goal. A goal sent back `limit` times has climbed the research and
 * circle-back rungs first; one stalled only by standups raises directly.
 */
export function raiseDeadlock(board, { goal, team, lead, reason, at, mint, limit }) {
  const next = structuredClone(board)
  need(next.goals[goal] !== undefined, `goal is not on the board: ${goal}`)
  const reworked = limit !== undefined && returnsOf(next.goals[goal]) >= limit
  need(!reworked || nextRung(next.goals[goal]) === 'raise',
    `${goal} was sent back ${limit} times or more; record ${nextRung(next.goals[goal])} first`)
  need(filled(reason), 'a deadlock needs a reason')
  const deadlocks = next.deadlocks ?? {}
  const open = Object.values(deadlocks).find(d => d.goal === goal && d.state !== 'forwarded')
  need(open === undefined, `${goal} already has an open deadlock: ${open?.id}`)
  const id = mintId('deadlock', deadlocks, mint)
  const vision = latestVision(next.goals[goal])
  const record = {
    id, goal, team, raised_by: lead, reason: reason.trim(), state: 'raised', at,
    vision_found: vision !== undefined,
    history: [{ at, event: 'raised', by: lead }],
  }
  next.deadlocks = { ...deadlocks, [id]: record }
  return { board: next, id }
}

function stepDeadlock(board, id, { from, to, event, by, at, extra = {} }) {
  const next = structuredClone(board)
  const record = next.deadlocks?.[id]
  need(record !== undefined, `unknown deadlock: ${id}`)
  need(from.includes(record.state), `${id} is ${record.state}, not ${from.join(' or ')}`)
  Object.assign(record, extra, { state: to })
  record.history = [...record.history, { at, event, by }]
  return next
}

/** The BA reads the vision and either gives it (`vision`), which goes back to the lead as feedback. */
export function resolveDeadlock(board, { id, ba, analyst, vision, question, sprint, at }) {
  need(ba === analyst, `only the Business Analyst (${analyst}) resolves a deadlock`)
  const from = ['raised']
  if (filled(question)) {
    return stepDeadlock(board, id, {
      from, to: 'with_client', event: 'asked_client', by: ba, at,
      extra: { question: question.trim(), ...(sprint ? { asked_sprint: sprint } : {}) },
    })
  }
  need(filled(vision), 'the BA gives the vision, or a question for the client')
  const next = addVisionNote(board, {
    goal: board.deadlocks[id]?.goal, text: vision, source: 'ba', by: ba, at,
  })
  return stepDeadlock(next, id, { from, to: 'feedback', event: 'ba_feedback', by: ba, at })
}

/** The person's answer to the BA's question: it becomes the goal's client vision. */
export function answerDeadlock(board, { id, answer, at }) {
  need(filled(answer), 'the answer is the client\'s words')
  const record = board.deadlocks?.[id]
  need(record !== undefined, `unknown deadlock: ${id}`)
  const withVision = addVisionNote(board, {
    goal: record.goal, text: answer, source: 'client', by: 'client', at,
  })
  return stepDeadlock(withVision, id, {
    from: ['with_client'], to: 'feedback', event: 'client_answer', by: 'client', at,
  })
}

/** The team lead forwards the BA's feedback to the members, at standup or refinement (`meeting`). */
export function forwardDeadlock(board, { id, lead, teamLead, members, meeting, at }) {
  need(lead === teamLead, `only the team lead (${teamLead}) forwards feedback`)
  need(Array.isArray(members) && members.length > 0, 'forward to at least one member')
  const record = board.deadlocks?.[id]
  need(record !== undefined, `unknown deadlock: ${id}`)
  if (meeting !== undefined) {
    const held = board.meetings?.[meeting]
    const feedback = held?.state === 'held' && FEEDBACK_MEETINGS.includes(held.kind)
    need(feedback && held.team === record.team,
      `${meeting} is not a held standup or refinement of ${record.team}`)
  }
  return stepDeadlock(board, id, {
    from: ['feedback'], to: 'forwarded', event: 'forwarded', by: lead, at,
    extra: { forwarded_to: [...new Set(members)].sort(), meeting: meeting ?? null },
  })
}

/** The deadlocks still open, oldest first. */
export function openDeadlocks(board) {
  return Object.values(board.deadlocks ?? {})
    .filter(d => d.state !== 'forwarded')
    .sort((a, b) => timeOf(a.at) - timeOf(b.at))
}
