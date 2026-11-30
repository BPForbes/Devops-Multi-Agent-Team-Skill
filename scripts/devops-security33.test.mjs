import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { BOARD_FILE, emptyBoard } from './devops-board.mjs'
import { LOOP_FILE, recordAllocation, startLoop } from './devops-loop.mjs'
import { runWord } from './devops-orchestrate.mjs'

const AT = '2026-11-29T10:00:00Z'
const ORCH = 'orchestration'
const BA = 'agent-0b0b0b'
const SEATS = {
  researcher: 'agent-111111', coder: 'agent-222222', reviewer: 'agent-333333',
  qa: 'agent-444444', security: 'agent-555555',
}
const WHO = ['-c', 'user.email=t@t', '-c', 'user.name=t']

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sec33-')))
const gitIn = (dir, args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()

/** A repository at `dir` holding one commit that carries `file`. */
function repoAt(dir, file) {
  fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(path.join(dir, '.git'))) gitIn(dir, ['init', '-q', '-b', 'main'])
  fs.writeFileSync(path.join(dir, file), file)
  gitIn(dir, ['add', file])
  gitIn(dir, [...WHO, 'commit', '-q', '-m', file])
}

/** A project with a sprint loop, and a board where each seat took up its job. */
function staffedProject(dest) {
  const loop = recordAllocation(startLoop({ ba: BA, at: AT }),
    { sprint: 'sprint-000001', carry: {}, scopes: {}, deferred: [] })
  fs.mkdirSync(path.dirname(path.join(dest, LOOP_FILE)), { recursive: true })
  fs.writeFileSync(path.join(dest, LOOP_FILE), JSON.stringify(loop))
  const teams = { reviewer: 'team-00000b', qa: 'team-00000c', security: 'team-00000d' }
  const assignments = Object.fromEntries(Object.entries(SEATS).map(([job, agent], i) => [
    `work-00000${i}`,
    { agent, job, state: 'accepted', goal: 'goal-000001', team: teams[job] ?? 'team-00000a' },
  ]))
  const seatRoles = Object.fromEntries(Object.entries(SEATS).map(([job, agent]) => [
    agent, { primary: job, current: job, doing: null, since: AT, history: [] },
  ]))
  const board = path.join(dest, BOARD_FILE)
  fs.mkdirSync(path.dirname(board), { recursive: true })
  fs.writeFileSync(board, JSON.stringify({ ...emptyBoard(), assignments, seatRoles }))
}

test('a symlink inside the project that points at another repository is refused', () => {
  const dest = tmp()
  const elsewhere = tmp()
  repoAt(elsewhere, 'other.txt')
  fs.symlinkSync(elsewhere, path.join(dest, 'link'))
  const input = { caller: ORCH, repo: path.join(dest, 'link') }
  assert.throws(() => runWord(dest, 'publication', input), /outside the project/)
  assert.throws(() => runWord(dest, 'publication', { caller: ORCH, repo: path.join(dest, 'gone') }),
    /cannot be resolved/)
})

test('the gate completes only when every signature is on the nested checkout tree', () => {
  const dest = tmp()
  repoAt(dest, 'outer.txt')
  const nested = path.join(dest, 'repo')
  repoAt(nested, 'inner.txt')
  gitIn(dest, ['rm', '-q', '--cached', '-r', '--ignore-unmatch', 'repo'])
  staffedProject(dest)
  const outerTree = gitIn(dest, ['rev-parse', 'HEAD^{tree}'])
  const tree = gitIn(nested, ['rev-parse', 'HEAD^{tree}'])
  assert.notEqual(tree, outerTree)
  const sign = (role, caller) => runWord(dest, 'publish-sign', { caller, role, repo: nested })
  const gate = () => runWord(dest, 'publication', { caller: ORCH, repo: nested }).gate
  sign('orchestration', ORCH)
  for (const [job, agent] of Object.entries(SEATS)) {
    assert.equal(gate().complete, false, `not complete before ${job}`)
    assert.equal(sign(job, agent).tree, tree)
  }
  assert.equal(gate().complete, false, 'not complete before the BA')
  sign('ba', BA)
  assert.equal(gate().complete, false, 'not complete before the client')
  runWord(dest, 'publish-approve', { caller: ORCH, repo: nested }, { person: true })
  assert.deepEqual([gate().complete, gate().tree, gate().signs.length], [true, tree, 8])
  const outer = runWord(dest, 'publication', { caller: ORCH }).gate
  assert.equal(outer.complete, false, 'the outer tree was never signed')
  repoAt(nested, 'later.txt')
  assert.equal(gate().complete, false, 'a changed tree voids the signatures')
})
