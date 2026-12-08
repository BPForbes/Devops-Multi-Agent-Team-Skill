import assert from 'node:assert/strict'
import test from 'node:test'

import { emptyBoard } from './devops-board.mjs'
import {
  approveChain, chainGate, denyChain, holdsRole, signChain,
} from './devops-signatures.mjs'

const AT = '2026-11-29T00:00:00Z'
const SPRINT = 'sprint-000001'
const BA = 'agent-0b0b0b'
const ALLOW = () => true
const WHO = { ba: BA, mayJudge: ALLOW }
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
  const seatRoles = Object.fromEntries(Object.entries(SEATS)
    .map(([job, agent]) => [agent, { primary: job, current: job, history: [] }]))
  return { ...emptyBoard(), assignments, seatRoles }
}

function signAll(board, tree) {
  let signed = board
  const first = signChain(board, {
    sprint: SPRINT, role: 'orchestration', by: 'orchestration', tree, at: AT, ...WHO,
  })
  signed = first
  for (const [role, by] of [...Object.entries(SEATS), ['ba', BA]]) {
    signed = signChain(signed, { sprint: SPRINT, role, by, tree, at: AT, ...WHO })
  }
  return approveChain(signed, { sprint: SPRINT, tree, at: AT })
}

test('the chain is signed in order, each by the seat that holds the role', () => {
  const board = staffed()
  assert.equal(chainGate(board, SPRINT, TREE).next, 'orchestration')
  assert.throws(() => signChain(board, {
    sprint: SPRINT, role: 'researcher', by: SEATS.researcher, tree: TREE, at: AT, ...WHO,
  }), /next signature is orchestration, not researcher/)
  assert.throws(() => signChain(board, {
    sprint: SPRINT, role: 'orchestration', by: SEATS.researcher, tree: TREE, at: AT, ...WHO,
  }), /does not hold the orchestration role/)
  assert.throws(() => signChain(board, {
    sprint: SPRINT, role: 'researcher', by: SEATS.coder, tree: TREE, at: AT, ...WHO,
  }), /does not hold the researcher role/)
  const done = signAll(board, TREE)
  const gate = chainGate(done, SPRINT, TREE)
  assert.equal(gate.complete, true)
  assert.equal(gate.signs.length, 8)
})

test('the client signs only through its approval, and the BA only as the loop BA', () => {
  const board = staffed()
  assert.throws(() => signChain(board, {
    sprint: SPRINT, role: 'client', by: 'client', tree: TREE, at: AT, ...WHO,
  }), /publish-approve/)
  assert.equal(holdsRole(board, BA, 'ba', { ...WHO }), true)
  assert.equal(holdsRole(board, 'agent-999999', 'ba', { ...WHO }), false)
})

test('a denial removes the denying role and every later signature', () => {
  const signed = signAll(staffed(), TREE)
  const denied = denyChain(signed, {
    sprint: SPRINT, role: 'qa', by: SEATS.qa, reason: 'a test fails', tree: TREE, at: AT, ...WHO,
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
    sprint: SPRINT, role: 'orchestration', by: 'orchestration', tree: NEW_TREE, at: AT, ...WHO,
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
  assert.equal(holdsRole(board, 'agent-777777', 'coder', { mayJudge: ALLOW }), true)
  assert.equal(holdsRole(board, 'agent-777777', 'researcher'), true)
  assert.equal(holdsRole(board, 'agent-777777', 'qa'), false)
})

test('a judging role needs the injected independence check, and no loan', () => {
  const board = staffed()
  const holds = (b, opts) => holdsRole(b, SEATS.qa, 'qa', opts)
  assert.equal(holds(board, { mayJudge: ALLOW }), true)
  assert.equal(holds(board, {}), false)
  assert.equal(holds(board, { mayJudge: () => false }), false)
  const loaned = structuredClone(board)
  loaned.seatRoles[SEATS.qa].temporary = { job: 'coder', from: 'qa' }
  assert.equal(holds(loaned, { mayJudge: ALLOW }), false)
  const moved = structuredClone(board)
  moved.seatRoles[SEATS.qa].current = 'coder'
  assert.equal(holds(moved, { mayJudge: ALLOW }), false)
  let upTo = board
  for (const role of ['orchestration', 'researcher', 'coder', 'reviewer']) {
    const by = role === 'orchestration' ? role : SEATS[role]
    upTo = signChain(upTo, { sprint: SPRINT, role, by, tree: TREE, at: AT, ...WHO })
  }
  const qa = opts => signChain(upTo, {
    sprint: SPRINT, role: 'qa', by: SEATS.qa, tree: TREE, at: AT, ba: BA, ...opts,
  })
  assert.throws(() => qa({}), /does not hold the qa role/)
  assert.equal(chainGate(qa({ mayJudge: ALLOW }), SPRINT, TREE).next, 'security')
})

test('work that is held, released, carried or only assigned gives no role', () => {
  const given = state => ({
    ...emptyBoard(),
    assignments: {
      'work-000001': { agent: 'agent-888888', job: 'qa', state, goal: 'goal-000001' },
    },
    seatRoles: { 'agent-888888': { primary: 'qa', current: 'qa', doing: null, history: [] } },
  })
  for (const state of ['held', 'released', 'carried', 'assigned', 'held_for_client']) {
    // With the independence check passing, only the work's state decides.
    assert.equal(holdsRole(given(state), 'agent-888888', 'qa', { mayJudge: ALLOW }), false, state)
  }
  for (const state of ['accepted', 'done']) {
    assert.equal(holdsRole(given(state), 'agent-888888', 'qa', { mayJudge: ALLOW }), true, state)
  }
})

test('a done judging row on another sprint does not block this sprint', () => {
  const oldGoal = 'goal-0000aa'
  const sprintGoal = 'goal-0000bb'
  const board = {
    ...emptyBoard(),
    goals: {
      [oldGoal]: { title: 'old', state: 'done', sprint: 'sprint-000000', history: [] },
      [sprintGoal]: { title: 'now', state: 'qa', sprint: SPRINT, history: [] },
    },
    assignments: {
      'work-000001': {
        agent: SEATS.qa, job: 'qa', state: 'done', goal: oldGoal, team: 'team-000001',
      },
      'work-000002': {
        agent: SEATS.qa, job: 'qa', state: 'accepted', goal: sprintGoal, team: 'team-000002',
      },
    },
    seatRoles: { [SEATS.qa]: { primary: 'qa', current: 'qa', history: [] } },
  }
  const goals = [sprintGoal]
  const onlyOldBlocked = (b, agent, goal) => goal !== oldGoal
  assert.equal(holdsRole(board, SEATS.qa, 'qa', { mayJudge: onlyOldBlocked }), false)
  assert.equal(holdsRole(board, SEATS.qa, 'qa', { mayJudge: onlyOldBlocked, goals }), true)
  const blockNow = (b, agent, goal) => goal !== sprintGoal
  assert.equal(holdsRole(board, SEATS.qa, 'qa', { mayJudge: blockNow, goals }), false)
})

test('a seat promoted from building into a judging role does not hold it', () => {
  const board = {
    ...emptyBoard(),
    assignments: { 'work-000001': { agent: 'agent-777777', job: 'coder', state: 'done' } },
    seatRoles: {
      'agent-777777': {
        primary: 'coder', current: 'reviewer', doing: null,
        history: [{ from: 'coder', to: 'reviewer', goal: 'goal-000001', at: AT }],
      },
    },
  }
  assert.equal(holdsRole(board, 'agent-777777', 'reviewer'), false)
  assert.equal(holdsRole(board, 'agent-777777', 'coder', { mayJudge: ALLOW }), true)
})

test('one seat signs once per tree, even when it holds two roles', () => {
  const both = staffed()
  both.assignments['work-000009'] = { agent: SEATS.researcher, job: 'coder', state: 'done' }
  let board = signChain(both, {
    sprint: SPRINT, role: 'orchestration', by: 'orchestration', tree: TREE, at: AT, ba: BA,
  })
  board = signChain(board, {
    sprint: SPRINT, role: 'researcher', by: SEATS.researcher, tree: TREE, at: AT, ba: BA,
  })
  assert.throws(() => signChain(board, {
    sprint: SPRINT, role: 'coder', by: SEATS.researcher, tree: TREE, at: AT, ba: BA,
  }), /already signed this tree/)
})
