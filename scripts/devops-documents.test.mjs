import assert from 'node:assert/strict'
import test from 'node:test'

import { emptyBoard } from './devops-board.mjs'
import {
  addDocument, documentsView, passDocuments, requestDocuments,
} from './devops-documents.mjs'

const AT = '2026-11-29T00:00:00Z'

test('the BA drafts documents; they stay with the BA until the person asks', () => {
  const made = addDocument(emptyBoard(), {
    by: 'agent-b', kind: 'meeting-notes', title: 'Review notes', body: 'The client wants login.',
    meeting: 'meeting-1', sprint: 'sprint-000001', at: AT, mint: () => '111111',
  })
  assert.equal(made.id, 'doc-111111')
  assert.equal(documentsView(made.board)[0].state, 'drafted')
  assert.throws(() => passDocuments(made.board, { by: 'agent-b', at: AT }), /has not asked/)
})

test('when the person asks, the BA passes the drafted documents and the request clears', () => {
  const made = addDocument(emptyBoard(), {
    by: 'agent-b', title: 'Vision', body: 'Sign-up first.', at: AT, mint: () => '222222',
  })
  const asked = requestDocuments(made.board, { by: 'person', at: AT })
  assert.equal(asked.documentRequest.by, 'person')
  const passed = passDocuments(asked, { by: 'agent-b', at: AT })
  assert.deepEqual(passed.passed, ['doc-222222'])
  assert.equal(documentsView(passed.board)[0].state, 'passed')
  assert.equal(passed.board.documentRequest, null)
})

test('a document needs a title, a body and a known kind', () => {
  assert.throws(() => addDocument(emptyBoard(), { by: 'agent-b', title: '', body: 'x', at: AT }),
    /needs a title/)
  assert.throws(() => addDocument(emptyBoard(), { by: 'agent-b', title: 't', body: ' ', at: AT }),
    /needs a body/)
  assert.throws(() => addDocument(emptyBoard(), {
    by: 'agent-b', kind: 'poem', title: 't', body: 'x', at: AT,
  }), /document kinds/)
})
