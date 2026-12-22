import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyBoard } from './devops-board.mjs'
import { isAgentId, isTeamId } from './devops-ids.mjs'
import {
  addStanding, codeParts, setBudgets, standingCarry, standingTeamIds,
} from './devops-project.mjs'
import { capacityRecord } from './math-engine/capacity.mjs'
import { counterMint } from './devops-test-tmp.mjs'

const mapOf = sizes => ({
  modules: Object.fromEntries(Object.entries(sizes).map(
    ([name, n]) => [name, { files: Array.from({ length: n }, (_, i) => `${name}/${i}.js`) }])),
})
const made = (parts, board = emptyBoard()) => addStanding(board, { parts, mint: counterMint() })
const jobs = team => team.seats.map(seat => seat.job)

test('the parts are the modules with code, the largest first, five at most', () => {
  const map = mapOf({ a: 1, b: 9, c: 3, d: 3, e: 2, f: 5, g: 0 })
  assert.deepEqual(codeParts(map), ['b', 'f', 'c', 'd', 'e'])
})

test('a map with no code is one part named project', () => {
  assert.deepEqual(codeParts({ modules: {} }), ['project'])
})

test('each part gets a lead and a researcher, beside review, QA and security', () => {
  const { board, added } = made(['api', 'web'])
  assert.deepEqual(added, ['api', 'web', 'R1', 'Q1', 'S1'])
  const { teams, ba } = board.project
  assert.ok(isAgentId(ba))
  assert.deepEqual(jobs(teams.api), ['coder', 'researcher'])
  assert.equal(teams.api.lead, teams.api.seats[0].agent)
  assert.equal(teams.api.module, 'api')
  assert.deepEqual(['R1', 'Q1', 'S1'].map(key => jobs(teams[key])),
    [['reviewer'], ['qa'], ['security']])
  assert.equal(teams.R1.module, null)
  const agents = Object.values(teams).flatMap(t => t.seats.map(seat => seat.agent))
  assert.equal(new Set([...agents, ba]).size, agents.length + 1)
  assert.deepEqual(standingTeamIds(board), Object.values(teams).map(t => t.team))
  assert.ok(standingTeamIds(board).every(isTeamId))
})

test('a second call keeps every team, seat and the analyst', () => {
  const first = made(['api']).board
  const again = made(['api', 'web'], first)
  assert.deepEqual(again.added, ['web'])
  assert.equal(again.board.project.ba, first.project.ba)
  assert.deepEqual(standingCarry(again.board).api, first.project.teams.api)
})

test('a later part gets no team once five have one', () => {
  const first = made(['a', 'b', 'c', 'd', 'e']).board
  assert.deepEqual(made(['f'], first).added, [])
})

const pointsOf = (board, key) => board.project.budgets.teams[board.project.teams[key].team]

test('a budget is the capacity rule for the team\'s seats', () => {
  const board = setBudgets(made(['api']).board, {})
  assert.equal(board.project.budgets.perSeat, null)
  assert.equal(pointsOf(board, 'api'), 0.8 * (268 + 272) / 8)
  assert.equal(pointsOf(board, 'R1'), 0.8 * 268 / 8)
})

test('--budget is a ceiling per seat, and is kept by a later run without it', () => {
  const capped = setBudgets(made(['api']).board, { perSeat: 10 })
  assert.equal(pointsOf(capped, 'api'), 20)
  assert.equal(setBudgets(capped, {}).project.budgets.perSeat, 10)
})

test('a budget that is not a number above 0 is refused', () => {
  const board = made(['api']).board
  for (const perSeat of [0, -1, Number.NaN, 'ten']) {
    assert.throws(() => setBudgets(board, { perSeat }), /a number above 0/)
  }
})

const SEATS = [{ agent: 'agent-000001', role: 'lead' }, { agent: 'agent-000002', role: 'coder' }]

test('a budget ceiling lowers what a capacity meeting plans', () => {
  const record = capacityRecord({ seats: SEATS, ceiling: 10 })
  assert.equal(record.plan_points, 20)
  assert.equal(record.plan_against, 'budget')
  assert.equal(record.capacity_points, 0.8 * (268 + 272) / 8)
})

test('without a ceiling, or with a high one, the capacity record is unchanged', () => {
  const plain = capacityRecord({ seats: SEATS })
  assert.deepEqual(capacityRecord({ seats: SEATS, ceiling: 500 }), plain)
  assert.equal(plain.plan_against, 'capacity')
})
