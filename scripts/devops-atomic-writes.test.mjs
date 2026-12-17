// S-49: the files a person owns are written atomically, through the fileWriter
// factory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test, { mock } from 'node:test'

import { AGENT_TEAMS_ENV, setEnv, setPluginEnabled } from './devops-claude-settings.mjs'
import { changeSetting } from './devops-config.mjs'
import { snapshot } from './devops-cleanup.mjs'
import { refreshIndex } from './devops-index.mjs'
import { buildMindMap, mindMapNote } from './devops-mindmap.mjs'
import { tagHistory, versionSeen } from './devops-tags.mjs'
import { addLocalLanguage, connectClients, install } from './devops-setup.mjs'
import { guidance, newStory } from './devops-stories.mjs'
import { tempDir } from './devops-test-tmp.mjs'
import {
  fileWriter, writeAtomic, writeBoard, writeConfig, writeGenerated,
} from './devops-store.mjs'

const REFUSED = 'disk refused the rename'
const KEPT = Buffer.from([0x7b, 0x0a, 0xc3, 0x28, 0x00, 0x20, 0x7d, 0x0a])
const KEPT_STANDARDS = Buffer.from(
  '{ "schemaVersion": 1, "defaults": { "function": { "maxLines": 50 } } } \n')
const KEPT_JSON = Buffer.from('{ "keep": "\u00e9\\u0000", "env": {} } \n')
const realRename = fs.renameSync

const project = () => {
  const dir = tempDir('dmat-atomic-', { real: true })
  fs.writeFileSync(path.join(dir, 'a.py'), 'print(1)\n')
  return dir
}

const leftovers = dir => fs.readdirSync(dir, { recursive: true })
  .filter(name => String(name).endsWith('.tmp'))

/** Refuses every rename whose destination ends with `suffix`; returns how many it refused. */
function refuseRename(suffix) {
  const refused = []
  mock.method(fs, 'renameSync', (from, to) => {
    if (String(to).endsWith(suffix)) {
      refused.push(to)
      throw new Error(REFUSED)
    }
    return realRename(from, to)
  })
  return refused
}

test('writeAtomic replaces the file, keeps its mode, and flushes only when asked', () => {
  const dir = project()
  const file = path.join(dir, 'x.json')
  fs.writeFileSync(file, 'old', { mode: 0o640 })
  fs.chmodSync(file, 0o640)
  const flushes = mock.method(fs, 'fsyncSync')
  writeAtomic(file, 'plain')
  assert.equal(flushes.mock.callCount(), 0)
  writeAtomic(file, 'flushed', { fsync: true })
  assert.ok(flushes.mock.callCount() >= 1, 'the file is flushed')
  mock.restoreAll()
  assert.equal(fs.readFileSync(file, 'utf8'), 'flushed')
  assert.equal(fs.statSync(file).mode & 0o777, 0o640)
  assert.deepEqual(leftovers(dir), [])
})

test('the writers differ only in flushing: config is flushed, board and generated are not', () => {
  const dir = project()
  const flushes = mock.method(fs, 'fsyncSync')
  writeBoard(path.join(dir, 'b.json'), 'b')
  writeGenerated(path.join(dir, 'g.md'), 'g')
  assert.equal(flushes.mock.callCount(), 0)
  writeConfig(path.join(dir, 'c.json'), 'c')
  const own = fileWriter({ fsync: true })
  own(path.join(dir, 'd.json'), 'd')
  assert.ok(flushes.mock.callCount() >= 2)
  mock.restoreAll()
  assert.equal(fs.readFileSync(path.join(dir, 'd.json'), 'utf8'), 'd')
})

test('a failed write or rename removes the temp file and leaves the old bytes', () => {
  const dir = project()
  const file = path.join(dir, 'kept.json')
  fs.writeFileSync(file, KEPT)
  const rename = mock.method(fs, 'renameSync', () => { throw new Error(REFUSED) })
  assert.throws(() => writeAtomic(file, 'new'), new RegExp(REFUSED))
  rename.mock.restore()
  assert.ok(Buffer.compare(fs.readFileSync(file), KEPT) === 0)
  assert.deepEqual(leftovers(dir), [])
  mock.method(fs, 'writeSync', () => { throw new Error('disk full') })
  assert.throws(() => writeAtomic(file, 'new', { fsync: true }), /disk full/)
  mock.restoreAll()
  assert.ok(Buffer.compare(fs.readFileSync(file), KEPT) === 0)
  assert.deepEqual(leftovers(dir), [])
})

test('a link is refused, never replaced, so .claude/settings.local.json stays a link', () => {
  const dir = project()
  const real = path.join(dir, 'dotfiles', 'settings.local.json')
  const link = path.join(dir, '.claude', 'settings.local.json')
  fs.mkdirSync(path.dirname(real), { recursive: true })
  fs.mkdirSync(path.dirname(link), { recursive: true })
  fs.writeFileSync(real, KEPT_JSON)
  fs.symlinkSync(real, link)
  assert.throws(() => setEnv(dir, { name: AGENT_TEAMS_ENV, value: '1', apply: true }),
    /symbolic link/)
  assert.throws(() => writeAtomic(link, 'x'), /refusing to replace a symbolic link/)
  assert.ok(fs.lstatSync(link).isSymbolicLink())
  assert.ok(Buffer.compare(fs.readFileSync(real), KEPT_JSON) === 0)
  assert.deepEqual(leftovers(dir), [])
})

/** The person-owned files: where each is, what it holds before, and the call that rewrites it. */
const WRITES = [
  ['.devops/standards.json', dir => changeSetting(dir, {
    op: 'set', path: 'defaults.function.maxLines', value: '40', apply: true }), KEPT_STANDARDS],
  ['.devops/languages.local.json', dir => addLocalLanguage(dir,
    { id: 'javascript', name: 'JS' }, { apply: true }), KEPT_JSON],
  ['AGENTS.md', dir => install({ dest: dir, target: 'codex' }), KEPT],
  ['.devops/project.md', dir => install({ dest: dir, target: 'claude', force: true }), KEPT],
  ['.gitignore', dir => install({ dest: dir, target: 'claude' }), KEPT],
  ['.mcp.json', dir => connectClients({ dest: dir, clients: 'claude' }), KEPT_JSON],
  ['.codex/config.toml', dir => connectClients({ dest: dir, clients: 'codex' }), KEPT],
  ['.claude/settings.json', dir => setPluginEnabled(dir, { enabled: false, apply: true }),
    KEPT_JSON],
  ['.claude/settings.local.json', dir => setEnv(dir, {
    name: AGENT_TEAMS_ENV, value: '1', apply: true }), KEPT_JSON],
]

for (const [rel, run, seed] of WRITES) {
  test(`a refused write leaves ${rel} byte for byte, with no temp file`, () => {
    const dir = project()
    const file = path.join(dir, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, seed)
    const refused = refuseRename(rel.split('/').at(-1))
    try {
      assert.throws(() => run(dir), new RegExp(REFUSED))
    } finally {
      mock.restoreAll()
    }
    assert.ok(refused.length > 0, `the write of ${rel} was attempted`)
    assert.ok(Buffer.compare(fs.readFileSync(file), seed) === 0, `${rel} changed`)
    assert.deepEqual(leftovers(dir), [])
  })
}

/** A project with one commit and a tag, for the tag history. */
function taggedProject() {
  const dir = project()
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 't')
  git('config', 'user.email', 't@t')
  git('add', '.')
  git('commit', '-q', '-m', 'feat: first')
  git('tag', '-a', 'v1.0.0', '-m', 'one')
  return dir
}

/** The generated files: each is replaced whole, and a refused rename leaves its old bytes. */
const GENERATED_WRITES = [
  ['.devops/index/index.json', dir => refreshIndex(dir, { full: true }), KEPT_JSON],
  ['.devops/index/.gitignore', dir => refreshIndex(dir, { full: true }), KEPT],
  ['.devops/mindmap/mindmap.json', dir => buildMindMap(dir, { save: true }), KEPT],
  ['.devops/mindmap/MINDMAP.md', dir => buildMindMap(dir, { save: true }), KEPT],
  ['.devops/mindmap/OVERVIEW.md', dir => buildMindMap(dir, { save: true }), KEPT],
  ['.devops/mindmap/NOTES.md', dir => mindMapNote(dir,
    { node: 'project', text: 'a note', apply: true }), KEPT],
  ['.devops/tags/history.json', dir => tagHistory(dir, { save: true }), KEPT_JSON],
  ['devops-skill/thoughts/non-final/cleanup-before.json', dir => snapshot(dir, 'before',
    { summary: {} }, { save: true }), KEPT_JSON],
]

for (const [rel, run, seed] of GENERATED_WRITES) {
  test(`a refused write leaves ${rel} byte for byte, with no temp file`, () => {
    const dir = taggedProject()
    const file = path.join(dir, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, seed)
    const refused = refuseRename(rel.split('/').at(-1))
    try {
      assert.throws(() => run(dir), new RegExp(REFUSED))
    } finally {
      mock.restoreAll()
    }
    assert.ok(refused.length > 0, `the write of ${rel} was attempted`)
    assert.ok(Buffer.compare(fs.readFileSync(file), seed) === 0, `${rel} changed`)
    assert.deepEqual(leftovers(dir), [])
  })
}

test('a refused write leaves the version record as it was', () => {
  const dir = project()
  const file = path.join(dir, '.devops', 'version.json')
  fs.mkdirSync(path.dirname(file))
  fs.writeFileSync(file, KEPT_JSON)
  refuseRename('version.json')
  try {
    assert.throws(() => versionSeen(file, '2.0.0', { mark: true }), new RegExp(REFUSED))
  } finally {
    mock.restoreAll()
  }
  assert.ok(Buffer.compare(fs.readFileSync(file), KEPT_JSON) === 0)
  assert.deepEqual(leftovers(dir), [])
})

test('a refused write leaves the story catalog, a story and the guidance as they were', () => {
  const dir = project()
  install({ dest: dir, target: 'claude' })
  newStory(dir, { id: 'CLI-01', title: 'first' }, { apply: true })
  guidance(dir, { apply: true })
  const catalog = path.join(dir, '.devops/stories/catalog.json')
  const before = fs.readFileSync(catalog)
  const guide = path.join(dir, '.devops/stories/guidance.md')
  const guideBefore = fs.readFileSync(guide)
  for (const [suffix, run] of [
    ['catalog.json', () => newStory(dir, { id: 'CLI-02', title: 'second' }, { apply: true })],
    ['guidance.md', () => guidance(dir, { apply: true })],
  ]) {
    refuseRename(suffix)
    try {
      assert.throws(run, new RegExp(REFUSED))
    } finally {
      mock.restoreAll()
    }
  }
  assert.ok(Buffer.compare(fs.readFileSync(catalog), before) === 0)
  assert.ok(Buffer.compare(fs.readFileSync(guide), guideBefore) === 0)
  assert.deepEqual(leftovers(dir), [])
})

/** Tier 1: the modules that write person-owned files. They write only through a fileWriter. */
const TIER_ONE = [
  'devops-config.mjs', 'devops-setup.mjs', 'devops-claude-settings.mjs', 'devops-stories.mjs',
  'devops-tags.mjs', 'devops-ghas.mjs',
]

/** Tier 2: the modules that write files the plugin can generate again. No allow-list entries. */
const TIER_TWO = [
  'devops-index.mjs', 'devops-mindmap.mjs', 'devops-cleanup.mjs',
]

/** The remaining direct writes: the trimmed line, and why it is not a person-owned file. */
const ALLOWED = {
  'devops-setup.mjs': [{
    line: 'fs.copyFileSync(source, target)',
    reason: 'copies the kit files that install generates again; copyFileSync keeps their mode',
  }],
}

const DIRECT_WRITE = [
  /\b(?:writeFileSync|appendFileSync|copyFileSync|cpSync|createWriteStream)\b/,
  /\.\s*(?:writeFile|appendFile|copyFile|cp)\s*\(/,
  /node:fs\/promises|from\s+['"]fs\/promises['"]/,
]

/** The trimmed lines of `source` that write a file directly, by any alias or import. */
const directWrites = source => source.split('\n').map(line => line.trim())
  .filter(line => !line.startsWith('//') && DIRECT_WRITE.some(re => re.test(line)))

test('the fence catches each way of writing a file directly', () => {
  for (const line of [
    'fs.writeFileSync(a, b)', 'fs.writeFileSync (a, b)', 'writeFileSync(a, b)',
    "import { writeFileSync as put } from 'node:fs'", 'const { appendFileSync } = fs',
    'fs.copyFileSync(a, b)', 'await fs.promises.writeFile(a, b)', 'fsp.appendFile(a, b)',
    'fs.createWriteStream(a)', "import fsp from 'node:fs/promises'", 'fs.cpSync(a, b, {})',
  ]) assert.equal(directWrites(line).length, 1, line)
  const clean = 'writeConfig(a, b)\nfs.readFileSync(a)\n// fs.writeFileSync(a)'
  assert.deepEqual(directWrites(clean), [])
})

test('fence: tier-1 and tier-2 modules write only through a fileWriter, bar the list', () => {
  const here = path.dirname(new URL(import.meta.url).pathname)
  for (const name of [...TIER_ONE, ...TIER_TWO]) {
    const found = directWrites(fs.readFileSync(path.join(here, name), 'utf8'))
    const allowed = (ALLOWED[name] ?? []).map(entry => entry.line)
    assert.ok((ALLOWED[name] ?? []).every(entry => entry.reason.length > 0))
    assert.deepEqual(found.filter(line => !allowed.includes(line)), [], `${name} writes directly`)
    const stale = allowed.filter(line => !found.includes(line))
    assert.deepEqual(stale, [], `${name} allow-list is stale`)
  }
})

test('writeAtomic keeps a 0o664 mode even under a 022 umask', () => {
  const dir = project()
  const file = path.join(dir, 'm.json')
  fs.writeFileSync(file, 'old')
  fs.chmodSync(file, 0o664)
  const before = process.umask(0o022)
  try {
    writeAtomic(file, 'new')
  } finally {
    process.umask(before)
  }
  assert.equal(fs.statSync(file).mode & 0o777, 0o664)
})

test('a dangling link is refused too', () => {
  const dir = project()
  const link = path.join(dir, 'dangling.json')
  fs.symlinkSync(path.join(dir, 'missing.json'), link)
  assert.throws(() => writeAtomic(link, 'x'), /symbolic link/)
  assert.ok(fs.lstatSync(link).isSymbolicLink())
  assert.equal(fs.existsSync(path.join(dir, 'missing.json')), false)
})

test('a new file gets the umask default, never wider: 0644 under 022, 0600 under 077', () => {
  const dir = project()
  for (const [umask, expected] of [[0o022, 0o644], [0o077, 0o600]]) {
    const file = path.join(dir, `new-${umask}.json`)
    const before = process.umask(umask)
    try {
      writeAtomic(file, 'x')
    } finally {
      process.umask(before)
    }
    assert.equal(fs.statSync(file).mode & 0o777, expected)
  }
})

test('a temp file this call did not create is left alone, and the error propagates', () => {
  const dir = project()
  const file = path.join(dir, 'e.json')
  fs.writeFileSync(file, KEPT)
  mock.method(crypto, 'randomBytes', () => Buffer.from([1, 2, 3, 4]))
  const foreign = `${file}.${process.pid}.01020304.tmp`
  fs.writeFileSync(foreign, 'not ours')
  try {
    assert.throws(() => writeAtomic(file, 'x'), { code: 'EEXIST' })
  } finally {
    mock.restoreAll()
  }
  assert.equal(fs.readFileSync(foreign, 'utf8'), 'not ours')
  assert.ok(Buffer.compare(fs.readFileSync(file), KEPT) === 0)
})

test('the temp file is flushed before the rename, not only the directory', () => {
  const dir = project()
  const file = path.join(dir, 'f.json')
  const flushed = []
  const realOpen = fs.openSync
  const fds = new Map()
  mock.method(fs, 'openSync', (target, ...rest) => {
    const fd = realOpen(target, ...rest)
    fds.set(fd, String(target))
    return fd
  })
  mock.method(fs, 'fsyncSync', fd => { flushed.push(fds.get(fd)) })
  try {
    writeAtomic(file, 'x', { fsync: true })
  } finally {
    mock.restoreAll()
  }
  assert.ok(flushed.some(name => name.endsWith('.tmp')), `flushed: ${flushed}`)
})
