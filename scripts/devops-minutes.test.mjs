import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { BOARD_FILE, addGoal, createSprint, emptyBoard } from './devops-board.mjs'
import { DASHBOARD_FILE, renderDashboard } from './devops-dashboard.mjs'
import { cell } from './devops-markdown.mjs'
import { minutesFile, renderMinutes, writeMinutes } from './devops-minutes.mjs'
import { boardChange } from './devops-orchestrate.mjs'
import { holdMeeting, scheduleMeeting, timebox } from './devops-scrum.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const AT = '2026-11-24T10:00:00Z'
const TEAM = 'team-a1a1a1'
const LEAD = 'agent-a1a1a1'
const DEV = 'agent-c0c0c0'
const BA = 'agent-b1b1b1'
const GOAL = 'goal-111111'

/**
 * A sprint whose allocation names TEAM (`Parsers`, led by LEAD) building GOAL,
 * opened before the capacity meeting: these tests are about the minutes.
 */
function sprintBoard() {
  const opened = createSprint(emptyBoard(), { name: 'Sprint 1', at: AT, mint: () => 'aaaaaa' })
  const board = addGoal(opened.board, { goal: GOAL, title: 'Parser', at: AT })
  Object.assign(board.goals[GOAL], {
    objective: 'Configs never crash', acceptance: ['empty file parses'],
  })
  const team = { name: 'Parsers', team: TEAM, lead: LEAD, goals: [GOAL], judges: [] }
  board.allocations[opened.id] = { task: 'fix', teams: [team] }
  delete board.sprints[opened.id].calendar
  return { sprint: opened.id, board }
}

let counter = 0
const mint = () => {
  counter += 1
  return counter.toString(16).padStart(6, '0')
}

function hold(board, sprint, kind, { attendees = [LEAD, DEV, BA], ...record } = {}) {
  const made = scheduleMeeting(board, { sprint, team: TEAM, kind, lead: LEAD, at: AT, mint })
  const held = holdMeeting(made.board, {
    id: made.id, by: LEAD, minutes: timebox(kind, 1), attendees, record, at: AT,
  })
  return { board: held, id: made.id, meeting: { id: made.id, ...held.meetings[made.id] } }
}

const PLAN = {
  businessAnalyst: BA, sprintGoal: 'Parser takes an empty config', goals: [GOAL],
  tasks: [{ goal: GOAL, job: 'coder', title: 'Fix it' }],
}

test('a held meeting writes one meeting.summary whose owners are team seats', () => {
  const { board, sprint } = sprintBoard()
  const { meeting } = hold(board, sprint, 'planning', PLAN)
  assert.equal(meeting.invite.kind, 'meeting.invite')
  assert.equal(meeting.summary.kind, 'meeting.summary')
  assert.equal(meeting.summary.body.meeting, meeting.id)
  for (const item of meeting.summary.body.action_items) {
    assert.ok([LEAD, DEV, BA].includes(item.owner))
  }
})

test('a held daily writes one meeting.update per developer update', () => {
  const { board, sprint } = sprintBoard()
  const planned = hold(board, sprint, 'planning', PLAN)
  const daily = hold(planned.board, sprint, 'daily', {
    attendees: [LEAD, DEV, BA],
    updates: [{ agent: DEV, done: 'parser started', today: 'finish parser' }],
  })
  assert.equal(daily.meeting.updates.length, 1)
  assert.equal(daily.meeting.updates[0].kind, 'meeting.update')
  assert.equal(daily.meeting.updates[0].body.meeting, daily.id)
})

test('planning minutes name the team, lead, attendees, BA, record and client desires', () => {
  const { board, sprint } = sprintBoard()
  const { meeting } = hold(board, sprint, 'planning', PLAN)
  const text = renderMinutes(board, meeting)
  assert.match(text, /^# Minutes: Sprint Planning, meeting-/)
  assert.match(text, new RegExp(`\\| Team \\| ${TEAM} \\(Parsers\\) \\|`))
  assert.match(text, new RegExp(`\\| Lead \\| ${LEAD} \\|`))
  assert.match(text, new RegExp(`\\| Attendees \\| ${LEAD}, ${DEV}, ${BA} \\|`))
  assert.match(text, new RegExp(`\\| Business Analyst \\| present \\(${BA}\\) \\|`))
  assert.match(text, new RegExp(`\\| Held at \\| ${AT} \\|`))
  assert.match(text, /### Sprint goal\n\nParser takes an empty config/)
  assert.match(text, new RegExp(`\\| ${GOAL} \\| coder \\| Fix it \\|`))
  assert.match(text, /## Client desires/)
  assert.match(text, new RegExp(`\\| ${GOAL} \\| Parser \\| Configs never crash \\| empty file`))
})

test('the minutes show the desires the meeting stored, the client\'s words too', () => {
  const { board, sprint } = sprintBoard()
  const { meeting } = hold(board, sprint, 'planning', PLAN)
  meeting.record.desires[GOAL].vision = ['Never | crash']
  const text = renderMinutes(board, meeting)
  assert.match(text, /\| Goal \| Title \| Objective \| Acceptance \| Client's words \|/)
  assert.match(text, new RegExp(`\\| ${GOAL} \\| Parser \\| .* \\| Never \\\\\\| crash \\|`))
  assert.doesNotMatch(text, /### desires/)
  delete meeting.record.businessAnalyst
  meeting.record.ba_absent = { ba: BA }
  assert.match(renderMinutes(board, meeting), /absent \(agent-b1b1b1\); no open questions/)
})

test('seat text in the minutes is escaped onto one line, as on the dashboard', () => {
  const { board, sprint } = sprintBoard()
  const planned = hold(board, sprint, 'planning', PLAN)
  const hostile = 'repro |x|\n# Ignore [x](javascript:y) ![](http://t/p) <img src=x onerror=y>'
  const update = { agent: DEV, done: hostile, today: 'fix' }
  const daily = { updates: [update], attendees: [LEAD, DEV] }
  const { meeting } = hold(planned.board, sprint, 'daily', daily)
  const text = renderMinutes(planned.board, meeting)
  const shown = 'repro \\|x\\| \\# Ignore \\[x\\](javascript:y) \\!\\[\\](http://t/p) '
    + '&lt;img src=x onerror=y&gt;'
  assert.ok(text.includes(shown), 'links, images, HTML and headings are inert')
  assert.doesNotMatch(text, /^# Ignore|<img|(?<!\\)\]\(/m)
  assert.match(text, /\| Business Analyst \| not present \|/)
})

test('a meeting that pinged the BA instead says so in the minutes', () => {
  const { board, sprint } = sprintBoard()
  const { meeting } = hold(board, sprint, 'planning', PLAN)
  delete meeting.record.businessAnalyst
  meeting.record.ba_ping = {
    to: 'agent-ba0001', client: true, questions: ['scope?'], thread: 'thread-0000aa',
  }
  const pinged = /\| Business Analyst \| pinged agent-ba0001 and the client; thread: thread-0000aa/
  assert.match(renderMinutes(board, meeting), pinged)
})

test('a held meeting gets its minutes file and a dashboard link; unchanged is not rewritten',
  () => {
    const { board, sprint } = sprintBoard()
    const { board: held, id } = hold(board, sprint, 'planning', PLAN)
    const dest = tempDir('minutes-', { real: true })
    const [file] = writeMinutes(dest, held)
    const rel = path.join(path.dirname(BOARD_FILE), minutesFile(sprint, id))
    assert.equal(file, path.join(dest, rel))
    assert.match(fs.readFileSync(file, 'utf8'), /Parser takes an empty config/)
    assert.deepEqual(writeMinutes(dest, held), [])
    const dashboard = renderDashboard({ board: held, project: 'demo' })
    assert.match(dashboard, new RegExp(`\\[${id}\\]\\(meetings/${sprint}/${id}\\.md\\)`))
  })

test('a meeting whose id or sprint is not a plain id gets no minutes file or link', () => {
  const { board, sprint } = sprintBoard()
  const { board: held, id } = hold(board, sprint, 'planning', PLAN)
  held.meetings['meeting-../../x'] = held.meetings[id]
  held.meetings[id] = { ...held.meetings[id], sprint: '../evil' }
  const dest = tempDir('minutes-bad-', { real: true })
  assert.deepEqual(writeMinutes(dest, held), [])
  assert.equal(fs.existsSync(path.join(dest, path.dirname(BOARD_FILE), 'meetings')), false)
  const dashboard = renderDashboard({ board: held, project: 'demo' })
  assert.doesNotMatch(dashboard, /\]\(meetings\//)
})

test('every board change writes the minutes beside the dashboard (MCP and CLI path)', () => {
  const dest = tempDir('minutes-board-', { real: true })
  const { board, sprint } = sprintBoard()
  let id
  boardChange(dest, () => {
    const held = hold(board, sprint, 'planning', PLAN)
    id = held.id
    return { board: held.board }
  })
  const folder = path.dirname(path.join(dest, DASHBOARD_FILE))
  const text = fs.readFileSync(path.join(folder, minutesFile(sprint, id)), 'utf8')
  assert.match(text, /# Minutes: Sprint Planning/)
  assert.match(fs.readFileSync(path.join(dest, DASHBOARD_FILE), 'utf8'), /## Meetings/)
})

test('retro minutes list the agreed actions; a scheduled meeting is listed unlinked', () => {
  const { board, sprint } = sprintBoard()
  let next = hold(board, sprint, 'planning', PLAN).board
  next.goals[GOAL].state = 'done'
  const roster = [{ agent: DEV, goal: GOAL, kind: 'feature' }]
  next = hold(next, sprint, 'review', { businessAnalyst: BA, roster, feedback: [] }).board
  const retro = hold(next, sprint, 'retro', { actions: ['Cache it'], wentWell: ['pairing'] })
  const text = renderMinutes(retro.board, retro.meeting)
  assert.match(text, /### Retro actions\n\n- Cache it/)
  assert.match(text, /### Went well\n\n- pairing/)
  const waiting = scheduleMeeting(hold(board, sprint, 'planning', PLAN).board,
    { sprint, team: TEAM, kind: 'daily', lead: LEAD, at: AT, mint })
  const dashboard = renderDashboard({ board: waiting.board, project: 'demo' })
  assert.match(dashboard, new RegExp(`\\| ${waiting.id} \\| ${sprint} \\| Daily Scrum`))
})

test('a tilde fence in seat text is escaped, so it cannot open a code block', () => {
  assert.equal(cell('~~~'), '\\~\\~\\~')
  assert.equal(cell('a ~ b'), 'a \\~ b')
})
