// A board saved before the work-item words (comments, hours, budget, status,
// concerns, closure, duty) must still load: those fields are absent on it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'

import { readBoard, runWord } from './devops-orchestrate.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OLD = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'old-board.json'), 'utf8'))
const OPEN_GOAL = 'goal-a00001'
const SIGNED_GOAL = 'goal-a00002'
const BUG_GOAL = 'goal-a00003'
const BA_GOAL = 'goal-a00004'
const LEAD = 'agent-100001'
const CODER = 'agent-100002'
const BA = 'agent-100005'
const BOARD = path.join('devops-skill', 'thoughts', 'non-final', 'board.json')
const LEVELS = ['all', 'bugs-evidenced', 'basic-evidenced', 'all-but-risky']
const MISSING_FIELD = /cannot read propert|is not iterable|is not a function/i
const FOLDERS = []

after(() => {
  for (const dir of FOLDERS) fs.rmSync(dir, { recursive: true, force: true })
})

/** A project folder holding the old board and the old loop file, nothing else. */
function oldProject() {
  const dest = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'compat-')))
  FOLDERS.push(dest)
  execFileSync('git', ['-C', dest, 'init', '-q', '-b', 'main'])
  fs.mkdirSync(path.join(dest, '.devops'), { recursive: true })
  fs.writeFileSync(path.join(dest, '.devops', 'loop.json'), JSON.stringify(OLD.loop))
  fs.mkdirSync(path.dirname(path.join(dest, BOARD)), { recursive: true })
  fs.writeFileSync(path.join(dest, BOARD), JSON.stringify(OLD.board))
  return dest
}

const call = (dest, word, caller, input = {}) => runWord(dest, word, { ...input, caller })

/** Asserts the call is refused for a stated reason, not by a crash on a missing field. */
function refusedWith(run, reason) {
  assert.throws(run, error => {
    assert.ok(!(error instanceof TypeError), `crashed: ${error.message}`)
    assert.doesNotMatch(error.message, MISSING_FIELD, 'a missing field was read without a default')
    assert.doesNotMatch(error.message, /unknown \/devops word/, 'the word is not wired yet')
    assert.match(error.message, reason)
    return true
  })
}

/** The keys of every object in `value`, deeply. */
function keysOf(value, found = new Set()) {
  if (Array.isArray(value)) value.forEach(item => keysOf(item, found))
  else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      found.add(key)
      keysOf(item, found)
    }
  }
  return found
}

test('the old fixture is the shape before the change: no new field anywhere', () => {
  const keys = keysOf(OLD.board)
  for (const field of ['budget', 'log', 'concerns', 'closed', 'kind', 'temporary']) {
    const onlyOnBugGoal = field === 'kind'
    assert.equal(keys.has(field), onlyOnBugGoal, `${field} in the old board`)
  }
})

test('the old board and loop load through readBoard', () => {
  const board = readBoard(oldProject())
  assert.ok(board.goals[OPEN_GOAL])
  assert.ok(board.assignments[OLD.work])
  assert.ok(board.threads[OLD.thread])
  assert.equal(Object.keys(board.signatures).length, 8)
})

test('status of old goals: open, triaged bug, pending the person, closed', () => {
  const dest = oldProject()
  const status = goal => call(dest, 'status', undefined, { goal }).status
  assert.equal(status(OPEN_GOAL), 'open')
  assert.equal(status(BUG_GOAL), 'triaged')
  assert.equal(status(BA_GOAL), 'closed-pending-on-human-check')
  assert.equal(status(SIGNED_GOAL), 'closed')
})

test('hours on an old assignment row: no budget means never over', () => {
  const dest = oldProject()
  const out = call(dest, 'hours', CODER, { work: OLD.work, hours: 1, note: 'old row' })
  assert.equal(out.logged, 1)
  assert.equal(out.over, false)
  assert.equal(out.budget ?? null, null)
})

test('an unbound caller is refused hours on the old board', () => {
  refusedWith(() => call(oldProject(), 'hours', undefined, { work: OLD.work, hours: 1 }), /./)
})

test('budget set on an old row, then hours judge against it', () => {
  const dest = oldProject()
  const set = call(dest, 'budget', LEAD, { work: OLD.work, amount: 1, unit: 'hours' })
  assert.equal(set.budget.amount, 1)
  assert.equal(call(dest, 'hours', CODER, { work: OLD.work, hours: 2 }).over, true)
})

test('comment on an old goal leaves the old thread as it was', () => {
  const dest = oldProject()
  const before = JSON.stringify(readBoard(dest).threads[OLD.thread])
  const checkin = { status: 'ok', needs: 'none', summary: 'progress?' }
  const ask = { goal: OPEN_GOAL, text: 'progress?', kind: 'checkin', checkin }
  const out = call(dest, 'comment', BA, ask)
  assert.ok(out.thread)
  assert.equal(readBoard(dest).threads[out.thread].messages[0].role, 'ba')
  assert.equal(JSON.stringify(readBoard(dest).threads[OLD.thread]), before)
})

test('reassign on an old row is refused for budget or stall, not for a missing field', () => {
  const run = () => call(oldProject(), 'reassign', LEAD,
    { work: OLD.work, agents: ['agent-100003'], reason: 'late' })
  refusedWith(run, /neither over budget nor stalled/)
})

test('concern writes found on an old goal that has no concerns', () => {
  const dest = oldProject()
  const found = { goal: OPEN_GOAL, kind: 'found', branch: 'main', commit: 'a'.repeat(40) }
  const out = call(dest, 'concern', 'orchestration', found)
  assert.equal(out.concerns.found.branch, 'main')
  assert.equal(readBoard(dest).goals[OPEN_GOAL].concerns.found.branch, 'main')
})

test('closure shows all, with the four levels, when nothing was ever set', () => {
  const out = call(oldProject(), 'closure', undefined, {})
  assert.equal(out.level, 'all')
  const { levels } = out
  const names = Array.isArray(levels) ? levels.map(l => l.level ?? l) : Object.keys(levels)
  assert.deepEqual([...names].sort(), [...LEVELS].sort())
})

test('close on an old goal the client already signed closes it by the client', () => {
  const out = call(oldProject(), 'close', 'orchestration', { goal: SIGNED_GOAL })
  assert.equal(out.closed, true)
  assert.equal(out.by, 'client')
})

test('close on an old open goal is refused: it needs the person at level all', () => {
  const run = () => call(oldProject(), 'close', 'orchestration', { goal: OPEN_GOAL })
  refusedWith(run, /needs the person/)
})

test('duty on an old board: the coder with an accepted row is not idle and keeps its row', () => {
  const dest = oldProject()
  const out = call(dest, 'duty', 'orchestration', { assign: true })
  assert.ok(Array.isArray(out.idle))
  assert.ok(!out.idle.includes(CODER))
  assert.deepEqual(readBoard(dest).assignments[OLD.work], OLD.board.assignments[OLD.work])
})

test('an old board written back by a new word keeps every old key', () => {
  const dest = oldProject()
  call(dest, 'hours', CODER, { work: OLD.work, hours: 1 })
  const saved = readBoard(dest)
  const row = { ...saved.assignments[OLD.work] }
  assert.equal(row.log.length, 1)
  delete row.log
  delete row.budget
  const stripped = { ...saved, assignments: { ...saved.assignments, [OLD.work]: row } }
  for (const key of Object.keys(OLD.board)) {
    assert.deepEqual(stripped[key], OLD.board[key], `${key} changed`)
  }
})
