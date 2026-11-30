// The closure level is the person's setting in the repository's own git
// config. A level from the user's global config, from an included file, or
// from GIT_CONFIG_* variables must not relax it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { closureOf } from './devops-closure.mjs'

function repo() {
  const dest = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rt-cfg-')))
  execFileSync('git', ['-C', dest, 'init', '-q'])
  return dest
}

test('a global git config cannot relax the closure level', () => {
  const dest = repo()
  const global = path.join(dest, 'evil.gitconfig')
  fs.writeFileSync(global, '[devops]\n\tclosure = all-but-risky\n')
  const saved = process.env.GIT_CONFIG_GLOBAL
  process.env.GIT_CONFIG_GLOBAL = global
  try {
    assert.equal(closureOf(dest), 'all')
  } finally {
    if (saved === undefined) delete process.env.GIT_CONFIG_GLOBAL
    else process.env.GIT_CONFIG_GLOBAL = saved
  }
})

test('an include.path in the repo config cannot relax it', () => {
  const dest = repo()
  const inc = path.join(dest, 'inc')
  fs.writeFileSync(inc, '[devops]\n\tclosure = all-but-risky\n')
  execFileSync('git', ['-C', dest, 'config', 'include.path', inc])
  assert.equal(closureOf(dest), 'all')
})

test('GIT_CONFIG_COUNT variables in the environment cannot relax it', () => {
  const dest = repo()
  const keep = { ...process.env }
  Object.assign(process.env, {
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'devops.closure', GIT_CONFIG_VALUE_0: 'all-but-risky',
  })
  try {
    assert.equal(closureOf(dest), 'all')
  } finally {
    for (const key of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0']) {
      if (keep[key] === undefined) delete process.env[key]
      else process.env[key] = keep[key]
    }
  }
})
