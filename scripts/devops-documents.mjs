// The Business Analyst's documents, held until the person asks for them.
import { mintId, need, normalizeBoard } from './devops-board.mjs'

export const DOCUMENT_KINDS = Object.freeze(['meeting-notes', 'vision', 'decision', 'note'])

/** A new document, drafted by the Business Analyst. */
export function addDocument(board, {
  by, kind = 'note', title, body, meeting = null, sprint = null, at, mint,
}) {
  need(typeof by === 'string' && by !== '', 'a document names its Business Analyst')
  need(DOCUMENT_KINDS.includes(kind), `document kinds: ${DOCUMENT_KINDS.join(', ')}`)
  need(String(title ?? '').trim() !== '', 'a document needs a title')
  need(String(body ?? '').trim() !== '', 'a document needs a body')
  const next = normalizeBoard(structuredClone(board))
  const id = mintId('doc', next.documents, mint)
  next.documents[id] = {
    id, by, kind, title: title.trim(), body: body.trim(), meeting, sprint,
    state: 'drafted', at, passed_at: null, passed_by: null,
  }
  return { id, board: next }
}

/** Records the person's request for the BA's documents. */
export function requestDocuments(board, { by, at }) {
  need(typeof by === 'string' && by !== '', 'the request names who asks')
  const next = normalizeBoard(structuredClone(board))
  next.documentRequest = { by, at }
  return next
}

/** Passes the drafted documents to the person and clears the request. */
export function passDocuments(board, { by, at }) {
  const next = normalizeBoard(structuredClone(board))
  need(next.documentRequest !== null, 'the person has not asked for the documents')
  const passed = []
  for (const doc of Object.values(next.documents)) {
    if (doc.state !== 'drafted') continue
    Object.assign(doc, { state: 'passed', passed_at: at, passed_by: by })
    passed.push(doc.id)
  }
  next.documentRequest = null
  return { board: next, passed }
}

/** Every document, oldest first, with its state. */
export function documentsView(board) {
  return Object.values(normalizeBoard(board).documents)
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
}
