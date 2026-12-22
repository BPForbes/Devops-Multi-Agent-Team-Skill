import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { allocateAutopilot, draftAutopilot } from './devops-autopilot.mjs'
import { BOARD_FILE, emptyBoard } from './devops-board.mjs'
import { runWord } from './devops-orchestrate.mjs'
import { addStanding } from './devops-project.mjs'
import { provision } from './devops-provision.mjs'
import { counterMint, tempDir } from './devops-test-tmp.mjs'

const BA = 'agent-0b0b0b'
const AT = '2026-12-22T00:00:00Z'
const file = () => ({ files: [] })
const MAP = { modules: { src: file(), lib: file() }, files: {} }
const NO_CODE = { modules: {}, files: {} }

/** Ids from 0x100000, clear of the ones the standing teams were minted with. */
function laterMint() {
  let n = 0x100000
  return () => (n++).toString(16)
}

const standing = parts => addStanding(emptyBoard(), { parts, mint: counterMint() }).board
const taskIn = (module, title = `change ${module}`) => ({ title, scope: { modules: [module] } })
const draftOf = (tasks, map = MAP) => draftAutopilot(map, {
  title: 'Sprint 1', tasks, ba: BA, mint: counterMint(), mapStale: false,
})
const allocate = (board, draft, { carry, mint = laterMint() } = {}) => allocateAutopilot(
  board, draft, { by: BA, at: AT, mint, versions: {}, carry, mapStale: false })

test('allocation keeps the standing team, its lead and its board', () => {
  const board = standing(['src', 'lib'])
  const { src } = board.project.teams
  const out = allocate(board, draftOf([taskIn('src')]))
  assert.equal(out.carry.src.team, src.team)
  assert.equal(out.carry.src.lead, src.lead)
  assert.ok(out.teamUpdates.some(update => update.team === src.team))
  assert.ok(!out.teamBoards.some(opened => opened.team === src.team))
})

test('a standing team with no work is neither retired nor changed', () => {
  const board = standing(['src', 'lib'])
  const { lib } = board.project.teams
  const out = allocate(board, draftOf([taskIn('src')]))
  const retired = out.launch.retired.map(seat => seat.team)
  assert.ok(!retired.includes(lib.team))
  assert.deepEqual(out.board.project.teams.lib, lib)
})

test('a later sprint still finds a team the one before did not use', () => {
  const board = standing(['src', 'lib'])
  const mint = laterMint()
  const first = allocate(board, draftOf([taskIn('src')]), { mint })
  const second = allocate(first.board, draftOf([taskIn('lib')]), { carry: first.carry, mint })
  assert.equal(second.carry.lib.team, board.project.teams.lib.team)
  assert.ok(!second.launch.retired.some(seat => seat.team === board.project.teams.src.team))
})

test('a standing team records the seats a sprint gave it', () => {
  const board = standing(['src'])
  const out = allocate(board, draftOf([taskIn('src', 'one'), taskIn('src', 'two')]))
  const jobs = out.board.project.teams.src.seats.map(seat => seat.job)
  assert.equal(jobs.filter(job => job === 'coder').length, 2)
  assert.equal(out.board.project.teams.src.lead, board.project.teams.src.lead)
})

test('a project with no code asks no question and uses its one team', () => {
  const board = standing(['project'])
  const draft = draftOf([{ title: 'write the first page' }], NO_CODE)
  assert.deepEqual(draft.questions, [])
  const out = allocate(board, draft)
  assert.equal(out.carry.project.team, board.project.teams.project.team)
})

test('a draft with no ba takes the project\'s analyst', () => {
  const dir = tempDir('devops-standing-', { real: true })
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'src/a.js'), 'export const a = 1\n')
  provision(dir)
  const drafted = runWord(dir, 'draft',
    { caller: 'orchestration', title: 'Sprint 1', tasks: [taskIn('src')] })
  assert.match(drafted.ba, /^agent-[0-9a-f]{6}$/)
  assert.equal(drafted.ba, JSON.parse(fs.readFileSync(
    path.join(dir, BOARD_FILE), 'utf8')).project.ba)
})

test('the team of a project that had no code carries on once there is code', () => {
  const board = standing(['project'])
  const { project } = board.project.teams
  const mint = laterMint()
  const first = allocate(board, draftOf([{ title: 'write the first page' }], NO_CODE), { mint })
  const second = allocate(first.board, draftOf([taskIn('src')]), { carry: first.carry, mint })
  assert.equal(second.carry.src.team, project.team)
  assert.equal(second.carry.project, undefined)
  assert.equal(second.board.project.teams.src.team, project.team)
  assert.equal(second.board.project.teams.project, undefined)
  assert.ok(second.teamUpdates.some(update => update.team === project.team))
})

test('a fired analyst\'s replacement is the one a later draft takes', () => {
  const dir = tempDir('devops-standing-', { real: true })
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'src/a.js'), 'export const a = 1\n')
  provision(dir)
  const file = path.join(dir, BOARD_FILE)
  const board = JSON.parse(fs.readFileSync(file, 'utf8'))
  board.fired = { [board.project.ba]: { replacement: 'agent-abcdef' } }
  fs.writeFileSync(file, JSON.stringify(board))
  const drafted = runWord(dir, 'draft',
    { caller: 'orchestration', title: 'Sprint 1', tasks: [taskIn('src')] })
  assert.equal(drafted.ba, 'agent-abcdef')
})
