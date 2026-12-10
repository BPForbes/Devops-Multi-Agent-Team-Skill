import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { refreshIndex } from './devops-index.mjs'
import { findSymbol, projectDigest, projectMap } from './devops-project-map.mjs'
import { isInstalled } from './devops-packages.mjs'
import { pageRank, rankedFiles } from './devops-rank.mjs'
import { moduleMap, reuseSearch } from './devops-research.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const NONE = { treeSitter: null, ctags: null, scip: false }
const FILES = {
  'src/core.js': 'export function coreEngine() { return 1 }\nexport function coreHelper() {}\n',
  'src/api.js': "import { coreEngine } from './core.js'\n"
    + 'export function apiHandler() { return coreEngine() }\n',
  'src/ui.js': "import { apiHandler } from './api.js'\n"
    + 'export function renderPage() { return apiHandler() }\n',
  'lib/util.py': 'def utilityBelt():\n  pass\n',
  'lib/other.py': 'def otherThing():\n  pass\n',
  'README.md': '# project\n',
}

function project(files = FILES) {
  const dir = tempDir('pmap-', { real: true })
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  return dir
}

test('task files rank first, then their neighbours before unrelated files', () => {
  const files = ['a', 'b', 'c', 'd', 'e']
  const refs = [{ from: 'a', to: 'b', count: 3 }, { from: 'b', to: 'c', count: 3 },
    { from: 'd', to: 'e', count: 9 }]
  const order = rankedFiles(files, refs, new Set(['a'])).map(r => r.file)
  assert.equal(order[0], 'a')
  assert.ok(order.indexOf('b') < order.indexOf('d'))
  const total = [...pageRank(files, refs, new Set(['a'])).values()].reduce((x, y) => x + y, 0)
  assert.ok(Math.abs(total - 1) < 1e-6)
})

test('without focus a heavily referenced file ranks high', () => {
  const refs = [{ from: 'a', to: 'hub', count: 5 }, { from: 'b', to: 'hub', count: 5 },
    { from: 'c', to: 'hub', count: 5 }]
  assert.equal(rankedFiles(['a', 'b', 'c', 'hub', 'z'], refs)[0].file, 'hub')
})

test('project_map puts the task files first and stays inside the token budget', () => {
  const dir = project()
  const query = { files: ['lib/util.py'], maxTokens: 120, tools: NONE, mermaid: true }
  const map = projectMap(dir, query)
  assert.equal(map.files[0].file, 'lib/util.py')
  assert.ok(map.tokens <= 120, `${map.tokens} tokens`)
  assert.match(map.text, /utilityBelt/)
  assert.match(map.mermaid, /^graph TD/)
  assert.ok(map.methods.includes('regex'))
  assert.ok(!map.files.some(f => f.file === 'README.md'))
})

test('a small budget shows fewer files and says so; the default comes from standards', () => {
  const dir = project()
  const small = projectMap(dir, { maxTokens: 20, tools: NONE })
  assert.equal(small.truncated, true)
  assert.equal(projectMap(dir, { tools: NONE }).budget, 1024)
  fs.mkdirSync(path.join(dir, '.devops'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.devops/standards.json'),
    JSON.stringify({ schemaVersion: 1, map: { maxTokens: 64 } }))
  assert.equal(projectMap(dir, {}).budget, 64)
})

test('a topic or a symbol sets the focus', () => {
  const dir = project()
  assert.deepEqual(projectMap(dir, { topic: 'utility' }).focus, ['lib/util.py'])
  assert.deepEqual(projectMap(dir, { symbol: 'coreEngine' }).focus, ['src/core.js'])
})

test('symbol_find gives definitions with their method and the files that use them', () => {
  const dir = project()
  const found = findSymbol(dir, 'coreEngine')
  assert.equal(found.definitions[0].file, 'src/core.js')
  const better = isInstalled('universal-ctags', dir) || isInstalled('web-tree-sitter', dir)
  const method = found.definitions[0].method
  assert.ok(better ? method !== 'scip' : method === 'regex')
  assert.deepEqual(found.usedBy.map(u => u.file), ['src/api.js'])
  assert.deepEqual(findSymbol(dir, 'nothingLikeThis').definitions, [])
})

test('project_map without an index and refresh=false says what to do', () => {
  assert.throws(() => projectMap(project(), { refresh: false }), /no index yet/)
})

test('module_map from the fresh index equals the walk, and falls back when stale', () => {
  const dir = project()
  const walked = moduleMap(dir)
  refreshIndex(dir, { tools: NONE })
  assert.deepEqual(moduleMap(dir), walked)
  fs.writeFileSync(path.join(dir, 'src/ui.js'), "import { x } from '../lib/util.py'\n")
  const changed = moduleMap(dir)
  assert.notDeepEqual(changed.edges, walked.edges)
})

test('reuse_search answers a defined name from the index and the rest from text', () => {
  const dir = project()
  const plain = reuseSearch(dir, ['coreEngine', 'README'])
  refreshIndex(dir, { tools: NONE })
  const out = reuseSearch(dir, ['coreEngine', 'README'])
  const [first, second] = out.results
  assert.equal(first.matches[0].kind, 'definition')
  assert.equal(first.matches[0].file, 'src/core.js')
  assert.ok(first.matches.some(m => m.kind === 'use' && m.file === 'src/api.js'))
  assert.deepEqual(second, plain.results[1])
  assert.deepEqual(Object.keys(out), Object.keys(plain))
})

test('reuse_search is unchanged when there is no index', () => {
  const out = reuseSearch(project(), ['coreEngine'])
  assert.equal(out.results[0].matches[0].kind, 'definition')
  assert.ok(out.searchedFiles > 0)
})

test('the command line prints the map and finds a symbol', () => {
  const dir = project()
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devops-project-map.mjs')
  const run = args => spawnSync(process.execPath, [script, ...args, '--dest', dir],
    { encoding: 'utf8' })
  assert.match(run(['map', '--file', 'src/core.js']).stdout, /coreEngine/)
  assert.equal(JSON.parse(run(['find', 'renderPage']).stdout).definitions[0].file, 'src/ui.js')
  assert.equal(run(['bogus']).status, 2)
})

test('project_digest hands only the ranked files to the local tool', () => {
  const dir = project()
  const seen = []
  const run = (dest, files) => {
    seen.push(files)
    const out = path.join(dest, '.devops/index/digest.txt')
    fs.writeFileSync(out, 'digest')
    return { ok: true, out }
  }
  const out = projectDigest(dir, { files: ['lib/util.py'], maxFiles: 2, run, tools: NONE })
  assert.equal(out.installed, true)
  assert.equal(out.files[0], 'lib/util.py')
  assert.equal(out.files.length, 2)
  assert.deepEqual(seen[0], out.files)
  assert.equal(out.digest, path.join('.devops', 'index', 'digest.txt'))
  assert.equal(out.bytes, 6)
})

const HAS_GITINGEST = isInstalled('gitingest')

test('project_digest prints the install line when gitingest is absent',
  { skip: HAS_GITINGEST }, () => {
    const out = projectDigest(project(), {})
    assert.equal(out.installed, false)
    assert.equal(out.install, 'pip install gitingest')
  })

test('no budget is too small to keep: the map never exceeds maxTokens', () => {
  const dir = project()
  for (const maxTokens of [1, 2, 5]) {
    const map = projectMap(dir, { maxTokens, tools: NONE })
    assert.ok(map.tokens <= maxTokens, `${map.tokens} tokens for a budget of ${maxTokens}`)
  }
})

test('refresh=false uses the stored index as it is, even when files have changed', () => {
  const dir = project()
  refreshIndex(dir, { tools: NONE })
  fs.writeFileSync(path.join(dir, 'lib/util.py'), 'def renamedBelt():\n  pass\n')
  const map = projectMap(dir, { refresh: false, maxTokens: 400 })
  assert.match(map.text, /utilityBelt/)
  assert.doesNotMatch(map.text, /renamedBelt/)
})

test('reuse_search leaves secret files out of indexed answers', () => {
  const dir = project({ ...FILES,
    'src/secrets.js': 'export function coreEngine() { return "hidden" }\n' })
  refreshIndex(dir, { tools: NONE })
  const files = reuseSearch(dir, ['coreEngine']).results[0].matches.map(m => m.file)
  assert.ok(!files.includes('src/secrets.js'), files.join(', '))
})

test('a short name the index does not track as a use is also found by text', () => {
  const dir = project({ 'src/core.js': 'export function run() { return 1 }\n',
    'src/api.js': "import { run } from './core.js'\nexport const apiHandler = () => run()\n" })
  refreshIndex(dir, { tools: NONE })
  const files = reuseSearch(dir, ['run']).results[0].matches.map(m => m.file)
  assert.ok(files.includes('src/core.js'))
  assert.ok(files.includes('src/api.js'))
})
