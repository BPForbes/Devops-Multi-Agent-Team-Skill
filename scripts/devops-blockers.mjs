// Blockers: noted first, raised at the next daily, and removed without a trace
// when they clear before they are raised. Pure rules; the words persist them.
import path from 'node:path'

import { mintId } from './devops-board.mjs'
import { need } from './devops-store.mjs'

export const BLOCKERS_FILE = path.join('.devops', 'blockers.json')

export const emptyBlockers = () => ({ blockers: {} })

const filled = text => typeof text === 'string' && text.trim() !== ''
const OPEN = new Set(['noted', 'raised'])

/** The open blocker on `item`, if any. */
export const openBlockerOn = (state, item) => Object.values(state.blockers)
  .find(b => b.item === item && OPEN.has(b.state))

/** A seat notes a blocker on its item. It is not mentioned until it is raised. */
export function noteBlocker(state, { item, by, reason, at, mint }) {
  need(filled(item), 'a blocker names its item')
  need(filled(reason), 'a blocker says what stops the work')
  const open = openBlockerOn(state, item)
  need(open === undefined, `${item} already has an open blocker (${open?.id})`)
  const id = mintId('blocker', state.blockers, mint)
  const blocker = { id, item, by, reason: reason.trim(), state: 'noted', noted: at }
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

/** What a caller may see: raised blockers, plus its own noted ones. */
export function blockersFor(state, caller) {
  return Object.values(state.blockers)
    .filter(b => b.state === 'raised' || (b.state === 'noted' && b.by === caller))
}

/** The raised blockers that stop work on `goal`: on the goal itself or on one of its assignments. */
export const raisedOnGoal = (state, board, goal) => Object.values(state.blockers)
  .filter(b => b.state === 'raised'
    && (b.item === goal || board.assignments?.[b.item]?.goal === goal))
