// Acceptance: a seat that did not do what the person said is fired and replaced.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  ORCHESTRATION, PERMISSION, SEAT, TEAM, call, makeProject, personCall, readBoard, refuses,
} from './devops-acceptance-fixture.mjs'
import { isFired, successorOf, teamLead } from './devops-board.mjs'
import { DASHBOARD_FILE as DASHBOARD } from './devops-dashboard.mjs'
import { fireSeat } from './devops-fire.mjs'
import { authorize } from './devops-permissions.mjs'
import { analystFor } from './devops-roster.mjs'

const REASON = 'the person said to stop editing hooks/ and the seat kept going'
const fire = (seat, reason = REASON) => ({ seat, reason })
/** The person's own word, with the token the hook issues. */
const personFires = (dest, seat) => personCall(dest, 'fire', fire(seat))
const rowsOf = (dest, seat) => Object.entries(readBoard(dest).assignments)
  .filter(([, row]) => row.agent === seat)

test('Orchestration fires a seat: a replacement takes its open work and its role', () => {
  const { dest } = makeProject()
  const before = rowsOf(dest, SEAT.qa).filter(([, row]) => row.state === 'accepted')
  assert.ok(before.length > 0, 'the QA seat holds accepted work')
  const out = call(dest, 'fire', ORCHESTRATION, fire(SEAT.qa))
  const { replacement } = out.fired
  assert.match(replacement, /^agent-[0-9a-f]{6}$/)
  assert.notEqual(replacement, SEAT.qa)
  const board = readBoard(dest)
  assert.ok(isFired(board, SEAT.qa))
  assert.equal(board.fired[SEAT.qa].reason, REASON)
  assert.equal(board.seatRoles[replacement].current, board.fired[SEAT.qa].role)
  for (const [id] of before) {
    assert.equal(board.assignments[id].agent, replacement)
    assert.equal(board.assignments[id].state, 'assigned', 'the replacement accepts it again')
    assert.equal(board.assignments[id].reassigned.from, SEAT.qa)
  }
  assert.equal(out.brief.stop.seat, SEAT.qa)
  assert.equal(out.brief.start.seat, replacement)
  assert.equal(out.brief.start.env.DEVOPS_SEAT, replacement)
  assert.match(out.brief.start.prompt, /fired at once/)
  const dashboard = fs.readFileSync(path.join(dest, DASHBOARD), 'utf8')
  assert.match(dashboard, new RegExp(`## Fired seats[\\s\\S]*${SEAT.qa}[^\\n]*${replacement}`))
})

test('a fired seat is refused everything, reads included; the person is not', () => {
  const { dest } = makeProject()
  call(dest, 'fire', ORCHESTRATION, fire(SEAT.qa))
  const board = readBoard(dest)
  for (const verb of ['status', 'comment', 'hours']) {
    const verdict = authorize(verb, SEAT.qa, board, {})
    assert.equal(verdict.ok, false, verb)
    assert.match(verdict.reason, /was fired/)
  }
  refuses(() => call(dest, 'status', SEAT.qa), /was fired/)
  assert.equal(authorize('status', SEAT.qa, board, { person: true }).ok, true)
})

test('only Orchestration or the person fires; a BA seat is the person\'s to fire', () => {
  const { dest } = makeProject()
  refuses(() => call(dest, 'fire', SEAT.lead, fire(SEAT.coder)), PERMISSION)
  refuses(() => call(dest, 'fire', ORCHESTRATION, fire(SEAT.ba)), /person's word/)
  assert.equal(isFired(readBoard(dest), SEAT.ba), false)
  const out = personFires(dest, SEAT.ba)
  assert.equal(out.fired.seat, SEAT.ba)
  assert.equal(readBoard(dest).fired[SEAT.ba].by, 'client')
})

test('a firing needs a reason and a seat that is not fired already', () => {
  const { dest } = makeProject()
  refuses(() => call(dest, 'fire', ORCHESTRATION, fire(SEAT.qa, '  ')), /says what the person/)
  call(dest, 'fire', ORCHESTRATION, fire(SEAT.qa))
  refuses(() => call(dest, 'fire', ORCHESTRATION, fire(SEAT.qa)), /already fired/)
  refuses(() => call(dest, 'fire', ORCHESTRATION, fire('agent-zzzzzz')), /not an agent hash/)
})

test('a fired lead or BA is followed to its replacement wherever the team asks who leads', () => {
  const { dest } = makeProject()
  const lead = teamLead(readBoard(dest), TEAM)
  assert.ok(lead !== undefined, 'the fixture team has a lead')
  const out = call(dest, 'fire', ORCHESTRATION, fire(lead))
  const board = readBoard(dest)
  assert.equal(teamLead(board, TEAM), out.fired.replacement)
  assert.equal(successorOf(board, lead), out.fired.replacement)
  const ba = personFires(dest, SEAT.ba).fired.replacement
  assert.equal(analystFor(readBoard(dest), TEAM, { loopBa: SEAT.ba }), ba)
})

test('a minted id that a seat already holds is never reused', () => {
  const { dest } = makeProject()
  const board = readBoard(dest)
  const ids = [SEAT.coder, SEAT.coder2, 'agent-fffff0']
  const out = fireSeat(board, {
    seat: SEAT.qa, by: ORCHESTRATION, at: 't', reason: REASON, mint: () => ids.shift(),
  })
  assert.equal(out.fired.replacement, 'agent-fffff0')
})
