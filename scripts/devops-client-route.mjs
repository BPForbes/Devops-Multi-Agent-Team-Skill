// The client's messages go through the BA (S-27): Orchestration forwards
// one, the BA looks in the sprint documents, then asks the team leads, then
// asks the client. The notes are updated with the answer. Pure rules.
import { mintId, need } from './devops-board.mjs'
import { addDocument } from './devops-documents.mjs'
import { isGoalId } from './devops-ids.mjs'
import { addVisionNote } from './devops-vision.mjs'

/** Where the BA looks, in order. */
export const LOOKUP_ORDER = Object.freeze(['docs', 'leads', 'client'])

const filled = text => typeof text === 'string' && text.trim() !== ''
const messagesOf = board => board.clientMessages ?? {}

/** Orchestration forwards the client's message to the BA; `goal` ties it to a goal. */
export function forwardToAnalyst(board, { text, goal = null, ba, at, mint }) {
  need(filled(text), 'a client message has its text')
  need(filled(ba), 'the message is forwarded to a Business Analyst: none is named yet')
  need(goal === null || (isGoalId(goal) && board.goals?.[goal] !== undefined),
    `goal is not on the board: ${goal}`)
  const next = structuredClone(board)
  next.clientMessages = { ...messagesOf(next) }
  const id = mintId('msg', next.clientMessages, mint)
  next.clientMessages[id] = {
    id, text: text.trim(), goal, ba, state: 'with_ba', checked: [], forwarded: at,
    history: [{ at, event: 'forwarded', by: 'orchestration' }],
  }
  return { id, board: next }
}

function checkOrder(record, source) {
  need(LOOKUP_ORDER.includes(source), `the BA looks in: ${LOOKUP_ORDER.join(', then ')}`)
  const before = LOOKUP_ORDER.slice(0, LOOKUP_ORDER.indexOf(source))
  const skipped = before.find(earlier => !record.checked.includes(earlier))
  need(skipped === undefined, `check ${skipped} before ${source}`)
}

const noteBody = record => [
  `The client said: ${record.text}`, `Answer (${record.answer.source}): ${record.answer.text}`,
].join('\n\n')

/** The notes after an answer: a BA document, and a vision note when the message names a goal. */
function updateNotes(board, record, at) {
  const title = `Client message ${record.id}`
  const note = { by: record.ba, kind: 'note', title, body: noteBody(record), at }
  const noted = addDocument(board, note)
  noted.board.clientMessages[record.id].document = noted.id
  if (record.goal === null) return noted.board
  const source = record.answer.source === 'client' ? 'client' : 'ba'
  const by = source === 'client' ? 'client' : record.ba
  return addVisionNote(noted.board, { goal: record.goal, text: record.answer.text, source, by, at })
}

function answered(board, id, { source, text, by, at }) {
  const next = structuredClone(board)
  const record = next.clientMessages[id]
  Object.assign(record, { state: 'answered', answer: { source, text: text.trim(), by, at } })
  record.checked = [...new Set([...record.checked, source])]
  record.history.push({ at, event: `answered_${source}`, by })
  return updateNotes(next, record, at)
}

function looked(board, id, { source, note, by, at }) {
  const next = structuredClone(board)
  const record = next.clientMessages[id]
  record.checked = [...record.checked, source]
  record.history.push({ at, event: `checked_${source}`, by, note: (note ?? '').trim() })
  return next
}

function asksClient(board, id, { question, by, at }) {
  need(filled(question), 'asking the client needs the question')
  const next = structuredClone(board)
  const record = next.clientMessages[id]
  Object.assign(record, { state: 'with_client', question: question.trim() })
  record.history.push({ at, event: 'asked_client', by })
  return next
}

/**
 * One step of the BA's lookup. `docs` and `leads` either answer the message
 * (`found` with the `answer`) or are marked checked; `client` asks the
 * client, and only after both were checked.
 */
export function analystStep(board, { id, by, source, found = false, answer, note, question, at }) {
  const record = messagesOf(board)[id]
  need(record !== undefined, `unknown client message: ${id}`)
  need(record.ba === by, `only the Business Analyst it was forwarded to (${record.ba}) works it`)
  need(record.state === 'with_ba', `message ${id} is ${record.state}`)
  checkOrder(record, source)
  if (source === 'client') return asksClient(board, id, { question, by, at })
  need(!record.checked.includes(source), `${source} was already checked`)
  if (!found) return looked(board, id, { source, note, by, at })
  need(filled(answer), 'a found answer has its text')
  return answered(board, id, { source, text: answer, by, at })
}

/** The client's answer to the BA's question: it closes the message and updates the notes. */
export function clientAnswersMessage(board, { id, answer, at }) {
  const record = messagesOf(board)[id]
  need(record !== undefined, `unknown client message: ${id}`)
  need(record.state === 'with_client', `message ${id} is ${record.state}, not with_client`)
  need(filled(answer), 'the answer is the client\'s words')
  return answered(board, id, { source: 'client', text: answer, by: 'client', at })
}

/** The client's messages, the ones the BA still works and the ones waiting for the client. */
export function messagesView(board) {
  const messages = Object.values(messagesOf(board))
  const waiting = state => messages.filter(m => m.state === state).map(m => m.id)
  return { messages, with_ba: waiting('with_ba'), with_client: waiting('with_client') }
}
