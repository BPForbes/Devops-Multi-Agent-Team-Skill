import assert from 'node:assert/strict'
import test from 'node:test'

import { emptyBlockers, noteBlocker } from './devops-blockers.mjs'
import {
  MAX_SOLUTIONS, RESEARCH_SOURCES, nextSolution, recordTry, researchBlocker, startTry,
  storeResearch,
} from './devops-blocker-research.mjs'

const AT = '2026-12-15T10:00:00Z'
const ITEM = 'work-000001'
const blockerOf = () => {
  const { state, id } = noteBlocker(emptyBlockers(), {
    item: ITEM, by: 'agent-0a0a0a', reason: 'the API key is missing', at: AT, mint: () => '000001',
  })
  return { state, id, blocker: state.blockers[id] }
}
const readers = {
  'mind-map': () => ['config.mjs reads API_KEY'],
  documents: () => ['decision: keys live in the vault', 'config.mjs reads API_KEY'],
  'client-wishes': () => [],
  board: () => ['thread: ask ops for the key'],
}

test('research searches the four places in order and drops repeated finds', () => {
  const out = researchBlocker(blockerOf().blocker, readers)
  assert.deepEqual(out.sources.map(s => s.source), [...RESEARCH_SOURCES])
  assert.deepEqual(out.solutions.map(s => [s.id, s.source]),
    [['s1', 'mind-map'], ['s2', 'documents'], ['s3', 'board']])
  assert.equal(out.none, false)
})

test('research with nothing found returns none, and the finds are capped', () => {
  assert.equal(researchBlocker(blockerOf().blocker, {}).none, true)
  const many = { documents: () => Array.from({ length: 9 }, (_, i) => `idea ${i}`) }
  assert.equal(researchBlocker(blockerOf().blocker, many).solutions.length, MAX_SOLUTIONS)
})

test('solutions are tried one at a time and each result is stored', () => {
  const { state, id, blocker } = blockerOf()
  let held = storeResearch(state, { id, research: researchBlocker(blocker, readers), at: AT })
  const first = startTry(held, { id, at: AT })
  assert.equal(first.solution.id, 's1')
  assert.throws(() => startTry(first.state, { id, at: AT }), /no solution to try now/)
  held = recordTry(first.state,
    { id, solution: 's1', result: 'failed', note: 'no such var', at: AT })
  assert.equal(held.blockers[id].research.solutions[0].result, 'failed')
  assert.equal(nextSolution(held.blockers[id]).id, 's2')
  assert.throws(() => recordTry(held, { id, solution: 's2', result: 'worked', at: AT }),
    /not being tried/)
})

test('a tried list is kept, and a result is worked or failed', () => {
  const { state, id, blocker } = blockerOf()
  const held = storeResearch(state, { id, research: researchBlocker(blocker, readers), at: AT })
  const running = startTry(held, { id, at: AT }).state
  assert.throws(() => recordTry(running, { id, solution: 's1', result: 'maybe', at: AT }),
    /worked or failed/)
  const done = recordTry(running, { id, solution: 's1', result: 'worked', at: AT })
  assert.throws(() => storeResearch(done, { id, research: { sources: [], solutions: [] }, at: AT }),
    /already tried/)
})
