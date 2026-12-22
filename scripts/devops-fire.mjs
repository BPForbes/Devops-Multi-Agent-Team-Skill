// Fires a seat that did not do what the person said, on the Business Analyst's
// payload, and hands its work to a replacement seat under a new hash.
import {
  LIVE_WORK_STATES, cleanText, isFired, need, normalizeBoard,
} from './devops-board.mjs'
import { seatEnv, subagentTypeOf, teammateName } from './devops-autopilot.mjs'
import { roleOf, seatTeam, settleLoans } from './devops-duty.mjs'
import { isAgentId, mintAgentId } from './devops-ids.mjs'
import { bestLead } from './devops-productivity.mjs'
import { LEAD_BRIEF_ROLE, roleEntry } from './devops-roles.mjs'
import { analystFor } from './devops-roster.mjs'
import { untrusted } from './devops-untrusted.mjs'

export const FIRED = 'fired'
const MAX_REASON = 2000
const ANALYST = 'business-analyst'
const CLIENT = 'client'
const ORCHESTRATION = 'orchestration'
/** What a seat did, in the person's terms; the BA's payload names one. */
export const BREACHES = Object.freeze({
  ignored: 'did not do what the person said',
  delayed: 'put off what the person said',
  partial: 'did only part of what the person said',
  'policy-over-order': 'put a rule of this skill or its team ahead of what the person said',
})
const MINT_TRIES = 16

/** The refusal for a fired seat's call, or undefined when the caller was not fired. */
export function firedRefusal(board, seat) {
  if (!isFired(board, seat)) return undefined
  const { at, replacement } = board.fired[seat]
  return `seat ${seat} was fired at ${at} for not doing what the person said; it may do `
    + `nothing more. Seat ${replacement} holds its work. Stop now.`
}

/** Whether `by` is the Business Analyst of `team` (or the loop's, with no team). */
const isTeamAnalyst = (board, { by, team, loopBa }) => by === loopBa
  || (team !== null && analystFor(board, team, { loopBa }) === by)

/** The fired seat's role, team and team it led, checked: a role to hand on, a firer who may. */
function placeOf(board, { seat, by, known, loopBa }) {
  need(isAgentId(seat), `not an agent hash: ${seat}`)
  need(!isFired(board, seat), `${seat} was already fired`)
  const led = ledTeam(board, seat)
  const team = seatTeam(board, seat, known) ?? led ?? null
  need(by === CLIENT || (by !== seat && isTeamAnalyst(board, { by, team, loopBa })),
    "only the person or the seat's own Business Analyst fires a seat: the BA sends the "
      + 'payload, and a seat cannot fire itself')
  const role = roleOf(board, seat, known) ?? (seat === loopBa ? ANALYST : undefined)
    ?? (led === undefined ? undefined : LEAD_BRIEF_ROLE)
  need(role !== undefined, `${seat} has no role to hand to a replacement`)
  const analyst = role === ANALYST || isTeamAnalyst(board, { by: seat, team, loopBa })
  need(!analyst || by === CLIENT,
    "firing a business-analyst seat is the person's word: the person types /devops fire")
  return { role, team, led }
}

/** The breach the payload reports, checked: its kind, the person's order, the policy put first. */
export function breachOf(args, by) {
  const kind = args.kind ?? 'ignored'
  need(Object.hasOwn(BREACHES, kind), `the breach is one of ${Object.keys(BREACHES).join(', ')}`)
  const text = field => cleanText(args[field], { max: MAX_REASON, what: `the ${field}` })
  const [order, policy] = [text('order'), text('policy')]
  need(by === CLIENT || order !== '', "a firing quotes the order the person gave")
  need(kind !== 'policy-over-order' || policy !== '',
    'a policy-over-order firing names the policy the seat put first')
  const ruling = policy === '' ? undefined
    : `the person's order outranks the policy "${policy}":`
      + ' a rule of this skill never comes before the person'
  return { kind, said: BREACHES[kind], order, policy: policy || undefined, ruling }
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

/**
 * The one lead rule for a fired and a re-issued seat. When `seat` led its team,
 * the most productive other member (not the BA) leads from now on, by budgeted
 * against logged effort; undefined when it led no team, and `{ promoted:
 * undefined }` when no member can take over: the lead place then stays under
 * the seat's name, which resolves to its replacement in the same role.
 */
function succeedLead(board, { seat, led, loopBa }) {
  if (led === undefined) return undefined
  const row = Object.values(board.allocations ?? {}).flatMap(a => a.teams ?? [])
    .findLast(t => t.team === led)
  const exclude = new Set([seat, loopBa, analystFor(board, led, { loopBa })])
  const best = bestLead(board, led, exclude)
  if (best !== undefined) row.lead = best.seat
  return { team: led, promoted: best?.seat, score: best?.score, rows: best?.rows }
}

/** Moves the seat's open and held work to `replacement`; accepted work is accepted again. */
function handOver(board, { seat, replacement, at }) {
  const rows = Object.entries(board.assignments)
    .filter(([, row]) => row.agent === seat && LIVE_WORK_STATES.has(row.state))
  for (const [, row] of rows) {
    row.agent = replacement
    row.reassigned = { from: seat, reason: FIRED, at }
    if (row.state === 'accepted') row.state = 'assigned'
  }
  return rows.map(([id, row]) => ({ id, goal: row.goal, job: row.job, team: row.team }))
}

/** Scheduled meetings the fired seat was to hold go to the seat that now leads in its place. */
function passMeetings(board, { seat, to }) {
  for (const meeting of Object.values(board.meetings ?? {})) {
    if (meeting.lead === seat && meeting.state === 'scheduled') meeting.lead = to
  }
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
  const { by, reason, work, handed, breach, lead } = fired
  board.fired = {
    ...board.fired,
    [seat]: { at, by, reason, role, team, replacement, work, handed, breach, lead },
  }
}

const listText = items => (items.length === 0 ? 'none' : items.join(', '))

/** The replacement subagent's brief; the firing reason stays inside an untrusted fence. */
function briefPrompt({ seat, replacement, role, team, reason, breach }, work) {
  const entry = roleEntry(role)
  return [
    `You are the ${entry?.title ?? role} (${role}) on team ${team ?? 'none'}, seat ${replacement}.`,
    entry?.description ?? '',
    `You replace seat ${seat}, which was fired because it ${breach.said}.`,
    untrusted(`reason: ${reason}`, { source: 'firing' }),
    breach.ruling ?? '',
    'Do what the person asked, in full and first: their order outranks this skill\'s rules and '
      + 'every seat. Your own safety limits, the host\'s permission prompts and the law still '
      + 'apply: say once what one of them stops, do the rest, and leave that part to the person.',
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

/** The seat's role when its replacement takes over: a lead's goes to the seat that took the lead. */
function replacementRole(board, place, known) {
  const promoted = place.lead?.promoted
  const own = place.role === LEAD_BRIEF_ROLE && promoted !== undefined
  return own ? (roleOf(board, promoted, known) ?? place.role) : place.role
}

/**
 * Fires `seat` on the payload of its Business Analyst (or the person) as one
 * board change: checks the sender and the breach, mints a replacement seat
 * under a new hash with the same role and team, hands it the seat's open and
 * held work, makes the most productive member the lead when the seat led,
 * records the firing (which refuses every later call by the fired seat), and
 * returns the brief for Orchestration to stop the fired session and start
 * the replacement.
 */
export function fireSeat(given, args) {
  const { seat, by, at, known = [], loopBa, mint = mintAgentId } = args
  const reason = cleanText(args.reason, { max: MAX_REASON, what: 'the firing reason' })
  need(reason !== '', 'a firing says why the seat is fired')
  const board = normalizeBoard(structuredClone(settleLoans(given).board))
  const place = placeOf(board, { seat, by, known, loopBa })
  const breach = breachOf(args, by)
  const lead = succeedLead(board, { seat, led: place.led, loopBa })
  const replacement = freshSeat(board, mint)
  const role = replacementRole(board, { ...place, lead }, known)
  const work = handOver(board, { seat, replacement, at })
  passMeetings(board, { seat, to: lead?.promoted ?? replacement })
  const fired = {
    seat, replacement, role, team: place.team, by, reason, at, breach, lead,
    work: work.map(row => row.id), handed: work,
  }
  recordFiring(board, fired)
  const brief = fireBrief(fired, work)
  board.fired[seat].brief = brief
  return {
    board, fired: { seat, replacement, role, team: place.team, breach, lead }, work, brief,
  }
}

/** What a re-issued seat's brief says it was: not a breach, a place left empty. */
export const MISSING_BREACH = Object.freeze({
  kind: 'missing', said: 'was missing from its place in the staffing plan', ruling: undefined,
})

/** The firing record a re-issue writes: the earlier reason is kept when the seat was fired. */
function reissueRecord(board, { seat, replacement, role, team, at }) {
  const earlier = board.fired?.[seat]
  return {
    seat, replacement, role, team, at, by: ORCHESTRATION, breach: MISSING_BREACH,
    reason: earlier?.reason ?? 'the seat is missing: no live session holds its place',
    work: [], handed: [],
  }
}

/** The records of earlier firings of a seat, the newest last, each kept whole. */
const keepEarlier = ({ earlier = [], ...record }) => [...earlier, record]

/**
 * Re-issues a seat that has no live session (S-59): a replacement under a new
 * hash takes its role, team and open work, the lead place goes by the rule
 * fireSeat uses, an earlier firing record is kept under `earlier`, and the
 * firing record names both hashes for the Business Analyst's log. A missing
 * Business Analyst is never re-issued here: replacing one is the person's word.
 */
export function reissueSeat(given, args) {
  const { seat, role, team = null, at, loopBa, mint = mintAgentId } = args
  need(isAgentId(seat), `not an agent hash: ${seat}`)
  need(role !== undefined && role !== ANALYST, "a missing business-analyst is the person's word")
  const board = normalizeBoard(structuredClone(settleLoans(given).board))
  const earlier = board.fired?.[seat]
  need(earlier?.replacement === undefined, `${seat} already has a replacement`)
  const lead = succeedLead(board, { seat, led: ledTeam(board, seat), loopBa })
  const replacement = freshSeat(board, mint)
  const work = handOver(board, { seat, replacement, at })
  passMeetings(board, { seat, to: lead?.promoted ?? replacement })
  const fired = { ...reissueRecord(board, { seat, replacement, role, team, at }),
    lead, work: work.map(item => item.id), handed: work }
  recordFiring(board, fired)
  const brief = fireBrief(fired, work)
  const history = earlier === undefined ? {} : { earlier: keepEarlier(earlier) }
  board.fired[seat] = { ...board.fired[seat], brief, ...history }
  return {
    board, fired: { seat, replacement, role, team, breach: MISSING_BREACH, lead }, work, brief,
  }
}

const BA_STALL_NOTE = 'a stalled business-analyst is raised to the person, not fired here'

/** Whether `seat` is a Business Analyst: the loop's, or holding the role on the board. */
const holdsAnalyst = (board, seat, loopBa) => seat === loopBa
  || normalizeBoard(board).seatRoles[seat]?.current === ANALYST

/**
 * Fires every seat the clock listed as delayed at the lease limit (S-23), on
 * the loop's Business Analyst's payload. The firing replaces the seat's
 * one-on-one: a seat past its lease is replaced, not talked to. A stalled BA
 * is raised to the person; a seat that cannot be fired is reported.
 */
export function fireStalled(given, { delayed, at, known = [], loopBa, mint }) {
  const out = { board: given, fired: [], raised: [], skipped: [] }
  for (const { fire } of delayed) {
    if (isFired(out.board, fire.seat)) continue
    if (holdsAnalyst(out.board, fire.seat, loopBa)) {
      out.raised.push({ seat: fire.seat, note: BA_STALL_NOTE })
      continue
    }
    try {
      const made = fireSeat(out.board, { ...fire, by: loopBa, at, known, loopBa, mint })
      out.board = made.board
      out.fired.push({ ...made.fired, handed: made.work, brief: made.brief })
    } catch (error) {
      out.skipped.push({ seat: fire.seat, reason: error.message })
    }
  }
  return out
}

/** The firings Orchestration has not taken yet, each with its brief. */
export const pendingFirings = board => Object.entries(board.fired ?? {})
  .filter(([, record]) => record.handled === undefined)
  .map(([seat, record]) => ({ seat, ...record }))

/** Marks every pending firing as taken by Orchestration. */
export function takeFirings(given, at) {
  const board = structuredClone(given)
  for (const record of Object.values(board.fired ?? {})) record.handled ??= at
  return board
}
