import assert from 'node:assert/strict'
import test from 'node:test'

import {
  OPEN_WORK_LIMIT, acceptWork, addGoal, assignWork, completeWork, createSprint, emptyBoard,
  moveGoal, openThread, unreadThreads, workInbox,
} from './devops-board.mjs'
import { closeGoal } from './devops-closure.mjs'
import { validateEnvelope } from './devops-envelopes.mjs'
import { statusOf } from './devops-status.mjs'
import { addWaiver } from './devops-gates.mjs'
import { addVisionNote } from './devops-vision.mjs'
import { lendSigner } from './devops-duty.mjs'
import { renderDashboard } from './devops-dashboard.mjs'
import { guard } from './devops-permissions.mjs'
import {
  baScan, bugIssue, candidatesFor, clientSignOff, decideBug, decideHeldWork, decideLoad,
  demoCandidates, fileBugReport,
  forwardReports, goalDone, goalVerdict, heldMeetings, holdMeeting, issueTitle, leadSignOff,
  meetingsFor,
  newApproach, pingsFor, prepareMerge, raiseToAnalyst, recordIssue, recordMerged, recordPush,
  commentOn, reportsFor, resolveOn, scheduleMeeting, teamSchedule, timebox,
} from './devops-scrum.mjs'

const AT = '2026-11-24T10:00:00Z'
const TEAM = 'team-a1a1a1'
const LEAD = 'agent-a1a1a1'
const DEV = 'agent-c0c0c0'
const GOAL = 'goal-111111'
const NEXT = 'goal-222222'
/** The Business Analyst: required at Planning, Refinement and the Sprint Review. */
const BA = 'agent-b1b1b1'

const OTHER_TEAM = 'team-d4d4d4'
const OTHER_LEAD = 'agent-d4d4d4'

/** A sprint whose allocation names TEAM (led by LEAD) and, with `two`, a second team. */
function sprintBoard(weeks = 2, { two = false } = {}) {
  const sprint = { name: 'Sprint 1', weeks, at: AT, mint: () => 'aaaaaa' }
  const opened = createSprint(emptyBoard(), sprint)
  let board = addGoal(opened.board, { goal: GOAL, title: 'Parser', at: AT })
  board = addGoal(board, { goal: NEXT, title: 'Next', at: AT })
  const row = (name, team, lead, goals) => ({
    name, team, lead, goals, authors: { streams: [name] }, judges: [],
  })
  const teams = [row('A1', TEAM, LEAD, two ? [GOAL] : [GOAL, NEXT])]
  if (two) teams.push(row('A2', OTHER_TEAM, OTHER_LEAD, [NEXT]))
  board.allocations[opened.id] = { task: 'fix', teams }
  return { sprint: opened.id, board }
}


/** The board with QA's hand-off to Security and Security's clear sign-off on GOAL. */
const REVIEWER = 'agent-9a9a9a'
const QA_SEAT = 'agent-9b9b9b'
const SEC_SEAT = 'agent-9c9c9c'

function passedSecurity(board, options = {}) {
  const { result = 'clear', from = SEC_TEAM, qa = JUDGE_TEAM, signer = SEC_SEAT } = options
  const next = structuredClone(board)
  for (const agent of [DEV, 'agent-c1c1c1']) {
    next.assignments[`work-${agent.slice(-6)}`] = {
      goal: GOAL, job: 'researcher', agent, team: TEAM, state: 'accepted',
    }
  }
  const done = payload => ({ payload: { goal: GOAL, ...payload }, state: 'done' })
  const count = Object.keys(next.handoffs).length
  const id = n => `handoff-${(count + n).toString(16).padStart(6, '0')}`
  const hand = (kind, agent, team, to) => ({ kind, from: { agent, team }, to: { team: to } })
  const researched = hand('research-to-coder', 'agent-0f0f0f', TEAM, TEAM)
  const reviewed = hand('review-to-qa', REVIEWER, 'team-9a9a9a', qa)
  const toSecurity = hand('qa-to-security', QA_SEAT, qa, SEC_TEAM)
  const verdict = { ...hand('security-signoff', signer, from, ''), result }
  next.handoffs[id(1)] = done(researched)
  next.handoffs[id(2)] = done(reviewed)
  next.handoffs[id(3)] = done(toSecurity)
  next.handoffs[id(4)] = done(verdict)
  // DEV, a member who wrote nothing, verified the goal after these verdicts.
  const peer = { step: 'peer', by: DEV, at: AT, seq: count + 4 }
  const target = next.goals[GOAL]
  target.signoffs = [...(target.signoffs ?? []), peer]
  const merged = ['peer', 'lead'].map((s, i) => ({ step: s, by: [DEV, LEAD][i], verdict: 'ok' }))
  target.reviews = [...(target.reviews ?? []), ...merged]
  return next
}

let counter = 0
const nextHex = () => {
  counter += 1
  return counter.toString(16).padStart(6, '0')
}

/** The seats meeting_hold reads from a team file for a capacity meeting. */
const seatsOf = lead => [{ agent: lead, role: 'lead' }, { agent: DEV, role: 'coder' }]

function hold(state, kind, options = {}) {
  const {
    minutes, attendees = [LEAD, DEV, BA], record, by = LEAD, team = TEAM, lead = LEAD, at = AT,
    waivers, loopBa, seats = seatsOf(lead), day,
  } = options
  const made = scheduleMeeting(state.board, {
    sprint: state.sprint, team, kind, lead, at, mint: nextHex,
  })
  const board = holdMeeting(made.board, {
    id: made.id, by, minutes: minutes ?? timebox(kind, 1), attendees, record, at, waivers,
    loopBa, mint: nextHex, seats, day,
  })
  return { ...state, board, id: made.id }
}

/** A team's capacity meeting, held once before its first planning. */
function withCapacity(state, { team = TEAM, lead = LEAD, at = AT } = {}) {
  const done = heldMeetings(state.board, { sprint: state.sprint, team, kinds: ['capacity'] })
  if (done.length > 0) return state
  const capacity = hold(state, 'capacity', { team, lead, by: lead, attendees: [lead, BA], at })
  return { ...capacity, id: state.id }
}

/** Holds a meeting; planning first holds the team's capacity meeting (stage 3). */
function meet(state, kind, options = {}) {
  const ready = kind === 'planning' && options.capacity !== false
    ? withCapacity(state, options) : state
  return hold(ready, kind, options)
}

const PLAN = {
  businessAnalyst: BA,
  sprintGoal: 'Parser takes an empty config',
  goals: [GOAL],
  tasks: [{ goal: GOAL, job: 'coder', title: 'Fix it' }],
}
const UPDATE = { agent: DEV, done: 'repro', today: 'fix' }

test('Sprint Planning sets the goal, pulls the chosen goals in, and breaks them into tasks', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN, minutes: 180 })
  assert.equal(planned.board.goals[GOAL].sprint, planned.sprint)
  assert.equal(planned.board.sprints[planned.sprint].team_goals[TEAM], PLAN.sprintGoal)
  assert.equal(planned.board.meetings[planned.id].record.tasks.length, 1)
  const noTasks = { record: { ...PLAN, tasks: [] } }
  assert.throws(() => meet(sprintBoard(), 'planning', noTasks), /has no task/)
})

test('each meeting keeps its timebox: planning 2 hours a sprint week, a daily 15 minutes', () => {
  assert.equal(timebox('planning', 2), 240)
  assert.equal(timebox('daily', 4), 15)
  const long = { record: PLAN, minutes: 121 }
  assert.throws(() => meet(sprintBoard(1), 'planning', long), /timeboxed to 120/)
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const late = { minutes: 16, record: { updates: [UPDATE] } }
  assert.throws(() => meet(planned, 'daily', late), /15 minutes/)
})

test('meetings come in order: planning first, review once, the retrospective last', () => {
  const fresh = sprintBoard()
  assert.throws(() => meet(fresh, 'daily', { record: { updates: [] } }), /Sprint Planning first/)
  const planned = meet(fresh, 'planning', { record: PLAN })
  assert.throws(() => meet(planned, 'planning', { record: PLAN }), /already held/)
  const retro = state => meet(state, 'retro', { record: { actions: ['x'] } })
  assert.throws(() => retro(planned), /every goal of the sprint is done first.*goal-111111/)
  assert.throws(() => retro(allDone(planned)), /after the joint/)
})

test('a Daily Scrum records each developer and collects the blockers', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const updates = [{ ...UPDATE, blockers: ['needs the CI token'] }]
  const daily = meet(planned, 'daily', { minutes: 12, record: { updates } })
  const blockers = daily.board.meetings[daily.id].record.blockers
  assert.deepEqual(blockers, [{ agent: DEV, blocker: 'needs the CI token' }])
  const stranger = { minutes: 5, record: { updates: [{ ...UPDATE, agent: 'agent-0f0f0f' }] } }
  assert.throws(() => meet(planned, 'daily', stranger), /not in this Daily Scrum/)
})

const DONE_AT = '2026-11-24T11:00:00Z'
const HOLD_AT = '2026-11-24T12:00:00Z'

/** DEV's coder work on `goal` for `team`, finished at `at`. */
function finishWork(board, { goal = GOAL, team = TEAM, at = DONE_AT } = {}) {
  const given = assignWork(board, {
    goal, job: 'coder', agent: DEV, team, description: 'parser', by: LEAD, at: AT,
  })
  const accepted = acceptWork(given.board, { id: given.id, agent: DEV, at: AT })
  return { id: given.id, board: completeWork(accepted, { id: given.id, agent: DEV, at }) }
}

test('a Daily Scrum refuses to leave out work finished since the last daily', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const work = finishWork(planned.board)
  const state = { ...planned, board: work.board }
  const lead = { agent: LEAD, done: 'triage', today: 'review' }
  const absent = { at: HOLD_AT, attendees: [LEAD, BA], record: { updates: [lead] } }
  assert.throws(() => meet(state, 'daily', absent), /finished work-\w+; it attends/)
  const vague = { at: HOLD_AT, record: { updates: [UPDATE] } }
  assert.throws(() => meet(state, 'daily', vague), /must name work-\w+ as work done/)
  const told = { ...UPDATE, done: `${work.id}: parser fixed` }
  const daily = meet(state, 'daily', { at: HOLD_AT, record: { updates: [told] } })
  const record = daily.board.meetings[daily.id].record
  assert.deepEqual(record.work_done, [{ agent: DEV, work: work.id, goal: GOAL }])
  const next = meet(daily, 'daily', { ...absent, at: HOLD_AT })
  assert.deepEqual(next.board.meetings[next.id].record.work_done, [])
})

test('work finished at the same time as the last daily was already raised', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const state = { ...planned, board: finishWork(planned.board, { at: AT }).board }
  const daily = meet(state, 'daily', { at: HOLD_AT, record: { updates: [UPDATE] } })
  assert.deepEqual(daily.board.meetings[daily.id].record.work_done, [])
})

/** Both teams planned at AT; DEV finished TEAM work at DONE_AT. */
function finishedBeforeMove() {
  const planned = meet(sprintBoard(2, { two: true }), 'planning', { record: PLAN })
  const plan = { ...PLAN, goals: [NEXT], tasks: [{ goal: NEXT, job: 'coder', title: 'Next' }] }
  const both = meet(planned, 'planning', { ...OTHER_SEATS, record: plan })
  const work = finishWork(both.board)
  return { state: { ...both, board: work.board }, work: work.id }
}

const OTHER_SEATS = {
  team: OTHER_TEAM, lead: OTHER_LEAD, by: OTHER_LEAD, attendees: [OTHER_LEAD, BA],
}
const T13 = '2026-11-24T13:00:00Z'
const T14 = '2026-11-24T14:00:00Z'
const moveDev = state => {
  const board = structuredClone(state.board)
  board.seatRoles[DEV] = { ...board.seatRoles[DEV], team: OTHER_TEAM, team_at: T13 }
  return { ...state, board }
}
const leadOnly = (agent, at) => ({ at, record: { updates: [{ agent, done: 'x', today: 'y' }] } })

test('work a seat finished before moving, after the new team\'s daily, is raised there', () => {
  const { state, work } = finishedBeforeMove()
  let next = meet(state, 'daily', { ...OTHER_SEATS, ...leadOnly(OTHER_LEAD, HOLD_AT) })
  next = moveDev(next)
  const old = meet(next, 'daily', { attendees: [LEAD, BA], ...leadOnly(LEAD, T13) })
  assert.deepEqual(old.board.meetings[old.id].record.work_done, [])
  const quiet = { ...OTHER_SEATS, ...leadOnly(OTHER_LEAD, T14) }
  assert.throws(() => meet(old, 'daily', quiet), /finished work-\w+; it attends/)
  const told = { ...UPDATE, done: `${work} done` }
  const raised = meet(old, 'daily', { ...quiet, attendees: [OTHER_LEAD, DEV, BA],
    record: { updates: [told] } })
  assert.deepEqual(raised.board.meetings[raised.id].record.work_done.map(w => w.work), [work])
})

test('work a seat raised before moving is not raised again at the new team', () => {
  const { state, work } = finishedBeforeMove()
  const told = { ...UPDATE, done: `${work} done` }
  const first = meet(state, 'daily', { at: HOLD_AT, record: { updates: [told] } })
  assert.deepEqual(first.board.meetings[first.id].record.work_done.map(w => w.work), [work])
  const moved = moveDev(first)
  const daily = meet(moved, 'daily', { ...OTHER_SEATS, ...leadOnly(OTHER_LEAD, T14) })
  assert.deepEqual(daily.board.meetings[daily.id].record.work_done, [])
})

test('a seat at another team\'s daily as a guest still raises its own work at home', () => {
  const { state, work } = finishedBeforeMove()
  const guest = meet(state, 'daily', { ...OTHER_SEATS, ...leadOnly(OTHER_LEAD, HOLD_AT),
    attendees: [OTHER_LEAD, DEV, BA] })
  assert.deepEqual(guest.board.meetings[guest.id].record.work_done, [])
  const home = { attendees: [LEAD, BA], ...leadOnly(LEAD, T13) }
  assert.throws(() => meet(guest, 'daily', home), /finished work-\w+; it attends/)
  const told = { ...UPDATE, done: `${work} done` }
  const raised = meet(guest, 'daily', { at: T13, record: { updates: [told] } })
  assert.deepEqual(raised.board.meetings[raised.id].record.work_done.map(w => w.work), [work])
})

test('work finished between sprints is raised at the next sprint\'s first daily', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const first = meet(planned, 'daily', { at: HOLD_AT, record: { updates: [UPDATE] } })
  const waivers = waiverFor(first.sprint, TEAM, 'meetings')
  const closed = meet(first, 'retro', { ...RETRO, waivers, at: HOLD_AT })
  const next = createSprint(closed.board, { name: 'Sprint 2', at: T13, mint: () => 'cccccc' })
  next.board.allocations[next.id] = structuredClone(closed.board.allocations[closed.sprint])
  const work = finishWork(next.board, { at: T13 })
  const opened = { ...closed, sprint: next.id, board: work.board }
  const replanned = meet(opened, 'planning', { record: PLAN, at: T14 })
  const later = '2026-11-24T15:00:00Z'
  const quiet = { attendees: [LEAD, BA], ...leadOnly(LEAD, later) }
  assert.throws(() => meet(replanned, 'daily', quiet),
    /finished work-\w+; it attends/)
})

test('a seat moved to another team reports its finished work at the new team\'s daily', () => {
  const two = sprintBoard(2, { two: true })
  const planned = meet(two, 'planning', { record: PLAN })
  const plan = { ...PLAN, goals: [NEXT], tasks: [{ goal: NEXT, job: 'coder', title: 'Next' }] }
  const other = { team: OTHER_TEAM, lead: OTHER_LEAD, by: OTHER_LEAD, record: plan }
  const both = meet(planned, 'planning', { ...other, attendees: [OTHER_LEAD, BA] })
  const work = finishWork(both.board)
  work.board.seatRoles[DEV] = { ...work.board.seatRoles[DEV], team: OTHER_TEAM, team_at: DONE_AT }
  const state = { ...both, board: work.board }
  const lead = { agent: LEAD, done: 'triage', today: 'review' }
  const old = meet(state, 'daily', { at: HOLD_AT, attendees: [LEAD, BA], record: {
    updates: [lead],
  } })
  assert.deepEqual(old.board.meetings[old.id].record.work_done, [])
  const quiet = { ...other, at: HOLD_AT, attendees: [OTHER_LEAD, BA] }
  const updates = [{ agent: OTHER_LEAD, done: 'triage', today: 'review' }]
  assert.throws(() => meet(state, 'daily', { ...quiet, record: { updates } }), /it attends/)
  const told = { ...UPDATE, done: `${work.id} done` }
  const daily = meet(state, 'daily', {
    ...quiet, attendees: [OTHER_LEAD, DEV, BA], record: { updates: [told] },
  })
  assert.deepEqual(daily.board.meetings[daily.id].record.work_done.map(w => w.agent), [DEV])
})

/** Minimal joint Sprint Review record (BA present; no demos required). */
const EMPTY_REVIEW = { businessAnalyst: BA, roster: [], feedback: [] }
const withBa = (attendees = [LEAD, BA]) => ({ attendees, record: EMPTY_REVIEW })

/** The sprint with every planned goal done, as the joint review needs (16.36). */
function allDone(state) {
  const board = structuredClone(state.board)
  for (const row of Object.values(board.goals)) {
    if (row.sprint === state.sprint) row.state = 'done'
  }
  return { ...state, board }
}

/** Holds the joint review once every goal is done; unlisted goals go on as bug fixes. */
function holdReview(state, options) {
  const ready = allDone(state)
  const { record = EMPTY_REVIEW, attendees = [LEAD, BA] } = options ?? {}
  const listed = (record.roster ?? []).map(r => r.goal)
  const rows = Object.entries(ready.board.goals)
    .filter(([goal, row]) => row.sprint === state.sprint && !listed.includes(goal))
    .map(([goal]) => ({ agent: LEAD, goal, kind: 'bug' }))
  const roster = [...(record.roster ?? []), ...rows]
  return meet(ready, 'review', { ...options, attendees, record: { ...record, roster } })
}

test('Daily Scrum records stress, strain and lead reallocations with the BA present', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const record = {
    businessAnalyst: BA,
    updates: [UPDATE],
    stress: [{ goal: GOAL, priority: 1, load: '2 seats open' }],
    strain: [{ goal: GOAL, reason: 'blocked on CI' }],
    reallocations: [{
      agent: DEV, to: GOAL, reason: 'priority 1 delayed', cost: 'defers polish',
    }],
  }
  const daily = meet(planned, 'daily', {
    minutes: 12, attendees: [LEAD, DEV, BA], record,
  })
  const held = daily.board.meetings[daily.id].record
  assert.equal(held.strain[0].goal, GOAL)
  assert.equal(held.reallocations[0].agent, DEV)
  assert.equal(held.businessAnalyst, BA)
  const missing = {
    minutes: 5, attendees: [LEAD, DEV], record: { ...record, updates: [UPDATE] },
  }
  assert.throws(() => meet(planned, 'daily', missing), /Business Analyst/)
})

test('a Daily Scrum reallocation onto a goal and job moves the seat\'s board work', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const given = assignWork(planned.board, {
    goal: NEXT, job: 'coder', agent: DEV, team: TEAM, description: 'polish', by: LEAD, at: AT,
  })
  const state = { ...planned, board: given.board }
  const move = {
    agent: DEV, to: 'parser fix', reason: 'priority 1 delayed',
    goal: GOAL, job: 'coder', from: given.id,
  }
  const record = { businessAnalyst: BA, updates: [UPDATE], reallocations: [move] }
  const daily = meet(state, 'daily', { minutes: 10, attendees: [LEAD, DEV, BA], record })
  const held = daily.board.meetings[daily.id].record.reallocations[0]
  assert.equal(daily.board.assignments[given.id].state, 'released')
  assert.deepEqual(workInbox(daily.board, DEV).map(w => [w.id, w.goal]), [[held.work, GOAL]])
  const half = { ...record, reallocations: [{ ...move, job: undefined, from: undefined }] }
  const halfMove = { minutes: 10, attendees: [LEAD, DEV, BA], record: half }
  const refused = () => meet(state, 'daily', halfMove)
  assert.throws(refused, /both its goal and its job/)
})

test('a free-text reallocation is record-only and does not move board work', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const given = assignWork(planned.board, {
    goal: NEXT, job: 'coder', agent: DEV, team: TEAM, description: 'polish', by: LEAD, at: AT,
  })
  const state = { ...planned, board: given.board }
  const note = { agent: DEV, to: 'parser fix', reason: 'priority 1 delayed' }
  const record = { businessAnalyst: BA, updates: [UPDATE], reallocations: [note] }
  const daily = meet(state, 'daily', { minutes: 10, attendees: [LEAD, DEV, BA], record })
  const held = daily.board.meetings[daily.id].record.reallocations[0]
  assert.equal(held.work, undefined)
  assert.equal(held.to, 'parser fix')
  assert.equal(daily.board.assignments[given.id].state, 'assigned')
  assert.deepEqual(workInbox(daily.board, DEV).map(w => w.goal), [NEXT])
})

const QUESTION = 'Is an empty config valid?'

test('a lead holds Planning, Refinement or Review without the BA and asks it (16.36)', () => {
  const { businessAnalyst, ...noBa } = PLAN
  assert.equal(businessAnalyst, BA)
  const alone = { attendees: [LEAD, DEV], loopBa: BA }
  const record = { ...noBa, openQuestions: [QUESTION] }
  const planned = meet(sprintBoard(), 'planning', { ...alone, record })
  const ping = planned.board.meetings[planned.id].record.ba_ping
  assert.deepEqual([ping.to, ping.client, ping.questions], [BA, false, [QUESTION]])
  const thread = planned.board.threads[ping.thread]
  assert.equal(thread.goal, GOAL)
  assert.ok(thread.participants.includes(BA) && thread.ask_client === undefined)
  assert.match(thread.messages[0].body, /Sprint Planning was held without the BA.*\n.*\n- Is an/)
  assert.deepEqual(unreadThreads(planned.board, BA).map(t => t.id), [ping.thread])
  const refine = { items: [{ goal: NEXT, points: 3, priority: 1 }], openQuestions: [QUESTION] }
  const refined = meet(planned, 'refinement', { ...alone, record: refine })
  const asked = refined.board.meetings[refined.id].record.ba_ping
  assert.equal(refined.board.threads[asked.thread].goal, NEXT)
  const quiet = meet(planned, 'refinement', { ...alone, record: { items: refine.items } })
  const held = quiet.board.meetings[quiet.id].record
  assert.deepEqual([held.ba_ping, held.ba_absent], [undefined, { ba: BA }], 'nothing to ask')
  assert.equal(Object.keys(quiet.board.threads).length, 1, 'only the planning thread')
  const reviewed = holdReview(planned, { ...alone, record: { roster: [] } })
  assert.equal(reviewed.board.meetings[reviewed.id].record.ba_absent.ba, BA)
  const named = meet(sprintBoard(), 'planning', { record: PLAN })
  assert.equal(named.board.meetings[named.id].record.ba_ping, undefined)
  assert.equal(named.board.meetings[named.id].record.businessAnalyst, BA)
  const absent = { record: PLAN, attendees: [LEAD, DEV] }
  assert.throws(() => meet(sprintBoard(), 'planning', absent), /must attend Sprint Planning/)
})

test('with the BA busy, the lead asks the client too (16.36)', () => {
  const { businessAnalyst, ...noBa } = PLAN
  const record = { ...noBa, openQuestions: [QUESTION], askClient: true }
  const planned = meet(sprintBoard(), 'planning', { attendees: [LEAD, DEV], record })
  const ping = planned.board.meetings[planned.id].record.ba_ping
  assert.deepEqual([ping.to, ping.client], [null, true])
  assert.equal(planned.board.threads[ping.thread].ask_client, true)
  const bad = { attendees: [LEAD, DEV], record: { ...record, askClient: 'yes' } }
  assert.throws(() => meet(sprintBoard(), 'planning', bad), /askClient is true or false/)
  const empty = { attendees: [LEAD, DEV], record: { ...noBa, askClient: true } }
  assert.throws(() => meet(sprintBoard(), 'planning', empty),
    /askClient asks the client the openQuestions; list them/)
})

/** `caller` replies on `thread` through the permission gate and commentOn. */
function speak(board, thread, caller, { text, resolve, person = false }) {
  const trusted = { person, loopBa: BA }
  const role = guard(board, 'comment', { caller, thread }, trusted)
  return commentOn(board, { thread, role, caller, text, at: LATER, resolve }).board
}

/** `caller` resolves `thread` through the permission gate, as thread_resolve does. */
function close(board, thread, caller) {
  const role = guard(board, 'thread_resolve', { caller, thread }, { loopBa: BA })
  return resolveOn(board, { thread, agent: caller, role, at: LATER })
}

const waiting = board => renderDashboard({ board, project: 'p' })
  .split('### Waiting for the client')[1].split('###')[0]

/** A meeting held without the BA that asks the BA and the client `QUESTION`. */
function askedAt(kind) {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const { businessAnalyst, ...noBa } = PLAN
  const asked = { openQuestions: [QUESTION], askClient: true }
  const record = kind === 'planning' ? { ...noBa, ...asked }
    : { items: [{ goal: NEXT, points: 3, priority: 1 }], ...asked }
  const state = kind === 'planning' ? sprintBoard() : planned
  const held = meet(state, kind, { attendees: [LEAD, DEV], record, loopBa: BA })
  return { board: held.board, thread: held.board.meetings[held.id].record.ba_ping.thread }
}

for (const kind of ['planning', 'refinement']) {
  test(`a ${kind} question is answered and closed by the BA, client, lead and Orchestration`,
    () => {
      const { board, thread } = askedAt(kind)
      assert.match(waiting(board), new RegExp(thread))
      let next = speak(board, thread, BA, { text: 'Yes, it is valid.' })
      next = speak(next, thread, LEAD, { text: 'Thanks.' })
      next = speak(next, thread, 'orchestration', { text: 'Noted.' })
      assert.match(waiting(next), new RegExp(thread), 'no client answer yet')
      next = speak(next, thread, 'client', { text: 'Valid, keep it.', person: true })
      next = speak(next, thread, BA, { text: 'Noted.' })
      assert.doesNotMatch(waiting(next), new RegExp(thread), 'answered stays answered')
      const roles = next.threads[thread].messages.map(m => m.role)
      assert.deepEqual(roles.slice(1), ['ba', 'lead', 'orchestration', 'client', 'ba'])
      for (const caller of [LEAD, BA, 'orchestration']) {
        assert.equal(close(next, thread, caller).threads[thread].state, 'resolved')
      }
      assert.throws(() => close(next, thread, 'agent-0e0e0e'), /needs lead or ba/)
      const closed = speak(board, thread, 'client', { text: 'Valid.', person: true, resolve: true })
      assert.equal(closed.threads[thread].state, 'resolved')
    })
}

test('another team\'s lead may not answer a meeting question; a coder answers, not closes', () => {
  const { businessAnalyst, ...noBa } = PLAN
  const record = { ...noBa, openQuestions: [QUESTION], askClient: true }
  const two = sprintBoard(2, { two: true })
  const held = meet(two, 'planning', { attendees: [LEAD, DEV], record, loopBa: BA })
  const thread = held.board.meetings[held.id].record.ba_ping.thread
  assert.throws(() => speak(held.board, thread, OTHER_LEAD, { text: 'Mine?' }), /needs lead or ba/)
  assert.throws(() => close(held.board, thread, OTHER_LEAD), /needs lead or ba/)
  const given = assignWork(held.board, {
    goal: GOAL, job: 'coder', agent: DEV, team: TEAM, description: 'parser', by: LEAD, at: AT,
  })
  const coding = acceptWork(given.board, { id: given.id, agent: DEV, at: AT })
  const said = speak(coding, thread, DEV, { text: 'It parses today.' })
  assert.equal(said.threads[thread].messages.at(-1).role, 'assignee')
  assert.throws(() => close(coding, thread, DEV), /only the seat that opened a thread/)
})

test('meetings show the client\'s desires for the goals they discuss (16.36)', () => {
  const fresh = sprintBoard()
  const desired = addVisionNote(fresh.board, {
    goal: GOAL, text: 'Never crash on start', source: 'client', by: 'client', at: AT,
  })
  const read = addVisionNote(desired, { goal: GOAL, text: 'x', source: 'ba', by: BA, at: AT })
  Object.assign(read.goals[GOAL], { objective: 'Configs load', acceptance: ['{} loads'] })
  const planned = meet({ ...fresh, board: read }, 'planning', { record: PLAN })
  assert.deepEqual(planned.board.meetings[planned.id].record.desires, {
    [GOAL]: {
      objective: 'Configs load', acceptance: ['{} loads'], vision: ['Never crash on start'],
    },
  })
  const item = { goal: NEXT, points: 3, priority: 1, objective: 'Next ships' }
  const refined = meet(planned, 'refinement', { record: { businessAnalyst: BA, items: [item] } })
  assert.deepEqual(refined.board.meetings[refined.id].record.desires,
    { [NEXT]: { objective: 'Next ships' } })
  const reviewed = holdReview(planned)
  assert.deepEqual(Object.keys(reviewed.board.meetings[reviewed.id].record.desires), [GOAL])
})

test('Backlog Refinement sizes and orders upcoming goals, not ones already in the sprint', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const refine = item => meet(planned, 'refinement', {
    record: { businessAnalyst: BA, items: [item] },
  })
  const refined = refine({ goal: NEXT, points: 5, priority: 1 })
  assert.equal(refined.board.goals[NEXT].points, 5)
  assert.equal(refined.board.goals[NEXT].priority, 1)
  assert.throws(() => refine({ goal: GOAL, points: 3, priority: 1 }), /is in this sprint/)
  assert.throws(() => refine({ goal: NEXT, points: 21, priority: 1 }), /1 to 13/)
})

test('backlog goals carry the client objective, acceptance criteria, priority and owner', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const item = {
    goal: NEXT, points: 3, priority: 2, objective: 'Configs never crash the parser',
    acceptance: ['empty file parses', 'unknown key warns once'],
  }
  const refined = meet(planned, 'refinement', { record: { businessAnalyst: BA, items: [item] } })
  const row = refined.board.goals[NEXT]
  assert.equal(row.objective, 'Configs never crash the parser')
  assert.deepEqual(row.acceptance, ['empty file parses', 'unknown key warns once'])
  const bad = { businessAnalyst: BA, items: [{ ...item, acceptance: [''] }] }
  assert.throws(() => meet(planned, 'refinement', { record: bad }), /acceptance must be/)
  const added = {
    goal: 'goal-444444', title: 'Warn on unknown keys', priority: 1, owner: TEAM,
    objective: 'Unknown keys warn once',
    acceptance: ['warns with the key name'],
  }
  const review = goals => ({ record: { ...EMPTY_REVIEW, newGoals: goals } })
  const reviewed = holdReview(planned, review([added]))
  assert.equal(reviewed.board.goals['goal-444444'].objective, 'Unknown keys warn once')
  assert.deepEqual(
    [reviewed.board.goals['goal-444444'].priority, reviewed.board.goals['goal-444444'].owner],
    [1, TEAM],
  )
  for (const drop of ['objective', 'acceptance', 'priority', 'owner']) {
    const missing = { ...added, goal: 'goal-454545' }
    delete missing[drop]
    assert.throws(() => holdReview(planned, review([missing])), /Sprint Review goal/)
  }
  const refinedBare = meet(planned, 'refinement', {
    record: { businessAnalyst: BA, items: [{ goal: NEXT, points: 2, priority: 1 }] },
  })
  assert.equal(refinedBare.board.goals[NEXT].objective, undefined)
  assert.throws(() => holdReview(planned, review([{ ...added, owner: 'A1' }])),
    /owner is a team hash/)
  const dependent = meet(planned, 'refinement', {
    record: { businessAnalyst: BA, items: [{ ...item, dependsOn: [GOAL] }] },
  })
  assert.deepEqual(dependent.board.goals[NEXT].depends_on, [GOAL])
  const badDeps = { businessAnalyst: BA, items: [{ ...item, dependsOn: ['A1'] }] }
  assert.throws(() => meet(planned, 'refinement', { record: badDeps }), /dependsOn lists/)
  const bugs = meet(planned, 'refinement', {
    record: { businessAnalyst: BA, items: [{ ...item, bugIssues: [42, 42] }] },
  })
  assert.deepEqual(bugs.board.goals[NEXT].bug_issues, [42])
  const badBugs = { businessAnalyst: BA, items: [{ ...item, bugIssues: ['#42'] }] }
  assert.throws(() => meet(planned, 'refinement', { record: badBugs }), /bugIssues lists/)
})

/** The planned sprint with GOAL signed off by its lead, so GOAL is Done. */
function signedOff(planned) {
  let board = planned.board
  for (const step of ['ready', 'in_progress', 'review', 'qa', 'security']) {
    board = moveGoal(board, { goal: GOAL, state: step, at: AT })
  }
  const signoff = { sprint: planned.sprint, goal: GOAL, lead: LEAD, at: AT }
  return { ...planned, board: leadSignOff(passedSecurity(board), signoff).board }
}

test('the joint Sprint Review demos Done features, records Q&A, and adds backlog goals', () => {
  let state = meet(judgedBoard(), 'planning', { record: PLAN })
  assert.throws(() => meet(state, 'review', {
    attendees: [LEAD, BA],
    record: { businessAnalyst: BA, roster: [{ agent: LEAD, goal: GOAL, kind: 'feature' }] },
  }), /Review waits: every goal of the sprint is done first.*goal-111111/)
  state = signedOff(state)
  const newGoals = [{
    goal: 'goal-333333', title: 'Warn on unknown keys', priority: 2, owner: TEAM,
    objective: 'Unknown keys warn once', acceptance: ['the key name is in the warning'],
  }]
  const record = {
    businessAnalyst: BA,
    attendance: [LEAD, DEV, BA],
    roster: [{ agent: DEV, goal: GOAL, kind: 'feature', surface: 'terminal' }],
    questions: [{
      from: BA, to: DEV, question: 'Does empty config warn?', answer: 'Yes, once.',
    }],
    feedback: ['Show the key name'],
    newGoals,
  }
  const ownDemo = { attendees: [LEAD, DEV, BA], record: { ...record, demo: [GOAL] } }
  assert.throws(() => meet(state, 'review', ownDemo), /come from the roster/)
  const empty = { ...record, roster: [] }
  assert.throws(() => meet(state, 'review', { attendees: [LEAD, DEV, BA], record: empty }),
    /lists every Done goal of the sprint.*goal-111111/)
  const reviewed = meet(state, 'review', { attendees: [LEAD, DEV, BA], record })
  assert.equal(reviewed.board.goals['goal-333333'].sprint, '')
  assert.equal(reviewed.board.meetings[reviewed.id].record.questions[0].answer, 'Yes, once.')
  assert.equal(reviewed.board.meetings[reviewed.id].record.roster[0].surface, 'terminal')
  assert.equal(reviewed.board.meetings[reviewed.id].summary.kind, 'meeting.summary')
  const daily = { minutes: 5, attendees: [LEAD, DEV], record: { updates: [UPDATE] } }
  const after = meet(reviewed, 'daily', daily)
  assert.equal(after.board.meetings[after.id].state, 'held', 'dailies run all sprint')
  assert.throws(() => meet(reviewed, 'review', {
    attendees: [LEAD, BA], record: { businessAnalyst: BA, roster: [] },
  }), /already held its joint/)
})

test('Sprint Review feedback that names a goal sends that goal back to work', () => {
  let state = meet(judgedBoard(), 'planning', { record: PLAN })
  state = signedOff(state)
  const record = {
    businessAnalyst: BA, attendance: [LEAD, DEV, BA],
    roster: [{ agent: DEV, goal: GOAL, kind: 'feature', surface: 'terminal' }],
    feedback: [{ goal: GOAL, text: 'Show the key name' }],
  }
  const reviewed = meet(state, 'review', { attendees: [LEAD, DEV, BA], record })
  assert.equal(reviewed.board.goals[GOAL].state, 'in_progress')
  assert.deepEqual(reviewed.board.meetings[reviewed.id].record.feedback, ['Show the key name'])
})

test('a closed-pending goal is offered to the BA, never forced onto the roster or closed', () => {
  const state = signedOff(meet(judgedBoard(), 'planning', { record: PLAN }))
  const board = structuredClone(state.board)
  board.reports['report-000a01'] = { goal: GOAL, state: 'to_person' }
  const waiting = { ...state, board }
  assert.deepEqual(demoCandidates(board, state.sprint), [GOAL])
  const empty = meet(waiting, 'review', { record: EMPTY_REVIEW })
  assert.equal(empty.board.goals[GOAL].closed, undefined)
  const listed = meet(waiting, 'review', {
    record: { ...EMPTY_REVIEW, roster: [{ agent: DEV, goal: GOAL, kind: 'feature' }] },
  })
  assert.deepEqual(listed.board.meetings[listed.id].record.roster.map(r => r.goal), [GOAL])
  assert.equal(listed.board.goals[GOAL].closed, undefined)
  assert.equal(listed.board.goals[GOAL].archived, undefined)
  const NOT_HELD = 'goal-999999'
  const notHeld = addGoal(board, { goal: NOT_HELD, title: 'B', at: AT })
  Object.assign(notHeld.goals[NOT_HELD], { sprint: state.sprint, state: 'done' })
  const missing = err => err.message.includes(NOT_HELD) && !err.message.includes(GOAL)
  assert.throws(() => meet({ ...state, board: notHeld }, 'review', { record: EMPTY_REVIEW }),
    missing)
})

test('a BA the team named at Planning sees its candidates; other seats see none', () => {
  const state = signedOff(meet(judgedBoard(), 'planning', { record: PLAN }))
  const board = structuredClone(state.board)
  board.reports['report-000a01'] = { goal: GOAL, state: 'to_person' }
  const see = (by, loopBa) => candidatesFor(board, { sprint: state.sprint, by, loopBa })
  assert.deepEqual(see(BA, undefined), [GOAL], 'the team BA with no loop')
  assert.deepEqual(see(BA, DEV), [GOAL], 'the team BA beside another loop BA')
  assert.deepEqual(see(DEV, DEV), [GOAL], 'the loop BA')
  assert.equal(see(LEAD, DEV), undefined)
  assert.equal(see(undefined, undefined), undefined)
})

test('the retrospective agrees an improvement and closes the sprint after every team', () => {
  let state = meet(sprintBoard(), 'planning', { record: PLAN })
  state = holdReview(state)
  assert.throws(() => meet(state, 'retro', { record: { actions: [] } }), /one improvement or more/)
  const record = { wentWell: ['fast review'], bottlenecks: ['CI queue'], actions: ['Cache it'] }
  const retro = meet(state, 'retro', { record })
  assert.equal(retro.board.sprints[retro.sprint].status, 'closed')
  const [held] = heldMeetings(retro.board, { sprint: retro.sprint, kinds: ['retro'] })
  const { measured } = held.record
  assert.deepEqual([measured.f.value, measured.f.source, measured.f.unsized_sprints],
    [0.8, 'placeholder', 1], 'the done goals were never sized: f stays the placeholder')
  assert.deepEqual([measured.sigma_c.source, measured.sigma_c.needs], ['placeholder', 3])
  assert.equal(measured.rho.source, 'placeholder')
  assert.equal(measured.multipliers.needs, 8)
  assert.deepEqual([held.record.items, held.record.far_from_estimate], [[], []])
  assert.equal(meetingsFor(retro.board, { sprint: retro.sprint, team: TEAM }).length, 4,
    'capacity, planning, review, retro')
  const another = { sprint: retro.sprint, team: TEAM, kind: 'daily', lead: LEAD, at: AT }
  assert.throws(() => scheduleMeeting(retro.board, another), /closed/)
})

test('only the team lead holds a meeting, with agent hashes for the attendees', () => {
  const fresh = sprintBoard()
  assert.throws(() => meet(fresh, 'planning', { record: PLAN, by: DEV }), /only the team lead/)
  const bad = { record: PLAN, attendees: [LEAD, '../../etc'] }
  assert.throws(() => meet(fresh, 'planning', bad), /agent hashes/)
})

test('only the lead the allocation names runs a team\'s meetings, for an allocated team', () => {
  const fresh = sprintBoard()
  const stranger = { record: PLAN, lead: DEV, by: DEV, attendees: [DEV] }
  assert.throws(() => meet(fresh, 'planning', stranger), /only team-a1a1a1's lead/)
  const madeUp = { record: PLAN, team: 'team-e5e5e5' }
  assert.throws(() => meet(fresh, 'planning', madeUp), /is not in this sprint's allocation/)
  const bare = createSprint(emptyBoard(), { name: 'S', at: AT, mint: () => 'bbbbbb' })
  const plain = { sprint: bare.id, team: TEAM, kind: 'planning', lead: LEAD, at: AT }
  assert.throws(() => scheduleMeeting(bare.board, plain), /spin up the board first/)
})

test('the sprint closes only when every allocated team held its retrospective', () => {
  const both = sprintBoard(2, { two: true })
  let state = meet(both, 'planning', { record: PLAN })
  const other = {
    lead: OTHER_LEAD, by: OTHER_LEAD, attendees: [OTHER_LEAD, BA], team: OTHER_TEAM,
  }
  const plan2 = { ...PLAN, goals: [NEXT], tasks: [{ goal: NEXT, job: 'coder', title: 'Do it' }] }
  state = meet(state, 'planning', { ...other, record: plan2 })
  // One joint Sprint Review (hosted by TEAM), both teams attending.
  state = holdReview(state, withBa([LEAD, OTHER_LEAD, BA]))
  state = meet(state, 'retro', { record: { actions: ['Cache it'] } })
  assert.equal(state.board.sprints[state.sprint].status, 'active', 'A2 has not held its retro')
  state = meet(state, 'retro', { ...other, record: { actions: ['Pair on CI'] } })
  assert.equal(state.board.sprints[state.sprint].status, 'closed')
})

const OTHER = { lead: OTHER_LEAD, by: OTHER_LEAD, attendees: [OTHER_LEAD, BA], team: OTHER_TEAM }
const OTHER_PLAN = {
  ...PLAN, goals: [NEXT], tasks: [{ goal: NEXT, job: 'coder', title: 'Do it' }],
}
const RETRO = { record: { actions: ['Cache it'] } }
const LATER = '2026-11-25T10:00:00Z'

test('the joint review waits for every team\'s goals; each retro for every team accounted for',
  () => {
    const planned = meet(sprintBoard(2, { two: true }), 'planning', { record: PLAN })
    assert.throws(() => holdReview(planned),
      /Review waits: every goal of the sprint is done first, every team's; goal-222222/)
    assert.throws(() => holdReview(planned), new RegExp('never plans, the client\'s meetings '
      + 'waiver lets each retro close the sprint early; or the client waives it: '
      + '/devops sprint-waive team-a1a1a1 sprint-\\w+ meetings REASON'))
    const both = meet(planned, 'planning', { ...OTHER, record: OTHER_PLAN })
    const absent = holdReview(both)
    assert.throws(() => meet(absent, 'retro', RETRO),
      /team-a1a1a1 cannot close .*neither attendance nor an excuse for team-d4d4d4/)
    const excused = [{ team: OTHER_TEAM, reason: 'on call' }]
    const outsider = [{ team: 'team-e5e5e5', reason: 'x' }]
    const stranger = { ...withBa(), record: { ...EMPTY_REVIEW, excused: outsider } }
    assert.throws(() => holdReview(both, stranger), /excused team is an allocated team/)
    const reviewed = holdReview(both, { ...withBa(), record: { ...EMPTY_REVIEW, excused } })
    const closed = meet(reviewed, 'retro', RETRO)
    assert.equal(closed.board.sprints[closed.sprint].team_closed[TEAM], AT)
    const last = meet(closed, 'retro', { ...OTHER, ...RETRO })
    assert.equal(last.board.sprints[last.sprint].status, 'closed')
  })

const OTHER_DAILY = {
  ...OTHER, minutes: 5, record: { updates: [{ agent: OTHER_LEAD, done: 'plan', today: 'fix' }] },
}
const SPARE = 'goal-555555'

test('every team holds its dailies and refinement all sprint, blocked by no team (16.36)', () => {
  const planned = meet(sprintBoard(2, { two: true }), 'planning', { record: PLAN })
  const spare = { ...planned, board: addGoal(planned.board, { goal: SPARE, title: 'S', at: AT }) }
  const mine = { minutes: 5, attendees: [LEAD, DEV], record: { updates: [UPDATE] } }
  const item = { goal: SPARE, points: 2, priority: 1 }
  const refine = { record: { businessAnalyst: BA, items: [item] } }
  let state = meet(spare, 'daily', mine)
  state = meet(state, 'planning', { ...OTHER, record: OTHER_PLAN })
  state = meet(state, 'daily', OTHER_DAILY)
  state = holdReview(state, withBa([LEAD, OTHER_LEAD, BA]))
  for (const options of [mine, OTHER_DAILY]) {
    const held = meet(state, 'daily', options)
    assert.equal(held.board.meetings[held.id].state, 'held')
  }
  const refined = meet(state, 'refinement', { ...OTHER, ...refine })
  assert.equal(refined.board.meetings[refined.id].state, 'held')
  assert.throws(() => holdReview(state), /already held its joint/)
})

test('a team plans once a sprint, even when its goals are done (16.36)', () => {
  const planned = allDone(meet(sprintBoard(), 'planning', { record: PLAN }))
  assert.throws(() => meet(planned, 'planning', { record: PLAN }),
    /already held its Sprint Planning$/)
})

test('a team\'s retrospective waits for the joint Sprint Review', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  assert.throws(() => meet(allDone(planned), 'retro', RETRO), /after the joint Sprint Review/)
  const reviewed = holdReview(planned)
  const closed = meet(reviewed, 'retro', RETRO)
  assert.equal(closed.board.sprints[closed.sprint].status, 'closed')
  assert.throws(() => meet(closed, 'retro', RETRO), /is closed/)
})

const ELSEWHEN = 'sprint-0000ff'
/** The client's waiver of `gate` for `team` in `sprint`, as the loop stores it. */
const waiverFor = (sprint, team, gate) => addWaiver({ sprints: [sprint, ELSEWHEN] }, {
  by: 'client', team, sprint, gate, reason: 'the client accepts it', at: AT,
}).waivers

test('the client\'s meetings waiver closes one team\'s sprint out of order, that team only', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  assert.throws(() => meet(planned, 'retro', RETRO),
    /or the client waives it: \/devops sprint-waive team-a1a1a1 sprint-aaaaaa meetings REASON/)
  const retro = waivers => meet(planned, 'retro', { ...RETRO, waivers })
  const closed = retro(waiverFor(planned.sprint, TEAM, 'meetings'))
  assert.equal(closed.board.sprints[closed.sprint].status, 'closed')
  assert.throws(() => retro(waiverFor(planned.sprint, OTHER_TEAM, 'meetings')), /cannot close/)
  assert.throws(() => retro(waiverFor(ELSEWHEN, TEAM, 'meetings')), /cannot close/)
  assert.throws(() => retro(waiverFor(planned.sprint, TEAM, 'seats')), /cannot close/)
})

test('a closed sprint holds no more meetings, even ones scheduled before it closed', () => {
  let state = meet(sprintBoard(), 'planning', { record: PLAN })
  state = holdReview(state)
  const early = scheduleMeeting(state.board, {
    sprint: state.sprint, team: TEAM, kind: 'daily', lead: LEAD, at: AT, mint: nextHex,
  })
  state = { ...state, board: early.board }
  state = meet(state, 'retro', { record: { actions: ['Cache it'] } })
  const late = { id: early.id, by: LEAD, minutes: 5, attendees: [LEAD], record: {}, at: AT }
  assert.throws(() => holdMeeting(state.board, late), /is closed/)
})

test('planning takes only backlog goals, and a review adds only new goals', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const again = { ...PLAN, goals: [GOAL] }
  const unknown = { record: { ...again, goals: ['goal-999999'] } }
  assert.throws(() => meet(sprintBoard(), 'planning', unknown), /not a backlog goal/)
  const existing = {
    businessAnalyst: BA,
    roster: [],
    feedback: [],
    newGoals: [{ goal: NEXT, title: 'x' }],
  }
  assert.throws(() => holdReview(planned, {
    attendees: [LEAD, BA], record: existing,
  }), /not a new goal/)
})

test('a team plans only its own streams, not another team\'s', () => {
  const both = sprintBoard(2, { two: true })
  const theirs = { ...PLAN, goals: [NEXT], tasks: [{ goal: NEXT, job: 'coder', title: 'x' }] }
  assert.throws(() => meet(both, 'planning', { record: theirs }), /not this team's work/)
})

const JUDGE_TEAM = 'team-f6f6f6'
const JUDGE_LEAD = 'agent-f6f6f6'
const SEC_TEAM = 'team-e7e7e7'
const SEC_LEAD = 'agent-e7e7e7'

/** A sprint with TEAM building GOAL and a judging team (J1) that judges it. */
function judgedBoard() {
  const state = sprintBoard()
  const teams = state.board.allocations[state.sprint].teams
  const judgeRow = (name, team, lead, job) => ({
    name, team, lead, goals: [], judged_goals: [GOAL], review_goals: [], qa_goals: [],
    security_goals: [], [`${job}_goals`]: [GOAL], authors: null, judges: [],
  })
  teams.push(judgeRow('Q1', JUDGE_TEAM, JUDGE_LEAD, 'qa'))
  teams.push(judgeRow('S1', SEC_TEAM, SEC_LEAD, 'security'))
  return state
}

test('every team lead runs its own meetings, the judging team\'s lead too', () => {
  const judge = {
    team: JUDGE_TEAM, lead: JUDGE_LEAD, by: JUDGE_LEAD, attendees: [JUDGE_LEAD, BA],
  }
  const tasks = [{ goal: GOAL, job: 'qa', title: 'QA it' }]
  const record = { businessAnalyst: BA, sprintGoal: 'Judge the parser fix', goals: [GOAL], tasks }
  const planned = meet(judgedBoard(), 'planning', { ...judge, record })
  assert.equal(planned.board.meetings[planned.id].state, 'held')
  const updates = [{ agent: JUDGE_LEAD, done: 'plan', today: 'test' }]
  const daily = meet(planned, 'daily', { ...judge, minutes: 10, record: { updates } })
  assert.equal(daily.board.meetings[daily.id].state, 'held')
})

test('the sprint waits for the judging team\'s retrospective too', () => {
  let state = meet(judgedBoard(), 'planning', { record: PLAN })
  state = holdReview(state, withBa([LEAD, JUDGE_LEAD, SEC_LEAD, BA]))
  state = meet(state, 'retro', { record: { actions: ['Cache it'] } })
  assert.equal(state.board.sprints[state.sprint].status, 'active')
})

test('a goal is done only by its own team lead\'s sign-off, after security', () => {
  const planned = meet(judgedBoard(), 'planning', { record: PLAN })
  let board = planned.board
  for (const step of ['ready', 'in_progress', 'review', 'qa']) {
    board = moveGoal(board, { goal: GOAL, state: step, at: AT })
  }
  const sign = lead => leadSignOff(board, { sprint: planned.sprint, goal: GOAL, lead, at: AT })
  assert.throws(() => sign(LEAD), /must pass security first/)
  board = moveGoal(board, { goal: GOAL, state: 'security', at: AT })
  assert.throws(() => sign(LEAD), /no review hand-off to QA \(team-f6f6f6\)/)
  board = passedSecurity(board, { result: 'blocked' })
  assert.throws(() => sign(LEAD), /latest Security sign-off after QA.s hand-off must be clear/)
  board = passedSecurity(board)
  const direct = () => moveGoal(board, { goal: GOAL, state: 'done', at: AT })
  assert.throws(direct, /team lead's sign-off/)
  assert.throws(() => sign(JUDGE_LEAD), /only team-a1a1a1's lead/)
  assert.throws(() => sign(DEV), /only team-a1a1a1's lead/)
  const done = sign(LEAD).board
  assert.equal(done.goals[GOAL].state, 'done')
  assert.equal(done.goals[GOAL].done_by, LEAD)
})

/** GOAL at security with its verdicts in, the fixture's peer signature taken off. */
function unverified() {
  const planned = meet(judgedBoard(), 'planning', { record: PLAN })
  let board = planned.board
  for (const step of ['ready', 'in_progress', 'review', 'qa', 'security']) {
    board = moveGoal(board, { goal: GOAL, state: step, at: AT })
  }
  board = passedSecurity(board)
  Object.assign(board.goals[GOAL], { signoffs: [], reviews: [] })
  return { ...planned, board }
}

const MERGE = {
  branch: 'main', design: 'one guard in the parser module', implementation: 'empty check',
  risks: ['configs that relied on the crash'],
}
const MATE = 'agent-c1c1c1'
/** A review request's lead approval, for fixtures that add a request by hand. */
const APPROVED = Object.freeze({ by: 'agent-a1a1a1', at: AT })
const ok = (b, by, team = TEAM, more = {}) => goalVerdict(b, {
  goal: GOAL, by, team, decision: 'ok', at: AT, ...more,
})
const deny = (b, by, reason, team = TEAM) => goalVerdict(b, {
  goal: GOAL, by, team, decision: 'deny', reason, at: AT,
})
const done = (b, by, more = {}) => goalDone(b, {
  goal: GOAL, by, team: TEAM, at: AT, mint: () => 'abcabc', ...more,
})
/** merge-ok then done by the same signer, as the chain asks. */
const step = (b, by, more = {}) => done(ok(b, by, TEAM, more), by, more)

test('merge-ok comes before done; a member verifies the goal before its lead signs', () => {
  const { sprint, board } = unverified()
  const lead = b => leadSignOff(b, { sprint, goal: GOAL, lead: LEAD, at: AT })
  assert.throws(() => lead(board), /needs a team member's peer verification/)
  assert.throws(() => done(board, DEV), /runs merge-ok on the peer step before done/)
  assert.throws(() => ok(board, LEAD), /the lead signs next/)
  assert.throws(() => ok(board, DEV, JUDGE_TEAM), /acts here as a seat of team-a1a1a1/)
  assert.throws(() => ok(board, DEV, TEAM, { members: [LEAD, MATE] }), /not a member/)
  const stranger = 'agent-0f0f0f'
  assert.throws(() => ok(board, stranger, TEAM), /holds no assignment on team-a1a1a1/)
  assert.throws(() => ok(board, stranger, TEAM, { members: [stranger] }), /holds no assignment/)
  const verified = step(board, DEV).board
  assert.throws(() => done(verified, LEAD), /runs merge-ok on the lead step before done/)
  assert.throws(() => ok(verified, DEV), /only team-a1a1a1's lead/)
  const signed = step(verified, LEAD)
  assert.equal(signed.id, 'report-abcabc')
  assert.deepEqual(signed.board.goals[GOAL].signoffs.map(s => s.step), ['peer', 'lead'])
  const sentBack = structuredClone(verified)
  sentBack.handoffs['handoff-f0f0f0'] = {
    payload: { goal: GOAL, kind: 'security-send-back' }, state: 'done',
  }
  const judgedAgain = passedSecurity(sentBack)
  judgedAgain.goals[GOAL].signoffs.pop()
  assert.throws(() => lead(judgedAgain), /peer verification since its last send-back/)
})

test('a peer verification made before a lead send-back no longer counts', () => {
  const { sprint, board } = unverified()
  const lead = b => leadSignOff(b, { sprint, goal: GOAL, lead: LEAD, at: AT })
  const resent = kind => {
    const next = structuredClone(step(board, DEV).board)
    const request = state => ({
      payload: { goal: GOAL, kind: 'coder-to-review' }, state, lead_ok: APPROVED,
    })
    next.handoffs['handoff-f0f0f1'] = request(kind)
    next.handoffs['handoff-f0f0f2'] = request('done')
    const judged = passedSecurity(next)
    judged.goals[GOAL].signoffs.pop()
    return judged
  }
  assert.throws(() => lead(resent('sent_back')), /peer verification since its last send-back/)
  assert.equal(lead(resent('done')).board.goals[GOAL].state, 'done')
})

test('merge-ok pings the BA and goes ahead; only a BA hold or deny blocks it', () => {
  const { board } = unverified()
  const pinged = ok(board, DEV)
  assert.deepEqual(pinged.goals[GOAL].pings, [{ step: 'peer', ba: BA, by: DEV, at: AT }])
  assert.equal(pinged.goals[GOAL].history.at(-1).event, 'ba_pinged')
  assert.deepEqual(pingsFor(pinged, { ba: BA }).map(p => p.goal), [GOAL])
  const scan = (b, verdict, reason, ba = BA) => baScan(b, {
    goal: GOAL, ba, verdict, reason, at: AT,
  })
  assert.throws(() => scan(board, 'ok', undefined, DEV), /only the goal's Business Analyst/)
  assert.throws(() => scan(board, 'hold'), /holds or denies says why/)
  const held = scan(board, 'hold', 'Client asked for a warning, not a fix')
  assert.throws(() => ok(held, DEV), /scan holds the peer step: Client asked for a warning/)
  const denied = scan(board, 'deny', 'Out of scope')
  assert.throws(() => ok(denied, DEV), /scan denies the peer step: Out of scope/)
  assert.equal(denied.goals[GOAL].state, 'security', 'a scan does not reopen the goal')
  const cleared = ok(scan(held, 'ok'), DEV)
  assert.equal(pingsFor(cleared, { ba: BA }).length, 0, 'a scan answers the ping')
  const signed = step(cleared, DEV)
  assert.deepEqual(signed.board.goals[GOAL].signoffs.map(s => s.step), ['peer'])
  const leadHeld = scan(signed.board, 'hold', 'Wait for the review')
  assert.throws(() => ok(leadHeld, LEAD), /holds the lead step/)
})

test('when the lead wrote the goal, another member signs for the lead', () => {
  const { board } = unverified()
  const written = {
    payload: { goal: GOAL, kind: 'coder-to-review', from: { agent: LEAD, team: TEAM } },
    state: 'done', lead_ok: APPROVED,
  }
  board.handoffs = { 'handoff-a0a0a0': written, ...board.handoffs }
  const verified = step(board, DEV).board
  assert.throws(() => ok(verified, LEAD), /wrote goal-111111; another member looks at it/)
  assert.throws(() => ok(verified, DEV), /the peer cannot also sign for the lead/)
  const signed = step(verified, MATE)
  assert.equal(signed.board.reports[signed.id].signed_by, MATE)
  assert.equal(signed.board.reports[signed.id].lead, LEAD)
})

/** `board` with `seat` lent to GOAL's building team by Orchestration (lendSigner). */
function lent(board, seat) {
  const ready = structuredClone(board)
  ready.seatRoles[seat] = { primary: 'researcher', current: 'researcher', history: [] }
  const made = lendSigner(ready, { goal: GOAL, seat, at: AT, mint: () => 'fedfed' })
  assert.equal(made.team, TEAM)
  return made.board
}

test('an author-lead never signs its own step: with no free seat, a lent seat signs', () => {
  const { board } = unverified()
  board.goals[GOAL].author_agents = [LEAD, MATE]
  const verified = step(board, DEV).board
  const lend = /no seat of team-a1a1a1 is free of goal-111111: Orchestration lends/
  assert.throws(() => ok(verified, LEAD), lend)
  assert.throws(() => ok(verified, MATE), lend)
  const helper = 'agent-e1e1e1'
  const withLoan = lent(verified, helper)
  assert.throws(() => ok(withLoan, LEAD), /wrote goal-111111; another member looks at it/)
  const signed = step(withLoan, helper)
  assert.equal(signed.board.reports[signed.id].signed_by, helper)
  const none = unverified().board
  none.goals[GOAL].author_agents = [LEAD, MATE, DEV]
  assert.throws(() => ok(none, DEV), lend)
  assert.throws(() => lent(none, DEV), /agent-\w+ wrote goal-111111: an author cannot sign/)
})

test('a seat that judged the goal, or holds work, is not lent; a judge never signs', () => {
  const { board } = unverified()
  board.goals[GOAL].author_agents = [LEAD, MATE]
  const verified = step(board, DEV).board
  const judge = 'agent-e2e2e2'
  const judged = structuredClone(verified)
  judged.assignments['work-e2e2e2'] = {
    goal: GOAL, job: 'qa', agent: judge, team: 'team-e2e2e2', state: 'done',
  }
  assert.throws(() => lent(judged, judge), /agent-e2e2e2 judged goal-111111: it cannot also sign/)
  assert.throws(() => lent(verified, DEV), /not idle/)
  const helper = 'agent-e1e1e1'
  const withLoan = lent(verified, helper)
  withLoan.assignments['work-e1e1e1'] = {
    goal: GOAL, job: 'reviewer', agent: helper, team: 'team-e2e2e2', state: 'done',
  }
  assert.throws(() => ok(withLoan, helper), /agent-e1e1e1 judged goal-111111: it cannot also sign/)
})

/** GOAL signed by its peer and lead, the sprint's Sprint Review scheduled. */
/** The client's expectations on GOAL, and the BA's first-signature details that meet them. */
const EXPECTED = { objective: 'Empty config parses', acceptance: ['empty config loads'] }
const FIRST = { demoer: DEV, meets: true }

function leadSigned() {
  const state = unverified()
  Object.assign(state.board.goals[GOAL], structuredClone(EXPECTED))
  const signed = step(step(state.board, DEV).board, LEAD)
  const review = scheduleMeeting(signed.board, {
    sprint: state.sprint, team: TEAM, kind: 'review', lead: LEAD, at: AT, mint: nextHex,
  })
  return { ...state, board: review.board, report: signed.id, review: review.id }
}

test('Done chain: BA signs on the demo list, again while Orchestration prepares', () => {
  const state = leadSigned()
  const { sprint, report } = state
  const forward = (b, merge = MERGE) => forwardReports(b, {
    sprint, ids: [report], summary: 'Parser fix done', merge, at: AT,
  })
  assert.throws(() => forward(state.board), /is awaiting_ba, not to_orchestration/)
  assert.throws(() => ok(state.board, DEV), /only team-a1a1a1's Business Analyst/)
  const unscheduled = structuredClone(state.board)
  delete unscheduled.meetings[state.review]
  assert.throws(() => step(unscheduled, BA, FIRST), /schedule .*'s Sprint Review first/)
  assert.throws(() => step(state.board, BA, { ...FIRST, kind: 'chore' }), /demo kind/)
  assert.throws(() => step(state.board, BA, { meets: FIRST.meets }), /agent hash of the seat/)
  assert.throws(() => step(state.board, BA, { demoer: DEV }),
    /confirms the goal meets its acceptance criteria/)
  const first = step(state.board, BA, { ...FIRST, surface: 'terminal' }).board
  const signed = first.goals[GOAL].signoffs.at(-1)
  assert.deepEqual(signed.demo, { kind: 'feature', agent: DEV, surface: 'terminal' })
  assert.deepEqual(signed.expectations, EXPECTED)
  assert.throws(() => step(first, BA), /Orchestration prepares the merge presentation/)
  const prepare = b => prepareMerge(b, { ids: [report], at: AT })
  const preparing = prepare(first)
  assert.throws(() => prepare(preparing), /is preparing, not ba_signed/)
  assert.throws(() => step(preparing, BA), /Sprint Review/)
  const held = meet({ ...state, board: preparing }, 'review', {
    attendees: [LEAD, DEV, BA],
    record: {
      businessAnalyst: BA, roster: [{ agent: DEV, goal: GOAL, kind: 'feature' }], feedback: [],
    },
  })
  const second = step(held.board, BA).board
  assert.deepEqual(second.goals[GOAL].signoffs.map(s => s.step),
    ['peer', 'lead', 'ba', 'ba_final'])
  assert.throws(() => forward(second, { branch: 'main' }), /names the real branch/)
  const told = forward(second)
  assert.deepEqual(reportsFor(told, { state: 'to_person' })[0].merge.risks,
    ['configs that relied on the crash'])
  assert.throws(() => done(told, BA), /client's push-ok signs the merge report/)
  assert.throws(() => ok(told, BA), /only the client signs the merge report/)
  assert.throws(() => clientSignOff(told, { at: AT }), /names the merge reports/)
  const approved = clientSignOff(told, { ids: [report], at: AT })
  assert.deepEqual(approved.approved, [report])
  assert.equal(approved.board.reports[report].state, 'approved')
  assert.equal(approved.board.goals[GOAL].signoffs.at(-1).step, 'client')
  assert.equal(approved.board.goals[GOAL].archived, true, 'the push-ok archives the goal')
  assert.equal(told.goals[GOAL].archived, undefined)
  assert.throws(() => clientSignOff(approved.board, { ids: [report], at: AT }),
    /not waiting for the client/)
})

/** GOAL's merge report delivered to the client. */
function delivered() {
  const state = leadSigned()
  const first = step(state.board, BA, FIRST).board
  const preparing = prepareMerge(first, { ids: [state.report], at: AT })
  const held = meet({ ...state, board: preparing }, 'review', {
    attendees: [LEAD, DEV, BA],
    record: {
      businessAnalyst: BA, roster: [{ agent: DEV, goal: GOAL, kind: 'feature' }], feedback: [],
    },
  })
  const second = step(held.board, BA).board
  const told = forwardReports(second, {
    sprint: state.sprint, ids: [state.report], summary: 'Parser fix', merge: MERGE, at: AT,
  })
  return { ...state, board: told }
}

test('a reopen after a policy close drops the record: worked and closable again', () => {
  const { board, report } = delivered()
  const policy = { at: AT, by: 'policy', level: 'bugs-evidenced', report, awaits_push_ok: true }
  board.goals[GOAL].closed = policy
  assert.equal(statusOf(board, GOAL), 'closed-pending-on-human-check')
  const denied = deny(board, 'client', 'Warn, do not silently accept')
  const reopened = deny(denied, BA, 'Rework: warn on an empty config')
  const goal = reopened.goals[GOAL]
  assert.equal(goal.closed, undefined)
  assert.deepEqual(goal.history.at(-1).policy_close, policy, 'the history keeps the record')
  assert.equal(statusOf(reopened, GOAL), 'in-development')
  assert.throws(() => closeGoal(reopened, { goal: GOAL, level: 'all', at: AT }),
    /needs the person/, 'close is no longer refused as already closed')
})

test('a client denial goes back to the BA, whose new approach keeps the client feedback', () => {
  const { board, report } = delivered()
  assert.throws(() => deny(board, 'client'), /merge-deny says why/)
  const denied = deny(board, 'client', 'Warn, do not silently accept')
  assert.equal(denied.reports[report].state, 'denied')
  assert.equal(denied.reports[report].decision_reason, 'Warn, do not silently accept')
  const goal = {
    goal: 'goal-555555', title: 'Warn on empty config', objective: 'Warn, do not accept',
    acceptance: ['empty config warns once'], priority: 1, owner: TEAM,
  }
  const rework = (b, goals, ba = BA) => newApproach(b, { report, ba, goals, at: AT })
  assert.throws(() => rework(denied, [{ ...goal, acceptance: undefined }]), /objective it answers/)
  assert.throws(() => rework(denied, [goal], DEV), /only team-a1a1a1's Business Analyst/)
  const reworked = rework(denied, [goal])
  const optional = {
    goal: 'goal-666666', title: 'Name the key', objective: 'Warn, do not accept',
    acceptance: ['empty config warns once'],
  }
  const withoutRank = rework(denied, [optional])
  assert.equal(withoutRank.goals['goal-666666'].priority, undefined)
  assert.equal(withoutRank.goals['goal-666666'].owner, undefined)
  assert.equal(reworked.reports[report].state, 'reworked')
  assert.equal(reworked.goals['goal-555555'].from_report, report)
  assert.equal(reworked.goals['goal-555555'].client_feedback, 'Warn, do not silently accept')
  assert.throws(() => rework(clientSignOff(board, { ids: [report], at: AT }).board, [goal]),
    /was not denied by the client/)
})

test('merge-deny with a reason reopens the goal; a Done goal asks for the client review', () => {
  const { board } = unverified()
  const verified = step(board, DEV).board
  assert.throws(() => deny(verified, LEAD), /merge-deny says why/)
  assert.throws(() => deny(verified, JUDGE_LEAD, 'no'), /only team-a1a1a1's lead/)
  const reopened = deny(verified, LEAD, 'No test for an empty file')
  const goal = reopened.goals[GOAL]
  assert.equal(goal.state, 'in_progress')
  assert.deepEqual([goal.signoffs, goal.reviews], [[], []])
  assert.equal(goal.history.at(-1).reason, 'No test for an empty file')
  const { board: signed, report } = leadSigned()
  const byBa = deny(signed, BA, 'Sprint Review: show the key name')
  assert.equal(byBa.reports[report].state, 'reopened')
  assert.equal(byBa.reports[report].needs_client_review, true)
  assert.equal(byBa.goals[GOAL].history.at(-1).was, 'done')
  assert.throws(() => deny(signed, DEV, 'x'), /only team-a1a1a1's Business Analyst/)
})

test('an allocated goal cannot be walked to done another way, nor start as done', () => {
  const planned = meet(judgedBoard(), 'planning', { record: PLAN })
  const out = () => addGoal(planned.board, { goal: GOAL, at: AT })
  assert.throws(out, /stays there/)
  assert.throws(() => addGoal(planned.board, { goal: 'goal-777777', state: 'done', at: AT }),
    /bad starting state/)
})

test('the judging team plans only judging work on the goals it judges', () => {
  const judge = {
    team: JUDGE_TEAM, lead: JUDGE_LEAD, by: JUDGE_LEAD, attendees: [JUDGE_LEAD, BA],
  }
  const tasks = [{ goal: GOAL, job: 'coder', title: 'Rewrite it' }]
  const record = { businessAnalyst: BA, sprintGoal: 'Judge it', goals: [GOAL], tasks }
  assert.throws(() => meet(judgedBoard(), 'planning', { ...judge, record }), /does not belong here/)
})

/** GOAL walked to the security step in a judged sprint. */
function atSecurity() {
  const planned = meet(judgedBoard(), 'planning', { record: PLAN })
  let board = planned.board
  for (const step of ['ready', 'in_progress', 'review', 'qa', 'security']) {
    board = moveGoal(board, { goal: GOAL, state: step, at: AT })
  }
  return { sprint: planned.sprint, board }
}

test('a verdict before the last send-back, or overturned since, no longer counts', () => {
  const { sprint, board } = atSecurity()
  const sign = b => leadSignOff(b, { sprint, goal: GOAL, lead: LEAD, at: AT })
  const cleared = passedSecurity(board)
  const sentBack = structuredClone(cleared)
  const back = { goal: GOAL, kind: 'security-send-back' }
  sentBack.handoffs['handoff-ffffff'] = { payload: back, state: 'done' }
  assert.throws(() => sign(sentBack), /since its last send-back/)
  const overturned = passedSecurity(cleared, { result: 'blocked' })
  assert.throws(() => sign(overturned), /must be clear/)
  assert.equal(sign(passedSecurity(overturned)).board.goals[GOAL].state, 'done')
})

test('only the QA and Security teams the allocation names count for the sign-off', () => {
  const { sprint, board } = atSecurity()
  const sign = b => leadSignOff(b, { sprint, goal: GOAL, lead: LEAD, at: AT })
  const fromSecurity = /must be clear, from team-e7e7e7/
  assert.throws(() => sign(passedSecurity(board, { from: 'team-0b0b0b' })), fromSecurity)
  assert.throws(() => sign(passedSecurity(board, { from: TEAM })), fromSecurity)
  const fromQa = /hand-off to QA \(team-f6f6f6\)|QA hand-off from team-f6f6f6/
  assert.throws(() => sign(passedSecurity(board, { qa: 'team-0b0b0b' })), fromQa)
})

test('no verdict counts from a seat that wrote the goal, or from its own lead', () => {
  const { sprint, board } = atSecurity()
  const written = structuredClone(board)
  written.handoffs['handoff-c0c0c0'] = {
    payload: { goal: GOAL, kind: 'coder-to-review', from: { agent: DEV, team: TEAM } },
    state: 'done', lead_ok: APPROVED,
  }
  const sign = b => leadSignOff(b, { sprint, goal: GOAL, lead: LEAD, at: AT })
  assert.throws(() => sign(passedSecurity(written, { signer: DEV })), /must be clear/)
  assert.throws(() => sign(passedSecurity(written, { signer: LEAD })), /must be clear/)
  assert.equal(sign(passedSecurity(written)).board.goals[GOAL].state, 'done')
})

test('the sign-off also needs the goal reviewed into QA since its last send-back', () => {
  const { sprint, board } = atSecurity()
  const unreviewed = passedSecurity(board)
  for (const [id, h] of Object.entries(unreviewed.handoffs)) {
    if (h.payload.kind === 'review-to-qa') delete unreviewed.handoffs[id]
  }
  const sign = () => leadSignOff(unreviewed, { sprint, goal: GOAL, lead: LEAD, at: AT })
  assert.throws(sign, /no review hand-off to QA/)
})

test('a coder who received the research counts as an author, so it cannot judge', () => {
  const { sprint, board } = atSecurity()
  const briefed = structuredClone(board)
  briefed.handoffs['handoff-d0d0d0'] = {
    payload: {
      goal: GOAL, kind: 'research-to-coder', from: { agent: 'agent-0f0f0f' }, to: { agent: DEV },
    },
    state: 'done',
  }
  const sign = b => leadSignOff(b, { sprint, goal: GOAL, lead: LEAD, at: AT })
  assert.throws(() => sign(passedSecurity(briefed, { signer: DEV })), /must be clear/)
})

test('the verdicts count only in order: review into QA, then QA to Security, then a clear', () => {
  const { sprint, board } = atSecurity()
  const sign = b => leadSignOff(b, { sprint, goal: GOAL, lead: LEAD, at: AT })
  const shuffled = passedSecurity(board)
  const ids = Object.keys(shuffled.handoffs)
  const rows = ids.map(id => shuffled.handoffs[id])
  const [review, toSecurity, clear] = rows.slice(-3)
  const reorder = order => {
    const next = structuredClone(board)
    order.forEach((h, i) => { next.handoffs[`handoff-e0e0e${i}`] = structuredClone(h) })
    const seq = Object.keys(next.handoffs).length
    next.goals[GOAL].signoffs = [{ step: 'peer', by: DEV, at: AT, seq }]
    next.goals[GOAL].reviews = shuffled.goals[GOAL].reviews
    return next
  }
  assert.throws(() => sign(reorder([clear, review, toSecurity])), /must be clear/)
  assert.throws(() => sign(reorder([toSecurity, review, clear])), /after its review/)
  assert.equal(sign(reorder([review, toSecurity, clear])).board.goals[GOAL].state, 'done')
})

test('a sprint the client closes early returns its unfinished goals to the backlog', () => {
  let state = meet(sprintBoard(), 'planning', { record: PLAN })
  const waivers = waiverFor(state.sprint, TEAM, 'meetings')
  state = meet(state, 'retro', { record: { actions: ['Cache it'] }, waivers })
  assert.equal(state.board.sprints[state.sprint].status, 'closed')
  assert.equal(state.board.goals[GOAL].sprint, '')
  assert.equal(state.board.goals[GOAL].history.at(-1).event, 'returned')
  assert.equal(state.board.goals[GOAL].state, 'backlog', 'the next sprint judges it from the start')
  let walked = state.board
  for (const step of ['ready', 'in_progress', 'review', 'qa', 'security']) {
    walked = moveGoal(walked, { goal: GOAL, state: step, at: AT })
  }
  const done = () => moveGoal(walked, { goal: GOAL, state: 'done', at: AT })
  assert.throws(done, /only its team lead's sign-off/, 'still done only by sign-off')
  const next = createSprint(state.board, { name: 'Sprint 2', at: AT, mint: () => 'cccccc' })
  const moved = addGoal(next.board, { goal: GOAL, sprint: next.id, at: AT })
  assert.equal(moved.goals[GOAL].sprint, next.id)
})

test('a QA hand-off after Security\'s clear needs a new clear', () => {
  const { sprint, board } = atSecurity()
  const cleared = passedSecurity(board)
  const again = structuredClone(cleared)
  const qaAgain = Object.values(cleared.handoffs).find(h => h.payload.kind === 'qa-to-security')
  again.handoffs['handoff-f1f1f1'] = structuredClone(qaAgain)
  const sign = () => leadSignOff(again, { sprint, goal: GOAL, lead: LEAD, at: AT })
  assert.throws(sign, /must be clear/)
})

/** GOAL at security with a send-back from Security in `state`, then the passing verdicts. */
function sentBackBoard(state = 'sent') {
  const planned = meet(judgedBoard(), 'planning', { record: PLAN })
  let board = planned.board
  for (const step of ['ready', 'in_progress', 'review', 'qa', 'security']) {
    board = moveGoal(board, { goal: GOAL, state: step, at: AT })
  }
  board.handoffs['handoff-5b5b5b'] = {
    payload: {
      goal: GOAL, kind: 'security-send-back', from: { agent: SEC_SEAT, team: SEC_TEAM },
      to: { agent: DEV, team: TEAM },
    },
    state,
  }
  return { sprint: planned.sprint, board }
}

test('a goal is not done while a send-back on it is open', () => {
  const { sprint, board } = sentBackBoard()
  const sign = b => leadSignOff(b, { sprint, goal: GOAL, lead: LEAD, at: AT })
  assert.throws(() => sign(passedSecurity(board)), /open send-back \(handoff-5b5b5b\)/)
  const closed = sentBackBoard('done').board
  assert.equal(sign(passedSecurity(closed)).board.goals[GOAL].state, 'done')
  board.handoffs['handoff-5c5c5c'] = {
    payload: { goal: GOAL, kind: 'coder-to-review', from: { agent: 'agent-c2c2c2', team: TEAM } },
    state: 'done', lead_ok: APPROVED,
  }
  assert.equal(sign(passedSecurity(board)).board.goals[GOAL].state, 'done')
})

test('the client\'s send-back waiver lets that team\'s goal be done, that team only', () => {
  const { sprint, board } = sentBackBoard()
  const passed = passedSecurity(board)
  const sign = waivers => leadSignOff(passed, { sprint, goal: GOAL, lead: LEAD, at: AT, waivers })
  assert.throws(() => sign(), /sprint-waive team-a1a1a1 sprint-aaaaaa sendback REASON/)
  assert.equal(sign(waiverFor(sprint, TEAM, 'sendback')).board.goals[GOAL].state, 'done')
  assert.throws(() => sign(waiverFor(sprint, JUDGE_TEAM, 'sendback')), /open send-back/)
  assert.throws(() => sign(waiverFor(ELSEWHEN, TEAM, 'sendback')), /open send-back/)
  const done = goalDone(passed, { goal: GOAL, by: LEAD, at: AT,
    waivers: waiverFor(sprint, TEAM, 'sendback') })
  assert.equal(done.board.goals[GOAL].state, 'done', 'goal_done passes the waiver on')
})

test('a goal returned from a closed sprint is judged again: old verdicts do not count', () => {
  let state = meet(judgedBoard(), 'planning', { record: PLAN })
  let board = structuredClone(state.board)
  board.handoffs['handoff-c1c1c1'] = {
    payload: { goal: GOAL, kind: 'coder-to-review', from: { agent: DEV, team: TEAM } },
    state: 'done', lead_ok: APPROVED,
  }
  for (const step of ['ready', 'in_progress', 'review', 'qa', 'security']) {
    board = moveGoal(board, { goal: GOAL, state: step, at: AT })
  }
  state = { ...state, board: passedSecurity(board) }
  const who = (team, lead) => ({ team, lead, by: lead, attendees: [lead, BA] })
  const tasks = [{ goal: GOAL, job: 'qa', title: 'x' }]
  const plan = { businessAnalyst: BA, sprintGoal: 'x', goals: [GOAL], tasks }
  const judging = [[JUDGE_TEAM, JUDGE_LEAD], [SEC_TEAM, SEC_LEAD]]
  for (const [team, lead] of judging) {
    state = meet(state, 'planning', { ...who(team, lead), record: plan })
  }
  // The client closes the sprint early: each team's retro under its waiver.
  for (const [team, lead] of [[TEAM, LEAD], ...judging]) {
    const waivers = waiverFor(state.sprint, team, 'meetings')
    state = meet(state, 'retro', { ...who(team, lead), record: { actions: ['x'] }, waivers })
  }
  assert.equal(state.board.sprints[state.sprint].status, 'closed')
  const next = createSprint(state.board, { name: 'Sprint 2', at: AT, mint: () => 'dddddd' })
  const allocation = structuredClone(state.board.allocations[state.sprint])
  let again = addGoal(next.board, { goal: GOAL, sprint: next.id, at: AT })
  again.allocations[next.id] = allocation
  for (const step of ['ready', 'in_progress', 'review', 'qa', 'security']) {
    again = moveGoal(again, { goal: GOAL, state: step, at: AT })
  }
  const sign = b => leadSignOff(b, { sprint: next.id, goal: GOAL, lead: LEAD, at: AT })
  assert.throws(() => sign(again), /no review hand-off to QA/)
  const byAuthor = passedSecurity(again, { signer: DEV })
  assert.throws(() => sign(byAuthor), /must be clear/, 'an author stays an author after a return')
  assert.equal(sign(passedSecurity(again)).board.goals[GOAL].state, 'done')
})

test('every signature item is a valid chain.signature envelope', () => {
  const { board, report } = delivered()
  const scanned = baScan(board, { goal: GOAL, ba: BA, verdict: 'ok', at: AT })
  const approved = clientSignOff(scanned, { ids: [report], at: AT }).board
  const envelopes = Object.values(approved.signatures)
  for (const envelope of envelopes) {
    const checked = validateEnvelope(envelope)
    assert.equal(checked.ok, true, `${envelope.id}: ${checked.errors.join('; ')}`)
  }
  const items = envelopes.map(e => `${e.body.step}:${e.body.verdict}:${e.signer}`)
  for (const item of [
    `peer:ok:${DEV}`, `peer:signed:${DEV}`, `lead:signed:${LEAD}`, `ba:signed:${BA}`,
    `ba_final:signed:${BA}`, 'report:signed:orchestration', `scan:ok:${BA}`,
    'client:ok:client', 'client:signed:client',
  ]) assert.ok(items.includes(item), item)
  const sigs = approved.goals[GOAL].signoffs.map(s => approved.signatures[s.sig].body.step)
  assert.deepEqual(sigs, ['peer', 'lead', 'ba', 'ba_final', 'client'])
  const denied = deny(leadSigned().board, BA, 'Sprint Review: name the key')
  const last = Object.values(denied.signatures).at(-1)
  assert.deepEqual([last.body.verdict, last.body.reason], ['deny', 'Sprint Review: name the key'])
  assert.equal(validateEnvelope(last).ok, true)
})

/** A QA triage hand-off on GOAL (a bug found in discovery), still open. */
function withTriage(board) {
  const next = structuredClone(board)
  next.goals[GOAL].author_agents = [DEV]
  next.handoffs['handoff-b0b0b0'] = {
    payload: {
      goal: GOAL, kind: 'triage', item: 'item-a1a1a1',
      from: { agent: JUDGE_LEAD, team: JUDGE_TEAM }, to: { agent: DEV, team: TEAM },
    },
    state: 'sent',
  }
  return next
}

test('a reported bug is not signed: the BA denies it as a bug fix and the coders hear', () => {
  const state = leadSigned()
  const talk = openThread(state.board, {
    goal: GOAL, item: 'item-a1a1a1', topic: 'bug', agent: JUDGE_LEAD, team: JUDGE_TEAM,
    body: 'Is this a bug?', at: AT,
  })
  assert.equal(step(talk.board, BA, FIRST).board.reports[state.report].state, 'ba_signed')
  const found = ok(withTriage(state.board), BA)
  const fix = found.goals[GOAL].bug_fix
  assert.equal(fix.reason, 'bug fix needed: triage handoff-b0b0b0')
  assert.equal(found.goals[GOAL].state, 'backlog', 'an unfixed bug waits in the backlog')
  assert.equal(found.sprints[state.sprint].goals.includes(GOAL), false)
  assert.equal(found.reports[state.report].state, 'reopened')
  assert.equal(fix.issue_draft.title, `Bug fix needed: ${found.goals[GOAL].title}`)
  assert.deepEqual(unreadThreads(found, DEV).map(t => t.topic), ['bug fix needed'])
  const issue = structuredClone(state.board)
  issue.goals[GOAL].bug_issues = [42]
  assert.equal(ok(issue, BA).goals[GOAL].bug_fix.reason, 'bug fix needed: issue #42')
  issue.goals['goal-777777'] = { kind: 'bug', issue: 42, state: 'done', history: [] }
  assert.equal(ok(issue, BA).goals[GOAL].bug_fix, undefined, 'a fixed issue no longer counts')
  const okThenBug = ok(state.board, BA)
  okThenBug.goals[GOAL].bug_issues = [42]
  const fixNeeded = done(okThenBug, BA, FIRST)
  assert.equal(fixNeeded.bugFixNeeded.reason, 'bug fix needed: issue #42')
  const last = Object.values(fixNeeded.board.signatures).at(-1)
  assert.deepEqual([last.body.step, last.body.verdict], ['ba', 'deny'])
})

test('the BA signs a bug that is a client objective; one found in development is raised first',
  () => {
    const state = leadSigned()
    const bug = structuredClone(state.board)
    bug.goals[GOAL].kind = 'bug'
    const signed = step(bug, BA, { meets: true }).board.goals[GOAL].signoffs.at(-1)
    assert.deepEqual([signed.expectations, signed.demo], [EXPECTED, undefined])
    delete bug.goals[GOAL].objective
    assert.throws(() => step(bug, BA, { meets: true }), /the team lead raises it to the BA first/)
    const raise = (by, reason = 'Found while fixing the parser') => raiseToAnalyst(bug, {
      goal: GOAL, lead: by, reason, at: AT,
    })
    assert.throws(() => raise(DEV), /only agent-a1a1a1, who signed the lead step/)
    assert.throws(() => raise(LEAD, ' '), /says why/)
    const raised = raise(LEAD)
    assert.deepEqual(raised.goals[GOAL].pings.at(-1), { step: 'ba', ba: BA, by: LEAD, at: AT })
    const after = step(raised, BA)
    const sig = Object.values(after.board.signatures).at(-1)
    assert.deepEqual([sig.body.step, sig.body.raised.by], ['ba', LEAD])
    assert.equal(validateEnvelope(sig).ok, true)
  })

test('the BA may sign over a reported bug for a big matter, with the reason on record', () => {
  const state = leadSigned()
  const found = withTriage(state.board)
  const reason = 'The client demo needs it; the triage is cosmetic'
  const peerStep = unverified().board
  assert.throws(() => ok(peerStep, DEV, TEAM, { override: reason }), /only the Business Analyst/)
  const over = step(found, BA, { ...FIRST, override: reason })
  assert.equal(over.bugFixNeeded, undefined)
  const sig = Object.values(over.board.signatures).at(-1)
  assert.deepEqual(sig.body.override, { reason, bugs: ['triage handoff-b0b0b0'] })
  assert.equal(sig.body.verdict, 'signed')
  assert.equal(validateEnvelope(sig).ok, true)
})

/** GOAL at security, peer-verified, with no Review, QA or Security hand-off. */
function unverdicted() {
  const planned = meet(judgedBoard(), 'planning', { record: PLAN })
  let board = planned.board
  for (const step of ['ready', 'in_progress', 'review', 'qa', 'security']) {
    board = moveGoal(board, { goal: GOAL, state: step, at: AT })
  }
  const target = board.goals[GOAL]
  target.signoffs = [{ step: 'peer', by: DEV, at: AT, seq: 0 }]
  target.reviews = [
    { step: 'peer', by: DEV, verdict: 'ok', at: AT },
    { step: 'lead', by: LEAD, verdict: 'ok', at: AT },
  ]
  return { ...planned, board }
}

/** Skipped checks stay skips: no clear hand-off, no pass verdict, roster has none. */
function assertSkipsAreNotPasses(board, goal) {
  const risks = board.goals[goal].risks ?? []
  assert.ok(risks.length > 0)
  for (const risk of risks) {
    assert.equal(risk.who, 'client')
    assert.equal(risk.skipped.some(item => /pass|clear|ok/i.test(item.check)), false)
  }
  for (const envelope of Object.values(board.signatures)) {
    if (envelope.body.risk === undefined) continue
    const checked = validateEnvelope(envelope)
    assert.equal(checked.ok, true, checked.errors.join('; '))
    if (envelope.body.verdict === 'ok') assert.equal(envelope.body.step, 'client')
  }
  const cleared = Object.values(board.handoffs).some(h => h.payload.result === 'clear')
  assert.equal(cleared, false)
}

test('the client can record missing Review, QA and Security checks; the lead can then sign', () => {
  const state = unverdicted()
  const sign = () => leadSignOff(state.board, {
    sprint: state.sprint, goal: GOAL, lead: LEAD, at: AT,
  })
  assert.throws(sign, /no review hand-off to QA/)
  const reason = 'Ship the demo; Review, QA and Security have not handed it on'
  assert.throws(() => clientSignOff(state.board, { goals: [GOAL], at: AT }),
    /a risk override needs a reason/)
  const waived = clientSignOff(state.board, { goals: [GOAL], risk: reason, at: AT })
  assert.equal(waived.risks, 1)
  assert.deepEqual(waived.board.goals[GOAL].risks[0].skipped.map(item => item.check),
    ['review', 'qa', 'security'])
  const done = leadSignOff(waived.board, { sprint: state.sprint, goal: GOAL, lead: LEAD, at: AT })
  const report = done.id
  assert.equal(done.board.goals[GOAL].state, 'done')
  assert.equal(done.board.reports[report].risks[0].reason, reason)
  assert.equal(done.board.goals[GOAL].signoffs.at(-1).risk.who, 'client')
  assertSkipsAreNotPasses(done.board, GOAL)
  const reviewed = meet({ ...state, board: done.board }, 'review', {
    attendees: [LEAD, DEV, BA],
    record: {
      businessAnalyst: BA,
      roster: [{ agent: DEV, goal: GOAL, kind: 'feature' }],
      feedback: [],
    },
  })
  const row = reviewed.board.meetings[reviewed.id].record.roster[0]
  assert.deepEqual(Object.keys(row), ['agent', 'goal', 'kind'])
  assert.equal(JSON.stringify(row).includes('pass'), false)
})

test('push-ok approves an item on its own; only a dependency can hold it back', () => {
  const { board, report } = delivered()
  const approve = b => clientSignOff(b, { ids: [report], at: AT })
  const unrelated = structuredClone(board)
  unrelated.reports['report-999999'] = { goal: NEXT, state: 'denied' }
  assert.equal(approve(unrelated).board.reports[report].state, 'approved')
  const dependent = structuredClone(board)
  dependent.goals[GOAL].depends_on = [NEXT]
  assert.throws(() => approve(dependent), /waits on goal-222222, which is not signed off yet/)
  const deniedDep = structuredClone(unrelated)
  deniedDep.goals[GOAL].depends_on = [NEXT]
  assert.throws(() => approve(deniedDep), /goal-222222, which the client denied/)
  const reason = 'Ship this item; the dependency is still open'
  assert.throws(() => clientSignOff(dependent, { ids: [report], risk: ' ', at: AT }),
    /a risk override needs a reason/)
  const over = clientSignOff(dependent, { ids: [report], risk: reason, at: AT })
  assert.equal(over.board.reports[report].state, 'approved')
  assert.equal(over.board.goals[NEXT].signoffs, undefined)
  assert.equal(over.board.reports[report].risks[0].skipped[0].check, 'dependency')
  assert.equal(over.board.reports[report].risks[0].reason, reason)
  const skipped = Object.values(over.board.signatures).find(e => e.body.verdict === 'skipped')
  assert.equal(skipped.signer, 'client')
  assert.equal(validateEnvelope(skipped).ok, true)
  const clientOk = Object.values(over.board.signatures)
    .find(e => e.body.step === 'client' && e.body.verdict === 'ok')
  assert.equal(clientOk.body.risk.skipped[0].detail.includes(NEXT), true)
  assert.notEqual(over.board.goals[NEXT].signoffs?.at(-1)?.step, 'client')
  const signedDep = structuredClone(dependent)
  signedDep.goals[NEXT].signoffs = [{ step: 'client', by: 'client', at: AT }]
  const approved = approve(signedDep).board
  assert.equal(approved.reports[report].state, 'approved')
  const pushed = recordPush(approved, { ids: [report], by: LEAD, tree: 'a'.repeat(40), at: AT })
  assert.deepEqual([pushed.reports[report].pushed_by, pushed.goals[GOAL].history.at(-1).event],
    [LEAD, 'pushed'])
  assert.throws(() => recordPush(board, { ids: [report], by: LEAD, tree: 'a', at: AT }),
    /is not approved/)
  assert.throws(() => recordMerged(approved, { ids: [report], by: LEAD, at: AT }), /not pushed/)
  pushed.reports[report].merge.side = ['local/item-a1a1a1-agent-c0c0c0-1']
  const merged = recordMerged(pushed, { ids: [report], by: LEAD, at: AT })
  assert.deepEqual(merged.side, ['local/item-a1a1a1-agent-c0c0c0-1'])
  assert.equal(merged.board.reports[report].merged_by, LEAD)
})

test('the Sprint Review roster shows the demoer the BA scheduled', () => {
  const state = leadSigned()
  const first = step(state.board, BA, FIRST).board
  const roster = agent => [{ agent, goal: GOAL, kind: 'feature' }]
  const hold = agent => meet({ ...state, board: first }, 'review', {
    record: { ...EMPTY_REVIEW, roster: roster(agent) },
  })
  assert.throws(() => hold(LEAD), /the BA scheduled agent-c0c0c0 to demo goal-111111/)
  const held = hold(DEV).board
  const record = Object.values(held.meetings).find(m => m.kind === 'review' && m.record).record
  assert.equal(record.roster[0].agent, DEV)
  const row = record.schedule.find(r => r.team === TEAM)
  assert.deepEqual(row.demos, [{ goal: GOAL, kind: 'feature', agent: DEV }])
  assert.ok(row.goals.includes(GOAL) && row.tasks.length > 0)
  assert.deepEqual(teamSchedule(held, { sprint: state.sprint }), record.schedule)
  assert.deepEqual(teamSchedule(held, { sprint: 'sprint-ffffff' }), [])
})

/** A bug DEV raised at the Daily Scrum on GOAL, as the team discussed it. */
const BUG = {
  agent: DEV, title: 'Empty config crashes', behavior: 'parse() throws on {}',
  expected: 'an empty config loads the defaults', goal: GOAL,
  solutions: ['guard in parse()', 'default object in load()'], snippets: ['parse({})'],
}
/** The BA's bug report on BUG for the client. */
const BUG_REPORT = {
  issue: 'parse() throws on an empty config', reason: 'new projects start with {}',
  proposals: ['guard in parse()', 'default object in load()'], files: ['src/parse.js'],
  lines: ['src/parse.js:12-14'], snippets: ['if (!cfg.keys) throw new Error()'],
  explanation: 'An empty config file crashes the app on start.',
  plan: 'Add the guard, then a test that loads {}',
}

test('a bug raised at the Daily Scrum goes to the client, then to the backlog as an issue', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const unsolved = { record: { updates: [UPDATE], bugs: [{ ...BUG, solutions: [] }] } }
  assert.throws(() => meet(planned, 'daily', unsolved), /one possible solution or more/)
  const daily = meet(planned, 'daily', { record: { updates: [UPDATE], bugs: [BUG] } })
  const file = (b, more = {}) => fileBugReport(b, {
    meeting: daily.id, index: 0, ba: BA, report: BUG_REPORT, at: AT, mint: () => 'b00b00', ...more,
  })
  assert.throws(() => file(daily.board, { ba: DEV }), /only team-a1a1a1's Business Analyst/)
  const away = { attendees: [LEAD, DEV], record: { updates: [UPDATE], bugs: [BUG] } }
  const absent = meet(planned, 'daily', away)
  assert.throws(() => file(absent.board, { meeting: absent.id }), /Business Analyst attends/)
  assert.throws(() => file(daily.board, { report: { ...BUG_REPORT, lines: [] } }), /files, lines/)
  const filed = file(daily.board)
  const row = filed.board.reports[filed.id]
  assert.deepEqual([row.state, validateEnvelope(row.envelope).ok], ['bug_to_person', true])
  assert.throws(() => file(filed.board), /reported already/)
  const decide = more => decideBug(filed.board, { id: filed.id, at: AT, ...more })
  assert.equal(decide({ decision: 'fine' }).reports[filed.id].state, 'bug_fine')
  assert.throws(() => decide({ decision: 'fix' }), /picks one proposal/)
  assert.throws(() => decide({ decision: 'fix', proposal: 3 }), /from 1 to 2/)
  const fixed = decide({ decision: 'fix', alternative: 'Warn and load defaults' })
  assert.equal(fixed.reports[filed.id].fix, 'Warn and load defaults')
  const issue = (b, more = {}) => bugIssue(b, {
    id: filed.id, lead: LEAD, goal: 'goal-777777', at: AT, mint: nextHex, ...more,
  })
  assert.throws(() => issue(fixed, { lead: DEV }), /only team-a1a1a1's team lead/)
  const task = { agent: DEV, job: 'coder', description: 'Fix the empty config' }
  const made = issue(fixed, { assign: task })
  const goal = made.board.goals['goal-777777']
  assert.deepEqual([goal.kind, goal.state, goal.sprint, goal.bug_of], ['bug', 'backlog', '', GOAL])
  assert.match(goal.issue_draft.body, /Fix \(client's choice\): Warn and load defaults/)
  assert.equal(made.board.assignments[made.work].agent, DEV)
  assert.equal(made.board.reports[filed.id].state, 'issue_drafted')
  assert.match(goal.issue_draft.body, /^Work item: goal-777777 \(bug\)/)
  assert.equal(issue(busyBoard(fixed, task)).board.goals['goal-777777'].state, 'backlog')
})

/** `board` with DEV holding OPEN_WORK_LIMIT open pieces of work on GOAL. */
function busyBoard(board, task) {
  let busy = board
  while (workInbox(busy, DEV).length < OPEN_WORK_LIMIT) {
    busy = assignWork(busy, { ...task, goal: GOAL, team: TEAM, by: LEAD, at: AT }).board
  }
  return busy
}

test('work past the open-work limit is held for the BA, who may ask the client', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const task = { agent: DEV, job: 'coder', description: 'One more fix' }
  const busy = busyBoard(planned.board, task)
  const extra = assignWork(busy, { ...task, goal: GOAL, team: TEAM, by: LEAD, at: AT })
  assert.equal(extra.held, true)
  assert.equal(workInbox(extra.board, DEV).length, OPEN_WORK_LIMIT, 'the seat does not see it')
  assert.deepEqual(pingsFor(extra.board, { ba: BA }).map(p => [p.work, p.step]),
    [[extra.id, 'load']])
  const decide = (b, more) => decideHeldWork(b, { id: extra.id, ba: BA, at: AT, ...more })
  assert.throws(() => decide(extra.board, { ba: DEV, decision: 'approve' }), /only team-a1a1a1/)
  assert.throws(() => decide(extra.board, { decision: 'decline' }), /decline on held work says/)
  const approved = decide(extra.board, { decision: 'approve' }).board
  assert.equal(approved.assignments[extra.id].state, 'assigned')
  assert.equal(pingsFor(approved, { ba: BA }).length, 0)
  const asked = decide(extra.board, {
    decision: 'ask', reason: 'Both goals are priority 1', mint: () => 'c0ffee',
  })
  assert.equal(asked.board.reports[asked.report].state, 'load_to_person')
  const answer = decision => decideLoad(asked.board, {
    id: asked.report, decision, reason: 'Ship the parser first', at: AT,
  })
  assert.equal(answer('decline').assignments[extra.id].state, 'declined')
  const yes = answer('approve')
  assert.deepEqual([yes.assignments[extra.id].held.decided.by, yes.reports[asked.report].state],
    ['client', 'load_approved'])
})

test('a filed bug issue is titled #<number> <text>, names its work item and is listed', () => {
  const board = structuredClone(meet(sprintBoard(), 'planning', { record: PLAN }).board)
  const sprint = Object.keys(board.sprints)[0]
  board.reports['report-b00b00'] = { kind: 'bug', sprint, team: TEAM }
  board.goals['goal-777777'] = {
    title: 'Empty config crashes', kind: 'bug', state: 'backlog', sprint: '', history: [],
    from_report: 'report-b00b00', bug_of: GOAL,
    issue_draft: { title: 'Empty config crashes', body: 'Work item: goal-777777 (bug)\nx' },
  }
  const record = (b, more = {}) => recordIssue(b, {
    goal: 'goal-777777', lead: LEAD, number: 42, at: AT, ...more,
  })
  assert.throws(() => record(board, { lead: DEV }), /only team-a1a1a1's team lead/)
  assert.throws(() => record(board, { number: 0 }), /positive whole number/)
  assert.throws(() => record(board, { goal: GOAL }), /not a work item of kind bug/)
  const unnamed = structuredClone(board)
  unnamed.goals['goal-777777'].issue_draft.body = 'no hash'
  assert.throws(() => record(unnamed), /names its work item/)
  const filed = record(board)
  const bug = filed.goals['goal-777777']
  assert.deepEqual([bug.title, bug.issue_draft.title, bug.issue],
    ['#42 Empty config crashes', '#42 Empty config crashes', 42])
  assert.deepEqual(filed.goals[GOAL].bug_issues, [42])
  assert.throws(() => record(filed), /already has issue #42/)
  assert.equal(issueTitle(7, '#3 Old text'), '#7 Old text')
  assert.throws(() => issueTitle(7, '#3 '), /description after its number/)
})

test('a done goal is a demo candidate only while its report is with the person', () => {
  let board = addGoal(addGoal(emptyBoard(), { goal: 'goal-000a01', title: 'A', at: AT }),
    { goal: 'goal-000a02', title: 'B', at: AT })
  for (const goal of ['goal-000a01', 'goal-000a02']) {
    Object.assign(board.goals[goal], { sprint: 'sprint-000001', state: 'done' })
  }
  board.reports['report-000a01'] = { goal: 'goal-000a01', state: 'to_person' }
  assert.deepEqual(demoCandidates(board, 'sprint-000001'), ['goal-000a01'])
  assert.deepEqual(demoCandidates(board, 'sprint-000002'), [])
})

test('capacity: once, before planning; planning on a new sprint needs it unless waived', () => {
  const fresh = sprintBoard()
  assert.equal(timebox('capacity', 2), 60, 'four ticks of a two-week sprint')
  const bare = () => meet(fresh, 'planning', { record: PLAN, capacity: false })
  assert.throws(bare, /hold the capacity meeting first.*meetings/)
  const waivers = waiverFor(fresh.sprint, TEAM, 'meetings')
  const waived = meet(fresh, 'planning', { record: PLAN, capacity: false, waivers })
  assert.equal(waived.board.meetings[waived.id].record.commit, undefined, 'no record, no commit')
  const capacity = withCapacity(fresh)
  assert.throws(() => hold(capacity, 'capacity', { attendees: [LEAD, BA] }),
    /already held its capacity meeting/)
  const planned = meet(capacity, 'planning', { record: PLAN })
  assert.throws(() => hold(planned, 'capacity', { attendees: [LEAD, BA] }), /already held/)
})

test('capacity record: computed from the seats, never typed; the BA must attend if named', () => {
  const held = hold(sprintBoard(), 'capacity', {
    attendees: [LEAD, BA], record: { businessAnalyst: BA, capacity_points: 999 },
    seats: [{ agent: LEAD, role: 'lead' }, ...['agent-c1', 'agent-c2', 'agent-c3']
      .map(agent => ({ agent, role: 'coder' }))],
  })
  const record = held.board.meetings[held.id].record
  assert.equal(record.raw_points, 135.5)
  assert.ok(Math.abs(record.capacity_points - 108.4) < 1e-9, 'a typed number is ignored')
  assert.equal(record.f_source, 'placeholder')
  assert.equal(record.velocity, null)
  assert.equal(record.businessAnalyst, BA)
  const absent = { attendees: [LEAD], record: { businessAnalyst: BA } }
  assert.throws(() => hold(sprintBoard(), 'capacity', absent), /must attend/)
  assert.throws(() => hold(sprintBoard(), 'capacity', { attendees: [LEAD], seats: [] }),
    /team's seats/)
})

test('planning stores commit: Pr(fits) against the capacity record, flagged below 85%', () => {
  const planned = meet(sprintBoard(), 'planning', {
    record: { ...PLAN, estimates: [{ goal: GOAL, low: 2, likely: 4, high: 9 }] },
  })
  const { commit } = planned.board.meetings[planned.id].record
  assert.equal(commit.confidence, 0.85)
  assert.equal(commit.below_confidence, false)
  assert.deepEqual(commit.unsized, [])
  const big = { ...PLAN, estimates: [{ goal: GOAL, low: 60, likely: 80, high: 200 }] }
  const heavy = meet(sprintBoard(), 'planning', { record: big })
  assert.equal(heavy.board.meetings[heavy.id].record.commit.below_confidence, true)
  const stray = { ...PLAN, estimates: [{ goal: NEXT, likely: 1 }] }
  assert.throws(() => meet(sprintBoard(), 'planning', { record: stray }), /chosen goals/)
})

test('S-10: a team holds one daily a virtual day, never two on day 1', () => {
  const planned = meet(sprintBoard(), 'planning', { record: PLAN })
  const daily = day => ({ record: { updates: [UPDATE] }, day })
  const first = meet(planned, 'daily', daily(0))
  assert.equal(first.board.meetings[first.id].virtual_day, 0)
  assert.throws(() => meet(first, 'daily', daily(0)), /already held its Daily Scrum/)
  const next = meet(first, 'daily', daily(1))
  assert.equal(next.board.meetings[next.id].state, 'held')
})

test('S-12: planning records the chosen confidence and measures the commitment at it', () => {
  const estimates = [{ goal: GOAL, low: 2, likely: 4, high: 9 }]
  const commitAt = chosen => {
    const record = { ...PLAN, estimates, ...chosen }
    const planned = meet(sprintBoard(), 'planning', { record })
    return planned.board.meetings[planned.id].record.commit
  }
  const [usual, sure] = [commitAt({}), commitAt({ confidence: 0.99 })]
  assert.equal(usual.confidence, 0.85)
  assert.equal(sure.confidence, 0.99)
  assert.ok(sure.max_te < usual.max_te, 'more confidence commits to less')
  for (const confidence of [0.4, 1, '0.9', null]) {
    assert.throws(() => commitAt({ confidence }), /record.confidence is a number from 0.5/)
  }
})

test('a sprint opened before capacity (no calendar) plans without one', () => {
  const old = sprintBoard()
  delete old.board.sprints[old.sprint].calendar
  const planned = meet(old, 'planning', { record: PLAN, capacity: false })
  assert.equal(planned.board.meetings[planned.id].state, 'held')
})
