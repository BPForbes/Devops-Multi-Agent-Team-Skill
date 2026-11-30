// The words publish-sign and publish-deny read `input.role` as the signature
// role. The guard's answer reaches a word as `input.granted`, so a typed
// signature role is never overwritten and a seat or Orchestration can sign.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { runWord } from './devops-orchestrate.mjs'

test('publish-sign reaches signChain with the role the person or seat typed', () => {
  const dest = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rt-pub-')))
  const git = args => execFileSync('git', ['-C', dest, ...args], { encoding: 'utf8' })
  git(['init', '-q', '-b', 'main'])
  git(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x'])
  fs.mkdirSync(path.join(dest, '.devops'), { recursive: true })
  fs.writeFileSync(path.join(dest, '.devops', 'loop.json'), JSON.stringify({
    state: 'running', ba: 'agent-0000a3', limit: 5, started: 't', sprints: ['sprint-aaaaaa'],
    reports: {}, carry: {}, scopes: {}, deferred: [], pause: null,
  }))
  const out = runWord(dest, 'publish-sign', { role: 'orchestration', caller: 'orchestration' })
  assert.equal(out.next, 'researcher')
})
