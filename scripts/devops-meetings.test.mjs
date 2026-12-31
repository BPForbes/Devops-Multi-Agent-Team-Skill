import assert from 'node:assert/strict'
import test from 'node:test'

import { boardWorkDone, checkCheckIn, finishedSince, namesId } from './devops-meetings.mjs'

test('a check-in needs a known status, a known routing value and a summary', () => {
  assert.deepEqual(checkCheckIn({ status: 'ok', needs: 'none', summary: 'parser half' }).ok, true)
  assert.equal(checkCheckIn({ status: 'maybe', needs: 'none', summary: 'x' }).ok, false)
  assert.equal(checkCheckIn({ status: 'ok', needs: 'bob', summary: 'x' }).ok, false)
  assert.equal(checkCheckIn({ status: 'ok', needs: 'none', summary: ' ' }).ok, false)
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
})
