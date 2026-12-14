import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { COMMENT_ROLES, ROLE_KINDS } from './devops-scrum.mjs'

const DOC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills',
  'devops-multi-agent-team', 'references', 'agent-communication.md')

test('the communication reference names every comment role and every kind it may write', () => {
  const text = fs.readFileSync(DOC, 'utf8')
  for (const kind of new Set(Object.values(ROLE_KINDS).flat())) {
    assert.match(text, new RegExp(`^\\| ${kind} \\|`, 'm'), `kind ${kind} is documented`)
  }
  assert.ok(COMMENT_ROLES.length >= 8)
  for (const tool of ['thread_open', 'thread_reply', 'thread_resolve', 'handoff_send',
    'meeting_hold', 'publish-approve']) {
    assert.match(text, new RegExp(tool), `${tool} is named`)
  }
})
