import assert from 'node:assert/strict'
import test from 'node:test'

import { analystFor } from './devops-roster.mjs'

const planning = (record, at = '2026-12-01T10:00:00Z') => ({
  kind: 'planning', team: 'team-a1a1a1', state: 'held', sprint: 'sprint-aaaaaa',
  held_at: at, record,
})

test('the BA a team recorded at Planning is the one sign-off accepts', () => {
  const pinged = { meetings: { m1: planning({ ba_ping: { to: 'agent-b1b1b1' } }) } }
  assert.equal(analystFor(pinged, 'team-a1a1a1', { loopBa: 'agent-c0c0c0' }), 'agent-b1b1b1')
  const absent = { meetings: { m1: planning({ ba_absent: { ba: 'agent-d2d2d2' } }) } }
  assert.equal(analystFor(absent, 'team-a1a1a1', { loopBa: 'agent-c0c0c0' }), 'agent-d2d2d2')
  const named = { meetings: { m1: planning({ businessAnalyst: 'agent-e3e3e3' }) } }
  assert.equal(analystFor(named, 'team-a1a1a1', { loopBa: 'agent-c0c0c0' }), 'agent-e3e3e3')
  const none = { meetings: {} }
  assert.equal(analystFor(none, 'team-a1a1a1', { loopBa: 'agent-c0c0c0' }), 'agent-c0c0c0')
})
