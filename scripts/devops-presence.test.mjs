// S-23 (fire at the lease limit) and S-59 (the presence job).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { OTHER_TEAM, SEAT, TEAM, makeProject, readBoard } from './devops-acceptance-fixture.mjs'
import { isFired } from './devops-board.mjs'
import { readGit } from './devops-closure.mjs'
import { fireStalled, reissueSeat } from './devops-fire.mjs'
import { nextStep, startLoop } from './devops-loop.mjs'
import { boardChange, presenceTick } from './devops-orchestrate.mjs'
import { claimMoves } from './devops-duty.mjs'
import { emptyBlockers, noteBlocker } from './devops-blockers.mjs'
import {
  IDLE_ORDER, claimSideWork, claimants, idleLadder, sideWorkItems,
} from './devops-idle.mjs'
import {
  headsMissing, loopDone, mainTrees, moveNote, openUnblockedWork, presenceStep,
} from './devops-presence.mjs'
import { STALL_ORDER } from './devops-clock.mjs'
import { vacancies } from './devops-staffing.mjs'

const hex = n => `agent-${n.toString(16).padStart(6, '0')}`
const AT = '2026-01-01T00:00:00.000Z'
const countingMint = () => {
  let n = 0x700000
  return () => hex((n += 1))
}

/**
 * The 24-seat example: four teams of five different roles (the first coder also
 * leads), plus two shared BAs and two shared QAs.
 */
function plan24() {
  const roles = ['coder', 'reviewer', 'security', 'researcher', 'verifier']
  const team = (id, first) => {
    const seats = roles.map((primary, i) => ({ agent: hex(first + i), primary }))
    seats[0].also = ['lead']
    return { team: `team-00000${id}`, lead: seats[0].agent, seats }
  }
  const shared = ['business-analyst', 'qa', 'business-analyst', 'qa']
  return {
    teams: ['a', 'b', 'c', 'd'].map((id, i) => team(id, 1 + i * 10)),
    shared: shared.map((primary, i) => ({ agent: hex(101 + i), primary })),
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
  const item = { id: 'goal-0000a1', kind: 'refinement' }
  const side = idleLadder({ seats: [seat], tasks: [task('t5', 'A', 'qa')], side: [item] })
  assert.deepEqual(side.moves.map(m => [m.rung, m.task, m.item]), [['side-work', null, item]])
  const role = idleLadder({ seats: [seat], tasks: [task('t5', 'A', 'qa')] })
  assert.deepEqual(role.moves.map(m => [m.rung, m.role]), [['new-role', 'qa']])
  const none = idleLadder({ seats: [seat], tasks: [task('t5', 'A', 'qa')], reassignRoles: false })
  assert.deepEqual(none, { moves: [], idle: [hex(1)] })
})

const coderOn = (id, team) => ({ id, team, role: 'coder' })
const taskOf = (id, team, role = 'coder') => ({ id, team, role })
const taken = out => out.moves.map(move => [move.seat, move.task.id])

test('a team\'s second idle coder leaves another team\'s goal to that team\'s own coder', () => {
  const seats = [coderOn(hex(1), 'A'), coderOn(hex(2), 'A'), coderOn(hex(3), 'B')]
  const tasks = [taskOf('t1', 'A'), taskOf('t2', 'B')]
  const out = idleLadder({ seats, tasks, unfinished: ['A', 'B'] })
  assert.deepEqual(taken(out), [[hex(1), 't1'], [hex(3), 't2']])
  assert.deepEqual(out.idle, [hex(2)])
})

test('a seat of an unfinished team takes no other team\'s task, in no role', () => {
  const tasks = [taskOf('t1', 'B'), taskOf('t2', 'B', 'qa')]
  const kept = idleLadder({ seats: [coderOn(hex(1), 'A')], tasks, unfinished: ['A'] })
  assert.deepEqual(kept, { moves: [], idle: [hex(1)] })
  const home = idleLadder({
    seats: [coderOn(hex(1), 'A')], tasks: [...tasks, taskOf('t3', 'A', 'qa')], unfinished: ['A'],
  })
  assert.deepEqual(home.moves.map(m => [m.rung, m.task.id]), [['new-role', 't3']])
})

test('a team\'s own seats are offered its work before a finished team\'s seats', () => {
  const seats = [coderOn(hex(1), 'A'), coderOn(hex(2), 'B')]
  const own = idleLadder({ seats, tasks: [taskOf('t1', 'B')], unfinished: ['B'] })
  assert.deepEqual(taken(own), [[hex(2), 't1']])
  const swap = idleLadder({ seats, tasks: [taskOf('t2', 'B', 'qa')], unfinished: ['B'] })
  assert.deepEqual(taken(swap), [[hex(2), 't2']], 'in a new role too')
  const more = idleLadder({
    seats, tasks: [taskOf('t1', 'B'), taskOf('t3', 'B')], unfinished: ['B'],
  })
  assert.deepEqual(taken(more), [[hex(1), 't3'], [hex(2), 't1']], 'the finished team helps')
})

test('the ladder never gives one task to two seats', () => {
  const seats = [{ id: hex(1), team: 'A', role: 'coder' }, { id: hex(2), team: 'A', role: 'coder' }]
  const out = idleLadder({ seats, tasks: [{ id: 't1', team: 'A', role: 'coder' }] })
  assert.equal(out.moves.length, 1)
  assert.deepEqual(out.idle, [hex(2)])
})

test('loopDone is false until main holds every head and the client signed', () => {
  const state = { missingHeads: [], signed: true }
  assert.deepEqual(loopDone(state), { done: true, blockers: [] })
  const behind = loopDone({ ...state, missingHeads: ['report-1'] })
  assert.deepEqual(behind.blockers, ['main-missing-head'])
  assert.deepEqual(loopDone({ ...state, signed: false }).blockers, ['client-sign-off'])
})

test('the loop stays alive after sign-off until main holds the pushed heads', () => {
  const loop = { ...startLoop({ ba: hex(101), at: AT }), state: 'satisfied' }
  const board = { goals: { 'goal-000001': { state: 'in_progress' } }, sprints: {}, reports: {} }
  assert.equal(nextStep(loop, board, {}).action, 'none', 'a goal no team was given holds nothing')
  const open = nextStep(loop, board, { teamsOpen: ['team-0000a1'] })
  assert.deepEqual([open.action, open.reason, open.teamsOpen],
    ['wait', 'team-open', ['team-0000a1']], 'an allocated goal holds it until it is signed')
  const main = { tip: 'abc', at: AT, stale: true }
  const waiting = nextStep(loop, board, { missingHeads: ['report-1'], main })
  assert.deepEqual([waiting.action, waiting.reason], ['wait', 'main-missing-head'])
  assert.deepEqual(waiting.main, main, 'the wait says which local main it read and that it is old')
})

/** A fake `git` that answers each read-only call the way main's reader asks it. */
const fakeGit = (calls, { tip = 'tip-1', at = AT } = {}) => (root, args) => {
  calls.push(args[0])
  if (args[0] === 'rev-parse') return `${tip}\n`
  return args.includes('--format=%cI') ? `${at}\n` : 'tree-a\ntree-b\n'
}

test('heads are read from main with read-only git and the read says it may be stale', () => {
  const calls = []
  const now = Date.parse(AT) + 1000
  const main = mainTrees('/nowhere', { git: fakeGit(calls), now })
  assert.deepEqual([...new Set(calls)].sort(), ['log', 'rev-parse'])
  assert.deepEqual([main.tip, main.at, main.stale], ['tip-1', AT, false])
  const old = mainTrees('/nowhere', { git: fakeGit([]), now: Date.parse(AT) + 3 * 86400000 })
  assert.equal(old.stale, true, 'a tip older than a day is flagged')
  const board = { reports: {
    r1: { pushed_tree: 'tree-a' }, r2: { pushed_tree: 'tree-z' }, r3: {},
  } }
  assert.deepEqual(headsMissing(board, main.trees), ['r2'])
  assert.deepEqual(headsMissing(board, undefined), ['r1', 'r2'], 'unreadable main holds nothing')
})

test('read-only git refuses writes, --output, option-like refs and unlisted options', () => {
  for (const write of ['push', 'merge', 'fetch', 'commit', 'branch', 'cat-file']) {
    assert.throws(() => readGit('/nowhere', [write]), /only reads git state/)
  }
  const refused = [
    ['log', '--output=/tmp/devops-presence-out', 'HEAD'],
    ['log', '--format=%T', '--output', 'HEAD'],
    ['log', '--format=%T', '-oHEAD'],
    ['log', '--format=%T', '--exec-path=/x', 'HEAD'],
    ['log', '-1', '--upload-pack=x', 'HEAD'],
    ['rev-parse', '--git-dir', 'HEAD'],
  ]
  for (const args of refused) assert.throws(() => readGit('/nowhere', args), /not allowed/)
  for (const ref of ['-HEAD', '--all', '..HEAD', 'a..b', 'a b', '']) {
    assert.throws(() => readGit('/nowhere', ['log', '--format=%T', ref, '--']), /not /)
  }
})

test('mainTrees reads the trees of origin/main in a real repository', () => {
  const { dest } = makeProject()
  const tree = execFileSync('git', ['-C', dest, 'rev-parse', 'origin/main^{tree}'],
    { encoding: 'utf8' }).trim()
  const main = mainTrees(dest)
  assert.ok(main.trees.has(tree))
  assert.match(main.tip, /^[0-9a-f]{40}$/)
  assert.equal(mainTrees(dest, { base: 'origin/absent' }).trees, undefined)
  assert.equal(mainTrees(dest, { base: 'origin/absent' }).stale, true)
  const out = path.join(dest, 'written')
  assert.throws(() => readGit(dest, ['log', `--output=${out}`, 'HEAD']), /not allowed/)
  assert.equal(fs.existsSync(out), false, 'a refused call writes nothing')
})

test('one vacancy that cannot be re-issued is skipped; the others and the ladder still run', () => {
  const plan = plan24()
  const [bad, good] = ['not-a-hash', plan.teams[1].seats[3].agent]
  plan.teams[0].seats[3].agent = bad
  const board = emptyBoard({ fired: { [bad]: { at: 'x' }, [good]: { at: 'x' } } })
  const out = presenceStep(board, { plan, at: AT, mint: countingMint(), loopBa: hex(101) })
  assert.deepEqual(out.reissued.map(row => row.seat), [good])
  assert.deepEqual(out.skipped.map(row => row.seat), [bad])
  assert.match(out.skipped[0].reason, /not an agent hash/)
  assert.ok(Array.isArray(out.idle), 'the idle ladder ran after the failure')
})

test('a move to another role is logged as a temporary loan, not a new role', () => {
  const seat = { id: hex(1), team: 'A', role: 'coder' }
  const ladder = idleLadder({ seats: [seat], tasks: [{ id: 't5', team: 'A', role: 'qa' }] })
  assert.equal(ladder.moves[0].rung, 'new-role')
  const note = moveNote({ ...ladder.moves[0], task: { id: 't5' } })
  assert.match(note, /temporary loan/)
  assert.ok(!note.includes('new-role'))
})

test('the presence tick re-issues a seat whose session vanished from the team files', () => {
  const { dest } = makeProject()
  const dir = path.join(dest, '.devops', 'teams')
  fs.mkdirSync(dir, { recursive: true })
  const members = [SEAT.lead, SEAT.coder2].map(agent => ({ agent, roles: ['coder'] }))
  fs.writeFileSync(path.join(dir, `${TEAM}.json`), JSON.stringify({ team: TEAM, members }))
  const seat = (agent, primary = 'coder') => ({ agent, primary })
  boardChange(dest, board => {
    board.staffing = {
      teams: [{ team: TEAM, lead: SEAT.lead, seats: [seat(SEAT.lead), seat(SEAT.coder),
        seat(SEAT.coder2)] }],
      shared: [seat(SEAT.ba, 'business-analyst')],
    }
    return { board }
  })
  const out = presenceTick(dest)
  assert.deepEqual(out.reissued.map(row => row.seat), [SEAT.coder])
  assert.deepEqual(out.raised, [], 'the loop BA is live')
  const after = readBoard(dest)
  assert.ok(after.fired[SEAT.coder].replacement)
  assert.ok(out.log.some(line => line.note.includes(SEAT.coder)
    && line.note.includes(after.fired[SEAT.coder].replacement)))
  assert.equal(isFired(after, SEAT.lead), false)
})

/** A project whose team file lists the lead and coder2, with a plan that adds more seats. */
function projectWithPlan(plan, members = [SEAT.lead, SEAT.coder2]) {
  const { dest } = makeProject()
  const dir = path.join(dest, '.devops', 'teams')
  fs.mkdirSync(dir, { recursive: true })
  const rows = members.map(agent => ({ agent, roles: ['coder'] }))
  fs.writeFileSync(path.join(dir, `${TEAM}.json`), JSON.stringify({ team: TEAM, members: rows }))
  boardChange(dest, board => ({ board: { ...board, staffing: plan } }))
  return dest
}

const seatOf = (agent, primary = 'coder') => ({ agent, primary })

test('a shared seat on no team file is re-issued at most once, never again', () => {
  const dest = projectWithPlan({
    teams: [{ team: TEAM, lead: SEAT.lead, seats: [seatOf(SEAT.lead), seatOf(SEAT.coder2)] }],
    shared: [seatOf(SEAT.ba, 'business-analyst'), seatOf(SEAT.qa, 'qa')],
  })
  for (let tick = 0; tick < 3; tick += 1) {
    const out = presenceTick(dest)
    assert.deepEqual(out.reissued, [], `tick ${tick} re-issues nothing`)
    assert.deepEqual(out.raised, [])
  }
  assert.equal(readBoard(dest).fired?.[SEAT.qa], undefined)
})

test('a team seat whose team file is missing is not judged vanished', () => {
  const other = 'team-0000ff'
  const dest = projectWithPlan({
    teams: [
      { team: TEAM, lead: SEAT.lead, seats: [seatOf(SEAT.lead), seatOf(SEAT.coder2)] },
      { team: other, lead: SEAT.coder3, seats: [seatOf(SEAT.coder3), seatOf(SEAT.outsider)] },
    ],
    shared: [seatOf(SEAT.ba, 'business-analyst')],
  })
  for (let tick = 0; tick < 3; tick += 1) {
    assert.deepEqual(presenceTick(dest).reissued, [], `tick ${tick} re-issues nothing`)
  }
})

test('a re-issued seat stays live on later ticks', () => {
  const dest = projectWithPlan({
    teams: [{ team: TEAM, lead: SEAT.lead, seats: [
      seatOf(SEAT.lead), seatOf(SEAT.coder2), seatOf(SEAT.coder)] }],
    shared: [seatOf(SEAT.ba, 'business-analyst')],
  })
  assert.deepEqual(presenceTick(dest).reissued.map(row => row.seat), [SEAT.coder])
  for (let tick = 0; tick < 3; tick += 1) {
    assert.deepEqual(presenceTick(dest).reissued, [], `tick ${tick} re-issues nothing`)
  }
})

test('read-only git ignores a hostile GIT_CONFIG and refuses inherited prototype names', () => {
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    assert.throws(() => readGit('/nowhere', [name]), /only reads git state/)
  }
  const { dest } = makeProject()
  const keep = Object.fromEntries(['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0']
    .map(name => [name, process.env[name]]))
  Object.assign(process.env, {
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'alias.log', GIT_CONFIG_VALUE_0: '!touch hostile',
  })
  try {
    assert.match(readGit(dest, ['rev-parse', '--verify', 'HEAD']), /^[0-9a-f]{40}/)
    assert.equal(fs.existsSync(path.join(dest, 'hostile')), false)
    const [format] = ['--format=%H']
    assert.ok(readGit(dest, ['log', '-1', format, 'HEAD', '--']).trim())
  } finally {
    for (const [name, value] of Object.entries(keep)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test('an unreadable or stale main never lets the loop end while a pushed head is unseen', () => {
  const board = { reports: { r1: { pushed_tree: 'tree-a' } } }
  const unreadable = mainTrees('/nowhere', { git: () => { throw new Error('no git') } })
  assert.equal(unreadable.stale, true)
  const missing = headsMissing(board, unreadable.trees)
  const state = loopDone({ missingHeads: missing, signed: true })
  assert.deepEqual(state.blockers, ['main-missing-head'])
  const old = mainTrees('/nowhere', { git: fakeGit([]), now: Date.parse(AT) + 3 * 86400000 })
  assert.equal(old.stale, true)
  const behind = headsMissing({ reports: { r1: { pushed_tree: 'tree-z' } } }, old.trees)
  assert.equal(loopDone({ missingHeads: behind, signed: true }).done, false)
})

test('the BA log line names the team and the work handed off', () => {
  const { dest, work } = makeProject()
  const out = presenceStep(readBoard(dest), {
    delayed: [delayedFor(SEAT.coder)], at: AT, mint: countingMint(), loopBa: SEAT.ba,
  })
  const line = out.log.map(row => row.note).find(note => note.includes('lease limit'))
  assert.ok(line.includes(SEAT.coder) && line.includes(out.fired[0].replacement))
  assert.ok(line.includes(`team ${TEAM}`), line)
  assert.ok(line.includes(work.main), 'the handed-off work id is in the line')
})

test('a seat with no task of its role stays idle and is reported', () => {
  const seat = { id: hex(1), team: 'A', role: 'coder' }
  const out = idleLadder({
    seats: [seat], tasks: [{ id: 't1', team: 'A', role: 'qa' }], reassignRoles: false,
  })
  assert.deepEqual(out, { moves: [], idle: [hex(1)] })
})

const goalRow = (state, extra = {}) => ({ state, title: 'g', ...extra })
const workRow = (goal, job, state = 'assigned') => ({ goal, job, state, agent: hex(1) })

test('side work is the backlog goals in no sprint and the ideas still undecided', () => {
  const board = emptyBoard({
    goals: {
      'goal-0000a1': goalRow('backlog'), 'goal-0000a2': goalRow('backlog'),
      'goal-0000a3': goalRow('ready'),
    },
    sprints: { 's-1': { goals: ['goal-0000a2'] } },
    ideas: { 'idea-0000b1': { state: 'with_lead' }, 'idea-0000b2': { state: 'declined' } },
  })
  assert.deepEqual(sideWorkItems(board).map(item => [item.id, item.kind]),
    [['goal-0000a1', 'refinement'], ['idea-0000b1', 'spike']])
  const move = { seat: hex(1), task: null, item: sideWorkItems(board)[0] }
  const taken = claimSideWork(board, [move], AT)
  assert.deepEqual(sideWorkItems(taken).map(item => item.id), ['idea-0000b1'])
  assert.deepEqual([...claimants(taken)], [hex(1)])
  taken.goals['goal-0000a1'].state = 'ready'
  assert.deepEqual([...claimants(taken)], [], 'the claim ends when the item is no longer open')
})

test('the side-work rung is reachable through the presence tick, and the claim holds', () => {
  const dest = projectWithPlan({
    teams: [{ team: TEAM, lead: SEAT.lead, seats: [seatOf(SEAT.lead), seatOf(SEAT.coder2)] }],
    shared: [seatOf(SEAT.ba, 'business-analyst')],
  })
  boardChange(dest, board => {
    const goals = { 'goal-00ee01': goalRow('backlog') }
    return { board: { ...board, goals, assignments: {}, sprints: {}, allocations: {} } }
  })
  const first = presenceTick(dest)
  assert.deepEqual(first.moves.map(move => move.rung), ['side-work'])
  assert.equal(readBoard(dest).sideClaims['goal-00ee01'].seat, first.moves[0].seat)
  assert.ok(first.log.some(line => line.note.includes('refinement goal-00ee01')))
  const second = presenceTick(dest)
  assert.deepEqual(second.moves, [], 'a seat on side work is not given the item again')
})

test('open work counts by OPEN_WORK_STATES, on goals still being worked', () => {
  const board = emptyBoard({
    goals: { 'goal-0000c1': goalRow('in_progress'), 'goal-0000c2': goalRow('done') },
    assignments: {
      'work-0000d1': workRow('goal-0000c1', 'coder'),
      'work-0000d2': workRow('goal-0000c1', 'qa', 'accepted'),
      'work-0000d3': workRow('goal-0000c1', 'qa', 'done'),
      'work-0000d4': workRow('goal-0000c1', 'coder', 'held'),
    },
  })
  assert.deepEqual(openUnblockedWork(board), ['work-0000d1', 'work-0000d2'])
})

test('a signed loop finishes when only a done goal has accepted or held rows', () => {
  const board = emptyBoard({
    goals: { 'goal-0000c2': goalRow('done') },
    assignments: {
      'work-0000d1': workRow('goal-0000c2', 'coder', 'accepted'),
      'work-0000d2': workRow('goal-0000c2', 'coder', 'held'),
    },
  })
  const workOpen = openUnblockedWork(board)
  assert.deepEqual(workOpen, [])
  const loop = { ...startLoop({ ba: hex(101), at: AT }), state: 'satisfied' }
  assert.equal(nextStep(loop, board, { workOpen }).action, 'none')
})

test('blocked work is parked: a blocker on the work or its goal lets the loop move on', () => {
  const board = emptyBoard({
    goals: { 'goal-0000c1': goalRow('in_progress'), 'goal-0000c2': goalRow('in_progress') },
    assignments: {
      'work-0000d1': workRow('goal-0000c1', 'coder'),
      'work-0000d2': workRow('goal-0000c2', 'coder'),
    },
  })
  const noted = noteBlocker(emptyBlockers(), {
    item: 'work-0000d2', by: hex(1), reason: 'waits for the client', at: AT, mint: () => '0000e1',
  })
  assert.deepEqual(openUnblockedWork(board, noted.state), ['work-0000d1'])
  const goalHeld = noteBlocker(emptyBlockers(), {
    item: 'goal-0000c1', by: hex(1), reason: 'waits', at: AT, mint: () => '0000e2',
  })
  assert.deepEqual(openUnblockedWork(board, goalHeld.state), ['work-0000d2'])
})

test('loopDone holds on open work and lets a parked or absent one go', () => {
  const rest = { missingHeads: [], signed: true }
  assert.deepEqual(loopDone({ ...rest, workOpen: ['work-0000d1'] }).blockers, ['tasks-open'])
  assert.deepEqual(loopDone({ ...rest, workOpen: [] }), { done: true, blockers: [] })
  const loop = { ...startLoop({ ba: hex(101), at: AT }), state: 'satisfied' }
  const waiting = nextStep(loop, {}, { workOpen: ['work-0000d1'] })
  assert.deepEqual([waiting.action, waiting.reason, waiting.workOpen],
    ['wait', 'tasks-open', ['work-0000d1']])
  assert.equal(nextStep(loop, {}, { workOpen: [] }).action, 'none', 'a blocked task holds nothing')
})

test('the loop reads the open work: open work holds a signed loop, a blocker parks it', () => {
  const { dest } = makeProject()
  boardChange(dest, board => ({ board: { ...board, assignments: {
    'work-0000d1': workRow('goal-0000c1', 'coder') } } }))
  const loop = { ...startLoop({ ba: SEAT.ba, at: AT }), state: 'satisfied' }
  const board = readBoard(dest)
  assert.deepEqual(openUnblockedWork(board), ['work-0000d1'])
  const parked = noteBlocker(emptyBlockers(), {
    item: 'work-0000d1', by: SEAT.coder, reason: 'waits', at: AT, mint: () => '0000e3',
  })
  assert.deepEqual(openUnblockedWork(board, parked.state), [])
  const workOpen = openUnblockedWork(board, parked.state)
  assert.equal(nextStep(loop, board, { workOpen }).action, 'none')
})

/** A project whose plan lists a coder the team file lacks, with the team file made a symlink. */
function projectWithLinkedTeamFile() {
  const dest = projectWithPlan({
    teams: [{ team: TEAM, lead: SEAT.lead, seats: [seatOf(SEAT.lead), seatOf(SEAT.coder2),
      seatOf(SEAT.coder)] }],
    shared: [seatOf(SEAT.ba, 'business-analyst')],
  })
  const file = path.join(dest, '.devops', 'teams', `${TEAM}.json`)
  const real = path.join(dest, 'elsewhere.json')
  fs.renameSync(file, real)
  fs.symlinkSync(real, file)
  return dest
}

test('a failed team-file write re-issues nothing on later ticks and mints no seat', () => {
  const dest = projectWithLinkedTeamFile()
  const before = JSON.stringify(readBoard(dest))
  for (let tick = 0; tick < 3; tick += 1) {
    const out = presenceTick(dest)
    assert.deepEqual(out.reissued, [], `tick ${tick} re-issues nothing`)
    assert.equal(typeof out.failed, 'string')
  }
  assert.equal(JSON.stringify(readBoard(dest)), before, 'the board is left as it was')
  assert.deepEqual(readBoard(dest).fired ?? {}, {})
})

test('a tick that fails on its second team leaves every team file and the BA as they were', () => {
  const dest = projectWithPlan({
    teams: [
      { team: TEAM, lead: SEAT.lead, seats: [seatOf(SEAT.lead), seatOf(SEAT.coder)] },
      { team: OTHER_TEAM, lead: SEAT.otherLead,
        seats: [seatOf(SEAT.otherLead), seatOf(SEAT.coder3)] },
    ],
    shared: [seatOf(SEAT.ba, 'business-analyst')],
  }, [SEAT.lead])
  const dir = path.join(dest, '.devops', 'teams')
  const other = path.join(dir, `${OTHER_TEAM}.json`)
  const rows = [{ agent: SEAT.otherLead, roles: ['coder'] }]
  fs.writeFileSync(other, JSON.stringify({ team: OTHER_TEAM, members: rows }))
  fs.mkdirSync(`${other}.lock`)
  const files = [path.join(dir, `${TEAM}.json`), other]
  const before = files.map(file => fs.readFileSync(file, 'utf8'))
  const board = JSON.stringify(readBoard(dest))
  for (let tick = 0; tick < 2; tick += 1) {
    const out = presenceTick(dest)
    assert.equal(typeof out.failed, 'string', `tick ${tick} fails`)
    assert.deepEqual(files.map(file => fs.readFileSync(file, 'utf8')), before)
    assert.equal(JSON.stringify(readBoard(dest)), board)
  }
})

test('side-work moves do not use up the limit: a loan still comes in the same pass', () => {
  const seats = [{ id: hex(1), team: 'A', role: 'coder' }, { id: hex(2), team: 'A', role: 'coder' }]
  const side = [{ id: 'goal-0000a1', kind: 'refinement' }]
  const tasks = [{ id: 't1', team: 'A', role: 'qa' }]
  const out = idleLadder({ seats, tasks, side, limit: 1 })
  assert.deepEqual(out.moves.map(move => move.rung), ['side-work', 'new-role'])
})

test('a claim by a seat that is gone or fired frees the item; an old claim lapses', () => {
  const board = emptyBoard({
    goals: { 'goal-0000a1': goalRow('backlog') },
    seatRoles: { [hex(1)]: { primary: 'coder', current: 'coder', history: [] } },
    sideClaims: { 'goal-0000a1': { seat: 'agent-dead01', kind: 'refinement', at: AT } },
  })
  const live = new Set([hex(1)])
  assert.deepEqual(sideWorkItems(board).map(item => item.id), [], 'no live set: claim stands')
  assert.deepEqual(sideWorkItems(board, { live }).map(item => item.id), ['goal-0000a1'])
  assert.deepEqual([...claimants(board, { live })], [])
  const claim = { seat: hex(1), kind: 'refinement', at: AT }
  const mine = { ...board, sideClaims: { 'goal-0000a1': claim } }
  assert.deepEqual(sideWorkItems(mine, { live, at: AT }).map(item => item.id), [])
  const later = '2026-01-03T00:00:00.000Z'
  assert.deepEqual(sideWorkItems(mine, { live, at: later }).map(item => item.id), ['goal-0000a1'])
  const fired = { ...mine, fired: { [hex(1)]: { replacement: hex(9) } } }
  const kept = claimMoves(fired, [], { at: AT })
  assert.deepEqual(kept.sideClaims, {}, 'a fired seat\'s claim is released')
})

test('a seat takes at most one side-work item: a claimant takes none, others one each', () => {
  const item = id => ({ id, kind: 'refinement' })
  const side = [item('goal-0000a1'), item('goal-0000a2')]
  const seat = { id: hex(1), team: 'A', role: 'coder' }
  const claimant = idleLadder({ seats: [seat], tasks: [], side, claimed: [hex(1)] })
  assert.deepEqual(claimant, { moves: [], idle: [hex(1)] }, 'a claimant takes no second item')
  const one = idleLadder({ seats: [seat], tasks: [], side })
  assert.deepEqual(one.moves.map(move => move.item.id), ['goal-0000a1'])
  const two = idleLadder({ seats: [seat, { ...seat, id: hex(2) }], tasks: [], side })
  assert.deepEqual(two.moves.map(move => move.item.id), ['goal-0000a1', 'goal-0000a2'])
})

test('the 24-seat example: a missing QA and reviewer come back, all 24 present', () => {
  const plan = plan24()
  const planned = plan.teams.flatMap(row => row.seats).concat(plan.shared)
  assert.equal(planned.length, 24)
  const gone = [plan.teams[2].seats[1].agent, hex(104)]
  const fired = Object.fromEntries(gone.map(seat => [seat, { at: AT, reason: 'lost' }]))
  const out = presenceStep(emptyBoard({ fired }), {
    plan, at: AT, mint: countingMint(), loopBa: hex(101),
  })
  assert.deepEqual(out.reissued.map(row => row.role).sort(), ['qa', 'reviewer'])
  assert.deepEqual(vacancies(out.board, plan), [])
})
