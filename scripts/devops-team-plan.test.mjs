import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { tempDir } from './devops-test-tmp.mjs'
import {
  MAX_TEAMMATES, allocateAutopilot, draftAutopilot, teamPlan, teammateName,
} from './devops-autopilot.mjs'
import { assignWork, emptyBoard } from './devops-board.mjs'
import { dutyPlan, roleBalance } from './devops-duty.mjs'
import { buildMindMap } from './devops-mindmap.mjs'
import { leadBriefLine, roleEntry } from './devops-roles.mjs'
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

test('a team plan holds at most five teammates and defers the rest with their stage', () => {
  const fixture = allocated()
  const out = plan(fixture)
  assert.equal(out.mode, 'team')
  assert.equal(out.teammates.length, MAX_TEAMMATES)
  assert.ok(out.deferred.length > 0, 'two teams with judges need more than five')
  for (const entry of out.deferred) assert.equal(entry.stage, roleEntry(entry.role).flow.stage)
  assert.equal(plan(fixture, { cap: 9 }).teammates.length, MAX_TEAMMATES, 'the cap never rises')
  assert.equal(plan(fixture, { cap: 2 }).teammates.length, 2)
})

/** Gives `job` work on the first `count` goals to the first seat of `team` holding it. */
function judgeAll(fixture, { job, team, count }) {
  const seat = fixture.known.find(each => each.team === team && each.roles.includes(job))
  let { board } = fixture
  const ids = []
  for (const goal of Object.keys(board.goals).slice(0, count)) {
    const made = assignWork(board, {
      goal, job, agent: seat.agent, team, description: job, by: 'orchestration', at: AT,
      mint: fixture.mint,
    })
    board = made.board
    ids.push(made.id)
  }
  return { ...fixture, board, ids }
}

const teamOf = (fixture, role) => fixture.known.find(seat => seat.roles.includes(role)).team

test('the role whose stage a goal is in comes first, then the largest demand gap', () => {
  const fixture = allocated()
  const [first, second] = fixture.board.allocations[fixture.sprint].teams.map(row => row.team)
  const extra = { agent: 'agent-0c0c0c', team: first, teams: [first], roles: ['coder'] }
  const known = [...fixture.known, { ...extra, lead: false }]
  const out = teamPlan(fixture.board, fixture.loop, { known, enabled: true, cap: 3 })
  assert.deepEqual(out.teammates.map(each => each.role), ['researcher', 'researcher', 'coder'],
    'backlog goals call researchers before any demand')
  assert.equal(out.teammates[2].team, second, 'the coder short of a seat comes first')
  assert.deepEqual(out.deferred[0], { team: first, role: 'coder', stage: 'implement' })
  const gaps = roleBalance(fixture.board, { known })
  const gapOf = team => gaps.find(entry => entry.team === team && entry.role === 'coder').gap
  assert.ok(gapOf(second) > gapOf(first))
})

test('each teammate is named, typed and briefed from the role registry', () => {
  const fixture = allocated()
  const coder = plan(fixture).teammates.find(each => each.role === 'coder')
  const short = coder.team.replace('team-', '')
  assert.equal(coder.name, `coder-${short}`)
  assert.deepEqual(coder.type, {
    plugin: 'devops-multi-agent-team:devops-coder', installed: 'devops-coder',
  })
  assert.deepEqual(coder.env, { DEVOPS_SEAT: coder.seat, DEVOPS_TEAM: coder.team })
  const { sprint } = roleEntry('coder')
  assert.match(coder.prompt, new RegExp(`Meetings: ${sprint.meetings.join(', ')}\\.`))
  for (const kind of [...sprint.handoffs.sends, ...sprint.handoffs.receives]) {
    assert.ok(coder.prompt.includes(kind), `the brief names the ${kind} handoff`)
  }
  assert.match(coder.prompt, /Goals: goal-[0-9a-f]{6} \(/)
})

test('only a lead teammate is pointed at the team lead brief', () => {
  const fixture = allocated()
  const team = teamOf(fixture, 'coder')
  const members = fixture.known.filter(seat => seat.team !== team || seat.lead)
  const out = plan({ ...fixture, known: members })
  const lead = out.teammates.find(each => each.team === team && each.role === 'coder')
  assert.ok(members.find(seat => seat.agent === lead.seat).lead, 'the lead holds the coder seat')
  assert.ok(lead.prompt.endsWith(`\n${leadBriefLine(team)}`))
  const others = plan(fixture).teammates.filter(each => !fixture.known
    .find(seat => seat.agent === each.seat)?.lead)
  assert.ok(others.length > 0)
  for (const each of others) assert.equal(each.prompt.includes('devops_brief role'), false)
  assert.ok(out.teammates.every(each => each.role !== 'team-lead'), 'the brief is not a role')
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
})

test('the team gate rolls back a task for a role no teammate holds', (t) => {
  const flag = 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS'
  const saved = process.env[flag]
  delete process.env[flag]
  t.after(() => {
    if (saved === undefined) delete process.env[flag]
    else process.env[flag] = saved
  })
  const busy = judgeAll(planned(), { job: 'security', team: teamOf(planned(), 'security') })
  const judged = judgeAll(busy, { job: 'qa', team: teamOf(busy, 'qa'), count: 1 })
  const { deferred } = plan(judged)
  assert.ok(deferred.some(entry => entry.role === 'qa'), 'five larger needs push QA out')
  const work = judged.ids[0]
  const input = { task_id: '2', task_subject: `${work} qa` }
  assert.equal(gate(judged, 'TaskCreated', input), undefined, 'agent teams are off')
  process.env[flag] = '1'
  const refused = gate(judged, 'TaskCreated', input)
  assert.match(refused, /no teammate in this sprint's team plan holds qa on team-/)
  const security = busy.ids[0]
  assert.equal(gate(judged, 'TaskCreated', { task_subject: `${security} scan` }), undefined)
})

test('the team gate keeps a teammate working while it holds accepted work', () => {
  const fixture = planned()
  const coder = plan(fixture).teammates.find(each => each.role === 'coder')
  const row = Object.entries(fixture.board.assignments)
    .find(([, each]) => each.agent === coder.seat)
  assert.equal(gate(fixture, 'TeammateIdle', { teammate_name: coder.name }), undefined)
  fixture.board.assignments[row[0]].state = 'accepted'
  const kept = gate(fixture, 'TeammateIdle', { teammate_name: coder.name })
  assert.match(kept, new RegExp(`still holds accepted work: ${row[0]}`))
})

test('autopilot.md keeps no team inside a team and lets a teammate start subagents', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const skill = fs.readFileSync(path.join(root, 'skills/devops-multi-agent-team/references/autopilot.md'), 'utf8')
  const note = fs.readFileSync(path.join(root, 'docs/epic12-nesting.md'), 'utf8')
  assert.match(skill, /no team inside a team/)
  assert.match(skill, /starts one subagent per role or seat/)
  assert.doesNotMatch(skill, /no nested teams/)
  assert.match(note, /A teammate can start subagents/)
  assert.match(note, /Bailey confirmed this on 2026-12-16/)
})

test('the team gate keeps an idle teammate working while the duty plan has work for it', () => {
  const fixture = planned()
  const [duty] = dutyPlan(fixture.board, undefined, { known: fixture.known })
  const seat = fixture.known.find(each => each.agent === duty.seat)
  const name = teammateName(seat.roles[0], seat.team)
  const kept = gate(fixture, 'TeammateIdle', { teammate_name: name })
  assert.match(kept, new RegExp(`is idle while ${duty.goal} needs ${duty.job} work`))
  const done = { ...fixture, loop: { ...fixture.loop, state: 'satisfied' } }
  assert.equal(gate(done, 'TeammateIdle', { teammate_name: name }), undefined)
})
