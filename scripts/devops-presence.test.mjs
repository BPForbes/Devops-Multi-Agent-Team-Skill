// S-23 (fire at the lease limit) and S-59 (the presence job).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { SEAT, TEAM, makeProject, readBoard } from './devops-acceptance-fixture.mjs'
import { isFired } from './devops-board.mjs'
import { readGit } from './devops-closure.mjs'
import { fireStalled, reissueSeat } from './devops-fire.mjs'
import { nextStep, startLoop } from './devops-loop.mjs'
import { boardChange, presenceTick } from './devops-orchestrate.mjs'
import {
  IDLE_ORDER, headsMissing, idleLadder, loopDone, mainTrees, moveNote, presenceStep,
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
  assert.equal(nextStep(loop, board, {}).action, 'none', 'open goals do not block a signed client')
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
