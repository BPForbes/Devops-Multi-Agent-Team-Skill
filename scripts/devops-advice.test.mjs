import assert from 'node:assert/strict'
import test from 'node:test'

import { emptyBlockers, noteBlocker } from './devops-blockers.mjs'
import { baAdvice, leadAdvice, recordAdvice, requestConsult } from './devops-advice.mjs'

const AT = '2026-12-15T10:00:00Z'
const CODER = 'agent-0a0a0a'
const ID = 'blocker-000001'
const solution = result => ({ id: 's1', source: 'documents', text: 'x', result })
const stateWith = (research, pair = [CODER, 'agent-0b0b0b']) => {
  const { state } = noteBlocker(emptyBlockers(), { item: 'work-000001', by: CODER,
    reason: 'stuck', at: AT, mint: () => '000001' })
  const more = research ? { research } : {}
  const blocker = { ...state.blockers[ID], state: 'raised', pair, ...more }
  return { blockers: { [ID]: blocker } }
}
const failed = { solutions: [solution('failed')] }
const ask = (state, more = {}) => requestConsult(state,
  { id: ID, by: CODER, model: 'opus', at: AT, ...more })

test('a paired seat consults once, after research found nothing, with a brief by reference', () => {
  const out = ask(stateWith(failed))
  assert.deepEqual(out.brief, { blocker: ID, item: 'work-000001', pair: [CODER, 'agent-0b0b0b'],
    tried: [{ solution: 's1', source: 'documents', result: 'failed' }] })
  assert.equal(out.state.blockers[ID].advice.model, 'opus')
  assert.throws(() => ask(out.state), /already consulted once/)
})

test('a consult is refused before research, while a try runs or after one worked', () => {
  assert.throws(() => ask(stateWith(undefined)), /research the blocker/)
  assert.throws(() => ask(stateWith({ solutions: [solution(null)] })), /found nothing/)
  assert.throws(() => ask(stateWith({ solutions: [solution('worked')] })), /found nothing/)
  assert.doesNotThrow(() => ask(stateWith({ solutions: [] })))
})

test('only a paired seat, or a reviewer on a stalled review, may consult', () => {
  const state = stateWith(failed)
  assert.throws(() => ask(state, { by: 'agent-0c0c0c' }), /paired seat/)
  assert.throws(() => ask(state, { by: 'agent-0c0c0c', reviewer: true }), /paired seat/)
  assert.doesNotThrow(() => ask(state, { by: 'agent-0c0c0c', reviewer: true, stalled: true }))
})

test('the advice is options Y1 to Yn, stored unsigned, and never a replacement', () => {
  const asked = ask(stateWith(failed)).state
  assert.throws(() => recordAdvice(stateWith(failed), { id: ID, options: [{ text: 'a' }], at: AT }),
    /no consult waiting/)
  assert.throws(() => recordAdvice(asked, { id: ID, options: [{ text: 'a', code: 'x' }], at: AT }),
    /not a replacement/)
  assert.throws(() => recordAdvice(asked, { id: ID, options: [], at: AT }), /1 to 5 options/)
  const out = recordAdvice(asked, { id: ID, options: [{ text: 'ask ops' }, { text: 'mock it' }],
    at: AT })
  const advice = out.blockers[ID].advice
  assert.deepEqual(advice.options.map(o => o.id), ['Y1', 'Y2'])
  assert.equal(advice.state, 'unsigned')
})

const advised = () => {
  const asked = ask(stateWith(failed)).state
  const options = [{ text: 'ask ops' }, { text: 'mock it' }]
  return recordAdvice(asked, { id: ID, options, at: AT })
}
const LEAD = 'agent-0e0e0e'
/** How far the advice is signed, and the option chosen once it is usable. */
const signing = ({ blockers: { [ID]: { advice } } }) => [advice.state, advice.chosen]
const leadSigned = () => leadAdvice(advised(), { id: ID, by: LEAD, decision: 'sign', at: AT })

test('unsigned advice changes nothing: it is usable only after the lead and the BA sign', () => {
  const unsigned = advised()
  assert.deepEqual(signing(unsigned), ['unsigned', undefined])
  assert.throws(() => baAdvice(unsigned, { id: ID, by: 'agent-0d0d0d', option: 'Y1', fits: true,
    note: 'fits', at: AT }), /is unsigned, not lead-signed/)
  const lead = leadSigned()
  assert.deepEqual(signing(lead), ['lead-signed', undefined])
  const done = baAdvice(lead, { id: ID, by: 'agent-0d0d0d', option: 'Y2', fits: true,
    note: 'matches the vision', at: AT })
  assert.deepEqual(signing(done), ['signed', 'Y2'])
})

test('a declined set, or an option the BA finds off the vision, is never usable', () => {
  const declined = leadAdvice(advised(), { id: ID, by: LEAD, decision: 'decline', at: AT })
  assert.deepEqual(signing(declined), ['declined', undefined])
  const off = baAdvice(leadSigned(), { id: ID, by: 'agent-0d0d0d', option: 'Y1', fits: false,
    note: 'outside the objective', at: AT })
  assert.deepEqual(signing(off), ['declined', undefined])
  assert.throws(() => baAdvice(leadSigned(), { id: ID, by: 'agent-0d0d0d', option: 'Y9',
    fits: true, note: 'x', at: AT }), /not one of the options/)
  assert.throws(() => leadAdvice(advised(), { id: ID, by: 'x', decision: 'maybe', at: AT }),
    /signs|declines/)
})
