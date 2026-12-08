// Fires a seat that did not do what the person said, and hands its
// work to a replacement seat.
import { cleanText, isFired, need, normalizeBoard } from './devops-board.mjs'
import { seatEnv, subagentTypeOf, teammateName } from './devops-autopilot.mjs'
import { roleOf, seatTeam, settleLoans } from './devops-duty.mjs'
import { isAgentId, mintAgentId } from './devops-ids.mjs'
import { LEAD_BRIEF_ROLE, roleEntry } from './devops-roles.mjs'
import { untrusted } from './devops-untrusted.mjs'

export const FIRED = 'fired'
const MAX_REASON = 2000
const ANALYST = 'business-analyst'
const FIRERS = new Set(['orchestration', 'client'])
/** Work the replacement takes over: open rows and rows held for their team's BA. */
const CARRIED = new Set(['assigned', 'accepted', 'held'])
const MINT_TRIES = 16

/** The refusal for a fired seat's call, or undefined when the caller was not fired. */
export function firedRefusal(board, seat) {
  if (!isFired(board, seat)) return undefined
  const { at, replacement } = board.fired[seat]
  return `seat ${seat} was fired at ${at} for not doing what the person said; it may do `
    + `nothing more. Seat ${replacement} holds its work. Stop now.`
}

/** The fired seat's role and team, checked: a role to hand on, a firer who may fire it. */
function placeOf(board, { seat, by, known, loopBa }) {
  need(isAgentId(seat), `not an agent hash: ${seat}`)
  need(!isFired(board, seat), `${seat} was already fired`)
  need(FIRERS.has(by), 'only Orchestration or the person fires a seat; a seat cannot fire a seat')
  const led = ledTeam(board, seat)
  const role = roleOf(board, seat, known) ?? (seat === loopBa ? ANALYST : undefined)
    ?? (led === undefined ? undefined : LEAD_BRIEF_ROLE)
  need(role !== undefined, `${seat} has no role to hand to a replacement`)
  need(role !== ANALYST || by === 'client',
    "firing a business-analyst seat is the person's word: the person types /devops fire")
  return { role, team: seatTeam(board, seat, known) ?? led ?? null }
}

/** The team the newest allocation names `seat` the lead of, or undefined. */
const ledTeam = (board, seat) => Object.values(board.allocations ?? {})
  .flatMap(a => a.teams ?? []).findLast(t => t.lead === seat)?.team

/** A fresh seat id that no seat on the board holds. */
function freshSeat(board, mint) {
  const taken = new Set([...Object.keys(board.seatRoles), ...Object.keys(board.fired ?? {})])
  for (let step = 0; step < MINT_TRIES; step += 1) {
    const id = mint()
    if (isAgentId(id) && !taken.has(id)) return id
  }
  throw new Error('could not mint a fresh seat id')
}

/** Moves every carried row of `seat` to `replacement`; accepted work waits to be accepted again. */
function handOver(board, { seat, replacement, at }) {
  const rows = Object.entries(board.assignments)
    .filter(([, row]) => row.agent === seat && CARRIED.has(row.state))
  for (const [, row] of rows) {
    row.agent = replacement
    row.reassigned = { from: seat, reason: FIRED, at }
    if (row.state === 'accepted') row.state = 'assigned'
  }
  return rows.map(([id, row]) => ({ id, goal: row.goal, job: row.job, team: row.team }))
}

/** Records the firing on the board: the fired seat's mark, the replacement's role record. */
function recordFiring(board, fired) {
  const { seat, replacement, role, team, at } = fired
  const before = board.seatRoles[seat] ?? { primary: role, current: role, history: [] }
  board.seatRoles[seat] = { ...before, doing: null, fired: at }
  const placed = team === null ? {} : { team, team_at: at }
  board.seatRoles[replacement] = {
    primary: role, current: role, doing: null, since: at, ...placed,
    history: [{ from: null, to: role, reason: `replaces fired ${seat}`, at }],
  }
  const { by, reason, work } = fired
  board.fired = { ...board.fired, [seat]: { at, by, reason, role, team, replacement, work } }
}

const listText = items => (items.length === 0 ? 'none' : items.join(', '))

/** The replacement subagent's brief; the firing reason stays inside an untrusted fence. */
function briefPrompt({ seat, replacement, role, team, reason }, work) {
  const entry = roleEntry(role)
  return [
    `You are the ${entry?.title ?? role} (${role}) on team ${team ?? 'none'}, seat ${replacement}.`,
    entry?.description ?? '',
    `You replace seat ${seat}, which was fired because it did not do what the person said.`,
    untrusted(`reason: ${reason}`, { source: 'firing' }),
    "Do what the person says, every time. A seat that does not is fired at once and replaced.",
    `Your work, taken over from ${seat}: ${listText(work.map(row => row.id))}. `
      + 'Accept each piece before you start it.',
    `Pass caller ${replacement} on every devops tool call.`,
  ].filter(Boolean).join('\n')
}

/** What Orchestration needs: stop the fired seat's session, then start its replacement. */
function fireBrief(fired, work) {
  const { seat, replacement, role, team } = fired
  return {
    stop: {
      seat, env: seatEnv(seat, team ?? undefined),
      how: 'End the fired seat\'s session now (stop its task or teammate). Every tool call it '
        + 'makes from here is refused.',
    },
    start: {
      name: team === null ? `${role}-${replacement.slice(-6)}` : teammateName(role, team),
      seat: replacement, role, team, registry: roleEntry(role) ?? null, work,
      env: seatEnv(replacement, team ?? undefined), type: subagentTypeOf(role),
      prompt: briefPrompt(fired, work),
    },
  }
}

/**
 * Fires `seat` as one board change: checks the firer, mints a replacement
 * seat with the same role and team, hands it the seat's open and held work,
 * records the firing (which refuses every later call by the fired seat), and
 * returns the brief to stop the fired session and start the replacement.
 */
export function fireSeat(given, args) {
  const { seat, by, at, known = [], loopBa, mint = mintAgentId } = args
  const reason = cleanText(args.reason, { max: MAX_REASON, what: 'the firing reason' })
  need(reason !== '', 'a firing says what the person said that the seat did not do')
  const board = normalizeBoard(structuredClone(settleLoans(given).board))
  const place = placeOf(board, { seat, by, known, loopBa })
  const replacement = freshSeat(board, mint)
  const work = handOver(board, { seat, replacement, at })
  const fired = { seat, replacement, ...place, by, reason, at, work: work.map(row => row.id) }
  recordFiring(board, fired)
  return { board, fired: { seat, replacement, role: place.role, team: place.team },
    work, brief: fireBrief(fired, work) }
}
