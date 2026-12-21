// One advisor consult per blocker, as a last resort. The advisor is a higher
// model the asking seat consults itself, not a seat. It gets a brief by
// reference (ids and results) and returns options Y1 to Yn, never a
// replacement solution.
import { need } from './devops-store.mjs'

export const MAX_OPTIONS = 5
const OPEN = new Set(['noted', 'raised'])
const FORBIDDEN = ['solution', 'replacement', 'patch', 'code']
const filled = text => typeof text === 'string' && text.trim() !== ''

const openBlocker = (state, id) => {
  const blocker = state.blockers[id]
  need(blocker !== undefined && OPEN.has(blocker.state), `no open blocker ${id}`)
  return blocker
}

const tried = blocker => (blocker.research?.solutions ?? []).filter(s => s.result !== null)

/** True for a seat in the pair, or a seat judging a goal that is stuck. */
function mayConsult(blocker, { by, reviewer, stalled }) {
  return (blocker.pair ?? []).includes(by) || (reviewer === true && stalled === true)
}

/**
 * The consult comes only after the pair looked and found nothing: research
 * ran, nothing it found worked. A second consult is refused. The brief names
 * ids and results, by reference.
 */
export function requestConsult(state, { id, by, reviewer = false, stalled = false, model, at }) {
  const blocker = openBlocker(state, id)
  need(blocker.advice === undefined, `blocker ${id} was already consulted once`)
  need(mayConsult(blocker, { by, reviewer, stalled }),
    'a consult is for a paired seat, or a reviewer on a stalled review')
  const list = blocker.research?.solutions
  need(list !== undefined, 'research the blocker before a consult')
  need(!list.some(s => s.result === 'worked' || s.result === 'trying' || s.result === null),
    'the research must have been tried and found nothing that worked')
  const brief = {
    blocker: id, item: blocker.item, pair: blocker.pair ?? [],
    tried: tried(blocker).map(s => ({ solution: s.id, source: s.source, result: s.result })),
  }
  const advice = { state: 'asked', model, asked_by: by, asked: at, brief }
  return { state: { blockers: { ...state.blockers, [id]: { ...blocker, advice } } }, brief }
}

const optionProblems = options => {
  need(Array.isArray(options) && options.length >= 1 && options.length <= MAX_OPTIONS,
    `the advice is 1 to ${MAX_OPTIONS} options`)
  options.forEach(option => {
    need(filled(option?.text), 'each option says what it is')
    need(FORBIDDEN.every(key => option[key] === undefined),
      `an option is a direction, not a replacement (${FORBIDDEN.join(', ')} are refused)`)
  })
}

/** The advisor's options, Y1 to Yn, stored on the blocker. Unsigned until S-56 signs them. */
export function recordAdvice(state, { id, options, at }) {
  const blocker = openBlocker(state, id)
  need(blocker.advice?.state === 'asked', `blocker ${id} has no consult waiting for advice`)
  optionProblems(options)
  const named = options.map((option, i) => ({ id: `Y${i + 1}`, text: option.text.trim() }))
  const advice = { ...blocker.advice, state: 'unsigned', options: named, answered: at }
  return { blockers: { ...state.blockers, [id]: { ...blocker, advice } } }
}

const DECISIONS = ['sign', 'decline']

const withAdvice = (state, blocker, advice) => ({
  blockers: { ...state.blockers, [blocker.id]: { ...blocker, advice } },
})

const adviceOf = (state, id, wanted) => {
  const blocker = openBlocker(state, id)
  const now = blocker.advice?.state ?? 'absent'
  need(now === wanted, `the advice on ${id} is ${now}, not ${wanted}`)
  return blocker
}

/** The lead signs the options or declines them; a declined set changes nothing. */
export function leadAdvice(state, { id, by, decision, at }) {
  need(DECISIONS.includes(decision), `the lead ${DECISIONS.join(' or ')}s`)
  const blocker = adviceOf(state, id, 'unsigned')
  const next = decision === 'sign' ? 'lead-signed' : 'declined'
  return withAdvice(state, blocker, { ...blocker.advice, state: next, lead: { by, decision, at } })
}

/**
 * The BA checks a lead-signed option against the client's vision and the
 * board objective. Only an option that fits makes the advice usable.
 */
export function baAdvice(state, { id, by, option, fits, note, at }) {
  const blocker = adviceOf(state, id, 'lead-signed')
  need(blocker.advice.options.some(o => o.id === option), `${option} is not one of the options`)
  need(typeof fits === 'boolean', 'say whether the option fits the vision and the objective')
  need(filled(note), 'the check says why it fits or does not')
  const check = { by, option, fits, note: note.trim(), at }
  const next = fits ? 'signed' : 'declined'
  return withAdvice(state, blocker, { ...blocker.advice, state: next, ba: check,
    ...(fits ? { chosen: option } : {}) })
}

/** The chosen option once both have signed; unsigned advice yields nothing. */
export const usableAdvice = blocker => (blocker.advice?.state === 'signed'
  ? blocker.advice.options.find(o => o.id === blocker.advice.chosen) : undefined)
