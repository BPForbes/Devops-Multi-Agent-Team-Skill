import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

import { install } from './devops-setup.mjs'
import { DOCS_DEFAULT, docsProblems, validateStandards } from './devops-standards.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const STANDARDS = '.devops/standards.json'

test('a documentation folder must be a relative folder inside the repository', () => {
  for (const ok of ['docs/', 'doc', 'docs/baseline/', 'project-docs/a']) {
    assert.deepEqual(docsProblems(ok), [], ok)
  }
  const bad = [
    '', '/etc', '../docs', 'a/../b', 'docs//x', './docs', 'docs\\x', '.git', '.devops/x',
    'docs\nx', 'x'.repeat(101), 3,
  ]
  for (const value of bad) assert.notDeepEqual(docsProblems(value), [], JSON.stringify(value))
  assert.equal(DOCS_DEFAULT, 'docs/')
})

test('standards accept a docs key and refuse a bad one', () => {
  const partial = { partial: true }
  assert.deepEqual(validateStandards({ schemaVersion: 1, docs: 'doc/' }, partial), [])
  const problems = validateStandards({ schemaVersion: 1, docs: '../x' }, partial)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /docs must be a relative folder/)
})

test('setup pins the documentation folder and creates it when missing', () => {
  const dir = tempDir('docs-pin-')
  execFileSync('git', ['-C', dir, 'init', '-q'])
  fs.writeFileSync(path.join(dir, 'a.py'), '')
  install({ dest: dir, target: 'claude', docs: 'doc/baseline/' })
  const pinned = JSON.parse(fs.readFileSync(path.join(dir, STANDARDS), 'utf8'))
  assert.equal(pinned.docs, 'doc/baseline/')
  assert.equal(pinned.schemaVersion, 1)
  assert.ok(fs.statSync(path.join(dir, 'doc/baseline')).isDirectory())
})

test('setup keeps the other standards when it changes the pin', () => {
  const dir = tempDir('docs-pin-')
  execFileSync('git', ['-C', dir, 'init', '-q'])
  fs.writeFileSync(path.join(dir, 'a.py'), '')
  fs.mkdirSync(path.join(dir, '.devops'), { recursive: true })
  fs.writeFileSync(path.join(dir, STANDARDS), JSON.stringify({
    schemaVersion: 1, retry: { limit: 3 },
  }))
  install({ dest: dir, target: 'claude', docs: 'docs/' })
  const pinned = JSON.parse(fs.readFileSync(path.join(dir, STANDARDS), 'utf8'))
  assert.deepEqual(pinned, { schemaVersion: 1, retry: { limit: 3 }, docs: 'docs/' })
})

test('setup refuses a folder outside the repository and writes nothing', () => {
  const dir = tempDir('docs-pin-')
  execFileSync('git', ['-C', dir, 'init', '-q'])
  fs.writeFileSync(path.join(dir, 'a.py'), '')
  assert.throws(() => install({ dest: dir, target: 'claude', docs: '../outside' }),
    /docs must be a relative folder/)
  assert.equal(fs.existsSync(path.join(dir, STANDARDS)), false)
})
