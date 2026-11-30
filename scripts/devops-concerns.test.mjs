import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { emptyBoard } from './devops-board.mjs'
import {
  CONCERN_LOG_CAPACITY, concernsOf, setConcern, writeConcern,
} from './devops-concerns.mjs'
import { commitOf, placeAt, treeOf } from './devops-publication.mjs'
import { bugIssue, recordMerged, recordPush } from './devops-scrum.mjs'

const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const GOAL = 'goal-aaaaaa'

function boardWithGoal() {
  const board = emptyBoard()
  board.goals[GOAL] = { title: 'x', history: [] }
  return board
}

test('a found and a fixed set are kept apart and each is overwritten', () => {
  const set = (board, more) => setConcern(board, { goal: GOAL, at: 1, ...more })
  let board = set(boardWithGoal(), { kind: 'found', branch: 'main', commit: A })
  board = set(board, { kind: 'fixed', branch: 'side/x', commit: B })
  board = set(board, { kind: 'fixed', branch: 'feat/y', commit: A, tree: B })
  const concerns = concernsOf(board, 'goal-aaaaaa')
  assert.deepEqual(concerns.found, { branch: 'main', commit: A })
  assert.deepEqual(concerns.fixed, { branch: 'feat/y', commit: A, tree: B })
})

test('every overwrite is in the log with what it replaced', () => {
  let board = boardWithGoal()
  const set = (b, more) => setConcern(b, { goal: GOAL, kind: 'fixed', at: 1, ...more })
  board = set(board, { branch: 'side/x', commit: A })
  board = set(board, { branch: 'feat/y', commit: B })
  const { log } = concernsOf(board, 'goal-aaaaaa')
  assert.equal(log.length, 2)
  assert.equal(log[0].replaced, null)
  assert.deepEqual(log[1].replaced, { branch: 'side/x', commit: A })
})

test('the log keeps only the newest overwrites', () => {
  const row = { history: [] }
  for (let i = 0; i < CONCERN_LOG_CAPACITY + 5; i += 1) {
    writeConcern(row, 'found', { branch: `b${i}`, commit: A }, { at: i })
  }
  assert.equal(row.concerns.log.length, CONCERN_LOG_CAPACITY)
  assert.equal(row.concerns.log.at(-1).at, CONCERN_LOG_CAPACITY + 4)
  assert.equal(row.concerns.found.branch, `b${CONCERN_LOG_CAPACITY + 4}`)
})

test('no place given changes nothing; a bad place or kind is refused', () => {
  const row = { history: [] }
  assert.equal(writeConcern(row, 'found', undefined, { at: 1 }).concerns, undefined)
  const write = (kind, where) => () => writeConcern(row, kind, where, { at: 1 })
  assert.throws(write('found', { branch: 'x', commit: 'zz' }), /hex hash/)
  for (const branch of ['bad..name', '-x', 'a b', 'a\nb', '--upload-pack=x', '--help', '']) {
    assert.throws(write('found', { branch, commit: A }), /not a branch name/, branch)
  }
  assert.equal(writeConcern({}, 'found', { commit: A }, { at: 1 }).concerns.found.branch, undefined)
  const bare = { goal: GOAL, kind: 'found', commit: A }
  assert.throws(() => setConcern(boardWithGoal(), bare), /branch/)
  assert.throws(write('found', { branch: 'x', commit: 'a'.repeat(7) }), /full hex hash/)
  assert.throws(write('other', { branch: 'x', commit: A }), /found or fixed/)
  const unknown = { goal: 'goal-bbbbbb', kind: 'found', branch: 'x', commit: A }
  assert.throws(() => setConcern(boardWithGoal(), unknown), /unknown goal/)
})

test('commitOf is the commit and treeOf the tree HEAD points at', () => {
  const dir = mkdtempSync(join(tmpdir(), 'concerns-'))
  const run = args => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' })
  run(['init', '-q'])
  writeFileSync(join(dir, 'f'), 'x')
  run(['add', 'f'])
  run(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'm'])
  assert.match(commitOf(dir), /^[0-9a-f]{40}$/)
  assert.notEqual(commitOf(dir), treeOf(dir))
  assert.deepEqual(placeAt(dir), {
    branch: run(['rev-parse', '--abbrev-ref', 'HEAD']).toString().trim(),
    commit: commitOf(dir), tree: treeOf(dir),
  })
  assert.equal(placeAt(mkdtempSync(join(tmpdir(), 'nogit-'))), undefined)
  assert.equal(placeAt(dir, '--help'), undefined)
  run(['checkout', '-q', '--detach'])
  assert.equal(placeAt(dir).branch, undefined)
  assert.equal(placeAt(dir).commit, commitOf(dir))
  assert.throws(() => commitOf(dir, '--help'), /not a usable ref/)
})

function reportBoard() {
  const board = boardWithGoal()
  board.reports['report-111111'] = { goal: 'goal-aaaaaa', state: 'approved', merge: { side: [] } }
  return board
}

test('a push sets the fixed-in place; a merge leaves it alone', () => {
  const pushed = recordPush(reportBoard(), {
    ids: ['report-111111'], by: 'agent-aaaaaa', tree: B, branch: 'feat/y', commit: A, at: 1,
  })
  const place = b => b.goals[GOAL].concerns.fixed
  assert.deepEqual(place(pushed), { branch: 'feat/y', commit: A, tree: B })
  assert.equal(pushed.goals[GOAL].concerns.log[0].by, 'agent-aaaaaa')
  const merged = recordMerged(pushed, { ids: ['report-111111'], by: 'person', at: 2 })
  assert.deepEqual(place(merged.board), { branch: 'feat/y', commit: A, tree: B })
})

test('a push without a commit leaves the concerns alone', () => {
  const pushed = recordPush(reportBoard(), { ids: ['report-111111'], by: 'a', tree: B, at: 1 })
  assert.equal(pushed.goals['goal-aaaaaa'].concerns, undefined)
})

test('a bug issue records where the bug was found', () => {
  const board = emptyBoard()
  const team = { team: 'team-a1a1a1', lead: 'agent-a1a1a1', goals: [] }
  board.allocations['sprint-1'] = { teams: [team] }
  board.reports['report-222222'] = {
    kind: 'bug', state: 'bug_fix', sprint: 'sprint-1', team: 'team-a1a1a1', fix: 'warn',
    envelope: { body: {
      title: 'Empty config', explanation: 'x', behavior: 'crash', expected: 'defaults',
      plan: 'p', files: ['f'], lines: ['f:1'], snippets: ['s'],
    } },
  }
  const made = bugIssue(board, {
    id: 'report-222222', lead: 'agent-a1a1a1', goal: 'goal-777777', at: 1,
    found: { branch: 'main', commit: A },
  })
  const found = made.board.goals['goal-777777'].concerns.found
  assert.deepEqual(found, { branch: 'main', commit: A })
  assert.equal(made.board.goals['goal-777777'].concerns.log[0].by, 'agent-a1a1a1')
})
