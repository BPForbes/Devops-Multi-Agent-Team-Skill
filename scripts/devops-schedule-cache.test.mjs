// S-08: schedule-due reuses its rows until a state file changes.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  ORCHESTRATION, SEAT, TEAM, call, makeProject, personCall,
} from './devops-acceptance-fixture.mjs'
import { CLOCK_FILE } from './devops-clock.mjs'
import { dueState, teamFile } from './devops-orchestrate.mjs'

/** Rewrites a file in place, as another writer might, and puts its times back. */
function rewrite(file, change) {
  const { atime, mtime } = fs.statSync(file)
  fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8')))
  fs.utimesSync(file, atime, mtime)
}

test('S-08: a repeat lookup reuses the rows; a write by a word rebuilds them', () => {
  const { dest } = makeProject()
  call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  const first = call(dest, 'schedule-due', SEAT.lead)
  const state = dueState(dest)
  assert.deepEqual(call(dest, 'schedule-due', SEAT.lead), first)
  assert.equal(dueState(dest), state, 'unchanged files reuse the same rows')
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test' })
  assert.notEqual(dueState(dest), state, 'a write builds them again')
  assert.ok(first.attend.length > 0)
  assert.deepEqual(call(dest, 'schedule-due', SEAT.lead).attend, [])
})

test('S-08: an outside write of the same size and time is still seen', () => {
  const { dest } = makeProject()
  call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  const before = dueState(dest)
  rewrite(path.join(dest, CLOCK_FILE), text => text.replace('"now": 0', '"now": 1'))
  const after = dueState(dest)
  assert.equal(after.clock.now, 1)
  assert.notEqual(after, before)
  const file = teamFile(dest, TEAM)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ members: [] }))
  assert.notEqual(dueState(dest), after, 'a new team file counts too')
})

test('S-08: changing an answer does not change the next one', () => {
  const { dest } = makeProject()
  call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  const answer = call(dest, 'schedule-due', SEAT.lead)
  const copy = structuredClone(answer)
  answer.attend[0].users.length = 0
  assert.deepEqual(call(dest, 'schedule-due', SEAT.lead), copy)
})
