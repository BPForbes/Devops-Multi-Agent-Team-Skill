import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { tempDir } from './devops-test-tmp.mjs'
import {
  acceptWork, addGoal, assignWork, completeWork, emptyBoard, roleView,
} from './devops-board.mjs'
import { readLog, recordLog, LOG_FILE } from './devops-log.mjs'
import { LOOP_FILE, recordAllocation, startLoop } from './devops-loop.mjs'
import { inputFor, runWord } from './devops-orchestrate.mjs'
import { projectPath } from './devops-store.mjs'

const tmp = () => tempDir('review33-')
const AT = '2026-11-29T10:00:00Z'
const A = 'agent-00000a'
const TEAM = 'team-00000a'
const ORCH = 'orchestration'
let counter = 0
const mint = () => (counter += 1).toString(16).padStart(6, '0')

test('a damaged recent log is set aside and logging continues', () => {
  const dest = tmp()
  const file = projectPath(dest, LOG_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{"entries": [{"word": ')
  assert.deepEqual(readLog(dest), [])
  recordLog(dest, { word: 'status', ok: true })
  assert.equal(readLog(dest).length, 1)
  assert.equal(fs.existsSync(`${file}.damaged`), true)
})

test('a log limit of zero returns nothing, not everything', () => {
  const dest = tmp()
  recordLog(dest, { word: 'status', ok: true })
  assert.deepEqual(readLog(dest, { limit: 0 }), [])
  assert.equal(readLog(dest, { limit: 1 }).length, 1)
})

test('words after -- stay a document body and are not read as options', () => {
  const argv = ['ba-document', 'note', 'Guide', '--dest', '/p', '--', 'Use', '--as', 'agent-0c0c0c']
  const { input } = inputFor(argv, { DEVOPS_SEAT: 'agent-0b0b0b' })
  assert.equal(input.body, 'Use --as agent-0c0c0c')
  assert.equal(input.caller, 'agent-0b0b0b')
})

test('--repo and --tree are read; a repo outside the project is refused', () => {
  const dest = tmp()
  const inside = path.join(dest, 'repo')
  fs.mkdirSync(inside)
  const one = inputFor(['publication', '--dest', dest, '--repo', inside], {})
  assert.equal(one.input.repo, inside)
  const outside = { repo: os.tmpdir(), caller: ORCH }
  assert.throws(() => runWord(dest, 'publication', outside), /outside the project/)
  const bad = { tree: 'nope', caller: ORCH }
  assert.throws(() => runWord(dest, 'publication', bad), /not a tree hash/)
})

function seatWithTwo(accept) {
  let board = addGoal(addGoal(emptyBoard(), { goal: 'goal-000001', title: 'a', at: AT }),
    { goal: 'goal-000002', title: 'b', at: AT })
  const give = (from, goal, job, description) => assignWork(from, {
    goal, job, agent: A, team: TEAM, description, by: ORCH, at: AT, mint,
  })
  const one = give(board, 'goal-000001', 'coder', 'first')
  const two = give(one.board, 'goal-000002', 'researcher', 'second')
  board = two.board
  for (const id of [one.id, two.id]) board = acceptWork(board, { id, agent: A, at: AT })
  return { board: accept(board), first: one.id, second: two.id }
}

test('finishing one of two open pieces of work leaves the seat on the other', () => {
  const { board, first } = seatWithTwo(b => b)
  const done = completeWork(board, { id: first, agent: A, at: AT })
  const role = roleView(done)[0]
  assert.equal(role.current, 'researcher')
  assert.equal(role.doing, 'second')
  assert.equal(role.promotions, 0)
})

test('the last finished work promotes the seat; an old board keeps its primary', () => {
  const { board, first, second } = seatWithTwo(b => b)
  const one = completeWork(board, { id: first, agent: A, at: AT })
  const both = completeWork(one, { id: second, agent: A, at: AT })
  assert.equal(roleView(both)[0].current, 'coder')
  const legacy = structuredClone(board)
  legacy.seatRoles = {}
  const role = roleView(completeWork(legacy, { id: first, agent: A, at: AT }))[0]
  assert.equal(role.primary, 'coder')
})

test('writers racing over a damaged log lose no entry', async () => {
  const dest = tmp()
  const file = projectPath(dest, LOG_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{"entries": [')
  const module = new URL('./devops-log.mjs', import.meta.url).href
  const script = `import { recordLog } from ${JSON.stringify(module)}
    const [dest, who] = process.argv.slice(1)
    for (let n = 0; n < 10; n += 1) recordLog(dest, { word: who + n, ok: true })`
  await Promise.all(['a', 'b', 'c', 'd'].map(who => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, dest, who])
    child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`exit ${code}`))))
  })))
  assert.equal(readLog(dest).length, 40)
})

test('the publication and scope words configure the nested checkout', () => {
  const dest = tmp()
  const nested = path.join(dest, 'repo')
  fs.mkdirSync(nested)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: nested })
  const who = { caller: ORCH, repo: nested }
  const person = { person: true }
  const named = runWord(dest, 'publication', { ...who, branch: 'feat/nested' }, person)
  assert.equal(named.branch, 'feat/nested')
  assert.equal(runWord(dest, 'push-scope', { ...who, scope: 'all' }, person).scope, 'all')
  const read = key => execFileSync('git', ['config', '--get', key],
    { cwd: nested, encoding: 'utf8' }).trim()
  assert.equal(read('devops.publication'), 'feat/nested')
  assert.equal(read('devops.pushScope'), 'all')
  assert.equal(runWord(dest, 'publication', who).branch, 'feat/nested')
})

test('an unreadable log is left alone: only a parse error sets a log aside', () => {
  const dest = tmp()
  const file = projectPath(dest, LOG_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.mkdirSync(file)
  recordLog(dest, { word: 'status', ok: true })
  assert.equal(fs.statSync(file).isDirectory(), true, 'the unreadable log was not replaced')
  assert.equal(fs.existsSync(`${file}.damaged`), false)
})

test('signing and the gate work in a nested checkout with no repository above it', () => {
  const dest = tmp()
  const nested = path.join(dest, 'repo')
  fs.mkdirSync(nested)
  const git = args => execFileSync('git', ['-C', nested, ...args], { encoding: 'utf8' }).trim()
  git(['init', '-q', '-b', 'main'])
  git(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x'])
  const tree = git(['rev-parse', 'HEAD^{tree}'])
  const loop = recordAllocation(startLoop({ ba: A, at: AT }),
    { sprint: 'sprint-000001', carry: {}, scopes: {}, deferred: [] })
  fs.mkdirSync(path.dirname(path.join(dest, LOOP_FILE)), { recursive: true })
  fs.writeFileSync(path.join(dest, LOOP_FILE), JSON.stringify(loop))
  const sign = { caller: ORCH, role: 'orchestration', repo: nested }
  const signed = runWord(dest, 'publish-sign', sign)
  assert.equal(signed.tree, tree, 'the signature is on the nested checkout tree')
  const gate = runWord(dest, 'publication', { caller: ORCH, repo: nested }).gate
  assert.deepEqual([gate.tree, gate.next, gate.signs.length], [tree, 'researcher', 1])
  assert.throws(() => runWord(dest, 'publish-sign', { caller: ORCH, role: 'researcher' }),
    /not a git repository|fatal/i)
})
