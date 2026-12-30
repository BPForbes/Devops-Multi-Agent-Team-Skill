// S-20, S-21 and S-23 through the running paths: the server and the hooks.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  OTHER_TEAM, SEAT, TEAM, call, makeProject, personCall, readBoard,
} from '../scripts/devops-acceptance-fixture.mjs'
import { closedItems, stampActual } from '../scripts/devops-calibration.mjs'
import { closeItem, initialClock, itemView, meetingId, report } from '../scripts/devops-clock.mjs'
import { readClock } from '../scripts/devops-orchestrate.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SERVER = path.join(HERE, 'server.mjs')
const EFFORT = path.join(HERE, '..', 'scripts', 'devops-effort.mjs')
const HOOKS = path.join(HERE, '..', 'hooks', 'hooks.json')

/** One tool call on a fresh server bound to `seat`. */
function toolCall(dest, seat, { name, args }) {
  const env = { PATH: process.env.PATH, DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: seat }
  const child = spawn(process.execPath, [SERVER], { cwd: dest, env })
  const send = message => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  return new Promise(resolve => {
    let buffer = ''
    child.stdout.on('data', chunk => {
      buffer += chunk
      const reply = buffer.split('\n').slice(0, -1).map(JSON.parse).find(m => m.id === 2)
      if (reply === undefined) return
      child.kill()
      resolve(reply.result)
    })
    const info = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't' } }
    send({ id: 1, method: 'initialize', params: info })
    send({ id: 2, method: 'tools/call', params: { name, arguments: { dest, ...args } } })
  })
}

/** A seeded project whose clock is past planning, so work can be reported. */
function started() {
  const made = makeProject()
  personCall(made.dest, 'clock-waive', { meeting: 'due', reason: 'test sprint' })
  for (const team of [TEAM, OTHER_TEAM]) {
    const meeting = meetingId(1, { day: 1, tick: 5, kind: 'planning', team })
    personCall(made.dest, 'clock-waive', { meeting, reason: 'test sprint' })
  }
  return made
}

const complete = (dest, work) =>
  toolCall(dest, SEAT.coder, { name: 'work_complete', args: { id: work, agent: SEAT.coder } })
const actualOf = (dest, work) => readBoard(dest).assignments[work].actual

test('work_complete closes the clock item and stamps its ticks, adding none', async () => {
  const { dest, work } = started()
  call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 3 })
  assert.equal(actualOf(dest, work.main), undefined, 'no done report, nothing stamped yet')
  const out = await complete(dest, work.main)
  assert.notEqual(out.isError, true, out.content[0].text)
  assert.equal(actualOf(dest, work.main).ticks, 3)
  assert.equal(readClock(dest).items[work.main].ticks, 3)
  call(dest, 'clock-report', SEAT.coder, { work: work.main, ticks: 2, done: true })
  assert.equal(actualOf(dest, work.main).ticks, 5, 'ticks reported after completion count')
  assert.equal(actualOf(dest, work.main).provisional, undefined, 'the done report is final')
})

test('completing work that never started on the clock records no ticks', async () => {
  const { dest, work } = started()
  const out = await complete(dest, work.main)
  assert.notEqual(out.isError, true, out.content[0].text)
  assert.equal(actualOf(dest, work.main), undefined)
  assert.equal(readClock(dest).items[work.main], undefined)
})

test('a provisional close keeps its end when the done report adds no tick', () => {
  const base = { teams: [], work: 'work-aaaaaa', seat: SEAT.coder }
  const open = report(initialClock(), { ...base, ticks: 2 }).state
  const closed = closeItem(open, 'work-aaaaaa')
  const done = report(closed, { ...base, ticks: 0, done: true }).state.items['work-aaaaaa']
  assert.deepEqual([done.end, done.provisional], [1, undefined])
  assert.equal(closeItem(initialClock(), 'work-aaaaaa').items['work-aaaaaa'], undefined)
})

/** A board with 8 closed items at 0.5 to 2 times likely, and one bare budget. */
function measuredBoard() {
  const item = ticks => itemView('w', { seat: SEAT.coder, start: 0, ticks, end: ticks })
  const budget = { unit: 'points', amount: 1 }
  const assignments = { bare: { goal: 'g', state: 'done', budget: { ...budget, amount: 4 } } }
  let board = { goals: {}, assignments }
  for (const [index, ticks] of [4, 4, 8, 8, 8, 8, 16, 16].entries()) {
    board.assignments[`w${index}`] = { goal: 'g', state: 'done', budget }
    board = stampActual(board, { work: `w${index}`, item: item(ticks) })
  }
  return { board, item }
}

test('a budget with no range is stamped with the measured multipliers once they exist', () => {
  const { board, item } = measuredBoard()
  assert.equal(closedItems(board).length, 8)
  const stamped = stampActual(board, { work: 'bare', item: item(32) })
  const { low, high, cold } = stamped.assignments.bare.actual.estimate
  assert.deepEqual([low, high, cold], [2, 8, true])
})

/** Runs a hooks.json command word as the host does, with `seat` bound. */
function hookRun(dest, seat) {
  const env = { PATH: process.env.PATH, ...(seat ? { DEVOPS_SEAT: seat } : {}) }
  const input = JSON.stringify({ cwd: dest, hook_event_name: 'PostToolUse', tool_name: 'Read' })
  return spawnSync(process.execPath, [EFFORT, 'alive'], { input, env, encoding: 'utf8' })
}

const markOf = (dest, seat) => readClock(dest).agents[seat]?.active

test('a bound seat renews its lease with a write tool, or any call seen by the hook', async () => {
  const { dest, work } = started()
  call(dest, 'clock-report', SEAT.coder2, { work: work.second, ticks: 1 })
  assert.equal(markOf(dest, SEAT.qa), undefined)
  await toolCall(dest, SEAT.qa, { name: 'clock_status', args: {} })
  assert.equal(markOf(dest, SEAT.qa), undefined, 'a read-only tool writes nothing')
  const write = { name: 'clock_report', args: { idle: true, ticks: 1 } }
  const out = await toolCall(dest, SEAT.qa, write)
  assert.notEqual(out.isError, true, out.content[0].text)
  assert.equal(typeof markOf(dest, SEAT.qa), 'number', 'a write tool marks the bound seat')
  assert.equal(hookRun(dest, SEAT.security).status, 0)
  assert.equal(typeof markOf(dest, SEAT.security), 'number')
  const before = JSON.stringify(readClock(dest).agents)
  assert.equal(hookRun(dest).status, 0)
  assert.equal(JSON.stringify(readClock(dest).agents), before, 'no bound seat, no mark')
  const { hooks } = JSON.parse(fs.readFileSync(HOOKS, 'utf8'))
  assert.match(hooks.PostToolUse[0].hooks[0].command, /devops-effort\.mjs" alive$/)
})
