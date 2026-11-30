import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  MAX_TEAMMATES, allocateAutopilot, draftAutopilot, teamPlan,
} from './devops-autopilot.mjs'
import { assignWork, emptyBoard } from './devops-board.mjs'
import { roleBalance } from './devops-duty.mjs'
import { buildMindMap } from './devops-mindmap.mjs'
import { roleEntry } from './devops-roles.mjs'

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
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dmat-team-plan-')))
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

test('with agent teams off the plan is the subagent launch list', () => {
  const fixture = allocated()
  const out = teamPlan(fixture.board, fixture.loop, { launch: fixture.launch })
  assert.deepEqual(out, { mode: 'subagents', ...fixture.launch })
  assert.deepEqual(Object.keys(out).sort(),
    ['ba', 'briefs', 'mode', 'retired', 'seats', 'sprint'])
})
