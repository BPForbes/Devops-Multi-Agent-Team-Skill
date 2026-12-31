// S-69 through the running system: the loop, duty and clock words, the team
// plan a teammate reads and the TeammateIdle hook.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { ackHandoff, addGoal } from './devops-board.mjs'
import {
  GOAL, GOAL_B, GOAL_C, ORCHESTRATION, OTHER_TEAM, SEAT, TEAM, call, makeProject,
  readBoard, readLog, seedLoop, signGoals,
} from './devops-acceptance-fixture.mjs'
import { boardChange } from './devops-orchestrate.mjs'
import { withEnv } from './devops-test-tmp.mjs'
import { decide, projectState } from './devops-team-gate.mjs'

const GATE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devops-team-gate.mjs')
const AT = '2026-03-01T00:00:00.000Z'
const NEW_GOAL = 'goal-a0000f'

/**
 * A fixture project with a running loop, where only TEAM's goals wait for
 * work; `edit` changes the board before the test.
 */
function project(edit = () => {}) {
  const { dest } = makeProject()
  const sprint = seedLoop(dest)
  boardChange(dest, board => {
    board.goals[GOAL_C].state = 'done'
    edit(board, sprint)
    return { board }
  })
  return { dest, sprint }
}

const word = (dest, name, input = {}) => call(dest, name, ORCHESTRATION, input)
const lendsOf = dest => Object.entries(readBoard(dest).handoffs)
  .filter(([, row]) => row.payload.kind === 'seat-lend')

test('loop-advance files the lend as a hand-off and names the subagents to end and start', () => {
  const { dest } = project()
  const out = word(dest, 'loop-advance')
  const [move] = out.moves
  assert.deepEqual(move.end, { team: OTHER_TEAM, seat: SEAT.idle })
  assert.deepEqual(move.start,
    { team: TEAM, seat: SEAT.idle, role: 'researcher', job: 'researcher' })
  const [[id, row]] = lendsOf(dest)
  assert.equal(move.handoff, id)
  assert.deepEqual([row.payload.from.team, row.payload.to.team, row.payload.to.agent, row.state],
    [OTHER_TEAM, TEAM, SEAT.lead, 'sent'])
  assert.ok(readLog(dest).some(entry => /^end seat agent-10000b on team-000002/.test(entry.note)))
  assert.deepEqual(word(dest, 'loop-status').moves.map(each => each.handoff), [id])
  assert.equal(word(dest, 'loop-advance').moves.length, 0, 'a second advance files nothing new')
  assert.equal(lendsOf(dest).length, 1)
})

test('duty assign and a signer loan file the same hand-off and return the moves', () => {
  const duty = project()
  const [move] = word(duty.dest, 'duty', { assign: true }).moves
  assert.equal(move.handoff, lendsOf(duty.dest)[0][0])
  const signer = project()
  const out = word(signer.dest, 'duty', { signer: GOAL })
  assert.equal(out.lent.seat, SEAT.idle)
  assert.deepEqual(out.moves.map(each => [each.from, each.to]), [[OTHER_TEAM, TEAM]])
  assert.equal(lendsOf(signer.dest).length, 1)
})

test('the item with a lend on it still passes every gate to the client\'s signature', () => {
  const { dest } = project()
  const { goal } = word(dest, 'loop-advance').moves[0]
  signGoals(dest, [goal])
  const signed = readBoard(dest).goals[goal].signoffs.at(-1)
  assert.equal(signed.step, 'client')
  assert.equal(readBoard(dest).signatures[signed.sig].body.goal, goal)
})

/** Gives OTHER_TEAM a new goal in the running sprint, as an allocation does. */
function giveNewWork(dest, sprint) {
  boardChange(dest, board => {
    const next = addGoal(board, { goal: NEW_GOAL, title: 'new', sprint, at: AT })
    next.allocations[sprint].teams.find(row => row.team === OTHER_TEAM).goals.push(NEW_GOAL)
    return { board: next }
  })
}

test('an advance brings the seat home for new work and does not lend it away again', () => {
  const { dest, sprint } = project()
  const [[id]] = (word(dest, 'loop-advance'), lendsOf(dest))
  giveNewWork(dest, sprint)
  const out = word(dest, 'loop-advance')
  assert.ok(out.busy.some(line => /agent-10000b recalled to team-000002/.test(line)))
  assert.deepEqual(out.moves.map(each => [each.handoff, each.returned, each.start.team]),
    [[id, true, OTHER_TEAM]])
  const board = readBoard(dest)
  assert.equal(board.handoffs[id].state, 'done')
  const mark = board.seatRoles[SEAT.idle].temporary
  assert.ok(mark === undefined || mark.goal === NEW_GOAL, 'it works for its own team or waits')
  assert.deepEqual(word(dest, 'loop-status').moves, [])
})

test('an advance lends no seat of a team with work left, and recalls one on a send-back', () => {
  const { dest, sprint } = project((board, id) => {
    Object.assign(board, addGoal(board, { goal: NEW_GOAL, title: 'new', sprint: id, at: AT }))
    board.goals[NEW_GOAL].state = 'security'
    board.allocations[id].teams.find(row => row.team === OTHER_TEAM).goals.push(NEW_GOAL)
  })
  assert.ok(sprint)
  const held = word(dest, 'loop-advance')
  assert.ok(!held.moves.some(each => each.from === OTHER_TEAM), 'its goal is still at Security')
  const setGoal = state => boardChange(dest, board => {
    board.goals[NEW_GOAL].state = state
    return { board }
  })
  freeSeat(dest)
  setGoal('done')
  const [lent] = word(dest, 'loop-advance').moves
  assert.deepEqual([lent.seat, lent.to], [SEAT.idle, TEAM], 'done, not yet client-signed')
  setGoal('in_progress')
  const [back] = word(dest, 'loop-advance').moves
  assert.deepEqual([back.seat, back.returned, back.start.team], [SEAT.idle, true, OTHER_TEAM])
})

/** Ends whatever the idle seat was given, so it is idle again. */
function freeSeat(dest) {
  boardChange(dest, board => {
    for (const [id, row] of Object.entries(board.assignments)) {
      if (row.agent === SEAT.idle && row.state !== 'done') delete board.assignments[id]
    }
    delete board.seatRoles[SEAT.idle].temporary
    return { board }
  })
}

test('an advance never lends the seat an allocation names as lead', () => {
  const { dest, sprint } = project((board, id) => {
    board.allocations[id].teams.find(row => row.team === OTHER_TEAM).lead = SEAT.idle
  })
  assert.ok(sprint)
  const out = word(dest, 'loop-advance')
  assert.deepEqual(out.moves, [])
  assert.equal(readBoard(dest).seatRoles[SEAT.idle].temporary, undefined)
  assert.throws(() => word(dest, 'duty', { signer: GOAL, lend: SEAT.idle }),
    /a lead is never lent/)
})

/** GOAL_B waits for a coder and nothing waits for a researcher. */
function coderNeeded(board) {
  for (const goal of [GOAL, GOAL_B]) board.goals[goal].state = 'in_progress'
  for (const [id, row] of Object.entries(board.assignments)) {
    if (row.agent === SEAT.coder3) delete board.assignments[id]
  }
  delete board.seatRoles[SEAT.coder3]
}

const PLAN = Object.freeze({ teams: [{ team: OTHER_TEAM, lead: SEAT.otherLead, seats: [
  { agent: SEAT.otherLead, primary: 'coder', also: ['lead'] },
  { agent: SEAT.idle, primary: 'researcher' },
] }] })

test('an advance keeps a role at its planned number of seats', () => {
  const free = project(coderNeeded)
  word(free.dest, 'loop-advance')
  assert.equal(readBoard(free.dest).seatRoles[SEAT.idle].temporary.job, 'coder')
  const planned = project(board => {
    coderNeeded(board)
    board.staffing = structuredClone(PLAN)
  })
  const out = word(planned.dest, 'loop-advance')
  assert.deepEqual(out.moves, [])
  assert.equal(readBoard(planned.dest).seatRoles[SEAT.idle].temporary, undefined)
})

test('the presence tick of an advance files its loans as hand-offs too', () => {
  const { dest } = project(board => { board.staffing = structuredClone(PLAN) })
  const out = word(dest, 'loop-advance')
  assert.deepEqual(out.moves.map(each => [each.seat, each.from, each.to]),
    [[SEAT.idle, OTHER_TEAM, TEAM]])
  assert.equal(lendsOf(dest).length, 1)
})

const entryOf = (dest, team) => word(dest, 'loop-status').team.teammates
  .find(each => each.team === team)

test('the team plan moves a lent seat to the receiving teammate, bound to its lead', () => {
  withEnv({ DEVOPS_AGENT_TEAMS: '1' }, () => {
    const { dest } = project()
    word(dest, 'loop-advance')
    const [[id, row]] = lendsOf(dest)
    const receiver = entryOf(dest, TEAM)
    const seat = receiver.seats.find(each => each.agent === SEAT.idle)
    assert.equal(seat.role, 'researcher')
    assert.deepEqual(seat.env, { DEVOPS_SEAT: SEAT.lead, DEVOPS_TEAM: TEAM })
    assert.match(receiver.prompt, new RegExp(`Start seat ${SEAT.idle}, .*acknowledge ${id}`))
    assert.match(receiver.prompt, /end that seat's subagent/)
    const sender = entryOf(dest, OTHER_TEAM)
    assert.match(sender.prompt, new RegExp(`End seat ${SEAT.idle}: lent to ${TEAM}`))
    assert.ok(!sender.seats.some(each => each.agent === SEAT.idle))
    const task = JSON.stringify({ cwd: dest, task_subject: `do ${row.payload.lend.work}` })
    assert.equal(decide('TaskCreated', task), undefined, 'the lent seat may take its task')
    boardChange(dest, board => ({ board: ackHandoff(board, { id, agent: SEAT.lead, at: AT }) }))
    assert.equal(entryOf(dest, TEAM).moves[0].state, 'acked')
  })
})

/**
 * The TeammateIdle hook command for the teammate `name`: its exit status and
 * output.
 */
const idleHook = (dest, name) => spawnSync(process.execPath, [GATE, 'TeammateIdle'], {
  input: JSON.stringify({ hook_event_name: 'TeammateIdle', teammate_name: name, cwd: dest }),
  encoding: 'utf8',
})

test('each teammate reads its p_t, and a finished team ends its run', () => {
  withEnv({ DEVOPS_AGENT_TEAMS: '1' }, () => {
    const { dest } = project()
    assert.deepEqual(entryOf(dest, TEAM).progress,
      { team: TEAM, allocated: 2, signed: 0, p: 0, finished: false })
    signGoals(dest, [GOAL])
    const half = entryOf(dest, TEAM)
    assert.equal(half.progress.p, 1 / 2)
    assert.match(half.prompt, /Progress now: 1 of 2 allocated goals signed, p = 0.5/)
    assert.match(half.prompt, /put it in every work.checkin/)
    assert.match(half.prompt, /end your run/)
    signGoals(dest, [GOAL_B])
    const { team, progress } = word(dest, 'loop-status')
    assert.deepEqual(team.finished.map(each => [each.team, each.p]), [[TEAM, 1]])
    assert.ok(!team.teammates.some(each => each.team === TEAM), 'it is not started again')
    assert.deepEqual(progress.open, [])
    const other = progress.teams.find(each => each.team === OTHER_TEAM)
    assert.deepEqual([other.p, other.finished], [null, false], 'nothing allocated: not finished')
    assert.match(entryOf(dest, OTHER_TEAM).prompt, /0 of 0 allocated goals signed, p = none yet/)
  })
})

test('the TeammateIdle hook stops a finished team and only a finished one', () => {
  const { dest } = project()
  const going = idleHook(dest, 'team-000002')
  assert.equal(going.stdout, '', 'a team with nothing allocated is not told it finished')
  assert.equal(idleHook(dest, 'team-000001').stdout, '')
  signGoals(dest, [GOAL, GOAL_B])
  const done = idleHook(dest, 'team-000001')
  assert.equal(done.status, 0, done.stderr)
  const answer = JSON.parse(done.stdout)
  assert.equal(answer.continue, false)
  assert.match(answer.stopReason, /team-000001 is finished: p_t = 1, the client signed 2 of 2/)
})

test('accepted lent work holds the receiving teammate, not the team that lent the seat', () => {
  const { dest } = project()
  const { work } = word(dest, 'loop-advance').moves[0]
  boardChange(dest, board => {
    for (const row of Object.values(board.assignments)) row.state = 'done'
    board.assignments[work].state = 'accepted'
    return { board }
  })
  const known = [{ agent: SEAT.idle, team: OTHER_TEAM, teams: [OTHER_TEAM],
    roles: ['researcher'], lead: false }]
  const state = () => ({ ...projectState(dest), known })
  const idle = name => decide('TeammateIdle', JSON.stringify({ teammate_name: name }), state)
  assert.match(idle('team-000001'), new RegExp(`still holds accepted work: ${work}`))
  assert.doesNotMatch(String(idle('team-000002')), /still holds accepted work/)
})

const startHook = (event, input) => spawnSync(process.execPath, [GATE, 'TaskCreated'], {
  input: JSON.stringify({ hook_event_name: event, ...input }), encoding: 'utf8',
})

test('a subagent start Cursor may allow is answered in Cursor\'s form', () => {
  const ran = startHook('subagentStart', { workspace_roots: [path.dirname(GATE)] })
  assert.equal(ran.status, 0, ran.stderr)
  assert.deepEqual(JSON.parse(ran.stdout), { permission: 'allow' })
})

test('Claude Code\'s task hooks get no Cursor answer', () => {
  const ran = startHook('TaskCreated', { cwd: path.dirname(GATE) })
  assert.equal(ran.status, 0, ran.stderr)
  assert.equal(ran.stdout, '')
})
