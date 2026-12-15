import assert from 'node:assert/strict'
import test from 'node:test'

import {
  LOOKUP_ORDER, analystStep, clientAnswersMessage, forwardToAnalyst, messagesView,
} from './devops-client-route.mjs'

const AT = '2026-12-15T00:00:00Z'
const GOAL = 'goal-3c9e41'
const BA = 'agent-0c0c0c'
const OTHER = 'agent-0d0d0d'

const board = () => ({
  goals: { [GOAL]: { title: 'Slugs', state: 'in_progress', history: [], vision: [] } },
})
const forwarded = (goal = GOAL) => forwardToAnalyst(board(),
  { text: 'Should slugs keep accents?', goal, ba: BA, at: AT })
const step = (from, id, extra) => analystStep(from, { id, by: BA, at: AT, ...extra })

test('Orchestration forwards a client message to the BA', () => {
  const { id, board: next } = forwarded()
  assert.match(id, /^msg-[0-9a-f]{6}$/)
  const row = next.clientMessages[id]
  assert.deepEqual([row.state, row.ba, row.goal, row.checked], ['with_ba', BA, GOAL, []])
  assert.deepEqual(messagesView(next).with_ba, [id])
  assert.throws(() => forwardToAnalyst(board(), { text: 'x', ba: undefined, at: AT }),
    /none is named yet/)
  assert.throws(() => forwardToAnalyst(board(), { text: ' ', ba: BA, at: AT }), /has its text/)
})

test('the BA looks in the sprint documents, then the leads, then asks the client', () => {
  assert.deepEqual(LOOKUP_ORDER, ['docs', 'leads', 'client'])
  const { id, board: start } = forwarded()
  assert.throws(() => step(start, id, { source: 'leads' }), /check docs before leads/)
  assert.throws(() => step(start, id, { source: 'client', question: 'q' }),
    /check docs before client/)
  const docs = step(start, id, { source: 'docs', note: 'nothing in the sprint notes' })
  assert.deepEqual(docs.clientMessages[id].checked, ['docs'])
  assert.throws(() => step(docs, id, { source: 'client', question: 'q' }),
    /check leads before client/)
  assert.throws(() => step(docs, id, { source: 'docs' }), /already checked/)
  const leads = step(docs, id, { source: 'leads', note: 'the lead does not know' })
  assert.throws(() => step(leads, id, { source: 'client' }), /needs the question/)
  const asked = step(leads, id, { source: 'client', question: 'Keep accents?' })
  assert.equal(asked.clientMessages[id].state, 'with_client')
  assert.deepEqual(messagesView(asked).with_client, [id])
  assert.throws(() => analystStep(start, { id, by: OTHER, source: 'docs', at: AT }),
    /only the Business Analyst it was forwarded to/)
})

test('an answer found in the documents closes the message and updates the notes', () => {
  const { id, board: start } = forwarded()
  const done = step(start, id, { source: 'docs', found: true, answer: 'Yes: the vision says so' })
  const row = done.clientMessages[id]
  assert.deepEqual([row.state, row.answer.source], ['answered', 'docs'])
  const doc = done.documents[row.document]
  assert.deepEqual([doc.kind, doc.by, doc.title], ['note', BA, `Client message ${id}`])
  assert.match(doc.body, /Should slugs keep accents\?[\s\S]*Answer \(docs\): Yes/)
  assert.deepEqual(done.goals[GOAL].vision.map(note => [note.source, note.by]), [['ba', BA]])
  assert.throws(() => step(start, id, { source: 'docs', found: true }), /has its text/)
})

test('the client answers last, and its words become the notes', () => {
  const { id, board: start } = forwarded(null)
  const docs = step(start, id, { source: 'docs' })
  const leads = step(docs, id, { source: 'leads' })
  assert.throws(() => clientAnswersMessage(leads, { id, answer: 'Yes', at: AT }),
    /is with_ba, not with_client/)
  const asked = step(leads, id, { source: 'client', question: 'Keep accents?' })
  const done = clientAnswersMessage(asked, { id, answer: 'Keep them', at: AT })
  const row = done.clientMessages[id]
  assert.deepEqual([row.state, row.answer.source, row.answer.by], ['answered', 'client', 'client'])
  assert.ok(done.documents[row.document], 'a message with no goal still gets its note')
  assert.throws(() => clientAnswersMessage(done, { id: 'msg-000000', answer: 'x', at: AT }),
    /unknown client message/)
})
