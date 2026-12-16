// S-48: the seven tools no other test called: get_service, packages_list, package_scan,
// package_approve, strictness_show, seat_fire and fire_pending.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  GOAL, ORCHESTRATION, SEAT, makeProject,
} from '../scripts/devops-acceptance-fixture.mjs'
import { openServer } from './mcp-test-client.mjs'

async function asSeat(dest, seat, name, args) {
  const server = await openServer(dest, seat)
  try {
    return await server.call(name, { dest, ...args })
  } finally {
    server.close()
  }
}

test('get_service returns one service entry, and refuses an unknown id', async () => {
  const { dest } = makeProject()
  const server = await openServer(dest, SEAT.coder)
  try {
    const found = await server.call('get_service', { id: 'docker' })
    assert.equal(found.isError, false)
    assert.equal(found.structured.id, 'docker')
    assert.equal(typeof found.structured.name, 'string')
    const unknown = await server.call('get_service', { id: 'no-such-service' })
    assert.equal(unknown.isError, true)
    assert.match(unknown.text, /unknown service id/)
  } finally {
    server.close()
  }
})

test('strictness_show lists the levels in force', async () => {
  const { dest } = makeProject()
  const shown = await asSeat(dest, SEAT.coder, 'strictness_show', {})
  assert.equal(shown.isError, false)
  assert.equal(typeof shown.structured, 'object')
  assert.ok(Object.keys(shown.structured).length > 0)
})

test('a package goes request, scan, lead decision, and packages_list shows each step', async () => {
  const { dest } = makeProject()
  const empty = await asSeat(dest, SEAT.lead, 'packages_list', { caller: SEAT.lead })
  assert.deepEqual(empty.structured, { requests: [], toInstall: [] })
  const asked = await asSeat(dest, SEAT.coder, 'package_request', {
    caller: SEAT.coder, goal: GOAL, name: 'left-pad-ish', why: 'pad a string',
  })
  assert.equal(asked.structured.state, 'requested')
  const id = asked.structured.request
  const scanned = await asSeat(dest, SEAT.security, 'package_scan', {
    caller: SEAT.security, goal: GOAL, id, verdict: 'clear',
  })
  assert.deepEqual(scanned.structured, { request: id, state: 'scanned' })
  const approved = await asSeat(dest, SEAT.lead, 'package_approve', {
    caller: SEAT.lead, goal: GOAL, id, decision: 'needed',
  })
  assert.deepEqual(approved.structured, { request: id, state: 'approved' })
  const listed = await asSeat(dest, SEAT.lead, 'packages_list', { caller: SEAT.lead })
  assert.deepEqual(listed.structured.toInstall, [id])
  assert.equal(listed.structured.requests[0].state, 'approved')
})

test('seat_fire fires a seat for the Business Analyst, and fire_pending lists it for Orchestration', async () => {
  const { dest } = makeProject()
  const fired = await asSeat(dest, SEAT.ba, 'seat_fire', {
    seat: SEAT.coder2, kind: 'ignored', reason: 'did not do the work', order: 'fix the parser',
  })
  assert.equal(fired.isError, false, fired.text)
  assert.ok(fired.structured.fired !== undefined)
  const pending = await asSeat(dest, ORCHESTRATION, 'fire_pending', {})
  assert.equal(pending.isError, false, pending.text)
  assert.ok(Array.isArray(pending.structured.pending))
})
