import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { jobOfSeat, knownSeats } from './devops-seats.mjs'
import { TEAM_DIR, readMemberRows, readMembers } from './devops-teams.mjs'

const LEAD = 'agent-000001'
const CODER = 'agent-000002'
const QA = 'agent-000003'
const T1 = 'team-000001'
const T2 = 'team-000002'
const T3 = 'team-000003'
const allocation = (...teams) => ({
  allocations: { 'sprint-000001': { teams: teams.map(team => ({ team, goals: [] })) } },
})

function project(boards) {
  const dest = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'seats-')))
  fs.mkdirSync(path.join(dest, TEAM_DIR), { recursive: true })
  for (const [name, members] of Object.entries(boards)) {
    const text = typeof members === 'string' ? members : JSON.stringify({ team: name, members })
    fs.writeFileSync(path.join(dest, TEAM_DIR, `${name}.json`), text)
  }
  return dest
}

test('seats come from allocated team boards with their teams and roles; a lead is flagged', () => {
  const dest = project({
    [T1]: [{ agent: LEAD, roles: ['manager', 'coder'] }, { agent: CODER, roles: ['coder'] },
      { agent: QA, role: 'qa' }],
    [T2]: [{ agent: CODER, roles: ['researcher'] }],
  })
  const { seats, skipped } = knownSeats(dest, allocation(T1, T2))
  assert.deepEqual(skipped, [])
  assert.deepEqual(seats, [
    { agent: LEAD, team: T1, teams: [T1], roles: ['manager', 'coder'], lead: true },
    { agent: CODER, team: T1, teams: [T1, T2], roles: ['coder', 'researcher'], lead: false },
    { agent: QA, team: T1, teams: [T1], roles: ['qa'], lead: false },
  ])
})

test('a project with no team boards has no known seats', () => {
  const dest = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'seats-')))
  assert.deepEqual(knownSeats(dest, allocation(T1)), { seats: [], skipped: [] })
})

test('a forged file registers nobody: bad hashes, a bad file name, no allocation', () => {
  const dest = project({
    evil: [{ agent: 'orchestration', roles: ['coder'] }, { agent: 'not an agent', roles: ['qa'] },
      { agent: 'agent-0a0a0a', roles: ['reviewer'] }],
    [T2]: [{ agent: CODER, roles: ['coder'] }],
  })
  const { seats, skipped } = knownSeats(dest, allocation(T1))
  assert.deepEqual(seats, [])
  assert.deepEqual(skipped.map(entry => entry.file).sort(), ['evil.json', `${T2}.json`])
  assert.match(skipped.find(entry => entry.file === 'evil.json').reason, /team hash/)
  assert.match(skipped.find(entry => entry.file === `${T2}.json`).reason, /allocation/)
})

test('inside an allocated team file a row with a bad hash is ignored and the rest count', () => {
  const dest = project({
    [T1]: [{ agent: 'orchestration', roles: ['coder'] }, { agent: CODER, roles: ['coder'] }, null],
  })
  assert.deepEqual(knownSeats(dest, allocation(T1)).seats.map(seat => seat.agent), [CODER])
})

test('a damaged file is skipped and reported; the others still count; nothing throws', () => {
  const dest = project({
    [T1]: '{bad', [T2]: [{ agent: QA, roles: ['qa'] }], [T3]: '{"members":7}',
  })
  const { seats, skipped } = knownSeats(dest, allocation(T1, T2, T3))
  assert.deepEqual(seats.map(seat => seat.agent), [QA])
  assert.deepEqual(skipped.map(entry => entry.file).sort(), [`${T1}.json`, `${T3}.json`])
})

test('without a board nothing is allocated, so nothing is registered', () => {
  const dest = project({ [T1]: [{ agent: CODER, roles: ['coder'] }] })
  assert.deepEqual(knownSeats(dest).seats, [])
})

test('the job a seat is registered for is its first role that is a job', () => {
  assert.equal(jobOfSeat({ roles: ['assignee', 'coder'] }), 'coder')
  assert.equal(jobOfSeat({ roles: ['qa', 'coder'] }), 'qa')
  assert.equal(jobOfSeat({ roles: ['assignee'] }), undefined)
})

test('readMembers keeps its old answers, rows without an agent included', () => {
  const dest = project({
    [T1]: [{ agent: CODER, roles: ['coder'] }, { roles: ['qa'] }],
    [T2]: '{"team":"x"}',
  })
  const file = name => path.join(dest, TEAM_DIR, `${name}.json`)
  assert.deepEqual(readMembers(file(T1)), [CODER, undefined])
  assert.equal(readMembers(file(T2)), undefined)
  assert.equal(readMembers(file('team-ffffff')), undefined)
  assert.equal(readMemberRows(file(T1)).length, 2)
})
