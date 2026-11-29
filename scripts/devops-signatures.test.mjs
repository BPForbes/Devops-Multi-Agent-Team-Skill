import assert from 'node:assert/strict'
import test from 'node:test'

import { emptyBoard } from './devops-board.mjs'
import {
  approveChain, chainGate, denyChain, holdsRole, signChain,
} from './devops-signatures.mjs'

const AT = '2026-11-29T00:00:00Z'
const SPRINT = 'sprint-000001'
const BA = 'agent-0b0b0b'
const TREE = 'a'.repeat(40)
const NEW_TREE = 'b'.repeat(40)
const SEATS = {
  researcher: 'agent-111111', coder: 'agent-222222', reviewer: 'agent-333333',
  qa: 'agent-444444', security: 'agent-555555',
}

/** A board where each seat was given work in its job, so it holds that role. */
function staffed() {
  const assignments = Object.fromEntries(Object.entries(SEATS).map(([job, agent], i) => [
    `work-00000${i}`, { agent, job, state: 'done' },
  ]))
  return { ...emptyBoard(), assignments }
}

function signAll(board, tree) {
  let signed = board
  const first = signChain(board, {
    sprint: SPRINT, role: 'orchestration', by: 'orchestration', tree, at: AT, ba: BA,
  })
  signed = first
  for (const [role, by] of [...Object.entries(SEATS), ['ba', BA]]) {
    signed = signChain(signed, { sprint: SPRINT, role, by, tree, at: AT, ba: BA })
  }
  return approveChain(signed, { sprint: SPRINT, tree, at: AT })
}

test('the chain is signed in order, each by the seat that holds the role', () => {
  const board = staffed()
  assert.equal(chainGate(board, SPRINT, TREE).next, 'orchestration')
  assert.throws(() => signChain(board, {
    sprint: SPRINT, role: 'researcher', by: SEATS.researcher, tree: TREE, at: AT, ba: BA,
  }), /next signature is orchestration, not researcher/)
  assert.throws(() => signChain(board, {
    sprint: SPRINT, role: 'orchestration', by: SEATS.researcher, tree: TREE, at: AT, ba: BA,
  }), /does not hold the orchestration role/)
  assert.throws(() => signChain(board, {
    sprint: SPRINT, role: 'researcher', by: SEATS.coder, tree: TREE, at: AT, ba: BA,
  }), /does not hold the researcher role/)
  const done = signAll(board, TREE)
  const gate = chainGate(done, SPRINT, TREE)
  assert.equal(gate.complete, true)
  assert.equal(gate.signs.length, 8)
})

test('the client signs only through its approval, and the BA only as the loop BA', () => {
  const board = staffed()
  assert.throws(() => signChain(board, {
    sprint: SPRINT, role: 'client', by: 'client', tree: TREE, at: AT, ba: BA,
  }), /publish-approve/)
  assert.equal(holdsRole(board, BA, 'ba', { ba: BA }), true)
  assert.equal(holdsRole(board, 'agent-999999', 'ba', { ba: BA }), false)
})

test('a denial removes the denying role and every later signature', () => {
  const signed = signAll(staffed(), TREE)
  const denied = denyChain(signed, {
    sprint: SPRINT, role: 'qa', by: SEATS.qa, reason: 'a test fails', tree: TREE, at: AT, ba: BA,
  })
  const gate = chainGate(denied, SPRINT, TREE)
  assert.equal(gate.next, 'qa')
  assert.deepEqual(
    gate.signs.map(s => s.role),
    ['orchestration', 'researcher', 'coder', 'reviewer'],
  )
  assert.equal(denied.publications[SPRINT].denials[0].reason, 'a test fails')
})

test('a new tree starts the chain again; the least recently used old signature is evicted', () => {
  const first = signAll(staffed(), TREE)
  const fresh = chainGate(first, SPRINT, NEW_TREE).next
  assert.equal(fresh, 'orchestration', 'old signatures do not cover a new tree')
  const again = signChain(first, {
    sprint: SPRINT, role: 'orchestration', by: 'orchestration', tree: NEW_TREE, at: AT, ba: BA,
  })
  const record = again.publications[SPRINT]
  assert.equal(record.signs.length, 8, 'the cache holds one tree chain')
  const evicted = chainGate(again, SPRINT, TREE).next
  assert.equal(evicted, 'orchestration', 'the oldest signature was evicted')
  assert.equal(chainGate(again, SPRINT, NEW_TREE).next, 'researcher')
})

test('a seat holds a role when it was given that job or promoted into it', () => {
  const board = {
    ...emptyBoard(),
    seatRoles: {
      'agent-777777': { primary: 'researcher', current: 'coder', doing: null, history: [] },
    },
  }
  assert.equal(holdsRole(board, 'agent-777777', 'coder'), true)
  assert.equal(holdsRole(board, 'agent-777777', 'researcher'), true)
  assert.equal(holdsRole(board, 'agent-777777', 'qa'), false)
})
