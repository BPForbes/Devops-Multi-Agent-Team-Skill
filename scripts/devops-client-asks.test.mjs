import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { askedIn } from './devops-client-asks.mjs'
import { runWord } from './devops-orchestrate.mjs'
import { BOARD_FILE } from './devops-board.mjs'
import { DASHBOARD_FILE } from './devops-dashboard.mjs'
import { LOOP_FILE } from './devops-loop.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const BA = 'agent-0a0a0a'
const CODER = 'agent-0b0b0b'
const SPRINT = 'sprint-000001'
const BLOCKERS = '.devops/blockers.json'

const put = (dest, file, value) => {
  fs.mkdirSync(path.join(dest, path.dirname(file)), { recursive: true })
  fs.writeFileSync(path.join(dest, file), JSON.stringify(value))
}

const deadlock = n => ({ id: `deadlock-00000${n}`, goal: `goal-00000${n}`, state: 'raised',
  team: 'team-00000a', reason: 'stuck', at: '2026-12-14T10:00:00Z', history: [] })
const blocker = n => ({ id: `blocker-00000${n}`, item: `work-00000${n}`, by: CODER,
  state: 'raised', reason: 'scope', concerns_client: true })
const report = { sprint: SPRINT, done: [], ba: null, client: null }

/** A project at the mid sprints level (3 asks) with one open sprint. */
function project() {
  const dest = tempDir('asks-')
  const goals = { 'goal-000001': { title: 'a', history: [] },
    'goal-000002': { title: 'b', history: [] } }
  put(dest, BOARD_FILE, { goals,
    deadlocks: { 'deadlock-000001': deadlock(1), 'deadlock-000002': deadlock(2) } })
  put(dest, LOOP_FILE, { state: 'running', ba: BA, limit: null, reworkLimit: 3,
    sprints: [SPRINT], reports: { [SPRINT]: report }, carry: {}, scopes: {}, deferred: [],
    pause: null, waivers: {} })
  put(dest, BLOCKERS, { blockers: {
    'blocker-000001': blocker(1), 'blocker-000002': blocker(2) } })
  return dest
}

const ask = (dest, n, question) => runWord(dest, 'deadlock-resolve',
  { caller: BA, id: `deadlock-00000${n}`, question })
const park = (dest, n, question) => runWord(dest, 'blocker-park',
  { caller: BA, work: `work-00000${n}`, question })
const counted = dest => runWord(dest, 'loop-status', {}).client_asks

test('S-58: deadlock and report asks count, and use up what a park may take', () => {
  const dest = project()
  ask(dest, 1, 'Keep the old key?')
  ask(dest, 2, 'Drop Node 18?')
  runWord(dest, 'loop-sign', { caller: BA, sprint: SPRINT, askClient: 'Ship it?' })
  assert.deepEqual(counted(dest), { sprint: SPRINT, used: 3, allowed: 3 })
  assert.throws(() => park(dest, 1, 'Which scope?'), /used its 3 client asks/)
  const shown = fs.readFileSync(path.join(dest, DASHBOARD_FILE), 'utf8')
  assert.match(shown, /Client asks in sprint-000001: 3 of 3\./)
})

test('S-58: a used up limit never blocks a deadlock question or a report ask', () => {
  const dest = project()
  for (const n of [1, 2]) park(dest, n, `question ${n}?`)
  ask(dest, 1, 'third?')
  ask(dest, 2, 'fourth?')
  runWord(dest, 'loop-sign', { caller: BA, sprint: SPRINT, askClient: 'fifth?' })
  const status = runWord(dest, 'loop-status', {})
  assert.equal(status.pause.question, 'fifth?')
  assert.deepEqual(status.client_asks, { sprint: SPRINT, used: 5, allowed: 3 })
})

test('S-58: the same words asked again or filed on another channel count once', () => {
  const dest = project()
  ask(dest, 1, 'Keep the old key?')
  ask(dest, 2, 'keep the  old key?')
  runWord(dest, 'loop-sign', { caller: BA, sprint: SPRINT, askClient: 'Keep the old key?' })
  park(dest, 1, 'Keep the old key?')
  assert.equal(counted(dest).used, 1)
})

test('S-58: a second question on one blocker counts beside its first', () => {
  const dest = project()
  park(dest, 1, 'first?')
  runWord(dest, 'blocker-answer', { work: 'work-000001', answer: 'yes' },
    { person: true })
  park(dest, 1, 'second?')
  assert.equal(counted(dest).used, 2)
})

test('S-58: an ask counts in its own sprint only', () => {
  const loop = { sprints: [SPRINT], reports: {
    [SPRINT]: { ba: { askClient: 'q?', asked_sprint: SPRINT } } } }
  assert.equal(askedIn({ loop }, SPRINT).size, 1)
  assert.equal(askedIn({ loop }, 'sprint-000002').size, 0)
})
