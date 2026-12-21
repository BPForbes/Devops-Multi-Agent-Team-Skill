import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { SEAT, TEAM, makeProject } from './devops-acceptance-fixture.mjs'
import { briefSliceFor, teamPlan } from './devops-autopilot.mjs'
import { emptyBoard, normalizeBoard } from './devops-board.mjs'
import { meetingBrief, replanWidest, widestOpenItem } from './devops-brief.mjs'
import { estimateOf } from './math-engine/index.mjs'
import { storeEstimate } from './devops-budget.mjs'
import { validateEnvelope } from './devops-envelopes.mjs'
import { LOOP_FILE, recordAllocation, startLoop } from './devops-loop.mjs'
import {
  commitChance, calibrationFor, goalBudget, rangeOf, sharedSeatBound,
} from './math-engine/index.mjs'
import { openSprint, readBoard, readLoop, runWord } from './devops-orchestrate.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const AT = '2026-01-01T00:00:00.000Z'
const OWNER = SEAT.coder
const FROM = { agent: OWNER, role: 'coder', team: TEAM }

function seeded() {
  const board = readBoard(makeProject().dest)
  const sprint = Object.keys(board.allocations)[0]
  return { board, sprint }
}

const SEATS = [{ agent: SEAT.lead, role: 'lead' }, { agent: SEAT.coder, role: 'coder' }]

const ITEMS = [
  { low: 2, likely: 4, high: 9 }, { low: 1, likely: 2, high: 3 },
  { low: 3, likely: 5, high: 14 },
]

function withOpenWork(board, sprint, k, ranges) {
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.meetings = { m1: { kind: 'capacity', state: 'held', sprint, team: TEAM,
    record: { raw_points: k, plan_points: k, sigma_c: 0 } } }
  board.assignments = Object.fromEntries(ranges.map((budget, i) => [`work-00000${i}`,
    { goal, team: TEAM, agent: OWNER, state: 'accepted',
      budget: { unit: 'points', ...budget } }]))
}

function estimateEnvelope(item, points, extra = {}) {
  return {
    v: 1, kind: 'work.estimate', id: 'work-8192a3', from: FROM, sent_tick: 4,
    body: {
      item, owner: OWNER, points, value: 5, urgency: 4, meeting: 'meeting-3c9e41', ...extra,
    },
  }
}

test('S-70: the same brief gives the same numbers as the engine', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, ITEMS)
  const daily = meetingBrief(board, { kind: 'daily', sprint, team: TEAM })
  const chance = commitChance({ capacity: 16, sigmaC: 0, items: ITEMS })
  assert.equal(daily.chance_to_finish, Math.round(chance.pr_fits * 1000) / 10)
  assert.equal(daily.finish.z, Math.round(chance.z * 100) / 100)

  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.goals[goal].points = 5
  const planning = meetingBrief(board, { kind: 'planning', sprint, team: TEAM })
  const row = planning.goals.find(g => g.goal === goal)
  const budget = goalBudget(rangeOf({ likely: 5 }))
  assert.equal(row.buffer_limit, budget.buffer_limit)
  assert.ok(Math.abs(row.efficiency - budget.efficiency) < 1e-9)

  const retro = meetingBrief(board, { kind: 'retro', sprint, team: TEAM })
  assert.deepEqual(retro.measured, calibrationFor(board, { sprint, team: TEAM }))
})

test('S-70: a daily with a falling chance re-plans the widest open item', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, [
    { low: 1, likely: 2, high: 3 },
    { low: 2, likely: 4, high: 12 },
    { low: 3, likely: 4, high: 5 },
  ])
  const brief = meetingBrief(board, { kind: 'daily', sprint, team: TEAM })
  const previous = brief.chance_to_finish + 5
  const out = replanWidest(board, { sprint, team: TEAM, previous })
  assert.equal(out.fell, true)
  assert.equal(out.item.work, 'work-000001')
  assert.equal(out.item.width, (12 - 2) / 6)
  assert.equal(widestOpenItem(board, { team: TEAM }).work, 'work-000001')
  const same = replanWidest(board, { sprint, team: TEAM, previous: brief.chance_to_finish })
  assert.equal(same.fell, false)
  assert.equal(same.item, null)
  const risen = replanWidest(board, {
    sprint, team: TEAM, previous: brief.chance_to_finish - 1,
  })
  assert.equal(risen.fell, false)
  const fromBrief = replanWidest(board, { previous, brief })
  assert.equal(fromBrief.item.work, 'work-000001')
})

test('S-70: falling-chance replan ignores unsized work and a missing previous chance', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, [{ low: 1, likely: 2, high: 8 }])
  board.assignments['work-bare'] = {
    goal: Object.keys(board.goals)[0], team: TEAM, agent: OWNER, state: 'accepted',
  }
  const brief = meetingBrief(board, { kind: 'daily', sprint, team: TEAM })
  const missing = replanWidest(board, { sprint, team: TEAM })
  assert.equal(missing.fell, brief.chance_to_finish < 85)
  const out = replanWidest(board, {
    sprint, team: TEAM, previous: brief.chance_to_finish + 1,
  })
  assert.equal(out.item.work, 'work-000000')
})

test('S-70: work.estimate validates, stores, and the engine reads the stored points', () => {
  const envelope = estimateEnvelope('item-3c9e41', 5)
  assert.equal(validateEnvelope(envelope).ok, true)
  assert.equal(validateEnvelope({ ...envelope, body: { ...envelope.body, points: 0 } }).ok, false)
  assert.equal(validateEnvelope({ ...envelope, kind: 'work.item' }).ok, false)

  const board = normalizeBoard(emptyBoard())
  board.assignments['work-3c9e41'] = {
    goal: 'goal-aaaaaa', team: TEAM, agent: OWNER, state: 'accepted',
  }
  const stored = storeEstimate(board, envelope, { at: AT })
  assert.equal(stored.estimates, undefined, 'no parallel estimates store')
  assert.equal(stored.assignments['work-3c9e41'].estimate.points, 5)
  assert.equal(stored.assignments['work-3c9e41'].budget.amount, 5)
  const read = estimateOf(stored.assignments['work-3c9e41'])
  assert.equal(read.likely, 5)
  assert.equal(read.cold, true)

  assert.throws(() => storeEstimate(board, { ...envelope, v: 2 }), /\/v must be/)
  const other = structuredClone(board)
  other.assignments['work-3c9e41'].agent = SEAT.lead
  assert.throws(() => storeEstimate(other, envelope), /not the assignee/)
})

test('S-70: the daily brief uses stored work.estimate points when no budget is set', () => {
  const { board, sprint } = seeded()
  withOpenWork(board, sprint, 16, [])
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.assignments = {
    'work-3c9e41': { goal, team: TEAM, agent: OWNER, state: 'accepted' },
  }
  const stored = storeEstimate(board, estimateEnvelope('item-3c9e41', 4), { at: AT })
  const brief = meetingBrief(stored, { kind: 'daily', sprint, team: TEAM })
  const items = [estimateOf(stored.assignments['work-3c9e41'])]
  const want = commitChance({ capacity: 16, sigmaC: 0, items }).pr_fits * 100
  assert.ok(Math.abs(brief.chance_to_finish - want) < 0.05)
})

test('S-70: sharedSeatBound is pA times pB and refuses values outside [0, 1]', () => {
  assert.equal(sharedSeatBound(0.8, 0.5), 0.4)
  assert.equal(sharedSeatBound(0, 1), 0)
  assert.equal(sharedSeatBound(1, 1), 1)
  assert.equal(sharedSeatBound(0.9, 0.9), 0.81)
  for (const bad of [-0.01, 1.01, Number.NaN, Infinity, -Infinity, '0.5', null]) {
    assert.throws(() => sharedSeatBound(bad, 0.5), /chance from 0 to 1/)
    assert.throws(() => sharedSeatBound(0.5, bad), /chance from 0 to 1/)
  }
})

test('S-70: team and seat prompts read meetingBrief and pass each role its slice', () => {
  assert.match(briefSliceFor('coder'), /budget, TE and sigma/)
  assert.match(briefSliceFor('reviewer'), /z per closed item/)
  assert.match(briefSliceFor('qa'), /chance to finish/)
  assert.match(briefSliceFor('business-analyst'), /chance to finish/)
  assert.match(briefSliceFor('manager'), /meetingBrief/)
  assert.match(briefSliceFor('manager'), /Do not recompute/)

  const fixtureBoard = readBoard(makeProject().dest)
  const sprint = Object.keys(fixtureBoard.allocations)[0]
  const loop = { sprints: [sprint], ba: SEAT.ba }
  const known = [
    { agent: SEAT.lead, team: TEAM, teams: [TEAM], roles: ['manager', 'coder'], lead: true },
    { agent: SEAT.coder, team: TEAM, teams: [TEAM], roles: ['coder'], lead: false },
    { agent: SEAT.reviewer, team: TEAM, teams: [TEAM], roles: ['reviewer'], lead: false },
    { agent: SEAT.qa, team: TEAM, teams: [TEAM], roles: ['qa'], lead: false },
  ]
  const plan = teamPlan(fixtureBoard, loop, { known, enabled: true })
  const team = plan.teammates.find(row => row.team === TEAM) ?? plan.teammates[0]
  assert.match(team.prompt, /meeting_brief/)
  assert.match(team.prompt, /meetingBrief/)
  assert.match(team.prompt, /Do not recompute/)
  const coder = team.seats.find(seat => seat.role === 'coder')
  const reviewer = team.seats.find(seat => seat.role === 'reviewer')
  const qa = team.seats.find(seat => seat.role === 'qa')
  if (coder) assert.match(coder.prompt, /budget, TE and sigma/)
  if (reviewer) assert.match(reviewer.prompt, /z per closed item/)
  if (qa) assert.match(qa.prompt, /chance to finish/)
})

test('S-70: a later board_create_sprint is recorded on the loop and the team plan', () => {
  const dest = tempDir('dmat-s70-', { real: true })
  const first = 'sprint-aaaaaa'
  const board = normalizeBoard(emptyBoard())
  board.sprints[first] = { name: 'S1', status: 'active', opened: AT, weeks: 1, goals: [] }
  board.allocations[first] = { teams: [{ team: TEAM, lead: SEAT.lead, goals: [] }] }
  fs.mkdirSync(path.join(dest, 'devops-skill', 'thoughts', 'non-final'), { recursive: true })
  fs.writeFileSync(
    path.join(dest, 'devops-skill', 'thoughts', 'non-final', 'board.json'),
    JSON.stringify(board),
  )
  const loop = recordAllocation(startLoop({ ba: SEAT.ba, at: AT }), {
    sprint: first, carry: {}, scopes: {}, deferred: [],
  })
  fs.mkdirSync(path.join(dest, '.devops'), { recursive: true })
  fs.writeFileSync(path.join(dest, LOOP_FILE), JSON.stringify(loop))

  const opened = openSprint(dest, { name: 'S2', weeks: 1 })
  const after = readLoop(dest)
  assert.equal(after.sprints.at(-1), opened.id)
  assert.ok(after.sprints.includes(first))
  const plan = teamPlan(readBoard(dest), after, { known: [], enabled: true })
  assert.equal(plan.sprint, opened.id)
})

test('S-70: board_create_sprint before the loop starts does not invent a loop', () => {
  const dest = tempDir('dmat-s70-noloop-', { real: true })
  const opened = openSprint(dest, { name: 'S1' })
  assert.match(opened.id, /^sprint-[0-9a-f]{6}$/)
  assert.equal(readLoop(dest), undefined)
})

test('S-70: work_estimate word stores a validated envelope the engine reads', () => {
  const dest = makeProject().dest
  const board = readBoard(dest)
  const work = Object.keys(board.assignments).find(id => board.assignments[id].agent === OWNER)
    ?? Object.keys(board.assignments)[0]
  const row = board.assignments[work]
  const hex = work.slice(5)
  const envelope = estimateEnvelope(`item-${hex}`, 3)
  envelope.from = { agent: row.agent, role: 'coder', team: row.team }
  envelope.body.owner = row.agent
  const out = runWord(dest, 'estimate', { envelope, caller: row.agent })
  assert.equal(out.points, 3)
  const saved = readBoard(dest)
  assert.equal(saved.assignments[work].estimate.points, 3)
  assert.equal(estimateOf(saved.assignments[work]).likely, 3)
})
