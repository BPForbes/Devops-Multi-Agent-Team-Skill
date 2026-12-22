import assert from 'node:assert/strict'
import test from 'node:test'

import {
  checkPlan, headcount, seatsPerRole, shortfall, staffingReport,
} from './devops-staffing.mjs'

const hex = n => n.toString(16).padStart(6, '0')
const agent = n => `agent-${hex(n)}`
const TEAMS = ['team-00000a', 'team-00000b', 'team-00000c']
const SEATS_PER_TEAM = 4

/** The client's example: 3 teams of 3 coders and 1 researcher, 2 BAs and 2 QAs shared. */
function examplePlan() {
  const teams = TEAMS.map((team, t) => {
    const first = t * SEATS_PER_TEAM + 1
    const seats = [0, 1, 2].map(i => ({ agent: agent(first + i), primary: 'coder', also: [] }))
    seats[0].also = ['lead']
    seats.push({ agent: agent(first + 3), primary: 'researcher', also: [] })
    return { team, lead: seats[0].agent, seats }
  })
  const shared = [
    { agent: agent(101), primary: 'business-analyst' }, { agent: agent(102), primary: 'qa' },
    { agent: agent(103), primary: 'business-analyst' }, { agent: agent(104), primary: 'qa' },
  ]
  return { teams, shared }
}

const board = extra => ({ goals: {}, assignments: {}, seatRoles: {}, ...extra })

test('the example totals 16 agents: each lead holds a primary role plus lead', () => {
  const plan = checkPlan(examplePlan())
  assert.equal(headcount(plan), 16)
  assert.deepEqual(seatsPerRole(plan),
    { coder: 9, researcher: 3, 'business-analyst': 2, qa: 2 })
  const leads = plan.teams.map(row => row.seats.find(seat => seat.agent === row.lead))
  assert.ok(leads.every(seat => seat.primary === 'coder' && seat.also.includes('lead')))
})

test('a lead who is not one of the seats, or an agent counted twice, is refused', () => {
  const separate = examplePlan()
  separate.teams[0].lead = agent(900)
  assert.throws(() => checkPlan(separate), /the lead is one of its seats/)
  const twice = examplePlan()
  twice.shared[0].agent = twice.teams[0].seats[1].agent
  assert.throws(() => checkPlan(twice), /counted twice/)
  const bare = examplePlan()
  bare.teams[1].seats[2].primary = 'lead'
  assert.throws(() => checkPlan(bare), /needs a primary role that is a team job/)
  assert.throws(() => checkPlan({ teams: [] }), /names its teams/)
})

test('no role drops below plan: a fired seat shows as a shortfall in its role', () => {
  const plan = examplePlan()
  assert.deepEqual(shortfall(board(), plan), [])
  const gone = plan.teams[0].seats[3].agent
  const fired = board({ fired: { [gone]: { at: 'x', reason: 'idle' } } })
  assert.deepEqual(shortfall(fired, plan),
    [{ role: 'researcher', planned: 3, have: 2, missing: 1 }])
  const report = staffingReport(fired, plan)
  assert.deepEqual([report.plan.headcount, report.plan.have], [16, 15])
  const firing = { at: 'x', reason: 'idle', replacement: agent(950) }
  const replaced = board({ fired: { [gone]: firing } })
  assert.deepEqual(shortfall(replaced, plan), [], 'a replacement in the same role fills the seat')
})

test('the report works with no plan and changes nothing', () => {
  const given = board()
  const before = JSON.stringify(given)
  const report = staffingReport(given, null)
  assert.deepEqual(report, { plan: null, idle: [], unowned: [], moves: [] })
  assert.equal(JSON.stringify(given), before)
})
