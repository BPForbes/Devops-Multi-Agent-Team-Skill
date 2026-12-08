import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { boundaryProblems, checkBoundaries, loadBoundaries } from './devops-boundaries.mjs'
import { lintCheck } from './devops-lint.mjs'
import { RULES } from './devops-lint-rules.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const RULESET = { schemaVersion: 1, forbidden: [{ name: 'ui-not-core', comment: 'use the api',
  from: { module: '^src/ui$' }, to: { module: '^src/core$' } }] }
const ENGINE = "import { engineRun } from '../core/engine.js'\n"
const uiFile = name => `${ENGINE}export const ${name} = engineRun\n`
const GIT = ['-c', 'user.name=t', '-c', 'user.email=t@t']
const FILES = {
  'src/core/engine.js': 'export function engineRun() {}\n',
  'src/api/handler.js': `${ENGINE}export const h = engineRun\n`,
  'src/ui/page.js': "import { h } from '../api/handler.js'\nexport const page = h\n",
}

function repo(files = FILES, rules = RULESET) {
  const dir = tempDir('bound-', { real: true })
  const all = { ...files, '.devops/boundaries.json': JSON.stringify(rules) }
  write(dir, all)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['add', '-A'], { cwd: dir })
  execFileSync('git', [...GIT, 'commit', '-q', '-m', 'base'], { cwd: dir })
  return dir
}

function write(dir, files) {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
}

test('the boundaries file is validated: unknown keys, bad patterns and missing sides', () => {
  assert.deepEqual(boundaryProblems(RULESET), [])
  const side = { module: 'a' }
  const bad = { schemaVersion: 1, extra: 1,
    forbidden: [{ name: 'x', from: { module: '(' }, to: {}, wat: 1 }, { from: side, to: side }],
    allowed: [{ name: 'y', severity: 'warn', from: side, to: side }] }
  const text = boundaryProblems(bad).join('\n')
  for (const part of ['extra is not a known key', 'not a valid regular expression',
    'to needs at least one', 'wat is not a known key', 'name must be text',
    'severity is for forbidden']) assert.match(text, new RegExp(part))
})

test('loadBoundaries returns null without a file and throws with the problems', () => {
  assert.equal(loadBoundaries(tempDir('bound-')), null)
  const dir = tempDir('bound-')
  write(dir, { '.devops/boundaries.json': '{"schemaVersion":1,"nope":1}' })
  assert.throws(() => loadBoundaries(dir), /nope is not a known key/)
})

test('boundaries_check lists the edges that break a forbidden rule', () => {
  const dir = repo()
  assert.deepEqual(checkBoundaries(dir).violations, [])
  write(dir, { 'src/ui/page.js': uiFile('p') })
  const out = checkBoundaries(dir)
  assert.equal(out.violations.length, 1)
  assert.equal(out.violations[0].rule, 'ui-not-core')
  assert.match(out.violations[0].message, /src\/ui may not depend on src\/core \(use the api\)/)
})

test('with a base, only edges added since then are reported', () => {
  const bad = { 'src/ui/old.js': uiFile('o') }
  const dir = repo({ ...FILES, ...bad })
  assert.equal(checkBoundaries(dir).violations.length, 1)
  execFileSync('git', ['branch', 'base'], { cwd: dir })
  write(dir, { 'src/ui/new.js': uiFile('n') })
  execFileSync('git', ['add', '-A'], { cwd: dir })
  execFileSync('git', [...GIT, 'commit', '-q', '-m', 'more'], { cwd: dir })
  const since = checkBoundaries(dir, { base: 'base' })
  assert.deepEqual(since.violations.map(v => v.from), ['src/ui/new.js'])
})

test('an allowed list makes every other dependency from that module a violation', () => {
  const rules = { schemaVersion: 1, allowed: [{ name: 'ui-api',
    from: { module: '^src/ui$' }, to: { module: '^src/api$' } }] }
  const dir = repo(FILES, rules)
  assert.deepEqual(checkBoundaries(dir).violations, [])
  write(dir, { 'src/ui/page.js': uiFile('p') })
  assert.equal(checkBoundaries(dir).violations[0].rule, 'not-allowed')
})

test('the lint gate blocks a new forbidden edge at the import line, with the fix', () => {
  const dir = repo()
  const head = "import { h } from '../api/handler.js'\n"
  write(dir, { 'src/ui/page.js': `${head}${ENGINE}export const page = [h, engineRun]\n` })
  execFileSync('git', ['add', '-A'], { cwd: dir })
  const result = lintCheck(dir, { staged: true })
  const found = result.findings.filter(f => f.rule === 'forbidden-dependency')
  assert.equal(found.length, 1)
  assert.equal(found[0].file, 'src/ui/page.js')
  assert.equal(found[0].line, 2)
  assert.equal(found[0].blocking, true)
  assert.match(found[0].remark, /change \.devops\/boundaries\.json with the person's approval/)
  assert.equal(result.verdict, 'DENY')
})

test('a warn rule does not block, and no rules file means no findings', () => {
  const warn = { schemaVersion: 1, forbidden: [{ ...RULESET.forbidden[0], severity: 'warn' }] }
  const dir = repo(FILES, warn)
  write(dir, { 'src/ui/page.js': uiFile('p') })
  execFileSync('git', ['add', '-A'], { cwd: dir })
  const { findings } = lintCheck(dir, { staged: true })
  const found = findings.filter(f => f.rule === 'forbidden-dependency')
  assert.equal(found[0].blocking, false)
  const plain = tempDir('bound-', { real: true })
  assert.equal(checkBoundaries(plain).scope, 'none')
})

test('the rule is documented with its fix', () => {
  assert.ok(RULES['forbidden-dependency'][1].includes('boundaries.json'))
})

const hasDepcruise = spawnSync('depcruise', ['--version']).status === 0

test('dependency-cruiser, when installed, supplies the edges for the same rules', {
  skip: !hasDepcruise,
}, () => {
  const dir = repo()
  const viaProgram = checkBoundaries(dir, { engine: 'dependency-cruiser' })
  const builtIn = checkBoundaries(dir)
  assert.equal(viaProgram.engine, 'dependency-cruiser')
  assert.deepEqual(viaProgram.violations.map(v => `${v.from}>${v.to}`),
    builtIn.violations.map(v => `${v.from}>${v.to}`))
})

test('asking for dependency-cruiser without it falls back and names the install line', () => {
  const dir = repo()
  const saved = process.env.PATH
  process.env.PATH = ''
  try {
    const out = checkBoundaries(dir, { engine: 'dependency-cruiser' })
    assert.equal(out.engine, 'builtin')
    assert.match(out.install, /dependency-cruiser/)
    assert.ok(Array.isArray(out.violations))
  } finally {
    process.env.PATH = saved
  }
})

test('an unknown engine is an error', () => {
  assert.throws(() => checkBoundaries(repo(), { engine: 'nope' }), /engine must be one of/)
})
