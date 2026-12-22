// Blockers: noted first, raised at the next daily, and removed without a trace
// when they clear before they are raised. Pure rules; the words persist them.
import path from 'node:path'

import { mintId } from './devops-board.mjs'
import { askedIn, fitsLimit } from './devops-client-asks.mjs'
import { filled, need } from './devops-store.mjs'

export const BLOCKERS_FILE = path.join('.devops', 'blockers.json')

export const emptyBlockers = () => ({ blockers: {} })

const OPEN = new Set(['noted', 'raised', 'parked'])
/** The states of a blocker still being worked: open and not parked. */
export const ACTIVE = new Set(['noted', 'raised'])

/** The open blocker on `item`, if any. */
export const openBlockerOn = (state, item) => Object.values(state.blockers)
  .find(b => b.item === item && OPEN.has(b.state))

const ITEM_ID = /^(work|goal|item)-[0-9a-f]{6}$/

/** The blocker `id`, which must be noted or raised. */
export const openBlocker = (state, id) => {
  const blocker = state.blockers[id]
  need(blocker !== undefined && ACTIVE.has(blocker.state), `no open blocker ${id}`)
  return blocker
}

/** A seat notes a blocker on its item. It is not mentioned until it is raised. */
export function noteBlocker(state, { item, by, reason, severe = false, at, mint }) {
  need(filled(item) && ITEM_ID.test(item), 'a blocker names its item: a work, goal or item id')
  need(filled(reason), 'a blocker says what stops the work')
  const open = openBlockerOn(state, item)
  need(open === undefined, `${item} already has an open blocker (${open?.id})`)
  const id = mintId('blocker', state.blockers, mint)
  const blocker = { id, item, by, reason: reason.trim(), state: 'noted', noted: at,
    ...(severe ? { severe: true } : {}) }
  return { state: { blockers: { ...state.blockers, [id]: blocker } }, id }
}

/**
 * The work is unblocked. A blocker that was never raised is removed entirely,
 * so nobody hears of it; a raised one is kept as cleared, with how.
 */
export function clearBlocker(state, { id, how, at }) {
  const blocker = state.blockers[id]
  need(blocker !== undefined && OPEN.has(blocker.state), `no open blocker ${id}`)
  if (blocker.state === 'noted') {
    const { [id]: gone, ...rest } = state.blockers
    return { state: { blockers: rest }, removed: true }
  }
  const cleared = { ...blocker, state: 'cleared', cleared: at,
    ...(filled(how) ? { how: how.trim() } : {}) }
  return { state: { blockers: { ...state.blockers, [id]: cleared } }, removed: false }
}

/** Raises every noted blocker on `items` at a daily: these are the ones the team hears. */
export function raiseBlockers(state, { items, meeting, at }) {
  const mine = new Set(items)
  const raised = Object.values(state.blockers).filter(b => b.state === 'noted' && mine.has(b.item))
  const blockers = { ...state.blockers }
  for (const b of raised) {
    blockers[b.id] = { ...b, state: 'raised', raised: at, ...(meeting ? { meeting } : {}) }
  }
  return { state: { blockers }, raised: raised.map(b => blockers[b.id]) }
}

/** What a caller may see: raised and parked blockers, plus its own noted ones. */
export function blockersFor(state, caller) {
  return Object.values(state.blockers)
    .filter(b => b.state === 'raised' || b.state === 'parked'
      || (b.state === 'noted' && b.by === caller))
}

/** The raised blockers that stop work on `goal`: on the goal itself or on one of its assignments. */
export const raisedOnGoal = (state, board, goal) => Object.values(state.blockers)
  .filter(b => b.state === 'raised'
    && (b.item === goal || board.assignments?.[b.item]?.goal === goal))

/** Every seat with work on the goal of `item`: these are the seats on that item. */
export function seatsOn(board, item) {
  const goal = board.assignments?.[item]?.goal ?? item
  return [...new Set(Object.values(board.assignments ?? {})
    .filter(row => row.goal === goal).map(row => row.agent))]
}

/** The lead pairs two seats from those on a raised blocker's item. */
export function pairBlocker(state, { id, seats, board, at }) {
  const blocker = state.blockers[id]
  need(blocker?.state === 'raised', `blocker ${id} is not raised`)
  need(Array.isArray(seats) && new Set(seats).size === 2, 'a pair is two different seats')
  const on = seatsOn(board, blocker.item)
  need(seats.every(seat => on.includes(seat)), 'a pair comes from the seats on the item')
  return { blockers: { ...state.blockers, [id]: { ...blocker, pair: seats, paired: at } } }
}

/** A severe blocker is passed to the lead before the day ends, not held for the daily. */
export function passBlocker(state, { id, at }) {
  const blocker = state.blockers[id]
  need(blocker?.state === 'noted', `blocker ${id} is not waiting to be raised`)
  need(blocker.severe === true, 'only a severe blocker is passed before the daily')
  const passed = { ...blocker, state: 'raised', raised: at, passed: true }
  return { blockers: { ...state.blockers, [id]: passed } }
}

/** The Business Analyst marks a blocker as one that concerns the client. */
export function markClientConcern(state, { id, by, ba, at }) {
  need(by === ba, `only the Business Analyst (${ba}) marks a blocker as the client's`)
  const blocker = state.blockers[id]
  need(blocker !== undefined && OPEN.has(blocker.state), `no open blocker ${id}`)
  const marked = { ...blocker, concerns_client: true, marked: at }
  return { blockers: { ...state.blockers, [id]: marked } }
}

/**
 * Only a blocker marked as the client's is parked for the client, and the asks
 * in a sprint stop at `allowed`, counting those in `others` (the `board` and
 * `loop`). Nothing else waits: parking holds no clock.
 */
export function parkBlocker(state, { id, sprint, question, allowed, at, others = {} }) {
  const blocker = state.blockers[id]
  need(blocker !== undefined && OPEN.has(blocker.state), `no open blocker ${id}`)
  need(blocker.concerns_client === true, 'only a blocker marked as the client\'s is parked')
  need(blocker.state !== 'parked', `blocker ${id} is already parked`)
  need(filled(question), 'the client is asked a question')
  const asked = askedIn({ ...others, blockers: state }, sprint)
  need(fitsLimit(asked, question, allowed),
    `sprint ${sprint} has used its ${allowed} client asks`)
  const before = blocker.asked ? { earlier: [...(blocker.earlier ?? []), blocker.asked] } : {}
  const parked = { ...blocker, ...before, state: 'parked',
    asked: { sprint, question: question.trim(), at } }
  return { blockers: { ...state.blockers, [id]: parked } }
}

/** The client's answer ends the parking: the blocker is raised again with the answer. */
export function answerParked(state, { id, answer, at }) {
  const blocker = state.blockers[id]
  need(blocker?.state === 'parked', `blocker ${id} is not parked`)
  need(filled(answer), 'the answer says something')
  const back = { ...blocker, state: 'raised', answer: { text: answer.trim(), at } }
  return { blockers: { ...state.blockers, [id]: back } }
}

/** A goal is demanding when its priority is the first: nothing waits on it for a free seat. */
export const DEMANDING_PRIORITY = 1

const goalOfItem = (board, item) => board.assignments?.[item]?.goal ?? item
export const isDemanding = (board, item) => board.goals?.[goalOfItem(board, item)]?.priority
  === DEMANDING_PRIORITY

/**
 * With a seat free, a noted blocker is raised the same day unless its item is
 * demanding; otherwise it waits for the next daily.
 */
export function sameDayRaise(state, { board, idle, at }) {
  if (idle.length === 0) return { state, raised: [] }
  const free = b => idle.some(seat => seat !== b.by)
  const items = Object.values(state.blockers)
    .filter(b => b.state === 'noted' && free(b) && !isDemanding(board, b.item))
    .map(b => b.item)
  const out = raiseBlockers(state, { items, at })
  const marked = Object.fromEntries(out.raised.map(b => [b.id, { ...b, same_day: true }]))
  return { state: { blockers: { ...out.state.blockers, ...marked } },
    raised: Object.values(marked) }
}

/** True when `team` works the blocker's item: its work row, or a row on its goal. */
function onTeam(board, team, item) {
  const rows = Object.entries(board.assignments ?? {})
  return rows.some(([id, row]) => row.team === team && (id === item || row.goal === item))
}

/**
 * The open blockers of `team` for its daily brief: each with its item, goal,
 * state, the seat that noted it and the reason, oldest first.
 */
export function teamBlockers(state, board, team) {
  return Object.values(state.blockers)
    .filter(b => OPEN.has(b.state) && onTeam(board, team, b.item))
    .sort((a, b) => String(a.noted).localeCompare(String(b.noted)))
    .map(({ id, item, by, reason, severe, state: status }) => ({
      id, item, goal: goalOfItem(board, item), state: status, by, reason,
      ...(severe ? { severe: true } : {}),
    }))
}
