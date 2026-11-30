import assert from 'node:assert/strict'
import test from 'node:test'

import { REQUIRED_ROLES, seatGaps } from './devops-gates.mjs'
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
