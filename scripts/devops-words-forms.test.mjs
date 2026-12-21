// Typed forms of the work-item words: the command line's caller and
// refusals, the comment roles, and lending from the loop.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { assignWork } from './devops-board.mjs'
import { DASHBOARD_FILE } from './devops-dashboard.mjs'
import { LOOP_FILE, recordAllocation, startLoop } from './devops-loop.mjs'
import {
  GOAL, GOAL_B, ORCHESTRATION, SEAT, TEAM, call, makeProject, personCall, readBoard, readLog,
  refuses, signGoals,
} from './devops-acceptance-fixture.mjs'
import {
  boardChange, draftChange, inputFor, readDraft, runWord, wordInput,
} from './devops-orchestrate.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ORCHESTRATE = path.join(HERE, 'devops-orchestrate.mjs')
const AT = '2026-03-01T00:00:00.000Z'
const WORK = 'work-000001'
const COMMIT = 'a'.repeat(40)
const TREE = 'b'.repeat(40)

test('duty: --assign and the bare word assign both assign, nothing else does', () => {
  assert.equal(wordInput('duty', ['--assign']).assign, true)
  assert.equal(wordInput('duty', ['assign']).assign, true)
  assert.equal(wordInput('duty', []).assign, false)
  assert.deepEqual(wordInput('duty', ['--signer', 'goal-111111', '--lend', 'agent-0000a1']),
    { assign: false, signer: 'goal-111111', lend: 'agent-0000a1' })
})

test('hours: WORK HOURS, --points, a note of several words, or a bare note', () => {
  assert.deepEqual(wordInput('hours', [WORK, '2', '--points', '3', '--note', 'late', 'again']),
    { work: WORK, hours: 2, points: 3, note: 'late again' })
  assert.deepEqual(wordInput('hours', [WORK, '--points', '1.5']),
    { work: WORK, hours: undefined, points: 1.5, note: '' })
  assert.deepEqual(wordInput('hours', [WORK, '1', 'fixed', 'the', 'parser']),
    { work: WORK, hours: 1, points: undefined, note: 'fixed the parser' })
})

const NO_RANGE = { low: undefined, likely: undefined, high: undefined, confidence: undefined }

test('budget: --unit, or the unit after the amount', () => {
  assert.deepEqual(wordInput('budget', [WORK, '5', '--unit', 'hours']),
    { work: WORK, amount: 5, unit: 'hours', ...NO_RANGE })
  assert.deepEqual(wordInput('budget', [WORK, '5', 'points']),
    { work: WORK, amount: 5, unit: 'points', ...NO_RANGE })
  assert.equal(wordInput('budget', [WORK, '5']).unit, undefined)
})

test('budget: the range flags and confidence are numbers', () => {
  const words = [WORK, '5', '--low', '3', '--likely', '4', '--high', '9', '--confidence', '0.85']
  assert.deepEqual(wordInput('budget', words), {
    work: WORK, amount: 5, unit: undefined, low: 3, likely: 4, high: 9, confidence: 0.85,
  })
})

test('budget-suggest: LIKELY, then the range, confidence and unit flags', () => {
  assert.deepEqual(wordInput('budget-suggest', ['4', '--low', '3', '--high', '9',
    '--confidence', '0.7', '--unit', 'hours']), {
    likely: 4, low: 3, high: 9, confidence: 0.7, unit: 'hours',
  })
  assert.equal(wordInput('budget-suggest', ['4']).low, undefined)
})

test('concern: GOAL found|fixed BRANCH COMMIT, and --tree', () => {
  assert.deepEqual(wordInput('concern', [GOAL, 'fixed', 'side/fix', COMMIT, '--tree', TREE]),
    { goal: GOAL, kind: 'fixed', branch: 'side/fix', commit: COMMIT, tree: TREE })
  assert.equal(wordInput('concern', [GOAL, 'found', 'main', COMMIT]).tree, undefined)
})

test('close, status and closure take what the help says', () => {
  assert.deepEqual(wordInput('close', [GOAL]), { goal: GOAL })
  assert.deepEqual(wordInput('status', [GOAL]), { goal: GOAL })
  assert.deepEqual(wordInput('closure', []), { level: undefined })
  assert.deepEqual(wordInput('closure', ['all']), { level: 'all' })
})

test('comment: text, a kind, a reply on a thread and a structured check-in', () => {
  assert.deepEqual(wordInput('comment', [GOAL, 'where', 'are', 'we?', '--kind', 'discussion']),
    { goal: GOAL, thread: undefined, kind: 'discussion', text: 'where are we?',
      checkin: undefined, resolve: undefined })
  const reply = wordInput('comment', ['--thread', 'thread-000001', 'on', 'it'])
  assert.deepEqual([reply.goal, reply.thread, reply.text], [undefined, 'thread-000001', 'on it'])
  const replyOnGoal = wordInput('comment', [GOAL, 'on', 'it', '--thread', 'thread-000001'])
  assert.deepEqual([replyOnGoal.goal, replyOnGoal.thread, replyOnGoal.text],
    [GOAL, 'thread-000001', 'on it'])
  const checkin = wordInput('comment', [GOAL, '--kind', 'checkin', '--status', 'ok',
    '--needs', 'none', '--summary', 'parser', 'done'])
  assert.deepEqual(checkin.checkin, { status: 'ok', needs: 'none', summary: 'parser done' })
  assert.equal(checkin.text, undefined)
  const closing = wordInput('comment', ['--thread', 'thread-000001', 'yes', '--resolve'])
  assert.deepEqual([closing.text, closing.resolve], ['yes', true])
})

test('a word that looks like a flag is text unless the word lists it', () => {
  assert.equal(wordInput('comment', [GOAL, 'use', '--force', 'never']).text, 'use --force never')
  const stray = wordInput('concern', [GOAL, 'fixed', '--upload-pack=x', COMMIT])
  assert.equal(stray.branch, '--upload-pack=x')
})

test('the typed forms run: a check-in, hours, a budget, duty and a refused branch', () => {
  const { dest, work } = makeProject()
  const typed = (word, ...words) => wordInput(word, words)
  const said = call(dest, 'comment', SEAT.ba, typed('comment', GOAL, '--kind', 'checkin',
    '--status', 'ok', '--needs', 'none', '--summary', 'where', 'are', 'we?'))
  assert.equal(said.message.kind, 'checkin')
  const reply = call(dest, 'comment', SEAT.coder, typed('comment', '--thread', said.thread,
    '--kind', 'discussion', 'on', 'it'))
  assert.equal(reply.thread, said.thread)
  assert.equal(call(dest, 'budget', SEAT.lead, typed('budget', work.main, '4', '--unit', 'hours'))
    .budget.unit, 'hours')
  const logged = call(dest, 'hours', SEAT.coder, typed('hours', work.main, '1.5', '--note', 'a b'))
  assert.deepEqual([logged.logged, logged.over], [1.5, false])
  const view = call(dest, 'duty', ORCHESTRATION, typed('duty'))
  assert.deepEqual(view.assigned, [])
  assert.ok(view.idle.includes(SEAT.idle))
  const lent = call(dest, 'duty', ORCHESTRATION, typed('duty', '--assign'))
  assert.ok(lent.assigned.some(entry => entry.seat === SEAT.idle))
  const flag = typed('concern', GOAL, 'fixed', '--upload-pack=x', COMMIT)
  refuses(() => call(dest, 'concern', ORCHESTRATION, flag), /not a branch name/)
  refuses(() => call(dest, 'close', ORCHESTRATION, typed('close', GOAL)))
})

test('--input must hold a JSON object', () => {
  const { dest } = makeProject()
  for (const text of ['null', '"text"', '[1]', '7']) {
    const file = path.join(dest, 'input.json')
    fs.writeFileSync(file, text)
    const argv = ['status', '--dest', dest, '--input', file]
    refuses(() => inputFor(argv, { DEVOPS_SEAT: SEAT.coder }), /must hold a JSON object/)
  }
})

/** Runs the real command line with only the given environment. */
function cli(args, env = {}) {
  return spawnSync('node', [ORCHESTRATE, ...args], {
    encoding: 'utf8', env: { PATH: process.env.PATH, ...env },
  })
}

test('a refused command line is written to the recent log', () => {
  const { dest, work } = makeProject()
  const forged = cli(['budget', work.main, '3', '--dest', dest, '--as', SEAT.lead])
  assert.equal(forged.status, 2)
  assert.match(forged.stderr, /needs the person token/)
  const other = cli(['budget', work.main, '3', '--dest', dest, '--as', SEAT.lead],
    { DEVOPS_SEAT: SEAT.coder })
  assert.match(other.stderr, /cannot act as/)
  const bare = cli(['satisfied', 'ok', '--dest', dest], { DEVOPS_SEAT: SEAT.coder })
  assert.match(bare.stderr, /is the person's/)
  const entries = readLog(dest).filter(entry => entry.ok === false)
  assert.deepEqual(entries.map(entry => [entry.word, entry.caller]), [
    ['budget', SEAT.lead], ['budget', SEAT.lead], ['satisfied', SEAT.coder],
  ])
  assert.match(entries[0].error, /person token/)
  assert.match(entries[1].error, /cannot act as/)
})

test('the identity word answers for the caller, not the server process', () => {
  const { dest } = makeProject()
  const own = process.env.DEVOPS_SEAT
  for (const seat of [SEAT.coder, SEAT.lead, ORCHESTRATION]) {
    const seen = call(dest, 'identity', seat).caller
    assert.equal(seen.kind, seat === ORCHESTRATION ? 'orchestration' : 'seat')
    if (seat !== ORCHESTRATION) assert.equal(seen.seat, seat)
  }
  assert.equal(call(dest, 'identity', undefined, {}).caller.kind, 'unbound')
  assert.equal(process.env.DEVOPS_SEAT, own)
})

/** Every role the comment row lists must be a role `commentOn` can stamp. */
const stamped = (dest, caller, input = {}) => call(dest, 'comment', caller, {
  goal: GOAL, text: 'x', ...input,
}).message.role

test('each commenter is stamped with the role the board gives it', () => {
  const { dest } = makeProject()
  assert.equal(stamped(dest, ORCHESTRATION), 'orchestration')
  assert.equal(stamped(dest, SEAT.coder), 'assignee')
  assert.equal(stamped(dest, SEAT.lead), 'lead')
  assert.equal(stamped(dest, SEAT.ba), 'ba')
  assert.equal(stamped(dest, SEAT.qa), 'qa')
  assert.equal(stamped(dest, SEAT.reviewer), 'reviewer')
  assert.equal(stamped(dest, SEAT.security), 'security')
  const person = runWord(dest, 'comment', { goal: GOAL, text: 'x' }, { person: true })
  assert.equal(person.message.role, 'client')
  refuses(() => stamped(dest, SEAT.outsider))
  refuses(() => stamped(dest, undefined))
})

test('a lead who is also an assignee comments as the lead, with every kind', () => {
  const { dest } = makeProject()
  boardChange(dest, board => {
    const made = assignWork(board, {
      goal: GOAL, job: 'coder', agent: SEAT.lead, team: 'team-000001', description: 'd',
      by: ORCHESTRATION, at: AT,
    })
    return { board: made.board }
  })
  assert.equal(stamped(dest, SEAT.lead, { kind: 'review' }), 'lead')
})

/** The loop file of a running sprint loop, as the acceptance e2e writes it. */
function startLoopFile(dest) {
  const sprint = Object.keys(readBoard(dest).sprints)[0]
  const loop = recordAllocation(startLoop({ ba: SEAT.ba, at: AT }),
    { sprint, carry: {}, scopes: {}, deferred: [] })
  fs.writeFileSync(path.join(dest, LOOP_FILE), JSON.stringify(loop))
}

test('duty assign and the advance share one lending path; seats come back in their role', () => {
  const { dest } = makeProject()
  startLoopFile(dest)
  const first = call(dest, 'duty', ORCHESTRATION, { assign: true })
  assert.ok(first.assigned.some(entry => entry.seat === SEAT.idle))
  const again = call(dest, 'duty', ORCHESTRATION, { assign: true })
  assert.deepEqual(again.assigned.filter(entry => entry.seat === SEAT.idle), [])
  const loan = readBoard(dest).seatRoles[SEAT.idle]
  assert.equal(loan.temporary.from, 'researcher')
  assert.equal(loan.primary, 'researcher')
  assert.ok(readLog(dest).some(entry => entry.word === 'duty' && /lent/.test(entry.note ?? '')))
})

/**
 * Finishes every open work row, so only unsigned goals hold a satisfied
 * loop.
 */
function settleWork(dest) {
  boardChange(dest, board => {
    for (const row of Object.values(board.assignments)) row.state = 'done'
    return { board }
  })
}

test('advance does not lend once the client is satisfied, and says no idle seat it lent', () => {
  const { dest } = makeProject()
  startLoopFile(dest)
  const waiting = call(dest, 'advance', ORCHESTRATION, {})
  assert.equal(waiting.action, 'wait')
  assert.ok(waiting.busy.length > 0, 'the idle seat was lent work')
  assert.ok(!waiting.idle.includes(SEAT.idle), 'the step lists the seats idle after lending')
  const done = makeProject()
  startLoopFile(done.dest)
  const file = path.join(done.dest, LOOP_FILE)
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')),
    state: 'satisfied' }))
  const held = call(done.dest, 'advance', ORCHESTRATION, {})
  assert.deepEqual([held.action, held.reason], ['wait', 'tasks-open'])
  settleWork(done.dest)
  const open = call(done.dest, 'advance', ORCHESTRATION, {})
  assert.deepEqual([open.action, open.reason, open.teamsOpen], ['wait', 'team-open', [TEAM]],
    'a satisfied client waives no goal: the loop waits and names the open team')
  assert.deepEqual(open.busy, [])
  signGoals(done.dest, [GOAL])
  assert.deepEqual(call(done.dest, 'advance', ORCHESTRATION, {}).teamsOpen, [TEAM])
  signGoals(done.dest, [GOAL_B])
  const none = call(done.dest, 'advance', ORCHESTRATION, {})
  assert.deepEqual([none.action, none.busy], ['none', []])
  assert.equal(readBoard(done.dest).seatRoles[SEAT.idle].temporary, undefined)
})

test('a lending error does not undo the advance: busyError is returned and logged', () => {
  const { dest } = makeProject()
  startLoopFile(dest)
  // The dashboard cannot be written: the lending change fails after the step.
  const shown = path.join(dest, DASHBOARD_FILE)
  fs.rmSync(shown)
  fs.mkdirSync(shown)
  const out = call(dest, 'advance', ORCHESTRATION, {})
  assert.equal(out.action, 'wait')
  assert.ok(out.busy.length > 0, 'loans committed before the dashboard failed stay reported')
  assert.equal(typeof out.busyError, 'string')
  const failed = readLog(dest).filter(entry => entry.word === 'loop-advance' && entry.ok === false)
  assert.equal(failed.length, 1)
  assert.equal(failed[0].error, out.busyError)
})

test('the registry of seats is read from the project, never from a word\'s input', () => {
  const { dest } = makeProject()
  startLoopFile(dest)
  const planted = [{ agent: 'agent-0a0a0a', team: 'team-000001', teams: ['team-000001'],
    roles: ['coder'], lead: false }]
  call(dest, 'duty', ORCHESTRATION, { assign: true, known: planted })
  const file = path.join(dest, 'known.json')
  fs.writeFileSync(file, JSON.stringify({ assign: true, known: planted }))
  const ran = cli(['duty', '--dest', dest, '--input', file], { DEVOPS_SEAT: ORCHESTRATION })
  assert.equal(ran.status, 0, ran.stderr)
  call(dest, 'advance', ORCHESTRATION, { known: planted })
  const board = readBoard(dest)
  assert.ok(!Object.values(board.assignments).some(row => row.agent === 'agent-0a0a0a'))
  assert.equal(board.seatRoles['agent-0a0a0a'], undefined)
})

test('only the loop-advance word lends seats from the loop; lendSeats is the one path', () => {
  const source = fs.readFileSync(path.join(HERE, 'devops-orchestrate.mjs'), 'utf8')
  const calls = source.match(/keepSeatsBusy\(/g) ?? []
  assert.equal(calls.length, 2, 'the definition and the one call in loop-advance')
  const advance = source.split("'loop-advance'(")[1].split('\n  },')[0]
  assert.match(advance, /keepSeatsBusy\(dest\)/)
  const lenders = source.match(/lendIdle\(/g) ?? []
  assert.equal(lenders.length, 1, 'duty and the advance share lendSeats')
})

test('a satisfied loop does not allocate a waiting steering draft on advance', () => {
  const { dest } = makeProject()
  startLoopFile(dest)
  const file = path.join(dest, LOOP_FILE)
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')),
    state: 'satisfied' }))
  draftChange(dest, () => ({ draft: { state: 'steering', questions: [], ba: SEAT.ba, tasks: [] } }))
  settleWork(dest)
  signGoals(dest, [GOAL, GOAL_B])
  const sprints = Object.keys(readBoard(dest).sprints).length
  const out = call(dest, 'advance', ORCHESTRATION, {})
  assert.equal(out.action, 'none')
  assert.equal(Object.keys(readBoard(dest).sprints).length, sprints, 'no sprint was allocated')
  assert.equal(readDraft(dest).state, 'steering')
})

test('S-44: the satisfied word is refused while the check ledger is red', () => {
  const { dest } = makeProject()
  startLoopFile(dest)
  const ledger = path.join(dest, 'devops-skill', 'thoughts', 'non-final', 'check-ledger.md')
  fs.mkdirSync(path.dirname(ledger), { recursive: true })
  fs.writeFileSync(ledger,
    '2026-03-01T00:00:00Z | npm test | local | non-zero | 1 | unclassified | x | open\n')
  assert.throws(() => personCall(dest, 'satisfied'), /check is failing: "npm test"/)
  fs.appendFileSync(ledger, '2026-03-01T00:01:00Z | npm test | local | 0 | 1 | - | - | verified\n')
  assert.equal(personCall(dest, 'satisfied').state, 'satisfied')
})
