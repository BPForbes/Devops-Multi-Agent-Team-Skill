import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { tempDir } from './devops-test-tmp.mjs'
import {
  DEFAULT_LEVEL, DIMENSION_NAMES, MAX_LEVEL, bandOf, continuesEachSprint, impliedSteps, levelsOf,
  setStrictness, strictnessOf, strictnessView,
} from './devops-strictness.mjs'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devops-strictness.mjs')

function repo() {
  const dir = tempDir('strictness-')
  execFileSync('git', ['-C', dir, 'init', '-q'])
  return dir
}

const all = level => Object.fromEntries(DIMENSION_NAMES.map(name => [name, level]))

test('an unset project is at the default level in every dimension', () => {
  const dir = repo()
  assert.deepEqual(levelsOf(dir), all(DEFAULT_LEVEL))
  assert.deepEqual(strictnessView(dir).roles, {})
})

test('all sets every dimension at once; one dimension can then differ', () => {
  const dir = repo()
  setStrictness(dir, { dimension: 'all', level: '80' })
  assert.deepEqual(levelsOf(dir), all(80))
  setStrictness(dir, { dimension: 'security', level: 100 })
  assert.equal(strictnessOf(dir, 'security'), MAX_LEVEL)
  assert.equal(strictnessOf(dir, 'review'), 80)
})

test('a role override wins for that role only, and default removes it', () => {
  const dir = repo()
  setStrictness(dir, { dimension: 'review', level: 40 })
  setStrictness(dir, { dimension: 'review', level: 100, role: 'qa' })
  assert.equal(strictnessOf(dir, 'review', 'qa'), MAX_LEVEL)
  assert.equal(strictnessOf(dir, 'review', 'coder'), 40)
  assert.deepEqual(strictnessView(dir).roles, { qa: { review: MAX_LEVEL } })
  setStrictness(dir, { dimension: 'review', level: 'default', role: 'qa' })
  assert.equal(strictnessOf(dir, 'review', 'qa'), 40)
})

test('levels outside 1..100, unknown dimensions and unknown roles are refused', () => {
  const dir = repo()
  for (const level of ['0', '101', '2.5', 'high', '-1']) {
    assert.throws(() => setStrictness(dir, { dimension: 'qa', level }), /whole number/)
  }
  assert.throws(() => setStrictness(dir, { dimension: 'speed', level: 10 }), /dimension is/)
  assert.throws(() => setStrictness(dir, { dimension: 'qa', level: 10, role: 'boss' }),
    /unknown role/)
})

test('the bands and the guidance follow the level', () => {
  assert.deepEqual([1, 33, 34, 66, 67, 99, 100].map(bandOf),
    ['low', 'low', 'mid', 'mid', 'high', 'high', 'max'])
  const dir = repo()
  setStrictness(dir, { dimension: 'security', level: 100 })
  assert.match(strictnessView(dir).guidance.security, /^100: trust nothing/)
})

test('a chat push implies less as prereqs rises, and nothing at 100', () => {
  const lenient = impliedSteps({ ...all(20) })
  assert.deepEqual(lenient, {
    grant: true, approve: true, branch: true, risk: true, missingQa: true, missingSecurity: true,
  })
  const middle = impliedSteps(all(DEFAULT_LEVEL))
  assert.deepEqual([middle.grant, middle.approve, middle.branch, middle.risk],
    [true, true, true, false])
  const high = impliedSteps({ ...all(DEFAULT_LEVEL), prereqs: 80 })
  assert.deepEqual([high.grant, high.approve, high.branch], [true, false, false])
  assert.equal(impliedSteps({ ...all(1), prereqs: MAX_LEVEL }).grant, false)
})

test('strict QA or security keeps a chat push from passing over a missing verdict', () => {
  const steps = impliedSteps({ ...all(10), security: 90 })
  assert.deepEqual([steps.missingQa, steps.missingSecurity, steps.risk], [true, false, false])
})

test('the implied command prints the levels and the steps for the hook', () => {
  const dir = repo()
  setStrictness(dir, { dimension: 'prereqs', level: 100 })
  const ran = spawnSync('node', [SCRIPT, 'implied', '--dest', dir], { encoding: 'utf8' })
  assert.equal(ran.status, 0, ran.stderr)
  const out = JSON.parse(ran.stdout)
  assert.equal(out.levels.prereqs, MAX_LEVEL)
  assert.equal(out.steps.grant, false)
})

test('sprints run alone up to the middle band; above it the person continues each one', () => {
  assert.ok(DIMENSION_NAMES.includes('sprints'))
  assert.equal(continuesEachSprint(DEFAULT_LEVEL), false, 'hands-off by default')
  assert.equal(continuesEachSprint(66), false)
  assert.equal(continuesEachSprint(67), true)
  assert.equal(continuesEachSprint(MAX_LEVEL), true)
})

test('sprints has no role override: it is refused, and "all" for a role leaves it alone', () => {
  const dest = tempDir('strictness-')
  execFileSync('git', ['init', '-q', dest])
  assert.throws(() => setStrictness(dest, { dimension: 'sprints', level: 80, role: 'coder' }),
    /no role override/)
  setStrictness(dest, { dimension: 'all', level: 80, role: 'coder' })
  assert.equal(strictnessOf(dest, 'sprints'), strictnessOf(dest, 'sprints', 'coder'))
  assert.equal(strictnessOf(dest, 'qa', 'coder'), 80)
})

test('the client asks one sprint allows follow the sprints level', async () => {
  const { asksAllowed, bandOf } = await import('./devops-strictness.mjs')
  assert.equal(asksAllowed(bandOf(1)), 1)
  assert.equal(asksAllowed('mid'), 3)
  assert.equal(asksAllowed('high'), Infinity)
  assert.equal(asksAllowed('max'), Infinity)
})
