import assert from 'node:assert/strict'
import test from 'node:test'

import {
  acceptWork, addGoal, assignWork, completeWork, emptyBoard, moveGoal, roleView,
} from './devops-board.mjs'
import {
  applyDuty, dutyPlan, dutyView, finishTemporary, idleSeats, lendIdle, mayJudge,
  mayJudgeAllowed,
  releaseTemporary, settleLoans,
  temporaryWork,
} from './devops-duty.mjs'

const AT = '2026-11-23T10:00:00Z'
const G1 = 'goal-000001'
const G2 = 'goal-000002'
const A = 'agent-00000a'
const B = 'agent-00000b'
const C = 'agent-00000c'
const TEAM = 'team-00000a'
const OTHER = 'team-00000b'
const ORCH = 'orchestration'
let counter = 0
const mint = () => (counter += 1).toString(16).padStart(6, '0')

function boardWith(...goals) {
  return goals.reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }), emptyBoard())
}

/** The goals put in a sprint, so none of them is backlog waiting for refinement. */
function planned(board) {
  board.sprints['sprint-0000aa'] = { status: 'active', goals: Object.keys(board.goals) }
  return board
}

function inReview(board, goal) {
  return ['ready', 'in_progress', 'review']
    .reduce((acc, state) => moveGoal(acc, { goal, state, at: AT }), board)
}

const give = (board, { agent, job, goal = G1, team = TEAM }) => assignWork(board,
  { goal, job, agent, team, description: 'work', by: ORCH, at: AT, mint })

function seatDid(board, spec) {
  const made = give(board, spec)
  const accepted = acceptWork(made.board, { id: made.id, agent: spec.agent, at: AT })
  return completeWork(accepted, { id: made.id, agent: spec.agent, at: AT })
}

const ask = (seat, job, goal, by = ORCH) => ({
  seat, job, goal, description: 'temp', by, at: AT, mint,
})

test('a seat with finished work is idle; one with open work or held work is not', () => {
  let board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  board = give(seatDid(board, { agent: B, job: 'qa', goal: G2 }),
    { agent: B, job: 'qa', goal: G2 }).board
  assert.deepEqual(idleSeats(board), [A])
  assert.deepEqual(idleSeats(board, [{ agent: C, team: TEAM, teams: [TEAM], roles: ['coder'] }]),
    [A, C])
})

test('temporary work marks the seat, logs the loan and refuses a second one', () => {
  const board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  const made = temporaryWork(board, ask(A, 'coder', G2))
  const role = roleView(made.board)[0]
  assert.deepEqual(role.temporary, { job: 'coder', goal: G2, work: made.id, from: 'coder', at: AT })
  assert.equal(role.history.at(-1).temporary, true)
  assert.deepEqual(idleSeats(made.board), [])
  assert.throws(() => temporaryWork(made.board, ask(A, 'coder', G1)), /not idle/)
})

test('finishing temporary work returns the seat even in the next stage; primary stays', () => {
  let board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  board.seatRoles[A].current = 'researcher'
  const made = temporaryWork(board, ask(A, 'coder', G2))
  const accepted = acceptWork(made.board, { id: made.id, agent: A, at: AT })
  const role = finishTemporary(accepted, { seat: A, work: made.id, at: AT }).seatRoles[A]
  assert.equal(role.current, 'researcher')
  assert.equal(role.primary, 'researcher')
  assert.equal(role.temporary, undefined)
  assert.deepEqual(role.history.map(step => step.temporary), [undefined, true, true])
})

test('finishing work returns the seat, tags the stint and leaves it idle', () => {
  const board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  const made = temporaryWork(board, ask(A, 'researcher', G2))
  const accepted = acceptWork(made.board, { id: made.id, agent: A, at: AT })
  const done = finishTemporary(accepted, { seat: A, work: made.id, at: AT })
  const role = done.seatRoles[A]
  assert.equal(role.current, 'coder')
  assert.equal(role.temporary, undefined)
  assert.deepEqual(role.history.map(step => step.temporary), [undefined, true, true])
  assert.deepEqual(idleSeats(done), [A])
})

test('releasing temporary work restores the role and leaves no marker', () => {
  const board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  const made = temporaryWork(board, ask(A, 'qa', G2))
  const back = releaseTemporary(made.board, { seat: A, work: made.id, by: ORCH, at: AT })
  assert.equal(back.seatRoles[A].current, 'coder')
  assert.equal(back.seatRoles[A].temporary, undefined)
  assert.equal(back.assignments[made.id].state, 'released')
  assert.throws(() => finishTemporary(back, { seat: A, work: made.id, at: AT }), /no temporary/)
})

test('never 1: a seat does not judge a goal it authored, by hash or team', () => {
  const board = inReview(seatDid(boardWith(G1, G2), { agent: A, job: 'coder' }), G1)
  board.goals[G1].author_agents = [A]
  assert.equal(mayJudge(board, A, G1), false)
  const sameTeam = seatDid(board, { agent: B, job: 'researcher', goal: G2 })
  assert.equal(mayJudge(sameTeam, B, G1), false)
  assert.equal(mayJudge(seatDid(board, { agent: C, job: 'qa', goal: G2, team: OTHER }), C, G1),
    true)
})

test('never 2: no second judging role (done row) and no judging plus coding on one goal', () => {
  const board = inReview(boardWith(G1), G1)
  const judged = seatDid(board, { agent: B, job: 'qa', goal: G1, team: OTHER })
  assert.throws(() => temporaryWork(judged, ask(B, 'coder', G1)), /judged/)
})

test('a seat that finished reviewing a goal is refused qa on the same goal', () => {
  const board = inReview(boardWith(G1, G2), G1)
  const done = seatDid(board, { agent: A, job: 'reviewer', goal: G1, team: OTHER })
  assert.equal(done.seatRoles[A].current, 'qa')
  assert.equal(mayJudge(done, A, G1), true, 'independence is about authorship, not rows')
  assert.throws(() => temporaryWork(done, ask(A, 'qa', G1)), /already judged/)
})

test('a seat that only judged by handoff is refused coding on that goal', () => {
  let board = inReview(seatDid(boardWith(G1), { agent: A, job: 'researcher', team: OTHER }), G1)
  const payload = {
    kind: 'review-to-qa', goal: G1, from: { team: TEAM, agent: C }, to: { team: OTHER, agent: A },
  }
  board.handoffs['handoff-000001'] = { payload, state: 'sent' }
  assert.throws(() => temporaryWork(board, ask(A, 'coder', G1)), /judged/)
})

test('never 3: no second loan, and a seat with held work is not lent', () => {
  let board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  const made = temporaryWork(board, ask(A, 'coder', G2))
  assert.throws(() => temporaryWork(made.board, ask(A, 'coder', G1)), /not idle/)
  board = seatDid(boardWith(G1, G2), { agent: B, job: 'researcher' })
  for (let i = 0; i < 4; i += 1) board = give(board, { agent: B, job: 'coder', goal: G2 }).board
  assert.throws(() => temporaryWork(board, ask(B, 'coder', G1)), /not idle/)
})

test('never 4: promotion does not let a coder judge the goal it just coded', () => {
  let board = seatDid(boardWith(G1), { agent: A, job: 'researcher', goal: G1 })
  board.seatRoles[A].current = 'researcher'
  const made = temporaryWork(board, ask(A, 'coder', G1))
  board = acceptWork(made.board, { id: made.id, agent: A, at: AT })
  board = finishTemporary(board, { seat: A, work: made.id, at: AT })
  assert.equal(board.seatRoles[A].current, 'researcher')
  assert.equal(mayJudge(board, A, G1), false)
  assert.throws(() => temporaryWork(board, ask(A, 'reviewer', G1)), /cannot judge/)
})

test('never 6: only orchestration lends a seat', () => {
  const board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  assert.throws(() => temporaryWork(board, ask(A, 'coder', G2, A)), /only orchestration/)
  assert.throws(() => temporaryWork(board, ask(A, 'coder', G2, '')), /only orchestration/)
})

test('never 7: every team a seat joined counts against it', () => {
  let board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher', team: TEAM })
  board = seatDid(board, { agent: A, job: 'researcher', goal: G2, team: OTHER })
  const author = seatDid(inReview(board, G1), { agent: B, job: 'coder', team: TEAM })
  assert.equal(mayJudge(author, A, G1), false)
})

test('never 8: missing team data refuses instead of guessing', () => {
  const board = inReview(boardWith(G1, G2), G1)
  board.goals[G1].author_agents = [B]
  assert.equal(mayJudge(board, C, G1), false)
  const known = seatDid(board, { agent: C, job: 'qa', goal: G2, team: OTHER })
  assert.equal(mayJudge(known, C, G1), false)
})

test('never 9: no idle value or loan marker without a work row', () => {
  const board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  const made = temporaryWork(board, ask(A, 'coder', G2))
  assert.equal(JSON.stringify(made.board.seatRoles).includes('idle'), false)
  delete made.board.assignments[made.id]
  assert.deepEqual(dutyView(made.board).temporary, [])
})

test('never 10: one idle test and one judge test serve plan, loan and view', () => {
  let board = planned(inReview(boardWith(G1, G2), G1))
  board.goals[G1].authors = [TEAM]
  board = seatDid(seatDid(board, { agent: A, job: 'researcher', goal: G2 }),
    { agent: B, job: 'researcher', goal: G2, team: OTHER })
  const jobs = dutyPlan(board).map(({ seat, goal, job }) => `${seat} ${goal} ${job}`)
  assert.deepEqual(jobs, [`${A} ${G2} researcher`, `${B} ${G1} reviewer`])
  assert.deepEqual(dutyPlan(board, [G1]).map(({ seat }) => seat), [B])
})

test('applyDuty assigns the plan and the view reports it', () => {
  const board = seatDid(planned(boardWith(G1, G2)), { agent: A, job: 'researcher', goal: G2 })
  const applied = applyDuty(board, dutyPlan(board, [G1]), { at: AT, mint })
  assert.equal(applied.assigned.length, 1)
  assert.equal(applied.assigned[0].temporary, true)
  const view = dutyView(applied.board)
  assert.deepEqual(view.idle, [])
  assert.equal(view.temporary[0].seat, A)
  assert.match(view.line, /0 idle, 1 on temporary work/)
})

test('finishing a loan leaves the given board unchanged', () => {
  const board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  const made = temporaryWork(board, ask(A, 'researcher', G2))
  const accepted = acceptWork(made.board, { id: made.id, agent: A, at: AT })
  const done = completeWork(accepted, { id: made.id, agent: A, at: AT })
  const before = structuredClone(done)
  finishTemporary(done, { seat: A, work: made.id, at: AT })
  assert.deepEqual(done, before)
})

test('an ended loan reads as returned without writing', () => {
  const board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  board.seatRoles[A].current = 'researcher'
  const made = temporaryWork(board, ask(A, 'coder', G2))
  const accepted = acceptWork(made.board, { id: made.id, agent: A, at: AT })
  const done = completeWork(accepted, { id: made.id, agent: A, at: AT })
  assert.equal(done.seatRoles[A].current, 'reviewer')
  const before = structuredClone(done)
  const view = dutyView(done)
  assert.deepEqual(view.idle, [A])
  assert.deepEqual(view.temporary, [])
  assert.equal(view.roles[0].current, 'researcher')
  assert.equal(view.roles[0].temporary, undefined)
  assert.deepEqual(done, before)
})

test('finishing a loan keeps an earlier real promotion on the same goal', () => {
  let board = boardWith(G1, G2)
  board = seatDid(board, { agent: A, job: 'coder', goal: G2 })
  board.seatRoles[A].current = 'coder'
  const made = temporaryWork(board, ask(A, 'coder', G1))
  const accepted = acceptWork(made.board, { id: made.id, agent: A, at: AT })
  const role = finishTemporary(accepted, { seat: A, work: made.id, at: AT }).seatRoles[A]
  const real = role.history.filter(step => !step.temporary)
  const shown = real.map(step => `${step.from}>${step.to} ${step.goal}`)
  assert.deepEqual(shown, [`coder>reviewer ${G2}`])
})

test('settlement drops only the promotion its own loan wrote, whichever finished first', () => {
  const real = board => board.seatRoles[A].history.filter(step => !step.temporary)
  const lend = () => {
    const base = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher', goal: G2 })
    const made = temporaryWork(base, ask(A, 'coder', G1))
    return { ...made, board: acceptWork(made.board, { id: made.id, agent: A, at: AT }) }
  }
  // The loan completes while same-goal, same-job ordinary work is open.
  const first = lend()
  const ordinary = give(first.board, { agent: A, job: 'coder', goal: G1 })
  let board = acceptWork(ordinary.board, { id: ordinary.id, agent: A, at: AT })
  board = completeWork(board, { id: first.id, agent: A, at: AT })
  board = completeWork(board, { id: ordinary.id, agent: A, at: AT })
  const kept = real(settleLoans(board, AT).board).filter(step => step.goal === G1)
  assert.deepEqual(kept.map(step => step.work), [ordinary.id], 'the ordinary promotion stays')
  // Loan done before ordinary work is given: only its promotion goes.
  const second = lend()
  board = completeWork(second.board, { id: second.id, agent: A, at: AT })
  const later = give(board, { agent: A, job: 'coder', goal: G1 })
  board = acceptWork(later.board, { id: later.id, agent: A, at: AT })
  board = completeWork(board, { id: later.id, agent: A, at: AT })
  const after = real(settleLoans(board, AT).board).filter(step => step.goal === G1)
  assert.deepEqual(after.map(step => step.work), [later.id])
})

test('a seat that cannot be lent is skipped and the others go on', () => {
  const base = seatDid(seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' }),
    { agent: B, job: 'researcher', goal: G2 })
  const plan = [
    { seat: A, goal: 'goal-ffffff', job: 'researcher', description: 'x' },
    { seat: B, goal: G1, job: 'researcher', description: 'x' },
  ]
  const out = applyDuty(base, plan, { at: AT, mint })
  assert.deepEqual(out.assigned.map(entry => entry.seat), [B])
  assert.equal(out.skipped.length, 1)
  assert.equal(out.skipped[0].seat, A)
})

const FRESH = { agent: 'agent-0000f1', team: OTHER, teams: [OTHER], roles: ['qa'] }

test('a registered seat with no work rows is idle and lendable, role from the board', () => {
  const board = inReview(boardWith(G1, G2), G1)
  assert.deepEqual(idleSeats(board, [FRESH]), [FRESH.agent])
  const made = temporaryWork(board, { ...ask(FRESH.agent, 'reviewer', G1), known: [FRESH] })
  const role = made.board.seatRoles[FRESH.agent]
  assert.equal(role.primary, 'qa')
  assert.equal(role.temporary.from, 'qa')
  const back = releaseTemporary(made.board,
    { seat: FRESH.agent, work: made.id, by: 'orchestration', at: AT })
  assert.equal(back.seatRoles[FRESH.agent].current, 'qa')
})

test('the plan lends a registered seat with no rows to the goal that needs its job', () => {
  const board = planned(inReview(boardWith(G1, G2), G1))
  const plan = dutyPlan(board, [G1], { known: [FRESH] })
  assert.deepEqual(plan.map(({ seat, job }) => `${seat} ${job}`), [`${FRESH.agent} reviewer`])
})

test('a seat on no board and no rows is lent to code but never to judge', () => {
  let board = boardWith(G1, G2)
  board.allocations['sprint-000001'] = { teams: [{ team: TEAM, goals: [G1], judged_goals: [] }] }
  board.sprints['sprint-000001'] = { status: 'active', goals: [G1] }
  board.seatRoles = { [C]: { primary: 'coder', current: 'coder', history: [] } }
  board = inReview(board, G1)
  assert.throws(() => temporaryWork(board, ask(C, 'reviewer', G1)), /cannot judge/)
  const ready = boardWith(G1)
  ready.allocations = board.allocations
  ready.sprints = board.sprints
  ready.seatRoles = board.seatRoles
  const made = temporaryWork(ready, ask(C, 'researcher', G1))
  assert.equal(made.board.assignments[made.id].team, TEAM)
})

test('a seat holding build work on a goal may not judge it; its judging row does not block', () => {
  const board = inReview(boardWith(G1), G1)
  const authored = seatDid(board, { agent: B, job: 'coder', goal: G1, team: TEAM })
  authored.goals[G1].authors = [TEAM]
  const judging = give(authored, { agent: A, job: 'qa', goal: G1, team: OTHER }).board
  assert.equal(mayJudge(judging, A, G1), true, 'the open qa row is the judging it was given')
  const building = give(authored, { agent: A, job: 'researcher', goal: G1, team: OTHER }).board
  assert.equal(mayJudge(building, A, G1), false, 'open research work on G1 blocks judging it')
  assert.equal(mayJudge(judging, B, G1), false, 'the author still may not')
})

test('a registered seat that is on the authors team too may not judge (known.teams counts)', () => {
  const board = inReview(boardWith(G1, G2), G1)
  const authored = seatDid(board, { agent: B, job: 'coder', goal: G1, team: TEAM })
  authored.goals[G1].authors = [TEAM]
  const both = seatDid(authored, { agent: A, job: 'researcher', goal: G2, team: OTHER })
  const known = [{ agent: A, team: OTHER, teams: [OTHER, TEAM], roles: ['qa'] }]
  assert.equal(mayJudge(both, A, G1, known), false)
  assert.equal(mayJudge(both, A, G1, []), true, 'without the registration it passes')
})

test('a lead is never idle, on the boards or by its seatRoles record', () => {
  const board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  const lead = { agent: A, team: TEAM, teams: [TEAM], roles: ['manager', 'coder'], lead: true }
  assert.deepEqual(idleSeats(board, [lead]), [])
  assert.deepEqual(idleSeats(board, [{ ...lead, lead: false }]), [A])
  const request = { ...ask(A, 'researcher', G2), known: [lead] }
  assert.throws(() => temporaryWork(board, request), /not idle/)
})

test('a wrong kind of known or options is refused loudly', () => {
  const board = boardWith(G1)
  assert.throws(() => idleSeats(board, [A]), /seat records/)
  assert.throws(() => idleSeats(board, 'agent'), /seat records/)
  assert.throws(() => dutyPlan(board, [G1], 3), /options/)
  assert.throws(() => dutyPlan(board, [G1], null), /options/)
})

test('a loan that cannot be settled is skipped with a reason and the others are settled', () => {
  const board = seatDid(seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' }),
    { agent: B, job: 'researcher', goal: G2 })
  const one = temporaryWork(board, ask(A, 'researcher', G2))
  const two = temporaryWork(one.board, ask(B, 'researcher', G1))
  const done = ['one', 'two'].reduce((acc, name) => {
    const made = name === 'one' ? one : two
    const agent = name === 'one' ? A : B
    const step = { id: made.id, agent, at: AT }
    return completeWork(acceptWork(acc, step), step)
  }, two.board)
  done.seatRoles[A].history = null
  const out = settleLoans(done, AT)
  assert.deepEqual(out.returned.map(entry => entry.seat), [B])
  assert.equal(out.skipped[0].seat, A)
})

test('the team a lent judge joins does not depend on the order of its teams', () => {
  const board = inReview(boardWith(G1), G1)
  const row = seatDid(board, { agent: B, job: 'coder', goal: G1, team: TEAM })
  row.goals[G1].authors = [TEAM]
  const third = 'team-00000c'
  const joined = [[third, OTHER], [OTHER, third]].map(teams => {
    const known = [{ agent: C, team: teams[0], teams, roles: ['qa'], lead: false }]
    const made = temporaryWork(row, { ...ask(C, 'qa', G1), known })
    return made.board.assignments[made.id].team
  })
  assert.deepEqual(joined, [OTHER, OTHER])
})

function loanThenOrdinary() {
  const board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  const loan = temporaryWork(board, ask(A, 'coder', G2))
  const accepted = acceptWork(loan.board, { id: loan.id, agent: A, at: AT })
  const next = give(accepted, { agent: A, job: 'coder', goal: G1 })
  return { loan, next }
}

test('work given after a loan ended keeps the role fields when the loan settles', () => {
  const board = seatDid(boardWith(G1, G2), { agent: A, job: 'researcher' })
  const loan = temporaryWork(board, ask(A, 'coder', G2))
  const accepted = acceptWork(loan.board, { id: loan.id, agent: A, at: AT })
  const finished = completeWork(accepted, { id: loan.id, agent: A, at: AT })
  const given = give(finished, { agent: A, job: 'coder', goal: G1 })
  const acceptedOrdinary = acceptWork(given.board, { id: given.id, agent: A, at: AT })
  const doneOrdinary = completeWork(acceptedOrdinary, { id: given.id, agent: A, at: AT })
  const before = doneOrdinary.seatRoles[A]
  const settled = settleLoans(doneOrdinary, AT).board.seatRoles[A]
  assert.equal(settled.temporary, undefined)
  assert.equal(settled.current, before.current)
  assert.equal(settled.doing, before.doing)
})

test('finishing a loan while other work is open leaves that work its role fields', () => {
  const { loan, next } = loanThenOrdinary()
  const before = next.board.seatRoles[A]
  const done = finishTemporary(next.board, { seat: A, work: loan.id, at: AT }).seatRoles[A]
  assert.equal(done.temporary, undefined)
  assert.equal(done.current, before.current)
  assert.equal(done.doing, before.doing)
  const stint = step => step.temporary && step.goal === G2 && step.to === 'reviewer'
  assert.ok(!done.history.some(stint))
})

function authoredBy(...teams) {
  let board = boardWith(G1, G2)
  teams.forEach((team, at) => {
    board = seatDid(board, { agent: ['agent-0000a1', 'agent-0000a2'][at], job: 'coder', team })
  })
  return board
}

test('an allowance lifts only the shared team; other refusals stay', () => {
  const allowed = (board, agent) => mayJudgeAllowed(board, agent, G1, { team: TEAM })
  const alone = seatDid(authoredBy(TEAM), { agent: B, job: 'qa', goal: G2, team: TEAM })
  assert.equal(mayJudge(alone, B, G1), false)
  assert.equal(allowed(alone, B), true)
  assert.equal(allowed(alone, 'agent-0000a1'), false, 'the author still refuses')
  assert.equal(allowed(alone, 'agent-0000ff'), false, 'a seat with no known team')
  const qa = seatDid(authoredBy(TEAM, OTHER), { agent: B, job: 'qa', goal: G2, team: TEAM })
  const both = seatDid(qa, { agent: B, job: 'reviewer', goal: G2, team: OTHER })
  assert.equal(allowed(both, B), false, 'an author team the allowance does not cover')
})

test('an allowance still refuses when an author has no known team', () => {
  let board = seatDid(boardWith(G1, G2), { agent: B, job: 'qa', goal: G2, team: TEAM })
  board = seatDid(board, { agent: 'agent-0000a1', job: 'coder', team: TEAM })
  assert.equal(mayJudgeAllowed(board, B, G1, { team: TEAM }), true)
  const stray = structuredClone(board)
  stray.goals[G1].author_agents = ['agent-0000a9']
  assert.equal(mayJudgeAllowed(stray, B, G1, { team: TEAM }), false, 'an author of unknown team')
})

test('an idle seat goes to the team with the most work left, then the next busiest', () => {
  const G3 = 'goal-000003'
  const board = boardWith(G1, G2, G3)
  board.sprints['sprint-000001'] = { status: 'active', goals: [G1, G2, G3] }
  board.allocations['sprint-000001'] = { teams: [
    { team: TEAM, goals: [G1], judged_goals: [] },
    { team: OTHER, goals: [G2, G3], judged_goals: [] },
  ] }
  const plan = dutyPlan(board, undefined, { known: [FRESH, { ...FRESH, agent: C }] })
  assert.deepEqual(plan.map(({ goal }) => goal), [G2, G3])
})

test('a finished team joins the team with the most work per seat, not one already helped', () => {
  const [B1, B2, B3, D1, D2] = ['goal-0000b1', 'goal-0000b2', 'goal-0000b3', 'goal-0000d1',
    'goal-0000d2']
  const board = boardWith(B1, B2, B3, D1, D2)
  board.sprints['sprint-000001'] = { status: 'active', goals: [B1, B2, B3, D1, D2] }
  board.allocations['sprint-000001'] = { teams: [
    { team: 'team-00000b', goals: [B1, B2, B3], judged_goals: [] },
    { team: 'team-00000d', goals: [D1, D2], judged_goals: [] },
  ] }
  const seat = (agent, team) => ({ agent, team, teams: [team], roles: ['researcher'] })
  const known = [seat('agent-00000a', 'team-00000a'), seat('agent-00000c', 'team-00000c')]
  const plan = dutyPlan(board, undefined, { known })
  assert.deepEqual(plan.map(({ seat: who, from, team }) => `${who} ${from}>${team}`), [
    'agent-00000a team-00000a>team-00000b', 'agent-00000c team-00000c>team-00000d',
  ])
  const lent = lendIdle(board, { at: AT, mint, known })
  assert.ok(lent.log.some(line => line.note.startsWith('team-00000c joined team-00000d')))
})

test('side work does not use up dutyPlan\'s limit: one loan is still planned', () => {
  let board = planned(inReview(boardWith(G1, G2), G1))
  board.goals[G1].authors = [TEAM]
  board = seatDid(seatDid(board, { agent: A, job: 'researcher', goal: G2 }),
    { agent: B, job: 'researcher', goal: G2, team: OTHER })
  board.ideas = { 'idea-0000b1': { state: 'with_lead' } }
  const jobs = dutyPlan(board, undefined, { limit: 1 }).map(({ seat, job }) => `${seat} ${job}`)
  assert.deepEqual(jobs, [`${B} reviewer`], 'the first seat took the idea, the next one the loan')
})

test('dutyPlan stops at its limit: two loans exist, limit 1 plans one', () => {
  let board = planned(inReview(boardWith(G1, G2), G1))
  board.goals[G1].authors = [TEAM]
  board = seatDid(seatDid(board, { agent: A, job: 'researcher', goal: G2 }),
    { agent: B, job: 'researcher', goal: G2, team: OTHER })
  assert.equal(dutyPlan(board).length, 2)
  assert.deepEqual(dutyPlan(board, undefined, { limit: 1 }).map(({ seat }) => seat), [A])
})
