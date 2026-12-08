import assert from 'node:assert/strict'
import test from 'node:test'

import {
  boardWorkDone, checkCheckIn, namesId, closeStandup, finishedSince, oneOnOneDue, oneOnOneInvite,
  openStandup, recordUpdate, standupOver, stateSignature,
} from './devops-meetings.mjs'

const items = [
  { id: 'item-1', state: 'in_progress' },
  { id: 'item-2', state: 'done' },
]
const assignments = [
  { item: 'item-1', seat: 'agent-b', active: true, lease_expires_tick: 9 },
  { item: 'item-2', seat: 'agent-a', active: true, lease_expires_tick: 9 },
]

test('a check-in needs a known status, a known routing value and a summary', () => {
  assert.deepEqual(checkCheckIn({ status: 'ok', needs: 'none', summary: 'parser half' }).ok, true)
  assert.equal(checkCheckIn({ status: 'maybe', needs: 'none', summary: 'x' }).ok, false)
  assert.equal(checkCheckIn({ status: 'ok', needs: 'bob', summary: 'x' }).ok, false)
  assert.equal(checkCheckIn({ status: 'ok', needs: 'none', summary: ' ' }).ok, false)
})

test('a standup invites open seats and seats whose item finished since the last one', () => {
  const first = openStandup({ tick: 4, assignments, items, lastSignature: null })
  assert.equal(first.kind, 'invite')
  assert.deepEqual(first.meeting.attendees, ['agent-a', 'agent-b'])
  assert.deepEqual(first.meeting.work_done, [{ seat: 'agent-a', item: 'item-2' }])
  const again = openStandup({
    tick: 5, assignments, items, lastSignature: first.meeting.signature,
  })
  assert.equal(again.kind, 'skipped')
  assert.match(again.reason, /no seat changed/)
})

test('a seat whose item finished after the last standup is invited, once', () => {
  const open = [{ id: 'item-1', state: 'in_progress' }, { id: 'item-2', state: 'in_review' }]
  const last = stateSignature(assignments, open)
  const next = openStandup({ tick: 5, assignments, items, lastSignature: last })
  assert.deepEqual(next.meeting.attendees, ['agent-a', 'agent-b'])
  assert.deepEqual(next.meeting.work_done, [{ seat: 'agent-a', item: 'item-2' }])
  const moved = [{ id: 'item-1', state: 'in_review' }, items[1]]
  const later = openStandup({
    tick: 6, assignments, items: moved, lastSignature: next.meeting.signature,
  })
  assert.deepEqual(later.meeting.attendees, ['agent-b'])
  assert.deepEqual(later.meeting.work_done, [])
})

test('a standup runs when the last item finished, and is skipped once it was raised', () => {
  const done = [{ id: 'item-1', state: 'done' }, items[1]]
  const last = stateSignature(assignments, items)
  const result = openStandup({ tick: 4, assignments, items: done, lastSignature: last })
  assert.equal(result.kind, 'invite')
  assert.deepEqual(result.meeting.work_done, [{ seat: 'agent-b', item: 'item-1' }])
  const quiet = openStandup({
    tick: 5, assignments, items: done, lastSignature: result.meeting.signature,
  })
  assert.equal(quiet.kind, 'skipped')
  assert.match(quiet.reason, /no seat has open work/)
})

test('only an invited seat may reply, once, naming the item it finished', () => {
  const meeting = openStandup({ tick: 4, assignments, items, lastSignature: null }).meeting
  assert.equal(recordUpdate(meeting, { seat: 'agent-z', did: [], will_do: [] }).ok, false)
  const silent = recordUpdate(meeting, { seat: 'agent-a', did: ['tidied'], will_do: [] })
  assert.match(silent.reason, /agent-a must report item-2 done/)
  const told = recordUpdate(meeting, { seat: 'agent-a', did: ['item-2 merged'], will_do: [] })
  assert.deepEqual(told.meeting.updates[0].work_done, ['item-2'])
  const once = recordUpdate(meeting, { seat: 'agent-b', did: ['parser'], will_do: [], blocked: [] })
  assert.equal(once.ok, true)
  assert.equal(recordUpdate(once.meeting, { seat: 'agent-b', did: [] }).ok, false)
})

test('finishedSince lists pairs done now and not done in the baseline', () => {
  const rows = [
    { seat: 'agent-b', item: 'item-2', state: 'done' },
    { seat: 'agent-a', item: 'item-1', state: 'done' },
    { seat: 'agent-a', item: 'item-3', state: 'in_progress' },
  ]
  const baseline = [{ seat: 'agent-a', item: 'item-1', state: 'done' }]
  assert.deepEqual(finishedSince(rows, baseline), [{ seat: 'agent-b', item: 'item-2' }])
  assert.equal(finishedSince(rows, []).length, 2)
})

test('board work done counts rows finished strictly after the baseline, on the team', () => {
  const since = '2026-11-24T10:00:00Z'
  const rows = {
    'work-000001': { agent: 'agent-a', state: 'done', done_at: since },
    'work-000002': { agent: 'agent-a', state: 'done', done_at: '2026-11-24T11:00:00Z' },
    'work-000003': { agent: 'agent-b', state: 'done', done_at: '2026-11-24T11:00:00Z' },
    'work-000004': { agent: 'agent-a', state: 'accepted', done_at: null },
  }
  const onTeam = agent => agent === 'agent-a'
  assert.deepEqual(boardWorkDone(rows, { since: () => since, onTeam }),
    [{ seat: 'agent-a', item: 'work-000002' }])
  assert.equal(boardWorkDone(rows, { since: () => undefined, onTeam }).length, 2)
  const listed = new Set(['work-000002'])
  assert.deepEqual(boardWorkDone(rows, { since: () => undefined, onTeam, listed }),
    [{ seat: 'agent-a', item: 'work-000001' }])
})

test('an update names an item by its whole id: item-10 does not name item-1', () => {
  assert.equal(namesId('item-10 merged', 'item-1'), false)
  assert.equal(namesId('merged item-1, then item-10', 'item-1'), true)
  assert.equal(namesId('work-a.b done', 'work-a.b'), true)
  assert.equal(namesId('work-aXb done', 'work-a.b'), false)
  const meeting = {
    attendees: ['agent-a'], replies: {}, updates: [], max_turns: 3,
    work_done: [{ seat: 'agent-a', item: 'item-1' }],
  }
  const wrong = recordUpdate(meeting, { seat: 'agent-a', did: ['item-10 merged'] })
  assert.deepEqual(wrong, { ok: false, reason: 'agent-a must report item-1 done' })
})

test('a standup closes at the turn cap and lists blocked work for the manager', () => {
  let meeting = {
    meeting_kind: 'standup',
    attendees: ['agent-a', 'agent-b', 'agent-c'],
    replies: {},
    updates: [],
    max_turns: 3,
  }
  for (const seat of ['agent-a', 'agent-b', 'agent-c']) {
    const step = recordUpdate(meeting, { seat, did: [], will_do: [], blocked: [] })
    meeting = step.meeting
  }
  assert.equal(standupOver(meeting), true)
  const summary = closeStandup(meeting, 6)
  assert.equal(summary.capped, false)
  assert.equal(summary.next_meeting_tick, 6)
})

test('blocked work becomes a decision for the manager', () => {
  const last = stateSignature(assignments, items)
  const moved = [{ id: 'item-1', state: 'in_review' }, items[1]]
  const meeting = openStandup({ tick: 4, assignments, items: moved, lastSignature: last }).meeting
  const step = recordUpdate(meeting, {
    seat: 'agent-b', did: [], will_do: [], blocked: ['waiting on docs'],
  })
  const summary = closeStandup(step.meeting, 5)
  assert.deepEqual(summary.decisions, ['review agent-b: waiting on docs'])
  assert.equal(summary.capped, false)
})

test('a one-on-one is due when a lease lapses or a seat stalls for three ticks', () => {
  const lapsed = oneOnOneDue({
    assignment: { lease_expires_tick: 2 }, lastChangeTick: 4, tick: 5,
  })
  assert.equal(lapsed.due, true)
  assert.equal(lapsed.reason, 'lease expired')
  const stalled = oneOnOneDue({
    assignment: { lease_expires_tick: 9 }, lastChangeTick: 2, tick: 5,
  })
  assert.equal(stalled.reason, 'stalled')
  assert.equal(oneOnOneDue({
    assignment: { lease_expires_tick: 9 }, lastChangeTick: 4, tick: 5,
  }).due, false)
})

test('a one-on-one is between the manager and one seat, with the fixed topics', () => {
  const invite = oneOnOneInvite({ manager: 'agent-m', seat: 'agent-b', tick: 5, reason: 'stalled' })
  assert.deepEqual(invite.attendees, ['agent-b', 'agent-m'])
  assert.equal(invite.meeting_kind, 'one_on_one')
  assert.ok(invite.topics.includes('blockers'))
})

test('the state signature changes when a seat moves to a new state', () => {
  const before = stateSignature(assignments, items)
  const moved = [{ id: 'item-1', state: 'in_review' }, items[1]]
  assert.notEqual(stateSignature(assignments, moved), before)
})
