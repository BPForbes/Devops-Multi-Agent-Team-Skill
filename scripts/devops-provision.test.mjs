import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { BOARD_FILE, emptyBoard } from './devops-board.mjs'
import { readBoard, teamFile } from './devops-orchestrate.mjs'
import { describeProvision, provision } from './devops-provision.mjs'
import { idleSeats } from './devops-duty.mjs'
import { knownSeats } from './devops-seats.mjs'
import { put, readJson, tempDir } from './devops-test-tmp.mjs'

const SETUP = fileURLToPath(new URL('./devops-setup.mjs', import.meta.url))

function project(files = { 'src/math.js': 'export const add = (a, b) => a + b\n' }) {
  const dir = tempDir('devops-provision-', { real: true })
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  return dir
}

const statuses = report => Object.fromEntries(report.steps.map(s => [s.step, s.status]))
const teamsOn = dir => readBoard(dir).project.teams

test('setup leaves a map, teams with boards and budgets', () => {
  const dir = project()
  const report = provision(dir)
  assert.deepEqual(statuses(report), { map: 'done', teams: 'done', budgets: 'done', tools: 'done' })
  assert.ok(fs.existsSync(path.join(dir, '.devops/mindmap/mindmap.json')))
  const teams = teamsOn(dir)
  assert.deepEqual(Object.keys(teams), ['src', 'R1', 'Q1', 'S1'])
  for (const team of Object.values(teams)) {
    const file = JSON.parse(fs.readFileSync(teamFile(dir, team.team), 'utf8'))
    assert.deepEqual(file.members.map(m => m.agent), team.seats.map(s => s.agent))
    assert.deepEqual(file.members[0].roles, ['manager', team.seats[0].job])
  }
  assert.equal(Object.keys(readBoard(dir).project.budgets.teams).length, 4)
})

test('a second run changes no team', () => {
  const dir = project()
  provision(dir)
  const before = teamsOn(dir)
  const report = provision(dir)
  assert.deepEqual(teamsOn(dir), before)
  assert.equal(statuses(report).teams, 'already')
})

test('a project with no code gets one authoring team', () => {
  const dir = project({ 'README.md': '# Notes\n' })
  provision(dir)
  assert.deepEqual(Object.keys(teamsOn(dir)), ['project', 'R1', 'Q1', 'S1'])
})

test('a dry run writes nothing and says what it would do', () => {
  const dir = project()
  const before = fs.readdirSync(dir, { recursive: true }).sort()
  const report = provision(dir, { dryRun: true })
  assert.deepEqual(fs.readdirSync(dir, { recursive: true }).sort(), before)
  assert.match(describeProvision(report), /teams.*would make 4 teams/)
})

test('a project that has a sprint keeps its teams as they are', () => {
  const dir = project()
  put(dir, BOARD_FILE, { ...emptyBoard(),
    sprints: { 'sprint-000001': { name: 'one', status: 'active', goals: [] } } })
  const report = provision(dir)
  assert.equal(statuses(report).teams, 'skipped')
  assert.equal(statuses(report).budgets, 'skipped')
  assert.equal(readJson(dir, BOARD_FILE).project, undefined)
})

test('standing seats are known before any sprint', () => {
  const dir = project()
  provision(dir)
  const { seats, skipped } = knownSeats(dir, readBoard(dir))
  assert.equal(skipped.length, 0)
  assert.equal(seats.length, Object.values(teamsOn(dir)).flatMap(t => t.seats).length)
})

test('a bad budget is refused before anything is written', () => {
  const dir = project()
  assert.throws(() => provision(dir, { budget: 0 }), /a number above 0/)
  assert.deepEqual(fs.readdirSync(dir), ['src'])
})

const setup = (dir, ...words) => spawnSync(process.execPath,
  [SETUP, 'setup', ...words, '--dest', dir], { encoding: 'utf8' })

test('the setup command installs, adds the languages and provisions', () => {
  const dir = project()
  const ran = setup(dir, 'cursor', '--budget', '10')
  assert.equal(ran.status, 0, ran.stderr)
  assert.match(ran.stdout, /Languages: javascript/)
  assert.match(ran.stdout, /teams +done +made 4 teams/)
  assert.equal(readBoard(dir).project.budgets.perSeat, 10)
})

test('a dry run of the command says would, not Installed', () => {
  const dir = project()
  const ran = setup(dir, 'claude', '--dry-run')
  assert.equal(ran.status, 0, ran.stderr)
  assert.match(ran.stdout, /^Would install:/m)
  assert.doesNotMatch(ran.stdout, /^Installed:/m)
  assert.deepEqual(fs.readdirSync(dir), ['src'])
})

test('the command refuses a budget that is not a number', () => {
  const dir = project()
  const ran = setup(dir, 'cursor', '--budget', 'lots')
  assert.equal(ran.status, 1)
  assert.match(ran.stderr, /a number above 0/)
  assert.deepEqual(fs.readdirSync(dir), ['src'])
})

const SPRINT = { 'sprint-000001': { name: 'one', status: 'active', goals: [] } }
const add = (dir, rel, text = 'export const x = 1\n') => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), text)
}

test('a budget given once a sprint exists is still recorded', () => {
  const dir = project()
  put(dir, BOARD_FILE, { ...emptyBoard(), sprints: SPRINT })
  const report = provision(dir, { budget: 5 })
  assert.equal(statuses(report).budgets, 'done')
  assert.equal(readBoard(dir).project.budgets.perSeat, 5)
})

test('a budget given later caps the standing teams that are there', () => {
  const dir = project()
  provision(dir)
  const board = readBoard(dir)
  put(dir, BOARD_FILE, { ...board, sprints: SPRINT })
  assert.equal(statuses(provision(dir, { budget: 5 })).budgets, 'done')
  const points = Object.values(readBoard(dir).project.budgets.teams)
  assert.deepEqual(points, [10, 5, 5, 5])
})

test('the team of an empty project takes the first real part, and all five get one', () => {
  const dir = project({ 'README.md': '# Notes\n' })
  provision(dir)
  const first = teamsOn(dir).project
  for (const part of ['api', 'web', 'db', 'auth', 'cli']) add(dir, `${part}/a.js`)
  provision(dir)
  const teams = teamsOn(dir)
  assert.equal(teams.project, undefined)
  assert.equal(teams.api.team, first.team)
  assert.deepEqual(['api', 'auth', 'cli', 'db', 'web'].filter(part => !teams[part]), [])
})

test('the message names a part that has no team', () => {
  const dir = project()
  for (const part of ['b', 'c', 'd', 'e', 'f']) add(dir, `${part}/a.js`)
  const report = provision(dir)
  assert.match(describeProvision(report), /no team yet for src/)
})

const absent = (dest, ids) => ids.map(id => ({ id, checked: true, installed: false, reason: 'no' }))

test('the tools step counts a language the files show, before any profile lists it', () => {
  const dir = project()
  const report = provision(dir, { dryRun: true, check: absent })
  assert.match(describeProvision(report), /missing javascript/)
})

test('the tools step says when the profile does not list a language', () => {
  const dir = project()
  add(dir, '.devops/project.md', '# Profile\n')
  const report = provision(dir, { check: absent })
  assert.match(describeProvision(report), /not in \.devops\/project\.md: javascript/)
})

test('a standing team that has never had work is not lent out', () => {
  const dir = project()
  provision(dir)
  const board = readBoard(dir)
  assert.deepEqual(idleSeats(board, knownSeats(dir, board).seats), [])
})

test('--budget=N is read, and a budget that is not finite is refused', () => {
  const dir = project()
  assert.throws(() => provision(dir, { budget: Infinity }), /a number above 0/)
  assert.equal(setup(dir, 'cursor', '--budget=-1').status, 1)
  assert.equal(setup(dir, 'cursor', '--budget=10').status, 0)
  assert.equal(readBoard(dir).project.budgets.perSeat, 10)
})
