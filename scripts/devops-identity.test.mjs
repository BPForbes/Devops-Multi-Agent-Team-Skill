import assert from 'node:assert/strict'
import test from 'node:test'

import { roleMayUse } from './devops-identity.mjs'

test('the manager cannot push, approve or change gates', () => {
  assert.equal(roleMayUse('manager', 'push'), false)
  assert.equal(roleMayUse('manager', 'approve'), false)
  assert.equal(roleMayUse('manager', 'gate'), false)
  assert.equal(roleMayUse('manager', 'board'), true)
})
