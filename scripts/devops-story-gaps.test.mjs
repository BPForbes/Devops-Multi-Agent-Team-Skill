// Story criteria checked end to end: S-16, S-31, S-55, S-58 and S-60.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { BOARD_FILE } from './devops-board.mjs'
import { CLOCK_FILE, initialClock } from './devops-clock.mjs'
import { DASHBOARD_FILE } from './devops-dashboard.mjs'
import { meetingBrief } from './devops-brief.mjs'
import { runWord, stampClosedWork } from './devops-orchestrate.mjs'
import { roleEntry } from './devops-roles.mjs'
import { spentTicks } from './devops-run-budget.mjs'
import { tempDir } from './devops-test-tmp.mjs'
import { boxOf, goalBudget, mvtPoint } from './math-engine/index.mjs'

const CODER = 'agent-0a0a0a'
const BA = 'agent-0d0d0d'
const TEAM = 'team-1a2b3c'
const GOAL = 'goal-3c9e41'

function put(dest, rel, value) {
  fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true })
  fs.writeFileSync(path.join(dest, rel), JSON.stringify(value))
}

const readJson = (dest, rel) => JSON.parse(fs.readFileSync(path.join(dest, rel), 'utf8'))

const goals = { [GOAL]: { title: 'Slugs', state: 'in_progress', history: [] } }
const row = agent => ({ goal: GOAL, agent, job: 'coder', state: 'accepted', team: TEAM })

test('S-31: two seats working one goal at the same time spend the elapsed ticks once', () => {
  const dest = tempDir('gaps-')
  put(dest, BOARD_FILE, { goals,
    assignments: { 'work-000001': row(CODER), 'work-000002': row(BA) } })
  const item = (seat, first, last) => ({
    seat, start: first, end: last, ticks: last - first + 1, spans: [[first, last]],
  })
  put(dest, CLOCK_FILE, { ...initialClock(), now: 8,
    items: { 'work-000001': item(CODER, 0, 3), 'work-000002': item(BA, 2, 5) } })
  stampClosedWork(dest, 'work-000001')
  stampClosedWork(dest, 'work-000002')
  assert.equal(spentTicks(readJson(dest, BOARD_FILE), [GOAL]), 6)
})

test('S-55: a consult tells the asking seat to consult the stored model itself', () => {
  assert.equal(roleEntry('advisor'), undefined, 'no advisor seat: seats consult')
  const dest = tempDir('gaps-')
  put(dest, BOARD_FILE, { goals, assignments: { 'work-000001': row(CODER) } })
  put(dest, '.devops/blockers.json', { blockers: { 'blocker-000001': {
    id: 'blocker-000001', item: 'work-000001', by: CODER, state: 'raised', reason: 'stuck',
    pair: [CODER, BA],
    research: { solutions: [{ id: 's1', source: 'documents', text: 'x', result: 'failed' }] },
  } } })
  const asked = runWord(dest, 'blocker-consult', { caller: CODER, work: 'work-000001' })
  assert.match(asked.next, /consult the advisor yourself .*`\/advisor opus`/)
  assert.match(asked.next, /Y1 to Yn, never a replacement solution/)
})

test('S-58: a parked question is listed as waiting for the client on the dashboard', () => {
  const dest = tempDir('gaps-')
  put(dest, BOARD_FILE, { goals: {} })
  put(dest, '.devops/loop.json', { state: 'running', ba: BA, limit: null, reworkLimit: 3,
    sprints: ['sprint-000001'], reports: {}, carry: {}, scopes: {}, deferred: [], pause: null,
    waivers: {} })
  put(dest, '.devops/blockers.json', { blockers: { 'blocker-000001': {
    id: 'blocker-000001', item: 'work-000001', by: CODER, state: 'raised', reason: 'scope',
  } } })
  runWord(dest, 'blocker-concern', { caller: BA, work: 'work-000001' })
  runWord(dest, 'blocker-park', { caller: BA, work: 'work-000001', question: 'ship scope A?' })
  const text = fs.readFileSync(path.join(dest, DASHBOARD_FILE), 'utf8')
  const waiting = text.split('### Waiting for the client')[1].split('###')[0]
  assert.match(waiting, /blocker-000001 \(work-000001\): ship scope A\?/)
})

const WHERE = { kind: 'daily', sprint: 'sprint-000001', team: TEAM }
const budget = { unit: 'points', amount: 10, low: 8, likely: 10, high: 12 }
const sprintBoard = {
  goals, sprints: { 'sprint-000001': { status: 'open' } },
  allocations: { 'sprint-000001': { teams: [{ team: TEAM, goals: [GOAL] }] } },
  assignments: { 'work-000001': { ...row(CODER), budget } },
}

const finishAt = (ticks, position = { day: 9, tick: 1 }) => meetingBrief(sprintBoard, {
  ...WHERE, position, seats: [{ agent: CODER, role: 'coder' }],
  onClock: { 'work-000001': { ticks } },
}).finish

test('S-60: ticks logged on an open item come off its expected points left', () => {
  const [none, half, done, over] = [0, 40, 80, 800].map(ticks => finishAt(ticks))
  assert.ok(half.z > none.z && done.z > half.z, `${none.z} ${half.z} ${done.z}`)
  assert.equal(over.z, done.z, 'points left never go below zero')
  const noClock = finishAt(40, {})
  assert.equal(noClock?.z ?? null, finishAt(0, {})?.z ?? null)
})

test('S-16: a flat range is its own budget, with finite figures', () => {
  const flat = { low: 5, likely: 5, high: 5 }
  const out = goalBudget(flat)
  assert.equal(out.budget, 5)
  assert.equal(out.buffer_limit, 5)
  assert.ok(Object.values(out).every(Number.isFinite), JSON.stringify(out))
  assert.equal(mvtPoint(0, 5, boxOf(flat)).c, 5, 'the chance jumps at the flat value')
})

test('S-16: the planning brief takes a goal estimated low = likely = high', () => {
  const board = structuredClone(sprintBoard)
  board.goals[GOAL].points = 5
  board.meetings = { 'meeting-000001': {
    kind: 'planning', sprint: 'sprint-000001', team: TEAM, state: 'held',
    record: { estimates: [{ goal: GOAL, low: 5, likely: 5, high: 5 }] },
  } }
  const brief = meetingBrief(board, { ...WHERE, kind: 'planning' })
  const [candidate] = brief.goals
  assert.equal(candidate.buffer_limit, 5)
  assert.equal(candidate.mvt_point, null)
  assert.ok(Number.isFinite(candidate.efficiency))
})
