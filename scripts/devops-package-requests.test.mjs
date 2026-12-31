import assert from 'node:assert/strict'
import test from 'node:test'

import {
  clientOverride, emptyRequests, installResult, leadDecision, pendingInstalls,
  requestPackage, scanPackage,
} from './devops-package-requests.mjs'
import { counterMint } from './devops-test-tmp.mjs'

const CODER = 'agent-0a0a0a'
const SECURITY = 'agent-0b0b0b'
const LEAD = 'agent-0c0c0c'
const GOAL = 'goal-3c9e41'
const AT = '2026-12-14T10:00:00Z'
const mint = counterMint()

function requested(state = emptyRequests(), name = 'zod') {
  return requestPackage(state, {
    goal: GOAL, work: 'work-000001', name, by: CODER, why: 'validate the payloads', at: AT, mint,
  })
}
const scanned = (verdict = 'clear', notes) => {
  const { state, id } = requested()
  return { id, state: scanPackage(state, { id, goal: GOAL, by: SECURITY, verdict, notes,
    at: AT }).state }
}
const approved = () => {
  const { id, state } = scanned()
  return { id, state: leadDecision(state, { id, goal: GOAL, by: LEAD, decision: 'needed',
    at: AT }).state }
}
const start = (state, id) => installResult(state, { id, result: 'started', at: AT })

test('a request names the package and why, once', () => {
  const { state, id } = requested()
  assert.equal(state.requests[id].state, 'requested')
  assert.throws(() => requested(state), /already requested/)
  assert.throws(() => requestPackage(emptyRequests(), { goal: GOAL, name: 'zod', by: CODER,
    why: '', at: AT }),
    /says why/)
})

test('Security scans first: the lead cannot decide before a clear scan', () => {
  const { state, id } = requested()
  assert.throws(() => leadDecision(state, { id, goal: GOAL, by: LEAD, decision: 'needed', at: AT }),
    /after a clear scan/)
  assert.throws(() => start(state, id), /only once it is approved/)
})

test('a clear scan and a lead who needs it approve the install', () => {
  const { id, state } = approved()
  assert.equal(state.requests[id].state, 'approved')
  assert.deepEqual(pendingInstalls(state).map(r => r.id), [id])
  assert.equal(start(state, id).request.state, 'installing')
})

test('a flagged scan or a lead who does not need it refuses the package', () => {
  assert.throws(() => scanned('flagged'), /says what was found/)
  const flagged = scanned('flagged', 'a known advisory')
  assert.equal(flagged.state.requests[flagged.id].refusedBy, 'security')
  const clear = scanned()
  const refused = leadDecision(clear.state, { id: clear.id, goal: GOAL, by: LEAD,
    decision: 'not-needed', at: AT })
  assert.equal(refused.request.refusedBy, 'lead')
  assert.throws(() => start(refused.state, clear.id), /only once it is approved/)
})

test('only the client\'s override allows a refused package', () => {
  const flagged = scanned('flagged', 'a known advisory')
  const out = clientOverride(flagged.state, { id: flagged.id, reason: 'accepted risk', at: AT })
  assert.equal(out.request.state, 'approved')
  assert.equal(out.request.client.decision, 'allowed')
  const fresh = requested()
  assert.throws(() => clientOverride(fresh.state, { id: fresh.id, at: AT }),
    /only a refused package/)
})

test('an install that finishes pings the seat that asked', () => {
  const { id, state } = approved()
  const started = installResult(state, { id, result: 'started', at: AT })
  assert.equal(started.request.state, 'installing')
  const done = installResult(started.state, { id, result: 'installed', at: AT })
  assert.equal(done.ping.to, CODER)
  assert.match(done.ping.message, /good stopping place/)
  assert.deepEqual(pendingInstalls(done.state), [])
})

test('an install that fails gives the seat a blocker and says to find a similar solution', () => {
  const { id, state } = approved()
  const out = installResult(state, { id, result: 'failed', note: 'registry unreachable', at: AT })
  assert.equal(out.request.state, 'failed')
  assert.deepEqual({ by: out.blocker.by, item: out.blocker.item }, { by: CODER,
    item: 'work-000001' })
  assert.match(out.blocker.reason, /similar solution/)
})

test('a request is checked against its goal', () => {
  const { state, id } = requested()
  assert.throws(() => scanPackage(state, { id, goal: 'goal-000000', by: SECURITY,
    verdict: 'clear', at: AT }),
    /belongs to/)
})
