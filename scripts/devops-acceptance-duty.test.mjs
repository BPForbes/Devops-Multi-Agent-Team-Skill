// Acceptance: idle seats, temporary work, independence, parallel writers.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { completeWork } from './devops-board.mjs'
import {
  GOAL, GOAL_B, GOAL_C, ORCHESTRATION, SEAT, call, makeProject, patchGoal, readBoard, refuses,
} from './devops-acceptance-fixture.mjs'
import { boardChange } from './devops-orchestrate.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const run = promisify(execFile)
const WRITERS = 6
const AT = '2026-01-02T00:00:00.000Z'
const NOT_ORCHESTRATION = ['lead', 'coder', 'ba', 'qa', 'reviewer', 'security', 'idle', 'outsider']
const JUDGING = ['reviewer', 'qa', 'security']

const rowsOf = (dest, seat) => Object.values(readBoard(dest).assignments)
  .filter(row => row.agent === seat)
const openRows = (dest, seat) => rowsOf(dest, seat)
  .filter(row => ['assigned', 'accepted', 'held'].includes(row.state))
const loan = (out, seat) => out.assigned.find(a => a.seat === seat)

test('duty lists idle seats; without assign it changes nothing', () => {
  const { dest } = makeProject()
  const before = JSON.stringify(readBoard(dest))
  const view = call(dest, 'duty', ORCHESTRATION, {})
  assert.ok(view.idle.includes(SEAT.idle))
  assert.ok(!view.idle.includes(SEAT.coder), 'a seat with open work is not idle')
  assert.deepEqual(view.assigned ?? [], [])
  assert.equal(JSON.stringify(readBoard(dest)), before)
})

test('with assign the idle seat gets exactly one temporary row and a marked role', () => {
  const { dest } = makeProject()
  const mine = loan(call(dest, 'duty', ORCHESTRATION, { assign: true }), SEAT.idle)
  assert.ok(mine, 'the idle seat got work')
  assert.equal(mine.temporary, true)
  assert.equal(openRows(dest, SEAT.idle).length, 1)
  const role = readBoard(dest).seatRoles[SEAT.idle]
  assert.equal(role.primary, 'researcher')
  assert.equal(role.temporary.work, mine.work)
  assert.equal(role.temporary.from, 'researcher')
  assert.equal(role.history.at(-1).temporary, true, 'the loan is in the seat history')
})

test('a second duty run gives a seat that holds a loan no second one', () => {
  const { dest } = makeProject()
  call(dest, 'duty', ORCHESTRATION, { assign: true })
  const again = call(dest, 'duty', ORCHESTRATION, { assign: true })
  assert.equal(loan(again, SEAT.idle), undefined)
  assert.equal(openRows(dest, SEAT.idle).length, 1)
})

test('finishing the loan returns the seat to the role it came from', async () => {
  const { dest } = makeProject()
  const mine = loan(call(dest, 'duty', ORCHESTRATION, { assign: true }), SEAT.idle)
  const { finishTemporary } = await import('./devops-duty.mjs')
  boardChange(dest, board => {
    board.assignments[mine.work].state = 'accepted'
    return { board: finishTemporary(board, { seat: SEAT.idle, work: mine.work, at: AT }) }
  })
  const role = readBoard(dest).seatRoles[SEAT.idle]
  assert.equal(role.current, 'researcher')
  assert.equal(role.temporary, undefined)
  assert.equal(role.history.at(-1).to, 'researcher')
})

test('a seat that coded a goal is never lent to judge it', () => {
  const { dest, work } = makeProject()
  boardChange(dest, board => ({
    board: completeWork(board, { id: work.other, agent: SEAT.coder3, at: AT }),
  }))
  const authored = { authors: ['team-000001'], author_agents: [SEAT.coder3] }
  patchGoal(dest, GOAL_B, { state: 'review', ...authored })
  call(dest, 'duty', ORCHESTRATION, { assign: true })
  for (const row of rowsOf(dest, SEAT.coder3).filter(r => r.goal === GOAL_B)) {
    assert.ok(!JUDGING.includes(row.job), `${row.job} on its own goal`)
  }
})

/** Puts the idle seat's finished research on GOAL_C: a seat never judges a goal it was given. */
const researchedElsewhere = dest => boardChange(dest, board => {
  Object.values(board.assignments).find(row => row.agent === SEAT.idle).goal = GOAL_C
  return { board }
})

test('a seat that researched a goal is never lent to judge it', () => {
  const { dest } = makeProject()
  patchGoal(dest, GOAL, { state: 'done' })
  patchGoal(dest, GOAL_C, { state: 'done' })
  patchGoal(dest, GOAL_B, { state: 'review', authors: ['team-000001'], author_agents: [] })
  call(dest, 'duty', ORCHESTRATION, { assign: true })
  const taken = rowsOf(dest, SEAT.idle).filter(row => row.goal === GOAL_B)
  assert.deepEqual(taken.map(row => row.job), ['researcher'])
})

test('an independent idle seat may judge the goal another team authored', () => {
  const { dest } = makeProject()
  patchGoal(dest, GOAL, { state: 'done' })
  patchGoal(dest, GOAL_C, { state: 'done' })
  const authored = { authors: ['team-000001'], author_agents: [SEAT.coder3] }
  patchGoal(dest, GOAL_B, { state: 'review', ...authored })
  researchedElsewhere(dest)
  const mine = loan(call(dest, 'duty', ORCHESTRATION, { assign: true }), SEAT.idle)
  const row = readBoard(dest).assignments[mine.work]
  assert.deepEqual([row.goal, row.job], [GOAL_B, 'reviewer'])
})

test('a seat on the authoring team is not lent to judge the goal', () => {
  const { dest } = makeProject()
  patchGoal(dest, GOAL_B, { state: 'review', authors: ['team-000002'], author_agents: [SEAT.idle] })
  const out = call(dest, 'duty', ORCHESTRATION, { assign: true })
  const taken = rowsOf(dest, SEAT.idle).filter(r => r.goal === GOAL_B && r.state !== 'done')
  assert.deepEqual(taken.map(r => r.job).filter(job => JUDGING.includes(job)), [])
  assert.ok(out.assigned.every(a => a.temporary === true))
})

test('only orchestration runs duty, with or without assign', () => {
  const { dest } = makeProject()
  const before = JSON.stringify(readBoard(dest).assignments)
  for (const who of [...NOT_ORCHESTRATION.map(role => SEAT[role]), undefined]) {
    refuses(() => call(dest, 'duty', who, { assign: true }))
    refuses(() => call(dest, 'duty', who, {}))
  }
  assert.equal(JSON.stringify(readBoard(dest).assignments), before, 'no row was created')
})

test('a seat cannot lend itself by naming a goal or seat in the input', () => {
  const { dest } = makeProject()
  refuses(() => call(dest, 'duty', SEAT.idle, { assign: true, seat: SEAT.idle, goal: GOAL }))
})

test('a spoofed agent field in the input does not make a seat the owner of work', () => {
  const { dest, work } = makeProject()
  refuses(() => call(dest, 'hours', SEAT.outsider, {
    work: work.main, hours: 1, agent: SEAT.coder, as: SEAT.coder, by: SEAT.coder,
  }))
})

async function writer(dest, work) {
  const module = JSON.stringify(path.join(HERE, 'devops-orchestrate.mjs'))
  const code = `import { runWord } from ${module}
    runWord(${JSON.stringify(dest)}, 'hours', { caller: ${JSON.stringify(SEAT.coder)},
      work: ${JSON.stringify(work)}, hours: 1 })`
  return run('node', ['--input-type=module', '-e', code])
}

test('writers that start together through the store lock lose no hours', async () => {
  const { dest, work } = makeProject()
  const started = Array.from({ length: WRITERS }, () => writer(dest, work.main))
  await Promise.all(started)
  call(dest, 'hours', SEAT.coder, { work: work.main, hours: 1 })
  const entries = readBoard(dest).assignments[work.main].log
  assert.equal(entries.length, WRITERS + 1, 'no entry was lost to a race')
})

test('a status read leaves the goal untouched', () => {
  const { dest } = makeProject()
  const before = JSON.stringify(readBoard(dest).goals[GOAL])
  call(dest, 'status', undefined, { goal: GOAL })
  assert.equal(JSON.stringify(readBoard(dest).goals[GOAL]), before)
})
