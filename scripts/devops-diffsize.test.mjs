import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { diffSize, parseNumstat } from './devops-diffsize.mjs'

test('numstat lines add up; a binary file counts as a file with no lines', () => {
  const text = '3\t1\ta.mjs\n10\t0\tb.mjs\n-\t-\timg.png\n'
  assert.deepEqual(parseNumstat(text),
    { files: 3, added: 13, removed: 1, binary: 1, lines: 14 })
  assert.equal(parseNumstat('').files, 0)
})

test('diffSize reads a real repository and refuses a range or an option', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'diffsize-'))
  const git = args => execFileSync('git', args, { cwd: root, stdio: 'ignore' })
  git(['init', '-q'])
  git(['config', 'user.email', 'a@b.c'])
  git(['config', 'user.name', 'a'])
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'one'])
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\ntwo\nthree\n')
  git(['commit', '-q', '-am', 'two'])
  const size = diffSize(root, { from: 'HEAD~1', to: 'HEAD' })
  assert.deepEqual(size, { files: 1, added: 2, removed: 0, binary: 0, lines: 2 })
  assert.throws(() => diffSize(root, { from: 'HEAD~1..HEAD', to: 'HEAD' }), /plain ref/)
  assert.throws(() => diffSize(root, { from: '--output=x', to: 'HEAD' }), /not allowed/)
})

/** A repository with one commit of `before` files, then a second commit made by `change`. */
function twoCommits(change) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'diffsize-'))
  const git = args => execFileSync('git', args, { cwd: root, stdio: 'ignore' })
  git(['init', '-q'])
  git(['config', 'user.email', 'a@b.c'])
  git(['config', 'user.name', 'a'])
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n')
  git(['add', '.'])
  git(['commit', '-q', '-m', 'one'])
  change(root)
  git(['add', '-A'])
  git(['commit', '-q', '--allow-empty', '-m', 'two'])
  return root
}

const REFS = { from: 'HEAD~1', to: 'HEAD' }

test('an empty diff is all zeros', () => {
  const root = twoCommits(() => {})
  assert.deepEqual(diffSize(root, REFS), { files: 0, added: 0, removed: 0, binary: 0, lines: 0 })
})

test('a binary file counts as a file and a binary, with no lines', () => {
  const bytes = Buffer.from([0, 1, 2, 0])
  const root = twoCommits(dir => fs.writeFileSync(path.join(dir, 'b.bin'), bytes))
  assert.deepEqual(diffSize(root, REFS), { files: 1, added: 0, removed: 0, binary: 1, lines: 0 })
})

test('a diff whose numstat is over 1 MiB is read whole', () => {
  const files = 12000
  const root = twoCommits(dir => {
    const long = 'x'.repeat(100)
    for (let i = 0; i < files; i += 1) fs.writeFileSync(path.join(dir, `${long}${i}`), 'a\n')
  })
  const size = diffSize(root, REFS)
  assert.equal(size.files, files)
  assert.equal(size.added, files)
})
