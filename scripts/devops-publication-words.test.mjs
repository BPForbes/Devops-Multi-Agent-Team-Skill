import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { runWord } from './devops-orchestrate.mjs'
import { setPublication } from './devops-publication.mjs'

function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publication-')))
  const git = args => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
  git(['init', '-q', '-b', 'main'])
  git(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x'])
  return dir
}

test('the publication readiness word names what still blocks publishing', () => {
  const dir = repo()
  setPublication(dir, 'feat/indepen-side-push')
  const status = runWord(dir, 'publication', {}, { roots: [dir] })
  assert.equal(status.branch, 'feat/indepen-side-push')
  assert.equal(status.ready, false)
  assert.match(status.blockers[0], /not signed off/)
})

test('publish-approve is refused when a seat is bound', () => {
  const dir = repo()
  const before = process.env.DEVOPS_SEAT
  process.env.DEVOPS_SEAT = 'agent-0a0a0a'
  try {
    assert.throws(
      () => runWord(dir, 'publish-approve', {}, [dir]),
      /publish-approve is the person's/,
    )
  } finally {
    if (before === undefined) delete process.env.DEVOPS_SEAT
    else process.env.DEVOPS_SEAT = before
  }
})

