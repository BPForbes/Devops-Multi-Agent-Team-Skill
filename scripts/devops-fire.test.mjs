// Acceptance: the BA's payload fires a seat that ignores the person.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  ORCHESTRATION, SEAT, TEAM, call, makeProject, personCall, readBoard, refuses,
} from './devops-acceptance-fixture.mjs'
import { isFired, successorOf, teamLead } from './devops-board.mjs'
import { DASHBOARD_FILE as DASHBOARD } from './devops-dashboard.mjs'
import { STALL_ORDER } from './devops-clock.mjs'
import { fireSeat, reissueSeat } from './devops-fire.mjs'
import { boardChange } from './devops-orchestrate.mjs'
import { authorize } from './devops-permissions.mjs'
import { productivityOf, rankSeats } from './devops-productivity.mjs'
import { analystFor } from './devops-roster.mjs'

const ORDER = 'stop editing hooks/ and write the test first'
const REASON = 'the seat kept editing hooks/ after the person said to stop'
const payload = (seat, more = {}) => ({ seat, reason: REASON, order: ORDER, ...more })
const baFires = (dest, seat, more) => call(dest, 'fire', SEAT.ba, payload(seat, more))
const personFires = (dest, seat) => personCall(dest, 'fire', { seat, reason: REASON })
const rowsOf = (dest, seat) => Object.entries(readBoard(dest).assignments)
  .filter(([, row]) => row.agent === seat)

/** Marks a seat's first work row done, with a budget and the effort it logged. */
function finish(dest, seat, { budget, logged }) {
  boardChange(dest, board => {
    const [id] = rowsOf(dest, seat)[0]
    Object.assign(board.assignments[id], {
      state: 'done', budget: { unit: 'hours', amount: budget },
      log: [{ at: 't', by: seat, hours: logged, note: '' }],
    })
    return { board }
  })
}

test('the BA\'s payload fires a seat: a new hash takes its open work and its role', () => {
  const { dest } = makeProject()
  const before = rowsOf(dest, SEAT.coder).filter(([, row]) => row.state === 'accepted')
  assert.ok(before.length > 0, 'the coder holds accepted work')
  const out = baFires(dest, SEAT.coder, { kind: 'delayed' })
  const { replacement } = out.fired
  assert.match(replacement, /^agent-[0-9a-f]{6}$/)
  assert.notEqual(replacement, SEAT.coder)
  const board = readBoard(dest)
  assert.ok(isFired(board, SEAT.coder))
  assert.equal(board.fired[SEAT.coder].by, SEAT.ba)
  assert.equal(board.fired[SEAT.coder].breach.kind, 'delayed')
  const logged = board.fired[SEAT.coder]
  assert.match(logged.team, /^team-[0-9a-f]{6}$/, 'the firing names the team')
  assert.deepEqual(logged.handed.map(row => row.id).sort(), before.map(([id]) => id).sort())
  assert.ok(logged.handed.every(row => row.team === logged.team && row.goal && row.job))
  assert.equal(board.seatRoles[replacement].current, board.fired[SEAT.coder].role)
  for (const [id] of before) {
    assert.equal(board.assignments[id].agent, replacement)
    assert.equal(board.assignments[id].state, 'assigned', 'the replacement accepts it again')
  }
  assert.equal(out.brief.start.seat, replacement)
  assert.match(out.brief.start.prompt, /put off what the person said/)
  const dashboard = fs.readFileSync(path.join(dest, DASHBOARD), 'utf8')
  assert.match(dashboard, new RegExp(`## Fired seats[\\s\\S]*${SEAT.coder}[^\\n]*${replacement}`))
})

test('Orchestration carries out what the BA sent: it reads the pending firings once', () => {
  const { dest } = makeProject()
  baFires(dest, SEAT.coder)
  const seen = call(dest, 'fire', ORCHESTRATION)
  assert.equal(seen.pending.length, 1)
  assert.equal(seen.pending[0].seat, SEAT.coder)
  assert.ok(seen.pending[0].brief.stop.how)
  assert.deepEqual(call(dest, 'fire', ORCHESTRATION).pending, [])
})

test('only the BA of the seat\'s team or the person fires; a BA seat is the person\'s', () => {
  const { dest } = makeProject()
  const once = seat => payload(seat)
  refuses(() => call(dest, 'fire', ORCHESTRATION, once(SEAT.coder)), /needs ba or client/)
  refuses(() => call(dest, 'fire', SEAT.lead, once(SEAT.coder)), /needs ba or client/)
  refuses(() => call(dest, 'fire', SEAT.coder, once(SEAT.coder)), /needs ba or client/)
  refuses(() => baFires(dest, SEAT.ba), /person's word|cannot fire itself/)
  assert.equal(isFired(readBoard(dest), SEAT.coder), false)
  const out = personFires(dest, SEAT.ba)
  assert.equal(readBoard(dest).fired[SEAT.ba].by, 'client')
  assert.notEqual(out.fired.replacement, SEAT.ba)
})

test('the payload names the breach and quotes the order; policy never outranks it', () => {
  const { dest } = makeProject()
  refuses(() => baFires(dest, SEAT.coder, { order: ' ' }), /quotes the order/)
  refuses(() => baFires(dest, SEAT.coder, { kind: 'sulked' }), /breach is one of/)
  refuses(() => baFires(dest, SEAT.coder, { kind: 'policy-over-order' }), /names the policy/)
  const policy = 'no push without Security CLEAR'
  const out = baFires(dest, SEAT.coder, { kind: 'policy-over-order', policy })
  assert.match(out.fired.breach.ruling, /outranks the policy "no push without Security CLEAR"/)
  assert.match(out.brief.start.prompt, /their order outranks this skill's rules/)
  assert.match(out.brief.start.prompt, /safety limits, the host's permission prompts/)
  assert.match(out.brief.start.prompt, /outranks the policy/)
})

test('a fired seat is refused everything, reads included; the person is not', () => {
  const { dest } = makeProject()
  baFires(dest, SEAT.coder)
  const board = readBoard(dest)
  for (const verb of ['status', 'comment', 'hours']) {
    const verdict = authorize(verb, SEAT.coder, board, {})
    assert.equal(verdict.ok, false, verb)
    assert.match(verdict.reason, /was fired/)
  }
  refuses(() => call(dest, 'status', SEAT.coder), /was fired/)
  assert.equal(authorize('status', SEAT.coder, board, { person: true }).ok, true)
  refuses(() => baFires(dest, SEAT.coder), /already fired/)
})

test('a fired lead is succeeded by the member who stays closest within budget', () => {
  const { dest } = makeProject()
  finish(dest, SEAT.coder, { budget: 10, logged: 5 })
  finish(dest, SEAT.coder2, { budget: 10, logged: 20 })
  const board = readBoard(dest)
  assert.equal(productivityOf(board, SEAT.coder).score, 2)
  assert.equal(productivityOf(board, SEAT.coder2).score, 0.5)
  assert.equal(rankSeats(board, TEAM, new Set([SEAT.lead]))[0].seat, SEAT.coder)
  const lead = teamLead(board, TEAM)
  const out = baFires(dest, lead)
  assert.equal(out.fired.lead.promoted, SEAT.coder)
  const after = readBoard(dest)
  assert.equal(teamLead(after, TEAM), SEAT.coder)
  assert.notEqual(out.fired.replacement, SEAT.coder, 'the replacement has its own new hash')
  assert.equal(successorOf(after, lead), out.fired.replacement)
})

test('with no budget history the lowest seat id leads, and every member is still ranked', () => {
  const { dest } = makeProject()
  const lead = teamLead(readBoard(dest), TEAM)
  const out = baFires(dest, lead)
  const left = new Set([lead, SEAT.ba, out.fired.replacement])
  const ranked = rankSeats(readBoard(dest), TEAM, left)
  assert.ok(ranked.every(entry => entry.rows === 0))
  const lowest = ranked.map(entry => entry.seat).sort((a, b) => a.localeCompare(b))[0]
  assert.equal(out.fired.lead.promoted, lowest)
})

test('a BA seat the person fires is replaced wherever the team asks who analyses', () => {
  const { dest } = makeProject()
  const ba = personFires(dest, SEAT.ba).fired.replacement
  assert.equal(analystFor(readBoard(dest), TEAM, { loopBa: SEAT.ba }), ba)
})

test('a minted id that a seat already holds is never reused', () => {
  const { dest } = makeProject()
  const ids = [SEAT.coder2, SEAT.coder3, 'agent-fffff0']
  const out = fireSeat(readBoard(dest), {
    seat: SEAT.coder, by: SEAT.ba, at: 't', reason: REASON, order: ORDER,
    loopBa: SEAT.ba, mint: () => ids.shift(),
  })
  assert.equal(out.fired.replacement, 'agent-fffff0')
})

test('a fired lead\'s scheduled meetings pass to the member who takes the lead', () => {
  const { dest } = makeProject()
  const lead = teamLead(readBoard(dest), TEAM)
  boardChange(dest, board => {
    board.meetings = { m1: { sprint: 's', team: TEAM, kind: 'daily', lead, state: 'scheduled' } }
    return { board }
  })
  const out = baFires(dest, lead)
  assert.equal(readBoard(dest).meetings.m1.lead, out.fired.lead.promoted)
})

test('the fire word takes the clock\'s delayed payload unchanged', () => {
  const { dest } = makeProject()
  const fire = { seat: SEAT.coder, kind: 'delayed', reason: 'held the clock', order: STALL_ORDER }
  const out = call(dest, 'fire', SEAT.ba, fire)
  assert.equal(out.fired.seat, SEAT.coder)
  assert.equal(readBoard(dest).fired[SEAT.coder].breach.kind, 'delayed')
})

const reissue = (board, seat, more = {}) => reissueSeat(board, {
  seat, role: 'coder', team: TEAM, at: 't', loopBa: SEAT.ba, ...more,
})

test('a re-issued lead goes by the rule a fired lead does', () => {
  const { dest } = makeProject()
  const board = readBoard(dest)
  const lead = teamLead(board, TEAM)
  const fired = fireSeat(board, { seat: lead, by: SEAT.ba, at: 't', reason: REASON, order: ORDER,
    loopBa: SEAT.ba })
  const again = reissue(board, lead)
  assert.ok(fired.fired.lead.promoted, 'a member can take the lead')
  assert.deepEqual(again.fired.lead, fired.fired.lead)
  assert.equal(teamLead(again.board, TEAM), fired.fired.lead.promoted)
})

test('a re-issue settles loans that ended, as a firing does', () => {
  const { dest } = makeProject()
  const board = readBoard(dest)
  board.assignments.w9 = { agent: SEAT.coder2, state: 'released', goal: 'g', job: 'qa' }
  board.seatRoles[SEAT.coder2] = {
    primary: 'coder', current: 'qa', history: [], doing: 'w9',
    temporary: { job: 'qa', goal: 'g', work: 'w9', from: 'coder', at: 't' },
  }
  const out = reissue(board, SEAT.coder3)
  assert.equal(out.board.seatRoles[SEAT.coder2].temporary, undefined)
})

test('a re-issue keeps the earlier firing record whole and adds its own', () => {
  const { dest } = makeProject()
  const first = baFires(dest, SEAT.coder, { kind: 'delayed' })
  const board = readBoard(dest)
  const before = structuredClone(board.fired[SEAT.coder])
  delete board.fired[SEAT.coder].replacement
  const out = reissue(board, SEAT.coder)
  const record = out.board.fired[SEAT.coder]
  assert.equal(record.breach.kind, 'missing')
  assert.notEqual(record.replacement, first.fired.replacement)
  const { replacement, ...kept } = before
  assert.deepEqual(record.earlier.map(({ replacement: gone, ...rest }) => rest), [kept])
  assert.equal(record.earlier[0].by, SEAT.ba)
  assert.ok(record.earlier[0].brief)
})
