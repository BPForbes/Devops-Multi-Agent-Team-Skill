import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  TIERS, detectPackages, isInstalled, loadPackages, packageProblems, packageReport, recommendations,
  requiredProblems,
} from './devops-packages.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCRIPT = path.join(HERE, 'devops-packages.mjs')
const OSI = [
  'MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'MPL-2.0', 'GPL-2.0-only',
  'GPL-2.0-or-later', 'Unlicense', 'GPL-3.0-only', 'GPL-3.0-or-later', 'LGPL-2.1-or-later',
]
const ACCOUNT_WORDS = /account|api.?key|token|secret|login|password|sign.?in/i

const row = extra => ({
  id: 'x', tier: 'recommended', kind: 'npm', license: 'MIT', purpose: 'p', usedBy: ['f'],
  detect: { module: 'x' }, install: { npm: 'npm i x' }, ...extra,
})
const file = packages => ({ schemaVersion: 1, packages })

test('the shipped packages.json is valid and has all three tiers', () => {
  const rows = loadPackages()
  for (const tier of TIERS) assert.ok(rows.some(r => r.tier === tier), tier)
})

test('every non-default package has an OSI licence and needs no account or key', () => {
  for (const r of loadPackages().filter(p => p.tier !== 'default')) {
    assert.ok(OSI.includes(r.license), `${r.id}: ${r.license}`)
    assert.doesNotMatch(Object.keys(r).join(' '), ACCOUNT_WORDS, r.id)
    assert.doesNotMatch(JSON.stringify(r.install ?? {}), ACCOUNT_WORDS, r.id)
  }
})

test('the first recommended packages are listed', () => {
  const ids = loadPackages().filter(r => r.tier === 'recommended').map(r => r.id)
  for (const id of ['web-tree-sitter', 'universal-ctags', 'scip', 'gitingest']) {
    assert.ok(ids.includes(id), id)
  }
})

test('unknown keys, bad tiers, duplicates and a missing install are errors', () => {
  assert.deepEqual(packageProblems(file([row({})])), [])
  const bad = [row({ extra: 1 }), row({ tier: 'nope' }), row({ install: undefined }),
    row({ detect: { module: 'a', command: 'b --version' } }), row({}), row({ license: '' })]
  const text = packageProblems(file(bad)).join('\n')
  for (const part of ['extra is not a known key', 'tier must be', 'install is needed',
    'exactly one of', 'duplicate id', 'license must be']) assert.match(text, new RegExp(part))
  assert.match(packageProblems({ ...file([]), key: 1 }).join(), /key is not a known key/)
})

test('an empty install object and a missing or null id are errors', () => {
  const text = packageProblems(file([row({ install: {} })])).join('\n')
  assert.match(text, /install needs at least one install line/)
  for (const id of [undefined, null]) {
    assert.match(packageProblems(file([row({ id })])).join(), /id must be a lowercase name/)
  }
})

test('a default package needs no install line', () => {
  assert.deepEqual(packageProblems(file([row({ tier: 'default', install: undefined })])), [])
})

test('detection finds the bundled module and the runtime', () => {
  const found = new Map(detectPackages(tempDir('pkg-')).map(r => [r.id, r.installed]))
  assert.equal(found.get('ajv'), true)
  assert.equal(found.get('node'), true)
})

test('the report groups installed and missing by tier', () => {
  const report = packageReport(tempDir('pkg-'))
  assert.deepEqual(Object.keys(report), TIERS)
  assert.ok(report.default.installed.includes('ajv'))
  for (const tier of TIERS) assert.ok(Array.isArray(report[tier].missing))
})

test('recommendations name the install line and what is unlocked', () => {
  const list = recommendations(tempDir('pkg-'))
  for (const r of list) {
    assert.ok(r.install && r.unlocks.length > 0 && r.license, r.id)
  }
  assert.ok(!list.some(r => r.id === 'ajv'))
})

test('requiredProblems is empty for a feature whose required packages are present', () => {
  assert.deepEqual(requiredProblems('no-such-feature', tempDir('pkg-')), [])
  assert.deepEqual(requiredProblems('lint', tempDir('pkg-')), [])
})

test('requiredProblems names a missing required package and how to install it', () => {
  const empty = tempDir('pkg-')
  const bin = path.join(empty, 'bin')
  fs.mkdirSync(bin)
  const ran = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { requiredProblems } from ${JSON.stringify(SCRIPT)}
    console.log(JSON.stringify(requiredProblems('lint', ${JSON.stringify(empty)})))`],
  { env: { PATH: bin }, encoding: 'utf8' })
  const [first] = JSON.parse(ran.stdout)
  assert.equal(first.id, 'git')
  assert.ok(first.install.apt)
})

test('the command line prints the report and the recommendations as JSON', () => {
  const run = word => JSON.parse(spawnSync(process.execPath, [SCRIPT, word, '--json'],
    { encoding: 'utf8' }).stdout)
  assert.deepEqual(Object.keys(run('report')), TIERS)
  assert.ok(Array.isArray(run('recommend')))
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'bogus']).status, 2)
})

const ROOT = path.resolve(HERE, '..')
const readRoot = name => JSON.parse(fs.readFileSync(path.join(ROOT, name), 'utf8'))

test('every npm dependency has an OSI licence in the lockfile and a row in packages.json', () => {
  const manifest = readRoot('package.json')
  const lock = readRoot('package-lock.json')
  const listed = new Set(loadPackages().map(r => r.id))
  const names = ['dependencies', 'devDependencies', 'optionalDependencies']
    .flatMap(key => Object.keys(manifest[key] ?? {}))
  for (const name of names) {
    assert.ok(listed.has(name), `${name} needs a row in packages.json`)
    const license = lock.packages[`node_modules/${name}`]?.license
    assert.ok(OSI.includes(license), `${name} is ${license}, which is not an OSI-approved licence`)
  }
})

test('every package in the lockfile has an OSI licence', () => {
  const lock = readRoot('package-lock.json')
  for (const [key, entry] of Object.entries(lock.packages).filter(([k]) => k !== '')) {
    assert.ok(OSI.includes(entry.license), `${key} is ${entry.license}`)
  }
})

test('every tool the project map names is a listed recommended package', () => {
  const rows = new Map(loadPackages().map(r => [r.id, r]))
  for (const id of ['web-tree-sitter', 'universal-ctags', 'scip', 'gitingest',
    'dependency-cruiser', 'gitdiagram']) {
    assert.equal(rows.get(id)?.tier, 'recommended', id)
  }
  assert.equal(rows.get('gitingest').detect.command, 'gitingest --help')
  assert.equal(rows.get('gitdiagram').kind, 'remote')
  assert.equal(rows.get('gitdiagram').install, undefined)
})

test('a hosted package counts as present and is never recommended for install', () => {
  assert.ok(isInstalled('gitdiagram', tempDir('pkg-')))
  assert.ok(!recommendations(tempDir('pkg-')).some(r => r.id === 'gitdiagram'))
})

test('npmName names the registry package of a command id, and only on an npm row', () => {
  assert.equal(loadPackages().find(r => r.id === 'tsc').npmName, 'typescript')
  assert.deepEqual(packageProblems(file([row({ npmName: 'typescript' })])), [])
  assert.match(packageProblems(file([row({ npmName: '' })])).join(), /npmName must be text/)
  const binary = row({ kind: 'binary', npmName: 'x' })
  assert.match(packageProblems(file([binary])).join(), /npmName belongs to an npm package/)
})

test('the pinned install lines are the ones CI runs, with no @latest', () => {
  const ci = fs.readFileSync(path.join(HERE, '..', '.github', 'workflows', 'ci.yml'), 'utf8')
  const rows = loadPackages()
  for (const id of ['tsc', 'actionlint']) {
    const line = Object.values(rows.find(r => r.id === id).install)[0]
    assert.ok(!line.includes('@latest'), `${id} is pinned`)
    assert.match(line, /@v?\d+\.\d+\.\d+/, `${id} names a version`)
    assert.ok(ci.includes(line), `ci.yml runs the ${id} line of packages.json`)
  }
  const tsc = rows.find(r => r.id === 'tsc')
  assert.ok(tsc.install.npm.includes(`${tsc.npmName}@`), 'the line installs the npm name')
  assert.ok(!ci.includes('@latest'))
})

test('the lint gate compares a pull request with the branch it merges into', () => {
  const ci = fs.readFileSync(path.join(HERE, '..', '.github', 'workflows', 'ci.yml'), 'utf8')
  const gate = ci.slice(ci.indexOf('\n  lint-gate:'), ci.indexOf('\n  plugin:'))
  const command = gate.slice(gate.lastIndexOf('run:'))
  assert.match(gate, /BASE_REF: \$\{\{ github\.event\.pull_request\.base\.ref \}\}/)
  assert.match(gate, /HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/)
  assert.match(command, /--base "origin\/\$BASE_REF" --head "\$HEAD_SHA"/)
  assert.ok(!command.includes('${{'), 'no branch name is pasted into the shell command')
})
