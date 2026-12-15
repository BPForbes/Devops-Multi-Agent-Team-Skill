import assert from 'node:assert/strict'
import test from 'node:test'

import { GATE_ALLOW, GATE_REFUSE, waitsForMeeting } from './devops-meeting-gate.mjs'

const write = name => ({ name, annotations: { readOnlyHint: false } })

test('the tools that record work wait; finishing work and the meeting itself do not', () => {
  for (const name of GATE_REFUSE) assert.ok(waitsForMeeting(write(name)), name)
  for (const name of ['work_complete', 'goal_done', 'meeting_hold', 'clock_advance']) {
    assert.ok(!waitsForMeeting(write(name)), name)
  }
})

test('default-deny: an unlisted write tool waits; a read-only tool never does', () => {
  assert.ok(waitsForMeeting(write('a_tool_added_later')))
  assert.ok(!waitsForMeeting({ name: 'clock_status', annotations: { readOnlyHint: true } }))
  assert.ok(waitsForMeeting({ name: 'clock_report', annotations: { readOnlyHint: true } }),
    'a refused tool waits even if it were marked read-only')
  assert.ok(GATE_ALLOW.every(name => !GATE_REFUSE.includes(name)))
})
