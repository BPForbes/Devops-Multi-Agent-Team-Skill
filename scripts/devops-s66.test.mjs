// S-66: each team runs its own meetings, board, work and seats, end to end
// through the server's tools and the orchestrator's words.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { openServer } from '../mcp/mcp-test-client.mjs'
import { TOOLS } from '../mcp/server.mjs'
import {
  GOAL, GOAL_B, GOAL_C, ORCHESTRATION, OTHER_TEAM, SEAT, TEAM, call, makeProject, patchGoal,
  personCall, readBoard, refuses,
} from './devops-acceptance-fixture.mjs'
import { expectedOrder } from './devops-clock-sprint-steps.mjs'
import { CLOCK_FILE, JOINT, indexOf, meetingsOf } from './devops-clock.mjs'
import { boardChange, clockMeetingHeld, readClock } from './devops-orchestrate.mjs'

const TEAMS = [TEAM, OTHER_TEAM]
const LEAD = { [TEAM]: SEAT.lead, [OTHER_TEAM]: SEAT.otherLead }
const CODER = { [TEAM]: SEAT.coder, [OTHER_TEAM]: SEAT.coder3 }
const BUILDS = { [TEAM]: GOAL, [OTHER_TEAM]: GOAL_B }
const AT = '2026-01-01T00:00:00.000Z'
const DAY_TICKS = 32
const MAX_STEPS = 200
const DAILY_TICK = 21
const TEST_MS = 120000
const WAITS = /waits: a meeting is due/

const membersOf = team => [
  { agent: LEAD[team], roles: ['manager'] }, { agent: CODER[team], roles: ['coder'] },
  ...(team === TEAM ? [{ agent: SEAT.coder2, roles: ['coder'] }] : []),
  { agent: SEAT.qa, roles: ['qa'] },
]

const allocationRow = team => ({
  team, lead: LEAD[team], goals: [BUILDS[team]],
  judged_goals: team === OTHER_TEAM ? [GOAL] : [],
})

/** The board with a goal for each team and no work given out yet. */
function split(board) {
  board.allocations[board.goals[GOAL].sprint].teams = TEAMS.map(allocationRow)
  return { board: { ...board, assignments: {}, handoffs: {}, seatRoles: {} } }
}

/** Two teams that build a goal each and share one QA. */
function twoTeams() {
  const { dest } = makeProject()
  boardChange(dest, split)
  const dir = path.join(dest, '.devops', 'teams')
  fs.mkdirSync(dir, { recursive: true })
  for (const team of TEAMS) {
    const file = { team, members: membersOf(team), items: [], refusals: [] }
    fs.writeFileSync(path.join(dir, `${team}.json`), JSON.stringify(file))
  }
  return dest
}

/** Opens a server for Orchestration (unbound) and one bound to each team's lead. */
async function withServers(dest, body) {
  const open = []
  const start = async seat => {
    open.push(await openServer(dest, seat))
    return open.at(-1)
  }
  try {
    const orch = await start()
    const lead = { [TEAM]: await start(SEAT.lead), [OTHER_TEAM]: await start(SEAT.otherLead) }
    await body({ orch, lead })
  } finally {
    for (const server of open) server.close()
  }
}

async function ok(server, name, args) {
  const out = await server.call(name, args)
  assert.equal(out.isError, false, `${name}: ${out.text}`)
  return out.structured
}

/** What each kind of meeting records, held by `team`. */
const RECORD = {
  capacity: () => ({}),
  planning: team => ({
    businessAnalyst: SEAT.ba, sprintGoal: `ship ${BUILDS[team]}`, goals: [BUILDS[team]],
    tasks: [{ goal: BUILDS[team], job: 'coder', title: 'build it' }],
  }),
  daily: team => ({
    updates: [{ agent: LEAD[team], done: 'planned', today: 'build' }],
    decisions: ['carry on'], action_items: [{ owner: LEAD[team], text: 'look at the board' }],
  }),
  refinement: () => ({
    businessAnalyst: SEAT.ba, items: [{ goal: GOAL_C, points: 3, priority: 1 }],
  }),
  review: () => ({
    businessAnalyst: SEAT.ba, attendance: [SEAT.lead, SEAT.otherLead, SEAT.ba],
    roster: [[GOAL, SEAT.coder], [GOAL_B, SEAT.coder3]]
      .map(([goal, agent]) => ({ goal, agent, kind: 'bug' })),
  }),
  retro: () => ({ actions: ['smaller goals'] }),
}

/** The team's lead books and holds the due meeting `m`; returns the board meeting's id. */
async function holdDue(dest, lead, m) {
  const team = m.team === JOINT ? TEAM : m.team
  const finished = m.kind === 'review' ? [GOAL, GOAL_B] : []
  for (const goal of finished) patchGoal(dest, goal, { state: 'done' })
  const caller = LEAD[team]
  const sprint = Object.keys(readBoard(dest).allocations)[0]
  const { id } = await ok(lead[team], 'meeting_schedule', { caller, sprint, team, kind: m.kind })
  const held = await ok(lead[team], 'meeting_hold', {
    caller, id, minutes: 15, attendees: [caller, SEAT.ba], record: RECORD[m.kind](team),
  })
  assert.equal(held.clockMeeting, m.id, 'holding it marks that team\'s own clock meeting')
  return id
}

/** Holds every meeting as it comes due; returns the clock rows and board ids in order. */
async function runSprint(dest, { orch, lead }) {
  const order = []
  const wanted = expectedOrder(TEAMS).length
  await ok(orch, 'clock_advance', { ticks: 1 })
  for (let step = 0; step < MAX_STEPS && order.length < wanted; step += 1) {
    const { due } = await ok(orch, 'clock_status', {})
    for (const m of due) order.push({ m, id: await holdDue(dest, lead, m) })
    if (due.length === 0) await ok(orch, 'clock_advance', { ticks: DAY_TICKS })
  }
  return order
}

test('S-66: each lead books and holds its own team\'s meetings at the scheduled ticks',
  { timeout: TEST_MS }, async () => {
  const dest = twoTeams()
  await withServers(dest, async servers => {
    const order = await runSprint(dest, servers)
    assert.deepEqual(order.map(({ m }) => `d${m.day}t${m.tick}:${m.kind}:${m.team}`),
      expectedOrder(TEAMS))
    const board = readBoard(dest)
    for (const { m, id } of order) {
      const { state, lead, team, summary } = board.meetings[id]
      assert.deepEqual([state, lead], ['held', LEAD[team]], `${m.kind} of ${team}`)
      assert.equal(summary.kind, 'meeting.summary')
      for (const item of summary.body.action_items) assert.equal(item.owner, LEAD[team])
    }
    const [sprint] = Object.values(board.sprints)
    assert.equal(sprint.status, 'closed', 'the last team\'s retro closes the sprint')
  })
})

test('S-66: the BA and the QA sit in one team\'s daily; the other lead forwards its notes',
  async () => {
  const dest = twoTeams()
  await withServers(dest, async ({ orch, lead }) => {
    await ok(orch, 'clock_advance', { ticks: 1 })
    for (const kind of ['capacity', 'planning']) {
      for (const team of TEAMS) await holdBoard(lead[team], { dest, team, kind })
    }
    const { schedule } = await ok(orch, 'schedule_status', {})
    const dailies = schedule.filter(row => row.kind === 'daily')
    for (const day of new Set(dailies.map(row => row.day))) {
      const rows = dailies.filter(row => row.day === day)
      for (const seat of [SEAT.ba, SEAT.qa]) {
        assert.equal(rows.filter(row => row.users.includes(seat)).length, 1, `${seat} day ${day}`)
      }
      const owing = rows.filter(row => row.forward !== undefined)
      assert.ok(owing.length > 0, 'a team the BA or QA missed owes its notes')
      for (const row of owing) assert.equal(row.forward.by, LEAD[row.teams[0]])
    }
  })
})

/** Holds a board meeting of `team` ahead of its tick (planning and capacity may be early). */
async function holdBoard(server, { dest, team, kind }) {
  const caller = LEAD[team]
  const sprint = Object.keys(readBoard(dest).allocations)[0]
  const { id } = await ok(server, 'meeting_schedule', { caller, sprint, team, kind })
  await ok(server, 'meeting_hold', {
    caller, id, minutes: 15, attendees: [caller, SEAT.ba], record: RECORD[kind](team),
  })
}

test('S-66: an action item owned by a seat of another team is refused', async () => {
  const dest = twoTeams()
  await withServers(dest, async ({ lead }) => {
    const server = lead[TEAM]
    for (const kind of ['capacity', 'planning']) await holdBoard(server, { dest, team: TEAM, kind })
    const caller = SEAT.lead
    const sprint = Object.keys(readBoard(dest).allocations)[0]
    const booking = { caller, sprint, team: TEAM, kind: 'daily' }
    const { id } = await ok(server, 'meeting_schedule', booking)
    const record = {
      ...RECORD.daily(TEAM), action_items: [{ owner: SEAT.coder3, text: 'not ours' }],
    }
    const out = await server.call('meeting_hold', {
      caller, id, minutes: 15, attendees: [caller], record,
    })
    assert.match(out.text, /agent-100004 is not a seat of this team/)
    assert.equal(readBoard(dest).meetings[id].state, 'scheduled', 'nothing was held')
  })
})

/** The clock at the first daily, with every earlier meeting waived. */
function atFirstDaily(dest) {
  call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  const state = readClock(dest)
  state.now = indexOf({ sprint: 1, day: 1, tick: DAILY_TICK })
  for (const m of meetingsOf(state, TEAMS).filter(row => row.start < state.now)) {
    state.waived[m.id] = { by: 'client', reason: 'test', at: AT }
  }
  fs.writeFileSync(path.join(dest, CLOCK_FILE), JSON.stringify(state))
}

/** Marks `team`'s daily held, as meeting_hold leaves the board. */
function dailyHeld(dest, team) {
  const id = `meeting-${team.slice(-6)}`
  boardChange(dest, board => {
    board.meetings = { ...board.meetings,
      [id]: { kind: 'daily', team, lead: LEAD[team], state: 'held' } }
    return { board }
  })
  assert.notEqual(clockMeetingHeld(dest, id), undefined)
}

/** One piece of coder work for each team's coder; returns the ids by team. */
async function coderWork(orch) {
  const work = {}
  for (const team of TEAMS) {
    const given = await ok(orch, 'work_assign', {
      goal: BUILDS[team], job: 'coder', agent: CODER[team], team, description: 'build it',
    })
    work[team] = given.id
  }
  return work
}

test('S-66: a due daily holds its own team\'s seats and no other team\'s', async () => {
  const dest = twoTeams()
  await withServers(dest, async ({ orch }) => {
    const work = await coderWork(orch)
    atFirstDaily(dest)
    dailyHeld(dest, TEAM)
    const accept = team => orch.call('work_accept', { id: work[team], agent: CODER[team] })
    assert.match((await accept(OTHER_TEAM)).text, WAITS, 'its own daily is still due')
    const free = await accept(TEAM)
    assert.equal(free.isError, false, `the other team's daily does not hold it: ${free.text}`)
    refuses(() => call(dest, 'hours', CODER[OTHER_TEAM], { work: work[OTHER_TEAM], hours: 1 }),
      WAITS)
    call(dest, 'hours', CODER[TEAM], { work: work[TEAM], hours: 1 })
    const report = { work: work[TEAM], ticks: 2 }
    assert.equal(call(dest, 'clock-report', CODER[TEAM], report).recorded, 2)
    const stop = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 }).stop
    assert.equal(stop.kind, 'meeting', 'the shared clock still waits for every team\'s daily')
  })
})

test('S-66: a held daily brings only its own team to the present', async () => {
  const dest = twoTeams()
  await withServers(dest, async ({ orch }) => {
    await coderWork(orch)
    atFirstDaily(dest)
    dailyHeld(dest, TEAM)
    personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test' })
    const out = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
    assert.deepEqual([out.stop.kind, out.stop.seats], ['waiting', [CODER[OTHER_TEAM]]],
      'a team with no meeting then still logs its tick')
  })
})

test('S-66: work_assign gives work by role to the freest seat of the lead\'s team', async () => {
  const dest = twoTeams()
  await withServers(dest, async ({ lead }) => {
    const ask = { goal: GOAL, job: 'coder', team: TEAM, description: 'build it' }
    const first = await ok(lead[TEAM], 'work_assign', ask)
    const second = await ok(lead[TEAM], 'work_assign', ask)
    assert.deepEqual([first.agent, second.agent], [SEAT.coder, SEAT.coder2])
    const row = readBoard(dest).assignments[second.id]
    assert.deepEqual([row.agent, row.assigned_by], [SEAT.coder2, SEAT.lead])
    const none = await lead[TEAM].call('work_assign', { ...ask, job: 'security' })
    assert.match(none.text, /no seat on team-000001 holds security/)
    const foreign = await lead[TEAM].call('work_assign', { ...ask, team: OTHER_TEAM })
    assert.equal(foreign.isError, true, 'a lead assigns on its own team only')
  })
})

test('S-66: a lead runs its own team board and not the other team\'s', async () => {
  const dest = twoTeams()
  fs.rmSync(path.join(dest, '.devops', 'teams', `${TEAM}.json`))
  await withServers(dest, async ({ lead }) => {
    const mine = { team: TEAM, caller: SEAT.lead }
    const members = [{ agent: SEAT.lead, roles: ['manager', 'assignee'] }]
    await ok(lead[TEAM], 'team_board_open', { ...mine, members })
    const item = { item: 'item-0000a1', goal: GOAL, job: 'coder', acceptance: ['ok'], points: 2 }
    await ok(lead[TEAM], 'team_item_add', { ...mine, ...item })
    const foreign = await lead[OTHER_TEAM].call('team_item_add', {
      team: TEAM, caller: SEAT.otherLead, ...item, item: 'item-0000a2',
    })
    assert.equal(foreign.isError, true)
    const file = path.join(dest, '.devops', 'teams', `${TEAM}.json`)
    const { items } = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.equal(items.length, 1)
  })
})

const coderRows = dest => Object.values(readBoard(dest).assignments)
  .filter(row => row.job === 'coder').map(row => [row.agent, row.goal])

test('S-66: idle seats help another team only once their own team\'s work is done', () => {
  const dest = twoTeams()
  for (const goal of [GOAL, GOAL_B]) patchGoal(dest, goal, { state: 'in_progress' })
  boardChange(dest, board => ({
    board: { ...board, fired: { [SEAT.coder3]: { at: AT } } },
  }))
  call(dest, 'duty', ORCHESTRATION, { assign: true })
  assert.deepEqual(coderRows(dest), [[SEAT.coder, GOAL]],
    'the second coder has nothing to take, and its team is not done: it stays')
  boardChange(dest, board => ({ board: { ...board, assignments: {}, seatRoles: {} } }))
  patchGoal(dest, GOAL, { state: 'done' })
  call(dest, 'duty', ORCHESTRATION, { assign: true })
  assert.deepEqual(coderRows(dest), [[SEAT.coder, GOAL_B]], 'the finished team helps')
})

test('work_assign and reassign refuse a seat whose own team has work left', async () => {
  const dest = twoTeams()
  for (const goal of [GOAL, GOAL_B]) patchGoal(dest, goal, { state: 'in_progress' })
  const first = /does the work of team-000001 first/
  await withServers(dest, async ({ orch, lead }) => {
    const own = { goal: GOAL, job: 'coder', team: TEAM, description: 'build it' }
    await ok(lead[TEAM], 'work_assign', { ...own, agent: SEAT.coder2 })
    const other = { ...own, goal: GOAL_B, team: OTHER_TEAM }
    const refused = await orch.call('work_assign', { ...other, agent: SEAT.coder2 })
    assert.equal(refused.isError, true)
    assert.match(refused.text, first)
    const { id } = await ok(orch, 'work_assign', { ...other, agent: SEAT.coder3 })
    const move = { work: id, agents: [SEAT.coder2], reason: 'help' }
    assert.throws(() => call(dest, 'reassign', SEAT.otherLead, move), first)
    assert.equal(readBoard(dest).assignments[id].agent, SEAT.coder3)
  })
})

test('S-66: a stalled seat is replaced on its own team, in its own role', () => {
  const dest = twoTeams()
  call(dest, 'clock-advance', ORCHESTRATION, { ticks: 1 })
  boardChange(dest, board => {
    for (const team of TEAMS) {
      board.assignments[`work-${team.slice(-6)}`] = {
        goal: BUILDS[team], job: 'coder', agent: CODER[team], team, description: 'build',
        state: 'accepted', assigned_by: ORCHESTRATION, assigned_at: AT,
      }
    }
    return { board }
  })
  atFirstDaily(dest)
  personCall(dest, 'clock-waive', { meeting: 'due', reason: 'test' })
  call(dest, 'clock-report', CODER[TEAM], { work: `work-${TEAM.slice(-6)}`, ticks: 1 })
  call(dest, 'clock-report', CODER[OTHER_TEAM], { idle: true, ticks: 3 })
  call(dest, 'clock-advance', ORCHESTRATION, { ticks: 3 })
  call(dest, 'clock-report', CODER[OTHER_TEAM], { idle: true, ticks: 3 })
  const { fired } = call(dest, 'clock-advance', ORCHESTRATION, { ticks: 3 })
  assert.deepEqual(fired.map(row => [row.seat, row.team, row.role]), [[SEAT.coder, TEAM, 'coder']])
  const file = path.join(dest, '.devops', 'teams', `${TEAM}.json`)
  const members = JSON.parse(fs.readFileSync(file, 'utf8')).members.map(row => row.agent)
  assert.ok(members.includes(fired[0].replacement) && !members.includes(SEAT.coder))
})

test('S-66: the dictionary reads built and judged goals and the seats of the team', async () => {
  const dest = twoTeams()
  await withServers(dest, async ({ orch }) => {
    const look = async args => (await ok(orch, 'dictionary_lookup', {
      text: 'I am stuck', ...args,
    })).matches[0]
    const judged = await look({ team: OTHER_TEAM, item: GOAL, seat: SEAT.qa })
    assert.equal(judged.tool, 'blocker_note', 'a goal the team judges is in its allocation')
    assert.deepEqual([judged.context.team, judged.context.job], [OTHER_TEAM, 'qa'])
    const outside = await look({ team: TEAM, item: GOAL_B, seat: SEAT.coder })
    assert.equal(outside.tool, null, 'the other team\'s goal is outside')
    const stranger = await look({ team: TEAM, item: GOAL, seat: SEAT.coder3 })
    assert.equal(stranger.tool, null, 'the other team\'s seat is outside')
    const analyst = await look({ team: TEAM, item: GOAL, seat: SEAT.ba })
    assert.equal(analyst.tool, 'blocker_note', 'the floating BA is in every team\'s scope')
  })
})

test('S-66: the teammate\'s spawn brief tells it to run all of this, with real tools', () => {
  const dest = twoTeams()
  const sprint = Object.keys(readBoard(dest).allocations)[0]
  const loop = { state: 'running', sprints: [sprint], ba: SEAT.ba, client: null, reports: {} }
  fs.writeFileSync(path.join(dest, '.devops', 'loop.json'), JSON.stringify(loop))
  const before = process.env.DEVOPS_AGENT_TEAMS
  process.env.DEVOPS_AGENT_TEAMS = '1'
  let team
  try {
    team = call(dest, 'loop-status', ORCHESTRATION).team
  } finally {
    if (before === undefined) delete process.env.DEVOPS_AGENT_TEAMS
    else process.env.DEVOPS_AGENT_TEAMS = before
  }
  assert.deepEqual(team.teammates.map(row => row.team), TEAMS)
  const { prompt } = team.teammates[0]
  const wanted = ['meeting_brief', 'meeting_schedule', 'meeting_hold', 'schedule_forward',
    'team_board_open', 'team_item_add', 'team_item_move', 'team_item_signoff', 'work_assign',
    'dictionary_lookup']
  const tools = new Set(TOOLS.map(tool => tool.name))
  for (const name of wanted) {
    assert.ok(prompt.includes(name), `the brief names ${name}`)
    assert.ok(tools.has(name), `${name} is a tool`)
  }
  assert.match(prompt, /the Orchestrator does not hold them for you/)
  assert.match(prompt, /only when your team's entire work is done/)
})
