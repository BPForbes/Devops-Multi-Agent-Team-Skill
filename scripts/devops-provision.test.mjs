import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { BOARD_FILE, emptyBoard } from './devops-board.mjs'
import { readBoard, teamFile } from './devops-orchestrate.mjs'
import { describeProvision, provision } from './devops-provision.mjs'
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
