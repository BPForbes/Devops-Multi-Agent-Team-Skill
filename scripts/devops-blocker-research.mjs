// The temporary research on a blocker: search the mind map, the documents,
// the client's wishes and the board, then try the finds one at a time.
// Pure rules; the words persist them and supply the readers.
import { need } from './devops-store.mjs'

/** The places searched, in this order. */
export const RESEARCH_SOURCES = Object.freeze(['mind-map', 'documents', 'client-wishes', 'board'])
export const MAX_SOLUTIONS = 5
const SNIPPET = 200
const RESULTS = Object.freeze(['worked', 'failed'])

const OPEN = new Set(['noted', 'raised'])
const clip = text => String(text).replace(/\s+/g, ' ').trim().slice(0, SNIPPET)

/**
 * Asks each reader for what matches the blocker's reason. A reader takes the
 * text and returns snippets. The solutions are the distinct snippets, capped,
 * each tagged with where it came from; none found is an empty list.
 */
export function researchBlocker(blocker, readers) {
  need(OPEN.has(blocker?.state), 'research needs an open blocker')
  const seen = new Set()
  const solutions = []
  const sources = RESEARCH_SOURCES.map(source => {
    const hits = (readers[source]?.(blocker.reason) ?? []).map(clip).filter(Boolean)
    for (const text of hits) {
      if (seen.has(text) || solutions.length >= MAX_SOLUTIONS) continue
      seen.add(text)
      solutions.push({ id: `s${solutions.length + 1}`, source, text, result: null })
    }
    return { source, hits: hits.length }
  })
  return { sources, solutions, none: solutions.length === 0 }
}

const openBlocker = (state, id) => {
  const blocker = state.blockers[id]
  need(blocker !== undefined && OPEN.has(blocker.state), `no open blocker ${id}`)
  return blocker
}

const withBlocker = (state, blocker) => ({
  blockers: { ...state.blockers, [blocker.id]: blocker },
})

/** Stores what the research found on the blocker; a second run replaces an untried list only. */
export function storeResearch(state, { id, research, at }) {
  const blocker = openBlocker(state, id)
  const tried = (blocker.research?.solutions ?? []).some(s => s.result !== null)
  need(!tried, `blocker ${id} was already tried; its research is kept`)
  const stored = { at, sources: research.sources, solutions: research.solutions }
  return withBlocker(state, { ...blocker, research: stored })
}

/** The solution to try next, or undefined when one is running or all are tried. */
export function nextSolution(blocker) {
  const list = blocker.research?.solutions ?? []
  if (list.some(s => s.result === 'trying')) return undefined
  return list.find(s => s.result === null)
}

/** One solution at a time, in order: the next untried one starts. */
export function startTry(state, { id, at }) {
  const blocker = openBlocker(state, id)
  const next = nextSolution(blocker)
  need(next !== undefined, `blocker ${id} has no solution to try now`)
  const solutions = blocker.research.solutions
    .map(s => (s.id === next.id ? { ...s, result: 'trying', started: at } : s))
  return { state: withBlocker(state, { ...blocker, research: { ...blocker.research, solutions } }),
    solution: next }
}

/** The result of the solution being tried is stored; the next one may then start. */
export function recordTry(state, { id, solution, result, note, at }) {
  const blocker = openBlocker(state, id)
  need(RESULTS.includes(result), `a try ends as ${RESULTS.join(' or ')}`)
  const running = (blocker.research?.solutions ?? []).find(s => s.id === solution)
  need(running?.result === 'trying', `${solution} is not being tried`)
  const solutions = blocker.research.solutions.map(s => (s.id === solution
    ? { ...s, result, ended: at, ...(note ? { note: String(note).trim() } : {}) } : s))
  return withBlocker(state, { ...blocker, research: { ...blocker.research, solutions } })
}
