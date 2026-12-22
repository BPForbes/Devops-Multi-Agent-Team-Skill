// S-23: a seat that only reasons is not idle while its turn is open.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { SEAT, makeProject, personCall } from '../scripts/devops-acceptance-fixture.mjs'
import { THINKING_TICKS, advance, initialClock, report, setTurn } from '../scripts/devops-clock.mjs'
import { STALL_TICKS } from '../scripts/devops-meetings.mjs'
import { readClock } from '../scripts/devops-orchestrate.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..')
const { hooks } = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'))

/** Runs every hooks.json command of `event` as the host does. */
function fire(dest, event, extra = {}) {
  const env = { PATH: process.env.PATH, DEVOPS_SEAT: SEAT.coder, CLAUDE_PLUGIN_ROOT: ROOT }
  const input = JSON.stringify({ cwd: dest, hook_event_name: event, ...extra })
  for (const { command } of hooks[event].flatMap(group => group.hooks)) {
    const out = spawnSync(command, { shell: true, input, env, encoding: 'utf8' })
    assert.deepEqual([out.status, out.stdout], [0, ''], out.stderr)
  }
}

const turnsOf = dest => readClock(dest).agents[SEAT.coder]?.turns

test('the turn hooks open and close a bound seat turn, one per subagent', () => {
  const { dest } = makeProject()
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  const sub = { agent_id: 'sub-1' }
  fire(dest, 'UserPromptSubmit')
  fire(dest, 'SubagentStart', sub)
  fire(dest, 'SubagentStop', sub)
  assert.deepEqual(turnsOf(dest), ['main'], 'a subagent ending leaves the session turn open')
  fire(dest, 'Stop')
  assert.equal(turnsOf(dest), undefined)
  for (const end of ['StopFailure', 'SessionEnd']) {
    fire(dest, 'UserPromptSubmit')
    fire(dest, end)
    assert.equal(turnsOf(dest), undefined, end)
  }
})

/** The seats listed when a peer works `ticks` ticks past a silent seat. */
function delayedAfter(ticks, open) {
  let state = initialClock()
  if (open) state = setTurn(state, 'agent-aaaaaa', { key: 'main', open })
  const work = { seat: 'agent-bbbbbb', work: 'work-bbbbbb', ticks, teams: [] }
  state = report(state, work).state
  const working = ['agent-aaaaaa', 'agent-bbbbbb']
  return advance(state, { teams: [], working }).delayed.map(row => row.seat)
}

test('an open turn is not idle, up to a bound', () => {
  assert.deepEqual(delayedAfter(STALL_TICKS, false), ['agent-aaaaaa'])
  assert.deepEqual(delayedAfter(THINKING_TICKS - 2, true), [])
  assert.deepEqual(delayedAfter(THINKING_TICKS + 1, true), ['agent-aaaaaa'])
})
