// The advisor file (.devops/advisor.json): which model a seat consults and how.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import test from 'node:test'

import { ADVISOR_FILE, consultStep, loadAdvisor } from './devops-advisor-config.mjs'
import { BOARD_FILE } from './devops-board.mjs'
import { advisorModel, changeSetting, getSetting } from './devops-config.mjs'
import { runWord } from './devops-orchestrate.mjs'
import { install } from './devops-setup.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const CODER = 'agent-0a0a0a'
const BA = 'agent-0d0d0d'
const GOAL = 'goal-3c9e41'
const LEGACY = '.devops/standards.json'

function put(dest, rel, value) {
  fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true })
  fs.writeFileSync(path.join(dest, rel), JSON.stringify(value))
}

const readJson = (dest, rel) => JSON.parse(fs.readFileSync(path.join(dest, rel), 'utf8'))

const set = (dest, key, value) => changeSetting(dest, {
  op: 'set', path: `advisor.${key}`, value, apply: true,
})

const TRIED = { id: 's1', source: 'documents', text: 'x', result: 'failed' }
const BLOCKER = {
  id: 'blocker-000001', item: 'work-000001', by: CODER, state: 'raised', reason: 'stuck',
  pair: [CODER, BA], research: { solutions: [TRIED] },
}

/** A project whose raised, paired and researched blocker waits for a consult. */
function stuck() {
  const dest = tempDir('advisor-')
  put(dest, BOARD_FILE, {
    goals: { [GOAL]: { title: 'Slugs', state: 'in_progress', history: [] } },
    assignments: { 'work-000001': { goal: GOAL, agent: CODER, job: 'coder', state: 'accepted' } },
  })
  put(dest, '.devops/blockers.json', { blockers: { [BLOCKER.id]: BLOCKER } })
  return dest
}

const consult = dest => runWord(dest, 'blocker-consult', { caller: CODER, work: 'work-000001' })

test('an unset project consults Opus through a one-off subagent', () => {
  const dest = tempDir('advisor-')
  const { model, method } = loadAdvisor(dest)
  assert.deepEqual([model, method], ['opus', 'subagent'])
  const got = getSetting(dest, { path: 'advisor' })
  assert.deepEqual(got.value, { model: 'opus', method: 'subagent' })
  assert.equal(getSetting(dest, { path: 'advisor.method' }).source, 'advisor.json (default)')
  assert.deepEqual(getSetting(dest).value.advisor, got.value)
})

test('config set and unset reach the advisor file, and leave standards.json alone', () => {
  const dest = tempDir('advisor-')
  assert.equal(changeSetting(dest, { op: 'set', path: 'advisor.model', value: 'sonnet' }).written,
    false, 'a plan writes nothing')
  assert.ok(!fs.existsSync(path.join(dest, ADVISOR_FILE)))
  const made = set(dest, 'model', 'sonnet')
  assert.deepEqual([made.written, made.file, made.was, made.now],
    [true, ADVISOR_FILE, 'opus', 'sonnet'])
  set(dest, 'method', 'advisor')
  assert.deepEqual(readJson(dest, ADVISOR_FILE),
    { schemaVersion: 1, model: 'sonnet', method: 'advisor' })
  assert.equal(getSetting(dest, { path: 'advisor.model' }).source, ADVISOR_FILE)
  changeSetting(dest, { op: 'unset', path: 'advisor.model', apply: true })
  assert.equal(advisorModel(dest), 'opus')
  assert.ok(!fs.existsSync(path.join(dest, LEGACY)))
})

test('a value or key the advisor file may not hold is refused and nothing is written', () => {
  const dest = tempDir('advisor-')
  const bad = [
    ['model', ''], ['model', 'two words'], ['model', 'x'.repeat(81)], ['model', 7],
    ['method', 'phone'], ['extra', 'x'], ['model.name', 'x'],
  ]
  for (const [key, value] of bad) {
    const out = set(dest, key, value)
    assert.equal(out.written, false, `${key}=${value}`)
    assert.ok(out.problems.length > 0, `${key}=${value}`)
  }
  const whole = changeSetting(dest, { op: 'set', path: 'advisor', value: {}, apply: true })
  assert.equal(whole.written, false)
  const added = changeSetting(dest, {
    op: 'add', path: 'advisor.model', value: 'x', apply: true,
  })
  assert.equal(added.written, false)
  assert.ok(!fs.existsSync(path.join(dest, ADVISOR_FILE)))
})

test('a hand-written advisor file with an unknown key is refused when read', () => {
  const dest = tempDir('advisor-')
  put(dest, ADVISOR_FILE, { schemaVersion: 1, modle: 'opus' })
  assert.throws(() => loadAdvisor(dest), /advisor\.modle is not a known setting/)
})

test('a model stored in standards.json by an earlier version is still read', () => {
  const dest = tempDir('advisor-')
  put(dest, LEGACY, { schemaVersion: 1, advisor: { model: 'sonnet' } })
  assert.equal(advisorModel(dest), 'sonnet')
  assert.equal(getSetting(dest, { path: 'advisor.model' }).source, LEGACY)
  set(dest, 'model', 'fable')
  assert.equal(advisorModel(dest), 'fable', 'the advisor file wins')
  assert.deepEqual(readJson(dest, LEGACY).advisor, { model: 'sonnet' }, 'not migrated')
})

test('the consult step follows the method in the advisor file', () => {
  const dest = stuck()
  set(dest, 'model', 'fable')
  const asked = consult(dest)
  assert.deepEqual([asked.model, asked.method], ['fable', 'subagent'])
  assert.match(asked.next, /one-off, read-only subagent .* model `fable`/)
  assert.doesNotMatch(asked.next, /\/advisor/)
  const other = stuck()
  set(other, 'method', 'advisor')
  assert.match(consult(other).next, /`\/advisor opus`/)
  assert.match(consultStep('advisor', 'opus'), /2027-01-05/)
})

const gitignored = (dir, rel) =>
  spawnSync('git', ['-C', dir, 'check-ignore', '-q', rel]).status === 0

test('setup writes the advisor file, shared or local like the other .devops files', () => {
  for (const shareConfig of [false, true]) {
    const dir = tempDir('advisor-')
    execFileSync('git', ['-C', dir, 'init', '-q'])
    fs.writeFileSync(path.join(dir, 'a.py'), '')
    install({ dest: dir, target: 'claude', shareConfig })
    assert.deepEqual(readJson(dir, ADVISOR_FILE), { schemaVersion: 1 })
    assert.equal(gitignored(dir, ADVISOR_FILE), !shareConfig)
    assert.ok(fs.existsSync(path.join(dir, 'devops-skill/kit/advisor.json')))
  }
})

test('setup leaves a model stored by an earlier version in effect', () => {
  const dest = tempDir('advisor-')
  put(dest, LEGACY, { schemaVersion: 1, advisor: { model: 'sonnet' } })
  install({ dest, target: 'claude' })
  assert.equal(advisorModel(dest), 'sonnet')
})
