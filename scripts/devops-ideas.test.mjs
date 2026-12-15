import assert from 'node:assert/strict'
import test from 'node:test'

import {
  analystDecides, clientAnswersIdea, ideaBrief, ideasView, leadDecides, raiseIdea,
} from './devops-ideas.mjs'

const AT = '2026-12-15T00:00:00Z'
const GOAL = 'goal-3c9e41'
const CODER = 'agent-0a0a0a'
const LEAD = 'agent-0b0b0b'
const BA = 'agent-0c0c0c'

const board = () => ({
  goals: { [GOAL]: { title: 'Slugs', state: 'in_progress', history: [], vision: [] } },
  assignments: { 'work-000001': { goal: GOAL, agent: CODER, state: 'accepted' } },
  documents: { 'doc-000001': { id: 'doc-000001', kind: 'vision', title: 'Vision', body: 'x' } },
})

const raised = () => raiseIdea(board(), { goal: GOAL, by: CODER, text: 'Use a trie', at: AT })
const forwarded = () => {
  const start = raised()
  const next = leadDecides(start.board, { id: start.id, by: LEAD, decision: 'forward', at: AT })
  return { id: start.id, board: next }
}
const basis = 'The vision asks for fast lookups; no record forbids it'

test('an idea goes to the lead first, and the approved objective goes on meanwhile', () => {
  const { id, board: next } = raised()
  assert.match(id, /^idea-[0-9a-f]{6}$/)
  assert.equal(next.ideas[id].state, 'with_lead')
  assert.deepEqual(next.goals, board().goals, 'the goal is untouched')
  assert.deepEqual(next.assignments, board().assignments, 'the work goes on')
  assert.deepEqual(ideasView(next).with_lead, [id])
  assert.throws(() => raiseIdea(board(), { goal: GOAL, by: CODER, text: ' ', at: AT }),
    /what would change/)
  assert.throws(() => raiseIdea(board(), { goal: 'goal-000000', by: CODER, text: 'x', at: AT }),
    /not on the board/)
})

test('the lead forwards to the BA or declines with a reason; the BA cannot go first', () => {
  const { id, board: start } = raised()
  assert.throws(() => analystDecides(start, { id, by: BA, decision: 'approve', basis, at: AT }),
    /is with_lead, not with_ba/)
  assert.throws(() => leadDecides(start, { id, by: LEAD, decision: 'decline', at: AT }),
    /needs a reason/)
  const declined = leadDecides(start, { id, by: LEAD, decision: 'decline', note: 'no', at: AT })
  assert.equal(declined.ideas[id].state, 'declined')
  const sent = forwarded()
  assert.equal(sent.board.ideas[sent.id].state, 'with_ba')
})

test('the BA reads its records and the vision, says its basis, and updates the vision', () => {
  const { id, board: start } = forwarded()
  const brief = ideaBrief(start, id)
  assert.deepEqual(brief.documents, [{ id: 'doc-000001', kind: 'vision', title: 'Vision' }])
  assert.deepEqual(brief.vision, [])
  assert.throws(() => analystDecides(start, { id, by: BA, decision: 'approve', at: AT }),
    /what in its records and the vision/)
  const approved = analystDecides(start, { id, by: BA, decision: 'approve', basis, at: AT })
  assert.equal(approved.ideas[id].state, 'approved')
  const [note] = approved.goals[GOAL].vision
  assert.deepEqual([note.source, note.by], ['ba', BA])
  assert.match(note.text, /Approved change \(idea-[0-9a-f]{6}\): Use a trie/)
  assert.equal(approved.goals[GOAL].state, 'in_progress')
})

test('when the BA asks the client, the client answers yes or no through the BA', () => {
  const { id, board: start } = forwarded()
  const ask = { id, by: BA, decision: 'ask-client', basis, at: AT }
  assert.throws(() => analystDecides(start, ask), /needs the question/)
  const asked = analystDecides(start, { ...ask, question: 'May we change the index?' })
  assert.equal(asked.ideas[id].state, 'with_client')
  assert.deepEqual(asked.goals[GOAL].vision, [], 'no vision change before the client answers')
  assert.throws(() => clientAnswersIdea(asked, { id, answer: 'maybe', at: AT }), /yes or no/)
  const yes = clientAnswersIdea(asked, { id, answer: 'yes, go ahead', at: AT })
  assert.equal(yes.ideas[id].state, 'approved')
  assert.equal(yes.goals[GOAL].vision[0].source, 'client')
  const no = clientAnswersIdea(asked, { id, answer: 'No, keep it', at: AT })
  assert.equal(no.ideas[id].state, 'declined')
  assert.deepEqual(no.goals[GOAL].vision, [])
  assert.throws(() => clientAnswersIdea(start, { id, answer: 'yes', at: AT }),
    /is with_ba, not with_client/)
  assert.throws(() => clientAnswersIdea(start, { id: 'idea-000000', answer: 'yes', at: AT }),
    /unknown idea/)
})
