import assert from 'node:assert/strict'
import test from 'node:test'

import {
  OPEN_WORK_LIMIT, acceptWork, addGoal, assignWork, completeWork, createSprint, emptyBoard,
  openThread, replyThread, resolveThread, teamLead, unreadThreads, workInbox,
} from './devops-board.mjs'
import {
  MAX_LOG_ENTRIES, budgetOf, logWork, overBudget, reassignWork, setBudget, storeEstimate,
} from './devops-budget.mjs'
import { estimateOf } from './math-engine/index.mjs'
import { COMMENT_ROLES, MAX_COMMENT, budgetPings, commentOn, logHours } from './devops-scrum.mjs'

const AT = '2026-11-24T10:00:00Z'
const TEAM = 'team-a1a1a1'
const LEAD = 'agent-a1a1a1'
const DEV = 'agent-c0c0c0'
const DEV2 = 'agent-c1c1c1'
const BA = 'agent-b1b1b1'
const QA = 'agent-9b9b9b'
const STRANGER = 'agent-eeeeee'
const GOAL = 'goal-111111'

/** A goal built by TEAM (lead LEAD, BA named at planning) with DEV's coder work accepted. */
function workBoard() {
  const opened = createSprint(emptyBoard(), { name: 'S1', weeks: 1, at: AT, mint: () => 'aaaaaa' })
  let board = addGoal(opened.board, { goal: GOAL, title: 'Parser', sprint: opened.id, at: AT })
  board.allocations[opened.id] = {
    task: 'fix', teams: [{ name: 'A1', team: TEAM, lead: LEAD, goals: [GOAL], judges: [] }],
  }
  board.meetings['meeting-aaaaaa'] = {
    sprint: opened.id, team: TEAM, kind: 'planning', state: 'held', held_at: AT,
    record: { businessAnalyst: BA },
  }
  const made = assignWork(board, {
    goal: GOAL, job: 'coder', agent: DEV, team: TEAM, description: 'fix', by: LEAD, at: AT,
  })
  const judged = assignWork(made.board, {
    goal: GOAL, job: 'qa', agent: QA, team: 'team-d4d4d4', description: 'test', by: LEAD, at: AT,
  })
  return { work: made.id, board: acceptWork(judged.board, { id: made.id, agent: DEV, at: AT }) }
}

const budgeted = (amount, unit) => {
  const { work, board } = workBoard()
  return { work, board: setBudget(board, { work, amount, unit, by: LEAD, at: AT }) }
}

test('a budget has a unit, an amount above zero and at most two decimals', () => {
  const { work, board } = workBoard()
  const set = setBudget(board, { work, amount: 3, by: LEAD, at: AT })
  assert.deepEqual(set.assignments[work].budget, {
    unit: 'points', amount: 3, set_by: LEAD, set_at: AT,
  })
  assert.throws(() => setBudget(board, { work, amount: 0, by: LEAD, at: AT }), /above zero/)
  assert.throws(() => setBudget(board, { work, amount: 1.234, by: LEAD, at: AT }), /two decimals/)
  const days = { work, amount: 2, unit: 'days', by: LEAD, at: AT }
  assert.throws(() => setBudget(board, days), /counted in/)
  const proto = { work: '__proto__', amount: 1, by: LEAD, at: AT }
  assert.throws(() => setBudget(board, proto), /unknown work/)
})

test('the log is append-only, own work only, and checks its amounts', () => {
  const { work, board } = budgeted(2, 'hours')
  const one = logWork(board, { work, agent: DEV, hours: 1.5, note: 'repro', at: AT })
  const two = logWork(one, { work, agent: DEV, hours: 1, at: AT })
  assert.equal(two.assignments[work].log.length, 2)
  assert.equal(one.assignments[work].log.length, 1)
  assert.throws(() => logWork(board, { work, agent: DEV2, hours: 1, at: AT }), /only the assigned/)
  assert.throws(() => logWork(board, { work, agent: DEV, hours: 25, at: AT }), /at most 24/)
  const long = { work, agent: DEV, hours: 1, note: 'x'.repeat(501), at: AT }
  assert.throws(() => logWork(board, long), /at most 500/)
  assert.throws(() => logWork(board, { work, agent: DEV, hours: 0, at: AT }), /above zero/)
  assert.throws(() => logWork(board, { work, agent: DEV, at: AT }), /hours or points/)
})

test('sums are exact: 0.1 + 0.2 is not over a budget of 0.3', () => {
  const { work, board } = budgeted(0.3, 'hours')
  const log = (b, hours) => logWork(b, { work, agent: DEV, hours, at: AT })
  const sum = log(log(board, 0.1), 0.2)
  assert.equal(budgetOf(sum, work).logged, 0.3)
  assert.equal(overBudget(sum, work), false)
  assert.equal(overBudget(log(sum, 0.01), work), true)
})

test('the log and the points of one entry are capped', () => {
  const { work, board } = budgeted(5, 'points')
  assert.throws(() => logWork(board, { work, agent: DEV, points: 1e308, at: AT }), /at most 1000/)
  let full = board
  for (let i = 0; i < MAX_LOG_ENTRIES; i += 1) {
    full = logWork(full, { work, agent: DEV, points: 0.01, at: AT })
  }
  assert.throws(() => logWork(full, { work, agent: DEV, points: 1, at: AT }), /holds 500/)
})

test('over budget is derived from the log in the budget unit', () => {
  const { work, board } = budgeted(2, 'hours')
  const exact = logWork(board, { work, agent: DEV, hours: 2, at: AT })
  assert.equal(overBudget(exact, work), false)
  const over = logWork(exact, { work, agent: DEV, hours: 0.5, at: AT })
  assert.deepEqual(budgetOf(over, work).logged, 2.5)
  assert.equal(overBudget(over, work), true)
  const fresh = workBoard()
  assert.equal(overBudget(fresh.board, fresh.work), false)
})

test('reassigning is refused unless the row is over budget or its goal is stalled', () => {
  const { work, board } = budgeted(1, 'points')
  const ask = { work, agents: [DEV2], by: LEAD, reason: 'slow', at: AT }
  assert.throws(() => reassignWork(board, ask), /neither over budget nor stalled/)
  const rows = (b, ids) => ids.map(id => b.assignments[id])
  assert.equal(rows(board, [work]).length, 1)
  assert.doesNotThrow(() => reassignWork(board, { ...ask, stalled: [GOAL] }))
})

test('the lead reassigns an over-budget row to several seats; the old row is released', () => {
  const { work, board } = budgeted(1, 'points')
  const over = logWork(board, { work, agent: DEV, points: 2, at: AT })
  const ask = { work, agents: [DEV2, 'agent-c2c2c2'], by: LEAD, reason: 'slow', at: AT }
  const out = reassignWork(over, ask)
  assert.deepEqual(out.released, [work])
  assert.equal(out.assigned.length, 2)
  assert.equal(out.board.assignments[work].state, 'released')
  assert.equal(out.board.assignments[work].log.length, 1)
  assert.equal(workInbox(out.board, DEV2)[0].job, 'coder')
  assert.throws(() => reassignWork(over, { ...ask, agents: [] }), /as agent hashes/)
  assert.throws(() => reassignWork(over, { ...ask, agents: [DEV2, DEV2] }), /listed twice/)
  assert.throws(() => reassignWork(out.board, ask), /only open work is reassigned/)
  const bare = reassignWork(over, { ...ask, reason: ' ' })
  assert.match(bare.board.assignments[bare.assigned[0]].description, /over budget/)
})

test('keeping the current seat in the list only adds helpers', () => {
  const { work, board } = budgeted(1, 'points')
  const over = logWork(board, { work, agent: DEV, points: 2, at: AT })
  const help = { work, agents: [DEV, DEV2], by: 'orchestration', reason: 'help', at: AT }
  const out = reassignWork(over, help)
  assert.deepEqual(out.released, [])
  assert.equal(out.board.assignments[work].state, 'accepted')
})

test('logging past the budget opens one check-in to the lead; a ping lists the row', () => {
  const { work, board } = budgeted(1, 'hours')
  const fine = logHours(board, { work, agent: DEV, hours: 1, at: AT })
  assert.equal(fine.over, false)
  assert.equal(Object.keys(fine.board.threads).length, 0)
  const over = logHours(fine.board, { work, agent: DEV, hours: 1, at: AT })
  assert.equal(over.over, true)
  const [thread] = Object.values(over.board.threads)
  assert.equal(thread.kind, 'checkin')
  assert.equal(thread.messages[0].role, 'orchestration')
  assert.equal(thread.messages[0].agent, 'orchestration')
  assert.equal(thread.messages[0].checkin.needs, 'manager')
  assert.equal(unreadThreads(over.board, LEAD).length, 1)
  const again = logHours(over.board, { work, agent: DEV, hours: 1, at: AT })
  assert.equal(Object.keys(again.board.threads).length, 1)
  assert.deepEqual(budgetPings(again.board, { lead: LEAD }).map(p => p.work), [work])
  assert.deepEqual(budgetPings(again.board, { lead: BA }), [])
})

test('a new coder becomes an author; a seat that judged the goal cannot code it', () => {
  const { work, board } = budgeted(1, 'points')
  const over = logWork(board, { work, agent: DEV, points: 2, at: AT })
  const ask = { work, agents: [DEV2], by: LEAD, reason: 'slow', at: AT }
  assert.deepEqual(reassignWork(over, ask).board.goals[GOAL].author_agents, [DEV2])
  assert.throws(() => reassignWork(over, { ...ask, agents: [QA] }), /judged/)
})

test('a judging row is reassigned only to a seat the duty check allows', () => {
  const { board } = budgeted(1, 'points')
  const qaWork = Object.keys(board.assignments).find(id => board.assignments[id].job === 'qa')
  const base = acceptWork(board, { id: qaWork, agent: QA, at: AT })
  const over = logWork(setBudget(base, { work: qaWork, amount: 1, by: LEAD, at: AT }),
    { work: qaWork, agent: QA, points: 2, at: AT })
  const ask = { work: qaWork, agents: [DEV2], by: LEAD, reason: 'slow', at: AT }
  assert.throws(() => reassignWork(over, ask), /may not judge/)
  assert.throws(() => reassignWork(over, { ...ask, mayJudge: () => false }), /may not judge/)
  assert.deepEqual(reassignWork(over, { ...ask, mayJudge: () => true }).released, [qaWork])
})

test('the newest allocation names the lead', () => {
  const { board } = workBoard()
  board.allocations['sprint-bbbbbb'] = {
    task: 'x', teams: [{ name: 'A1', team: TEAM, lead: DEV2, goals: [GOAL], judges: [] }],
  }
  assert.equal(teamLead(board, TEAM), DEV2)
})

const CHECK = { status: 'ok', needs: 'none', summary: 'status?' }

test('comments: the role is the guard\'s answer, stamped on the message', () => {
  const { board } = workBoard()
  const base = { goal: GOAL, text: 'how is it going?', at: AT }
  const as = (role, caller, more = {}) => commentOn(board, { ...base, role, caller, ...more })
  assert.equal(as('ba', BA).message.role, 'ba')
  assert.equal(as('lead', LEAD, { kind: 'bug' }).message.role, 'lead')
  assert.equal(as('qa', QA).message.role, 'qa')
  assert.equal(as('qa', QA, { kind: 'review' }).message.kind, 'review')
  const orch = as('orch', undefined)
  assert.deepEqual([orch.message.agent, orch.message.role], ['orchestration', 'orchestration'])
  assert.equal(as('orch', DEV).message.agent, 'orchestration')
  assert.equal(as('client', undefined).message.role, 'client')
  assert.equal(as('client', undefined).message.agent, 'client')
  assert.throws(() => as('orchestration', undefined), /unknown comment role/)
  assert.throws(() => as(undefined, DEV), /unknown comment role/)
  assert.throws(() => as('admin', DEV), /unknown comment role/)
  assert.throws(() => as('assignee', 'someone'), /not an agent hash/)
})

test('comments: a check-in needs its structured body and reaches lead, BA and assignee', () => {
  const { board } = workBoard()
  const bare = { goal: GOAL, role: 'ba', caller: BA, kind: 'checkin', text: 'status?', at: AT }
  assert.throws(() => commentOn(board, bare), /status, needs and summary/)
  const asked = commentOn(board, { ...bare, checkin: CHECK })
  for (const seat of [LEAD, DEV]) assert.equal(unreadThreads(asked.board, seat).length, 1)
  const answer = commentOn(asked.board, { thread: asked.thread, role: 'assignee', caller: DEV,
    checkin: { ...CHECK, summary: 'half done' }, at: AT })
  assert.equal(answer.message.body, 'half done')
  const plain = { thread: asked.thread, role: 'lead', caller: LEAD, text: 'go', at: AT,
    kind: 'discussion' }
  assert.equal(commentOn(answer.board, plain).message.kind, 'discussion')
  assert.throws(() => commentOn(answer.board, { ...plain, kind: undefined }), /status, needs/)
})

test('comments: roles write only their kinds; item optional; text capped and cleaned', () => {
  const { board } = workBoard()
  const base = { goal: GOAL, text: 'x', at: AT }
  const kinds = (role, caller, kind) => () => commentOn(board, { ...base, role, caller, kind })
  assert.throws(kinds('ba', BA, 'bug'), /does not write bug/)
  assert.throws(kinds('assignee', DEV, 'review'), /does not write review/)
  assert.throws(kinds('assignee', DEV, 'poll'), /does not write poll/)
  const opened = commentOn(board, { ...base, role: 'lead', caller: LEAD, kind: 'bug' })
  assert.equal(opened.board.threads[opened.thread].item, undefined)
  const big = { ...base, role: 'lead', caller: LEAD, text: 'y'.repeat(MAX_COMMENT + 1) }
  assert.throws(() => commentOn(board, big), /at most 10000/)
  const messy = commentOn(board, { ...base, role: 'lead', caller: LEAD, text: 'a\u0007b\nc' })
  assert.equal(messy.message.body, 'ab\nc')
  assert.ok(!messy.board.threads[messy.thread].topic.includes('\n'))
})

test('comments: a goal no team builds is refused; the board functions stay strict', () => {
  const { board } = workBoard()
  const lone = addGoal(board, { goal: 'goal-222222', title: 'Lone', at: AT })
  const ask = { goal: 'goal-222222', role: 'orch', text: 'x', at: AT }
  assert.throws(() => commentOn(lone, ask), /not built by a team/)
  const direct = { goal: GOAL, topic: 't', agent: 'orchestration', team: TEAM, body: 'x', at: AT }
  assert.throws(() => openThread(board, direct), /not an agent hash/)
  const reply = { thread: 'thread-x', agent: 'client', team: TEAM, body: 'x', at: AT }
  assert.throws(() => replyThread(board, reply), /unknown thread/)
  const pinned = commentOn(board, { goal: GOAL, role: 'lead', caller: LEAD, text: 'x', at: AT })
  const badKind = { thread: pinned.thread, agent: LEAD, team: TEAM, body: 'x', at: AT,
    kind: 'poll' }
  assert.throws(() => replyThread(pinned.board, badKind), /unknown thread kind/)
  const badWork = { ...direct, agent: LEAD, work: 'work-ffffff' }
  assert.throws(() => openThread(board, badWork), /not work on/)
})

test('the first overrun: 0.07 on a 0.07 budget is not over (integer hundredths)', () => {
  const { work, board } = budgeted(0.07, 'hours')
  const one = logWork(board, { work, agent: DEV, hours: 0.07, at: AT })
  assert.equal(budgetOf(one, work).logged, 0.07)
  assert.equal(overBudget(one, work), false)
})

test('a finished row takes no log entry and is never over budget', () => {
  const { work, board } = budgeted(1, 'points')
  const over = logWork(board, { work, agent: DEV, points: 2, at: AT })
  assert.equal(overBudget(over, work), true)
  const done = completeWork(over, { id: work, agent: DEV, at: AT })
  assert.equal(overBudget(done, work), false)
  assert.throws(() => logWork(done, { work, agent: DEV, points: 1, at: AT }), /only open work/)
  assert.deepEqual(budgetPings(done), [])
})

test('an entry must be in the budget unit, one of hours or points', () => {
  const { work, board } = budgeted(2, 'hours')
  assert.throws(() => logWork(board, { work, agent: DEV, points: 1, at: AT }), /counts in hours/)
  const both = { work, agent: DEV, hours: 1, points: 1, at: AT }
  assert.throws(() => logWork(board, both), /one of them/)
  const logged = logWork(board, { work, agent: DEV, hours: 1, at: AT })
  const swap = { work, amount: 5, unit: 'points', by: LEAD, at: AT }
  assert.throws(() => setBudget(logged, swap), /other unit/)
})

test('a held row is not reassigned, and a newcomer at the work limit is refused', () => {
  const { work, board } = budgeted(1, 'points')
  const over = logWork(board, { work, agent: DEV, points: 2, at: AT })
  let busy = over
  for (let i = 0; i < OPEN_WORK_LIMIT; i += 1) {
    busy = assignWork(busy, { goal: GOAL, job: 'coder', agent: DEV2, team: TEAM,
      description: `w${i}`, by: LEAD, at: AT }).board
  }
  const ask = { work, agents: [DEV2], by: LEAD, reason: 'slow', at: AT }
  assert.throws(() => reassignWork(busy, ask), /open pieces of work/)
  busy.assignments[work].state = 'held'
  assert.throws(() => reassignWork(busy, ask), /only open work is reassigned/)
})

test('no budget: the first entry sets the unit, sums are exact, the other unit is refused', () => {
  const { work, board } = workBoard()
  assert.deepEqual([budgetOf(board, work).logged, budgetOf(board, work).unit], [0, null])
  const log = (b, more) => logWork(b, { work, agent: DEV, at: AT, ...more })
  const sum = log(log(board, { hours: 0.1 }), { hours: 0.2 })
  assert.deepEqual([budgetOf(sum, work).logged, budgetOf(sum, work).unit], [0.3, 'hours'])
  assert.throws(() => log(sum, { points: 1 }), /counts in hours/)
  const points = log(board, { points: 2 })
  assert.equal(budgetOf(points, work).unit, 'points')
  const swap = { work, amount: 1, unit: 'hours', by: LEAD, at: AT }
  assert.throws(() => setBudget(points, swap), /other unit/)
  assert.equal(overBudget(sum, work), false)
})

test('inputs that are not text, extra check-in keys and inherited ids are refused', () => {
  const { work, board } = budgeted(2, 'hours')
  for (const note of [5, ['a'], { a: 1 }, null]) {
    const entry = { work, agent: DEV, hours: 1, note, at: AT }
    assert.throws(() => logWork(board, entry), /must be text/)
  }
  const base = { goal: GOAL, role: 'lead', caller: LEAD, at: AT }
  for (const text of [5, ['a'], { a: 1 }]) {
    assert.throws(() => commentOn(board, { ...base, text }), /must be text/)
  }
  const extra = { ...base, kind: 'checkin', checkin: { ...CHECK, extra: 'x' } }
  assert.throws(() => commentOn(board, extra), /carries only/)
  for (const goal of ['__proto__', 'constructor', '', undefined]) {
    assert.throws(() => commentOn(board, { ...base, goal, text: 'x' }), /not on the board|goal/)
  }
  const proto = { ...base, goal: undefined, thread: '__proto__', text: 'x' }
  assert.throws(() => commentOn(board, proto), /not on the board|goal/)
})

test('the lead resolves the overrun check-in; a stranger cannot; a new overrun reopens', () => {
  const { work, board } = budgeted(1, 'hours')
  const log = (b, hours) => logHours(b, { work, agent: DEV, hours, at: AT }).board
  const first = log(log(board, 1), 1)
  const [thread] = Object.keys(first.threads)
  const by = agent => () => resolveThread(first, { thread, agent, at: AT })
  assert.throws(by(STRANGER), /only the seat/)
  assert.throws(by(DEV), /only the seat/)
  assert.equal(Object.keys(log(first, 1).threads).length, 1)
  const resolved = resolveThread(first, { thread, agent: LEAD, at: AT })
  assert.equal(resolved.threads[thread].state, 'resolved')
  const again = log(resolved, 1)
  assert.equal(Object.keys(again.threads).length, 2)
  const second = Object.keys(again.threads)[1]
  const opened = resolveThread(again, { thread: second, agent: 'orchestration', at: AT })
  assert.equal(Object.values(opened.threads).every(t => t.state === 'resolved'), true)
})

test('the lead resolves only the overrun check-in; other threads stay with their opener', () => {
  const { board } = workBoard()
  const said = commentOn(board, { goal: GOAL, role: 'ba', caller: BA, text: 'x', at: AT })
  const close = { thread: said.thread, agent: LEAD, at: AT }
  assert.throws(() => resolveThread(said.board, close), /only the seat/)
})

test('the guard role names are the ones commentOn knows', () => {
  const guardRoles = ['assignee', 'lead', 'ba', 'qa', 'reviewer', 'security', 'orch']
  for (const role of guardRoles) assert.ok(COMMENT_ROLES.includes(role), role)
  const { board } = workBoard()
  const ask = { goal: GOAL, role: 'orch', caller: 'orchestration', text: 'x', at: AT }
  const out = commentOn(board, ask)
  assert.equal(out.message.role, 'orchestration')
})

test('reassign needs no reason: the default names the gate that allowed it', () => {
  const { work, board } = budgeted(1, 'points')
  const over = logWork(board, { work, agent: DEV, points: 2, at: AT })
  const none = { work, agents: [DEV2], by: LEAD, at: AT }
  const late = reassignWork(over, none)
  assert.match(late.board.assignments[late.assigned[0]].description, /over budget/)
  assert.equal(late.board.assignments[work].released_reason, 'over budget')
  const given = reassignWork(over, { ...none, reason: ' too slow ' })
  assert.equal(given.board.assignments[work].released_reason, 'too slow')
  const stalled = reassignWork(board, { ...none, stalled: [GOAL] })
  assert.match(stalled.board.assignments[stalled.assigned[0]].description, /stalled/)
})

test('no budget: the total is in the entries unit; a legacy mixed log shows both', () => {
  const { work, board } = workBoard()
  const log = (b, more) => logWork(b, { work, agent: DEV, at: AT, ...more })
  const hours = log(log(board, { hours: 1.5 }), { hours: 0.25 })
  assert.deepEqual([budgetOf(hours, work).logged, budgetOf(hours, work).unit], [1.75, 'hours'])
  const points = log(log(board, { points: 3 }), { points: 2 })
  assert.deepEqual([budgetOf(points, work).logged, budgetOf(points, work).unit], [5, 'points'])
  const mixed = structuredClone(hours)
  mixed.assignments[work].log.push({ at: AT, by: DEV, points: 4, note: '' })
  const seen = budgetOf(mixed, work)
  assert.deepEqual([seen.logged, seen.totals], [1.75, { hours: 1.75, points: 4 }])
  for (const unit of ['hours', 'points']) {
    const ask = { work, amount: 5, unit, by: LEAD, at: AT }
    assert.throws(() => setBudget(mixed, ask), /other unit/)
  }
})

test('a legacy row with hours entries under a points budget is judged in points only', () => {
  const { work, board } = budgeted(2, 'points')
  const legacy = structuredClone(board)
  legacy.assignments[work].log = [{ at: AT, by: DEV, hours: 9, note: '' }]
  const seen = budgetOf(legacy, work)
  assert.deepEqual([seen.logged, seen.over, seen.totals.hours], [0, false, 9])
  legacy.assignments[work].log.push({ at: AT, by: DEV, points: 3, note: '' })
  assert.equal(budgetOf(legacy, work).over, true)
})

test('a comment on a goal that is on no sprint opens a thread with no lead or BA to reach', () => {
  const backlog = addGoal(emptyBoard(), { goal: GOAL, title: 'Backlog goal', at: AT })
  const given = assignWork(backlog, {
    goal: GOAL, job: 'coder', agent: DEV, team: TEAM, description: 'd', by: 'orchestration', at: AT,
  })
  const ask = { goal: GOAL, role: 'assignee', caller: DEV, text: 'x', at: AT }
  const said = commentOn(given.board, ask)
  assert.deepEqual(said.board.threads[said.thread].participants, [DEV])
})

const RANGE = { low: 3, likely: 4, high: 9, confidence: 0.85 }
const rangeBudget = (board, work, extra) => setBudget(board, {
  work, amount: 5.03, by: LEAD, at: AT, ...extra,
}).assignments[work].budget

test('a range is stored beside the amount, and the amount alone decides over budget', () => {
  const { work, board } = workBoard()
  const stored = rangeBudget(board, work, RANGE)
  assert.deepEqual(stored, {
    unit: 'points', amount: 5.03, ...RANGE, set_by: LEAD, set_at: AT,
  })
  const set = setBudget(board, { work, amount: 5.03, ...RANGE, by: LEAD, at: AT })
  const logged = logWork(set, { work, agent: DEV, points: 5.03, at: AT })
  assert.equal(overBudget(logged, work), false)
  assert.equal(overBudget(logWork(logged, { work, agent: DEV, points: 0.01, at: AT }), work), true)
})

test('only likely: the cold-start range is stored and marked cold', () => {
  const { work, board } = workBoard()
  assert.deepEqual(rangeBudget(board, work, { likely: 4 }), {
    unit: 'points', amount: 5.03, low: 2.8, likely: 4, high: 7, cold: true,
    set_by: LEAD, set_at: AT,
  })
})

test('after 8 closed items a cold start uses the measured multipliers', () => {
  const { work, board } = workBoard()
  const ratios = [0.5, 0.8, 0.9, 1, 1.1, 1.2, 1.5, 2]
  ratios.forEach((ratio, i) => {
    board.assignments[`work-00000${i}`] = {
      state: 'done', actual: { ticks: 8, points: ratio * 4, sprint: 's', estimate: {
        low: 2.8, likely: 4, high: 7, cold: true,
      } },
    }
  })
  const stored = rangeBudget(board, work, { likely: 4 })
  assert.deepEqual([stored.low, stored.high, stored.cold], [2.84, 6.6, true])
})

test('bad ranges are refused: order, a lone bound, confidence, decimals, a missing likely', () => {
  const { work, board } = workBoard()
  const refuse = (extra, pattern) =>
    assert.throws(() => rangeBudget(board, work, extra), pattern)
  refuse({ ...RANGE, low: 5 }, /low is at most likely/)
  refuse({ ...RANGE, high: 3 }, /likely is at most high/)
  refuse({ likely: 4, low: 3 }, /low and high come together/)
  refuse({ ...RANGE, confidence: 0 }, /between 0 and 1/)
  refuse({ ...RANGE, confidence: 1 }, /between 0 and 1/)
  refuse({ ...RANGE, high: 9.123 }, /two decimals/)
  refuse({ low: 3, high: 9 }, /needs likely/)
  refuse({ confidence: 0.85 }, /needs likely/)
})

test('an old call stores the exact old shape and a new read of it still works', () => {
  const { work, board } = budgeted(3, 'hours')
  assert.deepEqual(board.assignments[work].budget, {
    unit: 'hours', amount: 3, set_by: LEAD, set_at: AT,
  })
  assert.equal(budgetOf(board, work).over, false)
})

test('S-70: storeEstimate writes a validated work.estimate onto the assignment budget', () => {
  const { work, board } = workBoard()
  const hex = work.slice('work-'.length)
  const envelope = {
    v: 1, kind: 'work.estimate', id: 'work-8192a3',
    from: { agent: DEV, role: 'coder', team: TEAM }, sent_tick: 4,
    body: {
      item: `item-${hex}`, owner: DEV, points: 5, value: 5, urgency: 4,
      meeting: 'meeting-aaaaaa',
    },
  }
  const stored = storeEstimate(board, envelope, { by: DEV, at: AT })
  assert.equal(stored.assignments[work].budget.amount, 5)
  assert.equal(estimateOf(stored.assignments[work]).likely, 5)
  assert.equal(stored.assignments[work].estimate.value, 5)
  assert.throws(() => storeEstimate(board, { ...envelope, v: 2 }, { at: AT }), /\/v must be/)
  const other = {
    ...envelope, body: { ...envelope.body, owner: LEAD },
  }
  assert.throws(() => storeEstimate(board, other, { at: AT }), /not the assignee/)
})

test('S-15: M is the goal points when none is given; checkItem refuses a bad range', () => {
  const { work, board } = workBoard()
  assert.equal(rangeBudget(board, work, {}).likely, undefined, 'no points on the goal: no range')
  board.goals[GOAL].points = 4
  assert.deepEqual(rangeBudget(board, work, {}), {
    unit: 'points', amount: 5.03, low: 2.8, likely: 4, high: 7, cold: true,
    set_by: LEAD, set_at: AT,
  })
  assert.equal(rangeBudget(board, work, { low: 3, high: 9 }).likely, 4)
  assert.equal(rangeBudget(board, work, { likely: 5 }).likely, 5, 'the caller\'s M wins')
  assert.throws(() => rangeBudget(board, work, { low: 5, high: 9 }))
})
