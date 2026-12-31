// Group passing: seats on one item exchange a bounded number of compact
// objects, SYN then ACK, up to three passes. An object holds ids and number
// ranges only. A missing ACK is retried within the retry limit, then reported.
import path from 'node:path'

import { isAgentId, isGoalId, isItemId, isTeamId } from './devops-ids.mjs'
import { need } from './devops-store.mjs'

export const PASSING_FILE = path.join('.devops', 'passing.json')
export const emptyPassing = () => ({ exchanges: {} })
export const MAX_PASSES = 3
export const MAX_OBJECTS = 2 * MAX_PASSES
const KINDS = ['syn', 'ack']
const KEYS = ['ids', 'ranges']
const MAX_LIST = 12
const WORK_ID = /^work-[0-9a-f]{6}$/

const isId = value => [isAgentId, isGoalId, isItemId, isTeamId].some(check => check(value))
  || WORK_ID.test(value)
const isRange = r => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite) && r[0] <= r[1]

/** The refusals for one object: only ids and ranges, each list short. */
export function checkObject(object) {
  need(object !== null && typeof object === 'object' && !Array.isArray(object),
    'a pass is a compact object of ids and ranges')
  need(Object.keys(object).every(key => KEYS.includes(key)),
    `a pass holds ${KEYS.join(' and ')} only`)
  const { ids = [], ranges = [] } = object
  need(Array.isArray(ids) && Array.isArray(ranges), 'ids and ranges are lists')
  need(ids.length + ranges.length >= 1, 'a pass names at least one id or range')
  need(ids.length <= MAX_LIST && ranges.length <= MAX_LIST, `at most ${MAX_LIST} of each`)
  need(ids.every(isId), 'an id is an agent, team, goal, item or work hash')
  need(ranges.every(isRange), 'a range is [low, high] numbers')
}

const exchangeOf = (state, item) => state.exchanges[item]
  ?? { item, state: 'open', objects: [], retries: 0 }

/**
 * One object into the exchange. The first is a SYN; after that SYN and ACK
 * alternate and a seat never answers itself. Six objects close it.
 */
export function sendPass(state, { item, by, kind, object, seats, at }) {
  need(KINDS.includes(kind), `a pass is ${KINDS.join(' or ')}`)
  need(seats.includes(by), 'only a seat on the item may pass')
  checkObject(object)
  const exchange = exchangeOf(state, item)
  need(exchange.state === 'open', `the exchange on ${item} is ${exchange.state}`)
  need(exchange.objects.length < MAX_OBJECTS, `the exchange holds ${MAX_OBJECTS} objects at most`)
  const last = exchange.objects.at(-1)
  const expected = last === undefined || last.kind === 'ack' ? 'syn' : 'ack'
  need(kind === expected, `the next pass is ${expected}`)
  need(last === undefined || last.by !== by, 'a seat does not answer its own pass')
  const objects = [...exchange.objects, { n: exchange.objects.length + 1, kind, by, object, at }]
  const closed = objects.length === MAX_OBJECTS && kind === 'ack'
  const next = { ...exchange, objects, retries: 0, state: closed ? 'complete' : 'open' }
  return { exchanges: { ...state.exchanges, [item]: next } }
}

/**
 * A SYN with no ACK is asked again, within `limit`. Past it the exchange is
 * marked unanswered and the report says so.
 */
export function retryPass(state, { item, limit, at }) {
  const exchange = state.exchanges[item]
  need(exchange?.state === 'open', `no open exchange on ${item}`)
  need(exchange.objects.at(-1)?.kind === 'syn', 'only a SYN waiting for its ACK is retried')
  need(Number.isInteger(limit) && limit >= 1, 'the retry limit is a whole number of at least 1')
  if (exchange.retries < limit) {
    const retried = { ...exchange, retries: exchange.retries + 1 }
    return { state: { exchanges: { ...state.exchanges, [item]: retried } },
      retry: retried.retries, report: null }
  }
  const unanswered = { ...exchange, state: 'unanswered', reported: at }
  const report = { item, retries: limit, note: `no ACK on ${item} after ${limit} retries` }
  return { state: { exchanges: { ...state.exchanges, [item]: unanswered } }, retry: limit, report }
}
