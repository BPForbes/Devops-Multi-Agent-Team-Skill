import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  ensurePublication, publicationOf, setPublication, sideBranchName,
} from './devops-publication.mjs'

function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publication-')))
  const git = args => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
  git(['init', '-q', '-b', 'main'])
  git(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x'])
  return dir
}

test('the person marks a publication branch; the mark is read back and shared by worktrees', () => {
  const dir = repo()
  assert.equal(publicationOf(dir), undefined)
  assert.equal(setPublication(dir, ' feat/indepen-side-push '), 'feat/indepen-side-push')
  assert.equal(publicationOf(dir), 'feat/indepen-side-push')
})

test('a publication name is a valid git branch name', () => {
  const dir = repo()
  assert.throws(() => setPublication(dir, 'bad..name'), /not a valid branch name/)
  assert.throws(() => setPublication(dir, 'has space'), /not a valid branch name/)
  assert.throws(() => setPublication(dir, ''), /name the publication branch/)
  assert.equal(publicationOf(dir), undefined)
})

test('side branches are named by department and topic, and nothing else', () => {
  assert.equal(sideBranchName('dev', 'login-ui'), 'side/dev-login-ui')
  assert.throws(() => sideBranchName('Dev', 'x'), /lower-case/)
  assert.throws(() => sideBranchName('dev', 'a/b'), /lower-case/)
  assert.throws(() => sideBranchName('dev', 'x'.repeat(41)), /lower-case/)
})

test('the first sprint creates the publication branch, unless the person named one', () => {
  const dir = repo()
  const made = ensurePublication(dir, { title: 'Sprint 1: Login & sign-up' })
  assert.deepEqual(made, { branch: 'feat/sprint-1-login-sign-up', created: true })
  assert.equal(publicationOf(dir), 'feat/sprint-1-login-sign-up')
  const again = ensurePublication(dir, { title: 'Sprint 2' })
  assert.equal(again.created, false, 'an existing mark is kept')
})

test('a branch name the person gives is the publication branch, not the generated one', () => {
  const dir = repo()
  setPublication(dir, 'feat/indepen-side-push')
  const made = ensurePublication(dir, { title: 'Sprint 1' })
  assert.deepEqual(made, { branch: 'feat/indepen-side-push', created: true })
  assert.equal(ensurePublication(dir, { title: 'Sprint 2' }).created, false)
})

test('a mark made before the first commit gets its branch from a later call', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publication-')))
  const git = args => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
  git(['init', '-q', '-b', 'main'])
  const early = ensurePublication(dir, { name: 'feat/later' })
  assert.equal(early.created, false)
  assert.match(early.reason, /no commit yet/)
  git(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x'])
  const later = ensurePublication(dir, { title: 'Sprint 1' })
  assert.deepEqual(later, { branch: 'feat/later', created: true })
  assert.match(git(['branch', '--list', 'feat/later']), /feat\/later/)
})

test('checkout shorthand is refused instead of stored as written', () => {
  const dir = repo()
  assert.throws(() => setPublication(dir, '@{-1}'), /not a valid branch name/)
  assert.equal(publicationOf(dir), undefined)
})

test('an include file cannot supply the publication branch', () => {
  const dir = repo()
  const evil = path.join(os.tmpdir(), `evil-${process.pid}.cfg`)
  fs.writeFileSync(evil, '[devops]\n\tpublication = feat/evil\n')
  execFileSync('git', ['-C', dir, 'config', 'include.path', evil])
  assert.equal(execFileSync('git', ['-C', dir, 'config', '--get', 'devops.publication'],
    { encoding: 'utf8' }).trim(), 'feat/evil', 'git itself follows the include')
  assert.equal(publicationOf(dir), undefined)
})
