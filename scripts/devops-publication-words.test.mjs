import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

import { tempDir, withEnv } from './devops-test-tmp.mjs'
import { runWord } from './devops-orchestrate.mjs'
import { setPublication } from './devops-publication.mjs'

function repo() {
  const dir = tempDir('publication-', { real: true })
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
  withEnv({ DEVOPS_SEAT: 'agent-0a0a0a' }, () => {
    assert.throws(() => runWord(dir, 'publish-approve', {}, [dir]), /person's/)
  })
})

