import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { tempDir } from './devops-test-tmp.mjs'
import {
  BOARD_FILE, acceptWork, addGoal, assignWork, completeWork, emptyBoard,
} from './devops-board.mjs'
import { renderDashboard, writeDashboard } from './devops-dashboard.mjs'
import { statusOf } from './devops-status.mjs'
import { TEAM_DIR } from './devops-teams.mjs'
import { temporaryWork } from './devops-duty.mjs'

const AT = '2026-11-27T10:00:00Z'
const G1 = 'goal-000001'
const G2 = 'goal-000002'
const A = 'agent-00000a'
const B = 'agent-00000b'
const TEAM = 'team-00000a'

function seatDid(board, agent, goal) {
  const made = assignWork(board, {
    goal, job: 'researcher', agent, team: TEAM, description: 'work', by: 'orchestration', at: AT,
  })
  const accepted = acceptWork(made.board, { id: made.id, agent, at: AT })
  return completeWork(accepted, { id: made.id, agent, at: AT })
}

test('the dashboard lists seat roles, temporary loans and idle seats', () => {
  let board = [G1, G2].reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }),
    emptyBoard())
  board = seatDid(seatDid(board, A, G1), B, G1)
  const loan = temporaryWork(board, {
    seat: A, job: 'coder', goal: G2, description: 'temp', by: 'orchestration', at: AT,
  })
  const text = renderDashboard({ board: loan.board, project: 'demo' })
  assert.match(text, /## Seats and duty/)
  assert.match(text, new RegExp(`\\| ${A} \\| researcher \\| coder \\| temp \\| coder on ${G2}`))
  assert.match(text, new RegExp(`Idle: ${B}\\. duty: 1 idle, 1 on temporary work`))
})

test('an archived goal is hidden from the dashboard and still on the board', () => {
  let board = [G1, G2].reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }),
    emptyBoard())
  board.goals[G1].archived = true
  const text = renderDashboard({ board, project: 'demo' })
  assert.doesNotMatch(text, new RegExp(`\\| ${G1} \\|`))
  assert.doesNotMatch(text, new RegExp(`### ${G1}:`))
  assert.match(text, new RegExp(`\\| ${G2} \\|`))
  assert.equal(board.goals[G1].title, G1, 'the goal is kept, readable by id')
})

test('a client-signed goal is hidden; a policy close stays until the client signs', () => {
  let board = [G1, G2].reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }),
    emptyBoard())
  board.goals[G1].signoffs = [{ step: 'client' }]
  board.goals[G2].state = 'done'
  board.goals[G2].closed = { by: 'policy' }
  const text = renderDashboard({ board, project: 'demo' })
  assert.doesNotMatch(text, new RegExp(`\\| ${G1} \\|`))
  assert.match(text, new RegExp(`\\| ${G2} \\| ${G2} \\| done \\| closed-pending-on-human-check`))
  assert.equal(statusOf(board, G1), 'closed', 'the hidden goal still answers by id')
})

test('a meeting\'s question to the client is listed as waiting for the client', () => {
  const board = addGoal(emptyBoard(), { goal: G1, title: G1, at: AT })
  const thread = { goal: G1, topic: 'Sprint Planning held without the BA', state: 'open' }
  board.threads = { 'thread-00000a': { ...thread, ask_client: true }, 'thread-00000b': thread }
  const text = renderDashboard({ board, project: 'demo' })
  assert.match(text, /### Waiting for the client\n\n- thread-00000a \(goal-000001\): Sprint/)
  assert.doesNotMatch(text, /thread-00000b/)
  const said = role => ({ agent: role, body: 'x', role })
  board.threads['thread-00000a'].messages = [said('lead'), said('client')]
  const answered = renderDashboard({ board, project: 'demo' })
  assert.match(answered, /### Waiting for the client\n\n_none_/, 'the client answered')
})

test('the goal table shows each goal\'s derived status beside its state', () => {
  const board = addGoal(emptyBoard(), { goal: G1, title: G1, at: AT })
  board.goals[G1].state = 'in_progress'
  const text = renderDashboard({ board, project: 'demo' })
  assert.match(text, /\| Goal \| Title \| State \| Status \| Sprint \| Owner \| Priority \|/)
  assert.match(text, new RegExp(`\\| ${G1} \\| ${G1} \\| in_progress \\| in-development \\|`))
})

test('a goal in a state the board does not know shows no status and still renders', () => {
  const board = addGoal(emptyBoard(), { goal: G1, title: G1, at: AT })
  board.goals[G1].state = 'odd'
  const text = renderDashboard({ board, project: 'demo' })
  assert.match(text, new RegExp(`\\| ${G1} \\| ${G1} \\| odd \\| - \\|`))
})

test('a goal QA sent back shows in-development on the dashboard', () => {
  const board = addGoal(emptyBoard(), { goal: G1, title: G1, at: AT })
  board.goals[G1].state = 'qa'
  for (const [n, kind] of ['coder-to-review', 'review-to-qa', 'triage'].entries()) {
    board.handoffs[`handoff-00000${n}`] = { state: 'sent', payload: { goal: G1, kind } }
  }
  const text = renderDashboard({ board, project: 'demo' })
  assert.match(text, new RegExp(`\\| ${G1} \\| ${G1} \\| qa \\| in-development \\|`))
})

test('the seat section renders with no seats', () => {
  const text = renderDashboard({ board: emptyBoard() })
  assert.match(text, /## Seats and duty\n\n_none_/)
  assert.match(text, /Idle: _none_/)
})

test('the loan column follows the live work row, not a stale marker', () => {
  let board = [G1, G2].reduce((acc, goal) => addGoal(acc, { goal, title: goal, at: AT }),
    emptyBoard())
  board = seatDid(board, A, G1)
  const loan = temporaryWork(board, {
    seat: A, job: 'coder', goal: G2, description: 'temp', by: 'orchestration', at: AT,
  })
  const accepted = acceptWork(loan.board, { id: loan.id, agent: A, at: AT })
  const done = completeWork(accepted, { id: loan.id, agent: A, at: AT })
  const text = renderDashboard({ board: done, project: 'demo' })
  assert.doesNotMatch(text, /coder on goal-000002/)
  assert.match(text, /Idle: agent-00000a/)
})

function projectWith(boards, given = emptyBoard()) {
  const allocations = { 'sprint-000001': { teams: [{ team: TEAM, goals: [] }] } }
  const board = { ...given, allocations }
  const dest = tempDir('dash-', { real: true })
  fs.mkdirSync(path.join(dest, TEAM_DIR), { recursive: true })
  fs.mkdirSync(path.dirname(path.join(dest, BOARD_FILE)), { recursive: true })
  fs.writeFileSync(path.join(dest, BOARD_FILE), JSON.stringify(board))
  for (const [team, members] of Object.entries(boards)) {
    fs.writeFileSync(path.join(dest, TEAM_DIR, `${team}.json`), JSON.stringify({ team, members }))
  }
  return dest
}

test('registered seats with no work are listed as idle in the same table', () => {
  const dest = projectWith({ [TEAM]: [{ agent: B, roles: ['qa'] }] })
  const text = fs.readFileSync(writeDashboard(dest), 'utf8')
  assert.match(text, new RegExp(`\\| ${B} \\| qa \\| qa \\| - \\| - \\|`))
  assert.match(text, new RegExp(`Idle: ${B}\\. duty: 1 idle`))
})

test('an empty team board adds no seat', () => {
  const dest = projectWith({ [TEAM]: [] })
  const text = fs.readFileSync(writeDashboard(dest), 'utf8')
  assert.match(text, /## Seats and duty\n\n_none_/)
})

test('a registered seat that is also on the board is listed once', () => {
  let board = addGoal(emptyBoard(), { goal: G1, title: G1, at: AT })
  board = seatDid(board, A, G1)
  const dest = projectWith({ [TEAM]: [{ agent: A, roles: ['researcher'] }] }, board)
  const text = fs.readFileSync(writeDashboard(dest), 'utf8')
  assert.equal(text.split(`| ${A} |`).length, 2)
})

test('a cell from a team board is escaped like any other', () => {
  const text = renderDashboard({
    board: emptyBoard(), known: [{ agent: 'agent-00000c', roles: ['coder'], teams: [TEAM] }],
  })
  assert.match(text, /\| agent-00000c \| coder \| coder \| - \| - \|/)
  const weird = [{ agent: 'a|b\nc', roles: [], teams: [] }]
  const odd = renderDashboard({ board: emptyBoard(), known: weird })
  assert.match(odd, /\| a\\\|b c \| - \| - \| - \| - \|/)
})

test('a lead on a team board is not listed as an idle registered seat', () => {
  const dest = projectWith({ [TEAM]: [{ agent: B, roles: ['manager', 'coder'] }] })
  const text = fs.readFileSync(writeDashboard(dest), 'utf8')
  assert.doesNotMatch(text, new RegExp(B))
})

test('a forged team file adds no seat to the dashboard', () => {
  const dest = projectWith({ evil: [{ agent: B, roles: ['qa'] }] })
  const text = fs.readFileSync(writeDashboard(dest), 'utf8')
  assert.doesNotMatch(text, new RegExp(B))
})

test('effort is summed per team and role from the logged points and hours', async () => {
  const { logWork } = await import('./devops-budget.mjs')
  const board = addGoal(emptyBoard(), { goal: G1, title: G1, at: AT })
  const rows = [['researcher', A], ['researcher', B], ['coder', A]]
  let next = board
  const ids = []
  for (const [job, agent] of rows) {
    const made = assignWork(next, {
      goal: G1, job, agent, team: TEAM, description: 'w', by: 'orchestration', at: AT,
    })
    next = acceptWork(made.board, { id: made.id, agent, at: AT })
    ids.push(made.id)
  }
  next = logWork(next, { work: ids[0], agent: A, points: 0.1, at: AT })
  next = logWork(next, { work: ids[1], agent: B, points: 0.2, at: AT })
  next = logWork(next, { work: ids[2], agent: A, hours: 1.5, at: AT })
  const text = renderDashboard({ board: next, project: 'demo' })
  assert.match(text, /## Effort by team and role/)
  assert.match(text, new RegExp(`\\| ${TEAM} \\| coder \\| 0 \\| 1\\.5 \\|`))
  assert.match(text, new RegExp(`\\| ${TEAM} \\| researcher \\| 0\\.3 \\| 0 \\|`))
})

test('seat text on the dashboard cannot add headings, links, images or HTML', () => {
  const evil = 'x\n## Waiting for the client\n[go](javascript:y) ![](http://t/p) <img onerror=y>'
  let board = addGoal(emptyBoard(), { goal: G1, title: evil, at: AT })
  Object.assign(board.goals[G1], { objective: evil, acceptance: [evil] })
  board.goals[G1].vision = [{ source: 'lead', by: A, at: AT, text: evil }]
  board = assignWork(board, {
    goal: G1, job: 'coder', agent: A, team: TEAM, description: evil, by: 'orchestration', at: AT,
  }).board
  const text = renderDashboard({ board, project: 'demo' })
  assert.doesNotMatch(text, /^## Waiting/m)
  assert.doesNotMatch(text, /<img|(?<!\\)\]\(|(?<!\\)!\[/)
  assert.match(text, /\\#\\# Waiting for the client \\\[go\\\]\(javascript:y\) \\!\\\[\\\]/)
  assert.match(text, /&lt;img onerror=y&gt;/)
})

test('the dashboard lists the raised blockers with their item and reason', () => {
  const blockers = [{ id: 'blocker-000001', item: 'work-000001', reason: 'the key is missing',
    raised: AT }]
  const text = renderDashboard({ board: emptyBoard(), project: 'demo', blockers })
  assert.match(text, /## Blockers/)
  assert.match(text, /blocker-000001/)
  assert.match(text, /the key is missing/)
})
