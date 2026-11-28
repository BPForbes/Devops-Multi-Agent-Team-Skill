import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  releaseCarries, SEEN_FILE, setVersion, tagCreate, tagPr, versionSeen,
} from './devops-tags.mjs'

const who = { NAME: 'T', EMAIL: 't@example.com' }
// Tag creation reads its tagger from the process environment, so a runner with
// no global git identity still makes the tags.
Object.assign(process.env, {
  GIT_AUTHOR_NAME: who.NAME, GIT_AUTHOR_EMAIL: who.EMAIL,
  GIT_COMMITTER_NAME: who.NAME, GIT_COMMITTER_EMAIL: who.EMAIL,
})
const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: who.NAME, GIT_AUTHOR_EMAIL: who.EMAIL,
  GIT_COMMITTER_NAME: who.NAME, GIT_COMMITTER_EMAIL: who.EMAIL,
}

function repo(version = '0.1.0') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dmat-versions-')))
  const git = args => spawnSync('git', args, { cwd: dir, env: ENV, encoding: 'utf8' })
  git(['init', '-q'])
  fs.mkdirSync(path.join(dir, '.claude-plugin'))
  const manifest = JSON.stringify({ name: 'x', version }, null, 2)
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), manifest)
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', version }, null, 2))
  git(['add', '-A'])
  git(['commit', '-q', '-m', 'start'])
  return { dir, git }
}

test('a PR is tagged pr-<number> once; tags are never moved', () => {
  const { dir } = repo()
  assert.equal(tagPr(dir, { number: 31 }).applied, false, 'a plan changes nothing')
  assert.equal(tagPr(dir, { number: 31, apply: true }).applied, true)
  assert.throws(() => tagPr(dir, { number: 31, apply: true }), /never moved/)
  assert.throws(() => tagPr(dir, { number: 0 }), /whole number/)
})

test('a release version is set in the files, and its tag waits for the commit', () => {
  const { dir, git } = repo()
  const set = setVersion(dir, { version: 'v0.2.0' })
  assert.deepEqual(set.changed.sort(), ['.claude-plugin/plugin.json', 'package.json'])
  assert.equal(releaseCarries(dir, 'v0.2.0', 'HEAD').ok, false, 'the commit does not carry it yet')
  const early = () => tagCreate(dir, { version: 'v0.2.0', apply: true, release: true })
  assert.throws(early, /do not say 0.2.0/)
  git(['add', '-A'])
  git(['commit', '-q', '-m', 'release 0.2.0'])
  assert.equal(releaseCarries(dir, 'v0.2.0', 'HEAD').ok, true)
  const tag = tagCreate(dir, { version: 'v0.2.0', apply: true, release: true })
  assert.equal(tag.applied, true)
  assert.throws(() => setVersion(dir, { version: '0.3.0-rc.1' }), /not a release version/)
})

test('release_version refuses a non-plugin root and a symlinked version file', () => {
  const consumer = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dmat-consumer-')))
  const app = JSON.stringify({ name: 'app', version: '1.0.0' })
  fs.writeFileSync(path.join(consumer, 'package.json'), app)
  assert.throws(() => setVersion(consumer, { version: '0.2.0' }), /plugin package/)

  const { dir } = repo()
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dmat-outside-')))
  const escape = path.join(outside, 'package.json')
  fs.writeFileSync(escape, JSON.stringify({ name: 'x', version: '0.1.0' }))
  fs.rmSync(path.join(dir, 'package.json'))
  fs.symlinkSync(escape, path.join(dir, 'package.json'))
  assert.throws(() => setVersion(dir, { version: '0.2.0' }), /symbolic link/)
})

test('the version seen is recorded once, so a new version is reported once', () => {
  const { dir } = repo()
  const file = path.join(dir, SEEN_FILE)
  const first = versionSeen(file, '0.2.0', { mark: false })
  assert.equal(first.newer, true)
  versionSeen(file, '0.2.0', { mark: true })
  assert.equal(versionSeen(file, '0.2.0').newer, false)
  assert.match(versionSeen(file, '0.3.0').notice, /new version 0.3.0/)
})
