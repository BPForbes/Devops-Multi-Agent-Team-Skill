import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { emptyBoard } from './devops-board.mjs'
import { concernsOf, setConcern } from './devops-concerns.mjs'
import { contextOf, holdsRole, verbOf } from './devops-permissions.mjs'
import { isBranchName, setChoice } from './devops-publication.mjs'
import { knownSeats } from './devops-seats.mjs'
import { withLock } from './devops-store.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'review-'))

test('a goal named like an inherited key is not a goal', () => {
  const board = emptyBoard()
  for (const goal of ['__proto__', 'constructor', 'toString']) {
    assert.throws(() => setConcern(board, { goal, kind: 'found', branch: 'b', at: 't', by: 'o' }),
      /unknown goal/)
    assert.throws(() => concernsOf(board, goal), /unknown goal/)
  }
  assert.equal(Object.prototype.concerns, undefined)
})

test('a branch name with @{ is refused whatever the checkout history', () => {
  assert.equal(isBranchName('@{-1}'), false)
  assert.equal(isBranchName('side/fix'), true)
})

test('setChoice replaces a key that holds duplicate local values', async () => {
  const dest = tmp()
  const { execFileSync } = await import('node:child_process')
  execFileSync('git', ['init', '-q'], { cwd: dest })
  execFileSync('git', ['config', '--add', 'devops.closure', 'all'], { cwd: dest })
  execFileSync('git', ['config', '--add', 'devops.closure', 'all-but-risky'], { cwd: dest })
  setChoice(dest, { key: 'devops.closure', choices: ['all', 'bugs-evidenced'], label: 'level' },
    'bugs-evidenced')
  const stored = execFileSync('git', ['config', '--local', '--get-all', 'devops.closure'],
    { cwd: dest, encoding: 'utf8' })
  assert.equal(stored.trim(), 'bugs-evidenced')
})

test('a lock holder never removes a lock another holder created', () => {
  const file = path.join(tmp(), 'state.json')
  withLock(file, () => {
    fs.writeFileSync(`${file}.lock`, JSON.stringify({ pid: 1, at: Date.now(), id: 'other' }))
  })
  assert.equal(fs.existsSync(`${file}.lock`), true, "the other holder's lock stays")
})

test('knownSeats answers when the teams path is a file instead of a directory', () => {
  const dest = tmp()
  fs.mkdirSync(path.join(dest, '.devops'))
  fs.writeFileSync(path.join(dest, '.devops/teams'), 'not a directory')
  const found = knownSeats(dest, emptyBoard())
  assert.deepEqual(found.seats, [])
  assert.equal(found.skipped.length, 1)
})

test('a goal that conflicts with the thread it comments on is refused', () => {
  const board = emptyBoard()
  board.threads = { 't-1': { goal: 'goal-bbbbbb' } }
  assert.throws(() => contextOf(board, 'work_comment', { thread: 't-1', goal: 'goal-aaaaaa' }),
    /belongs to goal-bbbbbb/)
  assert.equal(contextOf(board, 'work_comment', { thread: 't-1' }).goal, 'goal-bbbbbb')
})

test('work_accept and work_complete authorize the row they change, named by id', () => {
  const input = { id: 'work-bbbbbb', work: 'work-aaaaaa', agent: 'agent-111111' }
  assert.equal(contextOf(emptyBoard(), 'work_accept', input).work, 'work-bbbbbb')
  assert.equal(contextOf(emptyBoard(), 'work_complete', input).work, 'work-bbbbbb')
  assert.equal(contextOf(emptyBoard(), 'work_decide', input).work, 'work-aaaaaa')
  assert.ok(verbOf('work_accept', input))
})

test('the judging check passes the allowance for the row team on to mayJudge', () => {
  const board = { ...emptyBoard(), seatRoles: {}, exceptions: [] }
  board.goals['goal-aaaaaa'] = { title: 't', state: 'review', authors: ['team-000001'] }
  board.assignments['work-000001'] = {
    goal: 'goal-aaaaaa', job: 'qa', agent: 'agent-000001', team: 'team-000001', state: 'accepted',
  }
  board.seatRoles['agent-000001'] = { current: 'qa', primary: 'qa', history: [] }
  board.exceptions = [{ goal: 'goal-aaaaaa', team: 'team-000001', at: 't' }]
  const seen = []
  const spy = (...call) => { seen.push(call.at(-1)); return true }
  assert.equal(holdsRole(board, 'agent-000001', 'qa', { mayJudge: spy }), true)
  assert.deepEqual(seen.at(-1), { exempt: true, team: 'team-000001' })
  board.exceptions = []
  holdsRole(board, 'agent-000001', 'qa', { mayJudge: spy })
  assert.deepEqual(seen.at(-1), { exempt: false, team: 'team-000001' })
})
