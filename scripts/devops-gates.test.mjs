import assert from 'node:assert/strict'
import test from 'node:test'

import {
  NEXT_SPRINT, REQUIRED_ROLES, addWaiver, isWaived, seatGaps,
} from './devops-gates.mjs'
import { nextStep, recordAllocation, startLoop } from './devops-loop.mjs'
import { standardRoles } from './devops-roles.mjs'

const BA = 'agent-0b0b0b'
const AT = '2026-11-27T00:00:00Z'
const SPRINT = 'sprint-000001'
const GOAL = 'goal-0000a1'
const BUILD = 'team-0000a1'
const OTHER = 'team-0000a2'

const judge = (team, job) => ({ team, judged_goals: [GOAL], [`${job}_goals`]: [GOAL] })
const TEAMS = [
  { team: BUILD, goals: [GOAL] }, judge('team-0000b1', 'review'),
  judge('team-0000c1', 'qa'), judge('team-0000d1', 'security'), { team: OTHER, goals: [] },
]
const seat = (team, ...roles) => ({ teams: [team], roles })
const SEATS = [
  seat(BUILD, 'manager', 'coder'), seat(BUILD, 'researcher'), seat('team-0000b1', 'reviewer'),
  seat('team-0000c1', 'qa'), seat('team-0000d1', 'security'),
]

const boardOf = () => ({
  sprints: { [SPRINT]: { status: 'open', goals: [GOAL] } },
  allocations: { [SPRINT]: { teams: TEAMS } },
  goals: {}, meetings: {},
})
const running = () => recordAllocation(startLoop({ ba: BA, at: AT }), {
  sprint: SPRINT, carry: {}, scopes: {}, deferred: [],
})

test('the required roles are standard roles', () => {
  for (const role of REQUIRED_ROLES) assert.ok(standardRoles().includes(role), role)
})

test('seat coverage: a building team counts its own seats, its judges\' and the BA', () => {
  assert.deepEqual(seatGaps(TEAMS, SEATS, { ba: BA }), [])
  const noResearcher = SEATS.filter(s => !s.roles.includes('researcher'))
  assert.deepEqual(seatGaps(TEAMS, noResearcher, { ba: BA }),
    [{ team: BUILD, missing: ['researcher'] }])
  assert.deepEqual(seatGaps(TEAMS, SEATS, {}), [{ team: BUILD, missing: ['business-analyst'] }])
  const elsewhere = [...SEATS.slice(0, 2), seat(OTHER, 'reviewer', 'qa', 'security')]
  assert.deepEqual(seatGaps(TEAMS, elsewhere, { ba: BA })[0].missing,
    ['reviewer', 'qa', 'security'], 'a team that does not judge the goal does not count')
})

test('the loop waits while the open sprint lacks a required seat', () => {
  const step = nextStep(running(), boardOf(), { seats: [] })
  assert.equal(step.action, 'wait')
  assert.equal(step.reason, 'seats-missing')
  assert.deepEqual(step.missing,
    [{ team: BUILD, missing: ['researcher', 'coder', 'reviewer', 'qa', 'security'] }])
  assert.equal(nextStep(running(), boardOf(), { seats: SEATS }).reason, 'sprint-running')
})

const LATER_SPRINT = 'sprint-000002'
const twoSprints = () => recordAllocation(running(), {
  sprint: LATER_SPRINT, carry: {}, scopes: {}, deferred: [],
})
const waive = (loop, team, sprint, gate) => addWaiver(loop, {
  by: 'client', team, sprint, gate, reason: 'the client accepts the risk', at: AT,
})

test('only the client waives, naming a gate, a loop sprint or next, a team and a reason', () => {
  const loop = running()
  const asked = { team: BUILD, sprint: SPRINT, gate: 'seats', reason: 'short-staffed', at: AT }
  assert.throws(() => addWaiver(loop, { ...asked, by: 'orchestration' }), /only the client/)
  assert.throws(() => addWaiver(loop, { ...asked, by: BA }), /only the client/)
  assert.throws(() => addWaiver(loop, { ...asked, by: 'client', gate: 'qa' }), /gate is one of/)
  assert.throws(() => addWaiver(loop, { ...asked, by: 'client', sprint: 'sprint-0000ff' }),
    /one of the loop's sprints/)
  assert.throws(() => addWaiver(loop, { ...asked, by: 'client', team: 'core' }), /team hash/)
  assert.throws(() => addWaiver(loop, { ...asked, by: 'client', reason: ' ' }), /says why/)
  const once = addWaiver(loop, { ...asked, by: 'client' })
  assert.deepEqual(once.waivers[SPRINT][BUILD],
    { who: 'client', reason: 'short-staffed', gates: ['seats'], at: AT })
  const twice = waive(once, BUILD, SPRINT, 'meetings')
  assert.deepEqual(twice.waivers[SPRINT][BUILD].gates, ['seats', 'meetings'])
  assert.ok(addWaiver(loop, { ...asked, by: 'client', sprint: NEXT_SPRINT, team: 'core' }))
})

test('a next-sprint waiver binds to the sprint its allocation opens, by the team hash', () => {
  const loop = waive(running(), 'core', NEXT_SPRINT, 'mindmap')
  const next = recordAllocation(loop, {
    sprint: LATER_SPRINT, carry: { core: { team: BUILD } }, scopes: {}, deferred: [],
  })
  assert.equal(next.waivers[NEXT_SPRINT], undefined)
  assert.ok(isWaived(next.waivers, { sprint: LATER_SPRINT, teams: BUILD, gate: 'mindmap' }))
  assert.ok(!isWaived(next.waivers, { sprint: SPRINT, teams: BUILD, gate: 'mindmap' }))
})

test('the seat gate passes with a client waiver for that team and sprint only', () => {
  const later = twoSprints()
  const board = { ...boardOf(), allocations: { [LATER_SPRINT]: { teams: TEAMS } } }
  const step = loop => nextStep(loop, board, { seats: [] }).reason
  assert.equal(step(later), 'seats-missing')
  assert.equal(step(waive(later, BUILD, LATER_SPRINT, 'seats')), 'sprint-running')
  assert.equal(step(waive(later, OTHER, LATER_SPRINT, 'seats')), 'seats-missing')
  assert.equal(step(waive(later, BUILD, SPRINT, 'seats')), 'seats-missing')
  assert.equal(step(waive(later, BUILD, LATER_SPRINT, 'meetings')), 'seats-missing')
})
