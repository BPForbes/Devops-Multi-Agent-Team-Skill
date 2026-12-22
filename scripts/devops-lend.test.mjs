// The pure lending rules (S-69): the hand-off, the headcount and the recall.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  acceptWork, ackHandoff, addGoal, assignWork, closeHandoff, completeWork, emptyBoard,
  goalHandoffs, moveGoal, returnToCoder, teamSeats,
} from './devops-board.mjs'
import { applyDuty, idleSeats, lendIdle, lendSigner, temporaryWork } from './devops-duty.mjs'
import { validateHandoff } from './devops-handoff.mjs'
import {
  checkHeadcount, headcount, liveMoves, recallLent, settleLends,
} from './devops-lend.mjs'
import { boardLeads, lentSeats, liveLends } from './devops-loans.mjs'
import { loopProgress } from './devops-progress.mjs'

const AT = '2026-12-21T10:00:00Z'
const [G1, G2, G3, G4] = ['goal-000001', 'goal-000002', 'goal-000003', 'goal-000004']
const QA = 'agent-0000a1'
const CODER = 'agent-0000c1'
const [LEAD_A, LEAD_C] = ['agent-0000aa', 'agent-0000cc']
const [HOME, BUSY] = ['team-0000a1', 'team-0000c1']
const SPRINT = 'sprint-0000aa'
const STATES = ['ready', 'in_progress', 'review', 'qa']
const mint = (() => { let n = 0; return () => (n += 1).toString(16).padStart(6, '0') })()

function sign(board, goal) {
  const id = `sig-${goal.slice(-6)}`
  board.signatures[id] = {
    v: 1, kind: 'chain.signature', id, signer: 'client',
    body: { goal, step: 'client', verdict: 'signed', at: AT },
  }
  Object.assign(board.goals[goal], { state: 'done', signoffs: [{ step: 'client', sig: id }] })
  return board
}

const moveTo = (board, goal, to) => STATES.slice(0, STATES.indexOf(to) + 1)
  .reduce((acc, state) => moveGoal(acc, { goal, state, at: AT }), board)

/** HOME is finished and its QA seat idle; BUSY has a goal waiting for QA. */
function lendBoard() {
  let board = [G1, G2, G3].reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }),
    emptyBoard())
  board.sprints[SPRINT] = { status: 'active', goals: [G1, G2, G3] }
  board = moveTo(moveTo(board, G1, 'review'), G2, 'qa')
  const base = { by: 'orchestration', at: AT }
  const qa = assignWork(board, { goal: G3, job: 'qa', agent: QA, team: HOME,
    description: 'earlier', ...base })
  board = completeWork(acceptWork(qa.board, { id: qa.id, agent: QA, at: AT }),
    { id: qa.id, agent: QA, at: AT })
  board.seatRoles[QA].current = 'qa'
  const dev = assignWork(board, { goal: G1, job: 'coder', agent: CODER, team: BUSY,
    description: 'code', ...base })
  board = acceptWork(dev.board, { id: dev.id, agent: CODER, at: AT })
  board.goals[G1].authors = [BUSY]
  board.allocations[SPRINT] = { teams: [
    { team: HOME, lead: LEAD_A, goals: [G3], judged_goals: [] },
    { team: BUSY, lead: LEAD_C, goals: [G1, G2], judged_goals: [] },
  ] }
  return sign(board, G3)
}

/**
 * The lending pass the words run (lendSeats): recall, lend, then the
 * hand-offs.
 */
function lendPass(board, options = {}) {
  const recall = recallLent(board, { at: AT })
  const { board: lent, ...done } = lendIdle(recall.board, {
    at: AT, mint, stay: recall.stay, ...options,
  })
  const settled = settleLends(board, lent, { at: AT, mint })
  return { ...done, recalled: recall.recalled, board: settled.board, moves: settled.moves }
}

/** The loan's work accepted and finished by the lent seat. */
const finishLoan = (board, work) => completeWork(
  acceptWork(board, { id: work, agent: QA, at: AT }), { id: work, agent: QA, at: AT })

const lendsOn = board => Object.entries(board.handoffs)
  .filter(([, row]) => row.payload.kind === 'seat-lend')

test('a finished team lends its idle seat, keeping the role, and gets it back', () => {
  const board = lendBoard()
  assert.deepEqual(loopProgress(board).open, [BUSY])
  const lent = lendPass(board)
  assert.equal(lent.assigned.length, 1)
  assert.equal(lent.assigned[0].seat, QA)
  assert.equal(lent.board.seatRoles[QA].primary, 'qa')
  const { work } = lent.assigned[0]
  assert.ok([G1, G2].includes(lent.board.assignments[work].goal))
  assert.equal(lent.moves[0].from, HOME)
  assert.equal(lent.board.assignments[work].agent, QA)
  const back = lendPass(finishLoan(lent.board, work), { limit: 0 })
  assert.equal(back.returned[0].seat, QA)
  const [move] = back.moves
  assert.equal(move.returned, true)
  assert.deepEqual(move.end, { team: BUSY, seat: QA })
  assert.deepEqual(move.start, { team: HOME, seat: QA, role: 'qa', job: 'qa' })
  assert.deepEqual(liveLends(back.board), [])
})

test('a team that is not finished keeps its seat for its own waiting work', () => {
  const board = lendBoard()
  Object.assign(board.goals[G3], { state: 'qa', signoffs: [] })
  Object.assign(board.allocations[SPRINT].teams[0], { goals: [], judged_goals: [G3],
    qa_goals: [G3] })
  board.assignments = Object.fromEntries(Object.entries(board.assignments)
    .filter(([, row]) => row.agent !== QA))
  const known = [{ agent: QA, team: HOME, teams: [HOME], roles: ['qa'], lead: false }]
  const lent = lendIdle(board, { at: AT, mint, known })
  const out = settleLends(board, lent.board, { at: AT, mint, known })
  assert.equal(lent.board.assignments[lent.assigned[0].work].goal, G3)
  assert.deepEqual(out.moves, [], 'work on its own team is no lend')
  assert.deepEqual(lendsOn(out.board), [])
})

test('a lend ends a subagent on the sender and starts one of its role on the receiver', () => {
  const [move] = lendPass(lendBoard()).moves
  assert.equal(move.seat, QA)
  assert.equal(move.role, 'qa')
  assert.deepEqual(move.end, { team: HOME, seat: QA })
  assert.deepEqual(move.start, { team: BUSY, seat: QA, role: 'qa', job: 'qa' })
})

test('a lend is one valid hand-off to the receiving lead, who acknowledges it', () => {
  const lent = lendPass(lendBoard())
  const [[id, row], ...more] = lendsOn(lent.board)
  assert.deepEqual(more, [])
  assert.deepEqual(validateHandoff(row.payload), { ok: true, errors: [] })
  assert.deepEqual([row.payload.from.team, row.payload.to.team], [HOME, BUSY])
  assert.deepEqual([row.payload.to.agent, row.state], [LEAD_C, 'sent'])
  const { work } = lent.assigned[0]
  assert.deepEqual(row.payload.lend, { seat: QA, role: 'qa', job: 'qa', work })
  const acked = ackHandoff(lent.board, { id, agent: LEAD_C, at: AT })
  assert.equal(acked.handoffs[id].state, 'acked')
  assert.equal(acked.handoffs[id].ack.from.role, 'manager')
  assert.throws(() => ackHandoff(lent.board, { id, agent: LEAD_A, at: AT }), /only the addressee/)
  const closed = closeHandoff(acked, { id, agent: LEAD_C, at: AT })
  assert.deepEqual(liveLends(closed).map(lend => lend.seat), [QA], 'closing it ends no loan')
  assert.equal(lendsOn(lendPass(closed).board).length, 1, 'the next pass files no second one')
})

test('a lend is never a step of the item it helps', () => {
  const lent = lendPass(lendBoard())
  const [[, row]] = lendsOn(lent.board)
  assert.deepEqual(goalHandoffs(lent.board, row.payload.goal), [])
})

test('the receiving team sees the lent seat; it stays a seat of its own team only', () => {
  const lent = lendPass(lendBoard())
  assert.deepEqual([...lentSeats(lent.board, BUSY)], [QA])
  assert.ok(teamSeats(lent.board, HOME).has(QA))
  assert.ok(!teamSeats(lent.board, BUSY).has(QA), 'a lent judge gains no vote on that team')
  assert.deepEqual([...lentSeats(finishLoan(lent.board, lent.assigned[0].work), BUSY)], [])
})

test('a lend leaves the headcount per role unchanged', () => {
  const board = lendBoard()
  const lent = lendPass(board)
  assert.deepEqual(headcount(lent.board), headcount(board))
  assert.equal(lent.board.seatRoles[QA].primary, 'qa')
  const dropped = structuredClone(lent.board)
  delete dropped.seatRoles[CODER]
  assert.throws(() => checkHeadcount(board, dropped), /lending left 0 of 1 coder seats/)
})

test('a lead the allocation names is never idle, never lent, by plan or by name', () => {
  const board = lendBoard()
  board.allocations[SPRINT].teams[0].lead = QA
  assert.deepEqual([...boardLeads(board)].sort(), [QA, LEAD_C])
  assert.ok(!idleSeats(board).includes(QA))
  assert.deepEqual(lendPass(board).assigned, [])
  const request = { seat: QA, goal: G2, job: 'qa', description: 'x', by: 'orchestration', at: AT }
  assert.throws(() => temporaryWork(board, { ...request, mint }), /a lead is never lent/)
  assert.throws(() => lendSigner(board, { goal: G2, seat: QA, at: AT, mint }),
    /a lead is never lent/)
  const forced = structuredClone(lendPass(lendBoard()).board)
  assert.throws(() => settleLends(board, forced, { at: AT, mint }), /a lead is never lent/)
})

/** The staffing plan of lendBoard's seats, `qa` QA seats on HOME. */
const staffing = (...qa) => ({
  teams: [{ team: HOME, lead: LEAD_A, seats: [{ agent: LEAD_A, primary: 'coder', also: ['lead'] },
    ...qa.map(agent => ({ agent, primary: 'qa' }))] }],
})

test('a role at its planned number keeps its seat: no other job on another team', () => {
  const board = { ...lendBoard(), staffing: staffing(QA) }
  const plan = [{ seat: QA, goal: G2, job: 'researcher', description: 'x' }]
  const refused = applyDuty(board, plan, { at: AT, mint })
  assert.deepEqual(refused.assigned, [])
  assert.match(refused.skipped[0].reason, /qa seats drop below the 1 planned/)
  assert.equal(lendPass(board).assigned.length, 1, 'its own role on another team is allowed')
  const spare = structuredClone(board)
  spare.seatRoles['agent-0000a2'] = { primary: 'qa', current: 'qa', history: [] }
  assert.equal(applyDuty(spare, plan, { at: AT, mint }).assigned.length, 1, 'a spare seat may go')
})

test('a lent seat is recalled when a goal of its home team is sent back', () => {
  const lent = lendPass(lendBoard())
  assert.equal(recallLent(lent.board, { at: AT }).recalled.length, 0)
  const again = structuredClone(lent.board)
  again.goals[G3].signoffs = []
  assert.deepEqual(recallLent(again, { at: AT }).recalled, [], 'a missing signature is no work')
  returnToCoder(again, G3, { by: LEAD_C, stage: 'review', reason: 'fix it', at: AT })
  const back = recallLent(again, { at: AT })
  assert.deepEqual(back.recalled.map(r => r.seat), [QA])
  assert.equal(back.board.seatRoles[QA].temporary, undefined)
})

/** The lent board after HOME is allocated a new goal. */
function withNewWork(board) {
  const next = addGoal(board, { goal: G4, title: G4, sprint: SPRINT, at: AT })
  next.allocations[SPRINT].teams[0].goals.push(G4)
  return next
}

test('a recalled seat stays home in the pass that recalls it, though others still wait', () => {
  const lent = lendPass(lendBoard())
  const out = lendPass(withNewWork(lent.board))
  assert.deepEqual(out.recalled.map(({ seat, home, goal }) => [seat, home, goal]),
    [[QA, HOME, G4]])
  assert.deepEqual(out.moves.map(move => [move.returned, move.start.team]), [[true, HOME]])
  assert.deepEqual(liveMoves(out.board), [], 'it was not lent away again')
  const mark = out.board.seatRoles[QA].temporary
  assert.ok(mark === undefined || mark.goal === G4)
})

/** lendBoard with HOME's goal back in `state`: HOME is unfinished, and no task fits QA there. */
function unfinishedHome(state = 'in_progress') {
  const board = lendBoard()
  Object.assign(board.goals[G3], { state, signoffs: [] })
  return board
}

test('an unfinished team never helps another, though nothing at home fits its seat', () => {
  for (const state of ['ready', 'in_progress', 'review', 'qa', 'security', 'blocked']) {
    const board = unfinishedHome(state)
    board.goals[G3].author_agents = [QA]
    board.staffing = staffing(QA)
    const taken = lendPass(board).assigned.map(({ work }) => work)
    assert.deepEqual(taken, [], `${state}: the seat stays home`)
  }
  const request = { seat: QA, goal: G2, job: 'qa', description: 'x', by: 'orchestration', at: AT }
  assert.throws(() => temporaryWork(unfinishedHome(), { ...request, mint }),
    /helps another only when its entire work is done/)
  const forced = lendPass(lendBoard()).board
  forced.goals[G3].state = 'review'
  assert.throws(() => settleLends(unfinishedHome('review'), forced, { at: AT, mint }),
    /helps another only when its entire work is done/)
})

test('one open work row of any seat keeps the whole team home', () => {
  const made = assignWork(lendBoard(), { goal: G3, job: 'coder', agent: 'agent-0000a2',
    team: HOME, description: 'tidy up', by: 'orchestration', at: AT, mint })
  assert.deepEqual(lendPass(made.board).assigned.filter(({ seat }) => seat === QA), [])
  made.board.assignments[made.id].state = 'done'
  assert.ok(lendPass(made.board).assigned.some(({ seat }) => seat === QA))
})

test('a signer may come from an unfinished team and goes home only for a new goal', () => {
  const board = unfinishedHome()
  const lent = lendSigner(board, { goal: G2, at: AT, mint })
  assert.equal(lent.seat, QA)
  const { board: filed, moves } = settleLends(board, lent.board, { at: AT, mint })
  assert.equal(moves.length, 1)
  assert.deepEqual(recallLent(filed, { at: AT }).recalled, [], 'the goal it left open is no news')
  const [back] = recallLent(withNewWork(filed), { at: AT }).recalled
  assert.deepEqual([back.seat, back.goal], [QA, G4])
})
