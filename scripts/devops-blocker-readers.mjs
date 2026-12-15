// The readers the blocker research searches with: one per place, over what is
// on disk. Each takes the blocker's reason and returns short snippets.
import { documentsView } from './devops-documents.mjs'
import { mindMapQuery } from './devops-mindmap.mjs'

const MAP_HITS = 5
const TERMS = 3
const MIN_WORD = 3

const termsOf = reason => String(reason).toLowerCase().split(/\W+/)
  .filter(word => word.length > MIN_WORD)
const matches = (text, terms) => terms.some(term => text.toLowerCase().includes(term))

const fromMap = (dest, reason) => termsOf(reason).slice(0, TERMS).flatMap(term => {
  const found = mindMapQuery(dest, { search: term }, { roots: [dest] })
  return [...found.symbols, ...found.docs].map(hit => String(hit.file ?? hit.name ?? hit))
}).slice(0, MAP_HITS)

const threadText = thread => `${thread.topic} ${(thread.messages ?? []).map(m => m.body).join(' ')}`

/** The four readers, keyed by the place they search. */
export const researchReaders = (dest, board) => ({
  'mind-map': reason => fromMap(dest, reason),
  documents: reason => documentsView(board)
    .filter(doc => matches(`${doc.title} ${doc.body}`, termsOf(reason)))
    .map(doc => `${doc.kind} ${doc.title}: ${doc.body}`),
  'client-wishes': reason => Object.values(board.goals)
    .flatMap(goal => goal.vision ?? [])
    .filter(note => note.source === 'client' && matches(note.text, termsOf(reason)))
    .map(note => note.text),
  board: reason => Object.values(board.threads)
    .filter(thread => matches(threadText(thread), termsOf(reason)))
    .map(thread => `thread ${thread.topic}`),
})
