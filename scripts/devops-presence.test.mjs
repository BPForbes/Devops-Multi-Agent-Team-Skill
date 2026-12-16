// S-23 (fire at the lease limit) and S-59 (the presence job).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

import { SEAT, makeProject, readBoard } from './devops-acceptance-fixture.mjs'
import { isFired } from './devops-board.mjs'
import { fireStalled, reissueSeat } from './devops-fire.mjs'
import { nextStep, startLoop } from './devops-loop.mjs'
import {
  IDLE_ORDER, gitRead, headsMissing, idleLadder, loopDone, mainTrees, openTop, presenceStep,
} from './devops-presence.mjs'
import { STALL_ORDER } from './devops-clock.mjs'
import { vacancies } from './devops-staffing.mjs'

const hex = n => `agent-${n.toString(16).padStart(6, '0')}`
const AT = '2026-01-01T00:00:00.000Z'
const countingMint = () => {
  let n = 0x700000
  return () => hex((n += 1))
}

/** Teams A and B with three coders each, one researcher, and a shared BA and QA. */
function plan24() {
  const team = (name, first) => {
    const seats = [0, 1, 2].map(i => ({ agent: hex(first + i), primary: 'coder' }))
    seats[0].also = ['lead']
    seats.push({ agent: hex(first + 3), primary: 'researcher' })
    return { team: name, lead: seats[0].agent, seats }
  }
  return {
    teams: [team('team-00000a', 1), team('team-00000b', 11)],
    shared: [{ agent: hex(101), primary: 'business-analyst' }, { agent: hex(102), primary: 'qa' }],
  }
}

const emptyBoard = extra => ({ goals: {}, assignments: {}, seatRoles: {}, ...extra })
const delayedFor = seat => ({
  seat, held: 3, fire: { seat, kind: 'delayed', reason: 'held the clock', order: STALL_ORDER },
})

test('a seat past its lease is fired and replaced; a stalled BA goes to the person', () => {
  const { dest } = makeProject()
  const board = readBoard(dest)
  const out = fireStalled(board, {
    delayed: [delayedFor(SEAT.coder), delayedFor(SEAT.ba)], at: AT, loopBa: SEAT.ba,
    mint: countingMint(),
  })
  assert.equal(out.fired.length, 1)
  assert.ok(isFired(out.board, SEAT.coder))
  assert.equal(out.board.fired[SEAT.coder].by, SEAT.ba)
  assert.equal(out.board.fired[SEAT.coder].breach.kind, 'delayed')
  assert.deepEqual(out.raised.map(row => row.seat), [SEAT.ba])
  assert.ok(!isFired(out.board, SEAT.ba), 'the BA is never fired by the loop')
})

test('a missing seat is re-issued under a new hash and the log names both hashes', () => {
  const plan = plan24()
  const gone = plan.teams[0].seats[3].agent
  const board = emptyBoard({ fired: { [gone]: { at: 'x', reason: 'lost' } } })
  assert.deepEqual(vacancies(board, plan).map(seat => seat.agent), [gone])
  const out = presenceStep(board, { plan, at: AT, mint: countingMint(), loopBa: hex(101) })
  const replacement = out.board.fired[gone].replacement
  assert.match(replacement, /^agent-[0-9a-f]{6}$/)
  assert.equal(out.board.seatRoles[replacement].current, 'researcher')
  assert.equal(out.board.seatRoles[replacement].team, 'team-00000a')
  assert.deepEqual(vacancies(out.board, plan), [])
  assert.ok(out.log.some(line => line.note.includes(gone) && line.note.includes(replacement)))
})

test('a seat with no live session is re-issued; a missing BA is raised, not replaced', () => {
  const plan = plan24()
  const all = plan.teams.flatMap(row => row.seats).concat(plan.shared).map(seat => seat.agent)
  const live = new Set(all.filter(seat => seat !== hex(102) && seat !== hex(101)))
  const out = presenceStep(emptyBoard(), { plan, live, at: AT, mint: countingMint() })
  assert.deepEqual(out.reissued.map(row => [row.seat, row.role]), [[hex(102), 'qa']])
  assert.deepEqual(out.raised.map(row => row.seat), [hex(101)])
  const ask = { seat: hex(101), role: 'business-analyst', at: AT }
  assert.throws(() => reissueSeat(emptyBoard(), ask), /person's word/)
})

test('an idle seat takes the first rung that applies, in IDLE_ORDER', () => {
  assert.deepEqual([...IDLE_ORDER], ['own-team', 'busiest-team', 'side-work', 'new-role'])
  const task = (id, team, role = 'coder') => ({ id, team, role })
  const seat = { id: hex(1), team: 'A', role: 'coder' }
  const own = idleLadder({ seats: [seat], tasks: [task('t1', 'B'), task('t2', 'A')] })
  assert.deepEqual(own.moves.map(m => [m.rung, m.task.id]), [['own-team', 't2']])
  const busy = idleLadder({
    seats: [seat], tasks: [task('t1', 'B'), task('t3', 'C'), task('t4', 'C')],
  })
  assert.deepEqual(busy.moves.map(m => [m.rung, m.task.id]), [['busiest-team', 't3']])
  const side = idleLadder({ seats: [seat], tasks: [task('t5', 'A', 'qa')], sideWork: 1 })
  assert.deepEqual(side.moves.map(m => [m.rung, m.task]), [['side-work', null]])
  const role = idleLadder({ seats: [seat], tasks: [task('t5', 'A', 'qa')] })
  assert.deepEqual(role.moves.map(m => [m.rung, m.role]), [['new-role', 'qa']])
  const none = idleLadder({ seats: [seat], tasks: [task('t5', 'A', 'qa')], reassignRoles: false })
  assert.deepEqual(none, { moves: [], idle: [hex(1)] })
})

test('the ladder never gives one task to two seats', () => {
  const seats = [{ id: hex(1), team: 'A', role: 'coder' }, { id: hex(2), team: 'A', role: 'coder' }]
  const out = idleLadder({ seats, tasks: [{ id: 't1', team: 'A', role: 'coder' }] })
  assert.equal(out.moves.length, 1)
  assert.deepEqual(out.idle, [hex(2)])
})

test('loopDone is false until work is done, main holds every head and the client signed', () => {
  const state = { tasksDone: true, missingHeads: [], signed: true }
  assert.deepEqual(loopDone(state), { done: true, blockers: [] })
  const behind = loopDone({ ...state, missingHeads: ['report-1'] })
  assert.deepEqual(behind.blockers, ['main-missing-head'])
  assert.deepEqual(loopDone({ ...state, signed: false }).blockers, ['client-sign-off'])
  assert.deepEqual(loopDone({ ...state, tasksDone: false }).blockers, ['tasks-open'])
})

test('the loop stays alive after sign-off until main holds the pushed heads', () => {
  const loop = { ...startLoop({ ba: hex(101), at: AT }), state: 'satisfied' }
  const board = { goals: {}, sprints: {}, reports: {} }
  assert.equal(nextStep(loop, board, {}).action, 'none')
  const waiting = nextStep(loop, board, { missingHeads: ['report-1'] })
  assert.deepEqual([waiting.action, waiting.reason], ['wait', 'main-missing-head'])
  assert.equal(nextStep(loop, board, { tasksDone: false }).reason, 'tasks-open')
})

test('the highest-order open goals are the ones with the lowest priority number', () => {
  const board = {
    goals: {
      'goal-000001': { state: 'done', priority: 1 },
      'goal-000002': { state: 'in_progress', priority: 2 },
      'goal-000003': { state: 'ready', priority: 3 },
    },
    assignments: { w1: { state: 'accepted' }, w2: { state: 'done' } },
  }
  assert.deepEqual(openTop(board), { goals: ['goal-000002'], work: ['w1'] })
  assert.deepEqual(openTop({ goals: { a: { state: 'done' } }, assignments: {} }),
    { goals: [], work: [] })
})

test('heads are read from main with read-only git, and the loop never writes', () => {
  const calls = []
  const git = (root, args) => {
    calls.push(args[0])
    return 'tree-a\ntree-b\n'
  }
  const trees = mainTrees('/nowhere', { git })
  assert.deepEqual(calls, ['log'])
  const board = { reports: {
    r1: { pushed_tree: 'tree-a' }, r2: { pushed_tree: 'tree-z' }, r3: {},
  } }
  assert.deepEqual(headsMissing(board, trees), ['r2'])
  assert.deepEqual(headsMissing(board, undefined), ['r1', 'r2'], 'unreadable main holds nothing')
  for (const write of ['push', 'merge', 'fetch', 'commit', 'branch']) {
    assert.throws(() => gitRead('/nowhere', [write]), /only reads git state/)
  }
})

test('mainTrees reads the trees of origin/main in a real repository', () => {
  const { dest } = makeProject()
  const tree = execFileSync('git', ['-C', dest, 'rev-parse', 'origin/main^{tree}'],
    { encoding: 'utf8' }).trim()
  assert.ok(mainTrees(dest).has(tree))
  assert.equal(mainTrees(dest, { base: 'origin/absent' }), undefined)
})
