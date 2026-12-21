import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { tempDir } from './devops-test-tmp.mjs'
import {
  MAX_TEAMMATES, allocateAutopilot, draftAutopilot, teamPlan, teamTeammateName,
} from './devops-autopilot.mjs'
import { assignWork, emptyBoard } from './devops-board.mjs'
import { dutyPlan } from './devops-duty.mjs'
import { validateEnvelope } from './devops-envelopes.mjs'
import { buildMindMap } from './devops-mindmap.mjs'
import { leadBriefLine } from './devops-roles.mjs'
import { decide, idsOf, parseInput } from './devops-team-gate.mjs'

const BA = 'agent-0b0b0b'
const AT = '2026-11-30T00:00:00Z'
const FILES = {
  'core/util.ts': 'export function slugify(text: string) {\n  return text.toLowerCase()\n}\n',
  'web/page.ts': 'export function pageTitle() {\n  return 1\n}\n',
}

const counter = () => {
  let n = 0
  return () => {
    n += 1
    return n.toString(16).padStart(6, '0')
  }
}

function mapOf() {
  const dir = tempDir('dmat-team-plan-', { real: true })
  for (const [rel, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  return buildMindMap(dir).map
}

/** Two building teams (core, web) and their QA and Security judges, allocated. */
function allocated() {
  const mint = counter()
  const tasks = [{ title: 'slugify a' }, { title: 'Use pageTitle' }]
  const draft = draftAutopilot(mapOf(), { title: 'S1', ba: BA, tasks, mint, mapStale: false })
  const out = allocateAutopilot(emptyBoard(), draft, { by: BA, at: AT, mint, mapStale: false })
  const known = out.launch.seats.map(seat => ({
    agent: seat.agent, team: seat.team, teams: [seat.team], roles: seat.roles,
    lead: seat.roles.includes('manager'),
  }))
  const loop = { sprints: [out.sprint], ba: BA, waivers: {} }
  return { ...out, known, loop, mint }
}

const plan = (fixture, options = {}) => teamPlan(fixture.board, fixture.loop, {
  known: fixture.known, enabled: true, ...options,
})

test('a team plan starts one teammate per team, at most five, and defers the rest', () => {
  const fixture = allocated()
  const teams = fixture.board.allocations[fixture.sprint].teams
  const out = plan(fixture)
  assert.equal(out.mode, 'team')
  assert.equal(out.teammates.length, Math.min(MAX_TEAMMATES, teams.length))
  assert.equal(out.deferred.length, Math.max(0, teams.length - MAX_TEAMMATES))
  assert.equal(plan(fixture, { cap: 9 }).teammates.length, Math.min(MAX_TEAMMATES, teams.length))
  assert.equal(plan(fixture, { cap: 2 }).teammates.length, 2)
  assert.equal(plan(fixture, { cap: 2 }).deferred.length, teams.length - 2)
})

test('each team teammate is named from the team hash and bound to its lead', () => {
  const fixture = allocated()
  const team = plan(fixture).teammates[0]
  assert.equal(team.name, teamTeammateName(team.team))
  assert.deepEqual(team.env, { DEVOPS_SEAT: team.seat, DEVOPS_TEAM: team.team })
  assert.ok(team.prompt.endsWith(`\n${leadBriefLine(team.team)}`)
    || team.prompt.includes(leadBriefLine(team.team)))
  assert.match(team.prompt, /Start one subagent per seat/)
  assert.match(team.prompt, /meetingBrief/)
  assert.match(team.prompt, /Do not recompute/)
  assert.match(team.prompt, /budget, TE and sigma/)
  assert.ok(team.seats.length > 0)
  for (const seat of team.seats) {
    assert.deepEqual(seat.env, team.env, 'Route A: subagents act through the lead')
    assert.match(seat.prompt, /meetingBrief/)
    assert.match(seat.prompt, /Do not recompute/)
  }
})

test('seat.setup and seat.profile envelopes pass validateEnvelope', () => {
  const fixture = allocated()
  const team = plan(fixture).teammates[0]
  assert.equal(validateEnvelope(team.setup).ok, true)
  assert.equal(team.setup.kind, 'seat.setup')
  assert.ok(team.profiles.length === team.seats.length)
  for (const profile of team.profiles) {
    const checked = validateEnvelope(profile, {
      lead: team.seat, seats: team.seats.map(s => s.agent),
    })
    assert.equal(checked.ok, true, checked.errors.join('; '))
  }
})

test('three teams of four roles start three teammates carrying twelve seats', () => {
  const fixture = allocated()
  const teams = fixture.board.allocations[fixture.sprint].teams.slice(0, 3)
  const known = teams.flatMap((row, index) => [0, 1, 2, 3].map(n => ({
    agent: n === 0 ? row.lead : `agent-${(index + 1).toString(16)}${n}a1a1`.slice(0, 12),
    team: row.team, teams: [row.team], roles: n === 0 ? ['manager', 'coder'] : ['coder'],
    lead: n === 0,
  })))
  const board = {
    ...fixture.board,
    allocations: { [fixture.sprint]: { teams } },
  }
  const out = teamPlan(board, fixture.loop, { known, enabled: true })
  assert.equal(out.teammates.length, 3)
  assert.equal(out.teammates.reduce((sum, team) => sum + team.seats.length, 0), 12)
})

test('each lead in the launch list gets the same line pointing at its brief', () => {
  const { launch } = allocated()
  assert.ok(launch.briefs.length > 0)
  for (const brief of launch.briefs) assert.equal(brief.read, leadBriefLine(brief.team))
})

test('with agent teams off the plan is the subagent launch list', () => {
  const fixture = allocated()
  const out = teamPlan(fixture.board, fixture.loop, { launch: fixture.launch })
  assert.deepEqual(out, { mode: 'subagents', ...fixture.launch })
  assert.deepEqual(Object.keys(out).sort(),
    ['ba', 'briefs', 'mode', 'retired', 'seats', 'sprint'])
})

/** The fixture with its goals in the sprint and every team's Sprint Planning held. */
function planned() {
  const fixture = allocated()
  const board = structuredClone(fixture.board)
  for (const goal of Object.values(board.goals)) goal.sprint = fixture.sprint
  for (const meeting of Object.values(board.meetings)) {
    Object.assign(meeting, { state: 'held', held_at: AT })
  }
  return { ...fixture, board }
}

const gate = (fixture, event, input) => decide(event, JSON.stringify(input), () => fixture)

test('the team gate keeps a goal task open while a send-back on it is open', () => {
  const fixture = planned()
  const goal = Object.keys(fixture.board.goals)[0]
  const clean = gate(fixture, 'TaskCompleted', { task_id: '1', task_subject: `Done ${goal}` })
  assert.equal(clean, undefined)
  fixture.board.handoffs['handoff-0000aa'] = {
    state: 'sent', payload: { goal, kind: 'review-send-back' },
  }
  const refused = gate(fixture, 'TaskCompleted', { task_id: '1', task_subject: `Done ${goal}` })
  assert.match(refused, /open send-back \(handoff-0000aa\)/)
})

test('an unknown work id does not hide the goal the task also names', () => {
  const fixture = planned()
  const goal = Object.keys(fixture.board.goals)[0]
  fixture.board.handoffs['handoff-0000cc'] = {
    state: 'sent', payload: { goal, kind: 'review-send-back' },
  }
  const text = `Done ${goal} work-ffffff`
  assert.match(gate(fixture, 'TaskCompleted', { task_id: '1', task_subject: text }),
    /open send-back \(handoff-0000cc\)/)
})

test('the team gate closes a goal before its team held Sprint Planning', () => {
  const fixture = allocated()
  for (const goal of Object.values(fixture.board.goals)) goal.sprint = fixture.sprint
  const goal = Object.keys(fixture.board.goals)[0]
  const clean = gate(fixture, 'TaskCompleted', { task_id: '1', task_subject: `Done ${goal}` })
  assert.equal(clean, undefined, 'Sprint Planning gates the sprint, not each goal')
  fixture.board.handoffs['handoff-0000bb'] = {
    state: 'sent', payload: { goal, kind: 'review-send-back' },
  }
  const refused = gate(fixture, 'TaskCompleted', { task_id: '1', task_subject: `Done ${goal}` })
  assert.match(refused, /open send-back \(handoff-0000bb\)/)
})

test('the team gate allows what it cannot read', () => {
  const fixture = planned()
  assert.equal(decide('TaskCompleted', 'not json', () => fixture), undefined)
  assert.equal(gate(fixture, 'TaskCompleted', { task_subject: 'no ids here' }), undefined)
  assert.equal(gate(fixture, 'Unknown', { task_subject: 'goal-000011' }), undefined)
  assert.equal(decide('TaskCompleted', '{}', () => {
    throw new Error('no board')
  }), undefined)
  assert.equal(parseInput('[]'), undefined)
  const script = fileURLToPath(new URL('./devops-team-gate.mjs', import.meta.url))
  const run = spawnSync(process.execPath, [script, 'TaskCompleted'], { input: 'garbage' })
  assert.equal(run.status, 0, 'the hook itself fails open')
  assert.deepEqual(idsOf({ task: { subject: 'work-00abcd for goal-00ef12' } }),
    { goal: 'goal-00ef12', work: 'work-00abcd' })
  assert.deepEqual(idsOf({ task: 'start work-00abcd for goal-00ef12' }),
    { goal: 'goal-00ef12', work: 'work-00abcd' })
})

test('a seat.profile keeps a registry job in the job fields and a schema role', () => {
  const fixture = allocated()
  const team = plan(fixture).teammates[0]
  const known = [...fixture.known, {
    agent: 'agent-0c1c1c', team: team.team, teams: [team.team], roles: ['ci'], lead: false,
  }]
  const out = teamPlan(fixture.board, fixture.loop, { known, enabled: true })
  const profile = out.teammates.find(each => each.team === team.team)
    .profiles.find(row => row.body.agent === 'agent-0c1c1c')
  assert.equal(profile.body.role, 'coder')
  assert.equal(profile.body.initial_job, 'ci')
  assert.equal(profile.body.primary_job, 'ci')
  assert.equal(validateEnvelope(profile, {
    lead: team.seat, seats: [team.seat, 'agent-0c1c1c'],
  }).ok, true)
})

test('the team gate rolls back a task for a team past the cap', (t) => {
  const flag = 'DEVOPS_AGENT_TEAMS'
  const saved = process.env[flag]
  delete process.env[flag]
  t.after(() => {
    if (saved === undefined) delete process.env[flag]
    else process.env[flag] = saved
  })
  const fixture = planned()
  const teams = fixture.board.allocations[fixture.sprint].teams
  const extra = { team: 'team-ffffff', lead: 'agent-ffffff', goals: [] }
  const padded = [...teams]
  while (padded.length < MAX_TEAMMATES) {
    padded.push({ ...extra, team: `team-ffff0${padded.length}` })
  }
  padded.push(extra)
  const seat = fixture.known[0]
  const goal = Object.keys(fixture.board.goals)[0]
  const made = assignWork(fixture.board, {
    goal, job: 'coder', agent: seat.agent, team: seat.team, description: 'coder',
    by: 'orchestration', at: AT, mint: fixture.mint,
  })
  made.board.assignments[made.id].team = extra.team
  const board = {
    ...made.board,
    allocations: { [fixture.sprint]: { teams: padded } },
  }
  const capped = { ...fixture, board }
  const input = { task_id: '2', task_subject: `${made.id} coder` }
  assert.equal(gate(capped, 'TaskCreated', input), undefined, 'agent teams are off')
  process.env[flag] = '1'
  assert.match(gate(capped, 'TaskCreated', input), /waits past the teammate cap/)
})

test('the team gate keeps a teammate working while a seat holds accepted work', () => {
  const fixture = planned()
  const team = plan(fixture).teammates[0]
  const seat = fixture.known.find(each => each.team === team.team)
  const goal = Object.keys(fixture.board.goals)[0]
  const made = assignWork(fixture.board, {
    goal, job: 'coder', agent: seat.agent, team: team.team, description: 'coder',
    by: 'orchestration', at: AT, mint: fixture.mint,
  })
  fixture.board = made.board
  fixture.board.assignments[made.id].state = 'accepted'
  const kept = gate(fixture, 'TeammateIdle', { teammate_name: team.name })
  assert.match(kept, new RegExp(`still holds accepted work: ${made.id}`))
})

test('autopilot.md keeps no team inside a team and lets a teammate start subagents', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const skill = fs.readFileSync(
    path.join(root, 'skills/devops-multi-agent-team/references/autopilot.md'), 'utf8')
  assert.match(skill, /no team inside a team/)
  assert.match(skill, /starts one subagent per role or seat/)
  assert.doesNotMatch(skill, /no nested teams/)
  assert.match(skill, /A teammate can start subagents/)
})

test('the team gate keeps an idle teammate working while the duty plan has work for it', () => {
  const fixture = planned()
  const [duty] = dutyPlan(fixture.board, undefined, { known: fixture.known })
  const seat = fixture.known.find(each => each.agent === duty.seat)
  const name = teamTeammateName(seat.team)
  const kept = gate(fixture, 'TeammateIdle', { teammate_name: name })
  assert.match(kept, new RegExp(`is idle while ${duty.goal} needs ${duty.job} work`))
  const done = { ...fixture, loop: { ...fixture.loop, state: 'satisfied' } }
  assert.equal(gate(done, 'TeammateIdle', { teammate_name: name }), undefined)
})
