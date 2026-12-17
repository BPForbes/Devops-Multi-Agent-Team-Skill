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
