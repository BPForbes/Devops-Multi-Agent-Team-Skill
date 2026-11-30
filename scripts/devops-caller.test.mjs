import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { callerOf, inputFor } from './devops-orchestrate.mjs'

const BA = 'agent-0b0b0b'
const OTHER = 'agent-0c0c0c'

test('a seat bound with DEVOPS_SEAT acts only as itself', () => {
  assert.equal(callerOf(undefined, BA), BA)
  assert.equal(callerOf(BA, BA), BA)
  assert.throws(() => callerOf(OTHER, BA), /bound to agent-0b0b0b; it cannot act as agent-0c0c0c/)
})

test('with no seat bound, --as names the seat the person speaks for', () => {
  assert.equal(callerOf(BA, undefined), BA)
  assert.equal(callerOf(BA, ''), BA)
  assert.equal(callerOf(undefined, undefined), undefined)
})

test('the command line takes its caller from the seat or --as, not from an input file', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'caller-')), 'input.json')
  fs.writeFileSync(file, JSON.stringify({ caller: BA, title: 'x' }))
  const argv = ['allocate', '--dest', '/p', '--input', file]
  assert.equal(inputFor(argv, {}).input.caller, undefined, 'a caller in the file is ignored')
  assert.equal(inputFor(argv, { DEVOPS_SEAT: OTHER }).input.caller, OTHER)
  assert.equal(inputFor([...argv, '--as', BA], {}).input.caller, BA)
  assert.throws(() => inputFor([...argv, '--as', BA], { DEVOPS_SEAT: OTHER }), /cannot act as/)
})
