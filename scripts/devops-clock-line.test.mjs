import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

import { ORCHESTRATION, call, makeProject } from './devops-acceptance-fixture.mjs'
import { clockLine } from './devops-clock.mjs'
import { clockNow } from './devops-orchestrate.mjs'

const SCRIPT = new URL('./devops-clock-line.mjs', import.meta.url).pathname

const lineOf = dest => execFileSync('node', [SCRIPT, '--dest', dest], { encoding: 'utf8' })

test('the hook line equals clockLine of the clock_status view and lists every due id', () => {
  const { dest } = makeProject()
  call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  const view = clockNow(dest)
  assert.ok(view.due.length > 1, 'both plannings are due')
  const line = lineOf(dest).trim()
  assert.equal(line, clockLine(view))
  for (const meeting of view.due) assert.ok(line.includes(meeting.id), meeting.id)
})

test('the hook line prints nothing before the clock starts', () => {
  const { dest } = makeProject()
  assert.equal(lineOf(dest), '')
})
