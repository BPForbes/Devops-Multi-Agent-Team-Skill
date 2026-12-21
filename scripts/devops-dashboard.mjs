import fs from 'node:fs'
import path from 'node:path'

import { BLOCKERS_FILE, emptyBlockers } from './devops-blockers.mjs'
import { BOARD_FILE, activeGoals, emptyBoard, normalizeBoard } from './devops-board.mjs'
import { goalConfidence } from './devops-brief.mjs'
import { budgetOf } from './devops-budget.mjs'
import { askCount } from './devops-client-asks.mjs'
import { closedItems } from './math-engine/index.mjs'
import { CATALOG_FILE, emptyLedger } from './devops-catalog.mjs'
import { dutyView } from './devops-duty.mjs'
import { jobOfSeat, knownSeats } from './devops-seats.mjs'
import { LOOP_FILE } from './devops-loop.mjs'
import { cell, table } from './devops-markdown.mjs'
import { meetingsSection, writeMinutes } from './devops-minutes.mjs'
import { projectPath, readJson, writeAtomic } from './devops-store.mjs'
import { knownStatusOf } from './devops-status.mjs'
import { sprintAsksAllowed } from './devops-strictness.mjs'
import { openDeadlocks, stalledGoals } from './devops-vision.mjs'

export const DASHBOARD_FILE = path.join(path.dirname(BOARD_FILE), 'DASHBOARD.md')
const FILES_SHOWN = 20
const NOTES_SHOWN = 3

const HASH_SHOWN = 12
const short = hash => (typeof hash === 'string' ? hash.slice(0, HASH_SHOWN) : '-')

/** The files of a work item from the catalog ledger, with each file's hash. */
function filesOf(ledger, work) {
  return ledger?.works?.[work]?.files ?? []
}

/** The derived status, or '-' for a goal whose state is not one the board knows. */
function statusCell(board, id) {
  return knownStatusOf(board, id) ?? '-'
}

function goalsSection(board) {
  const rows = activeGoals(board).map(([id, goal]) => [
    id, goal.title, goal.state, statusCell(board, id), goal.sprint || 'backlog',
    goal.owner ?? '-', goal.priority ?? '-',
  ])
  const headers = ['Goal', 'Title', 'State', 'Status', 'Sprint', 'Owner', 'Priority']
  return `## Goals\n\n${table(headers, rows)}`
}

function visionSection(board) {
  const blocks = activeGoals(board).map(([id, goal]) => {
    const notes = (goal.vision ?? []).slice(-NOTES_SHOWN)
      .map(note => {
        const who = note.by ? `, ${note.by}` : ''
        return `  - ${cell(`[${note.source}${who}, ${note.at ?? '-'}]`)} ${cell(note.text)}`
      })
    const lines = [
      `### ${cell(id)}: ${cell(goal.title)}`,
      `- Objective: ${goal.objective ? cell(goal.objective) : '_not stated_'}`,
      `- Acceptance: ${(goal.acceptance ?? []).length > 0
        ? cell(goal.acceptance.join('; ')) : '_not stated_'}`,
      notes.length > 0 ? '- Vision notes:' : '- Vision notes: _none yet_',
      ...notes,
    ]
    return lines.join('\n')
  })
  return `## Client vision\n\n${blocks.length > 0 ? blocks.join('\n\n') : '_no goals_'}\n\n`
}

function workSection(board, ledger) {
  const blocks = Object.entries(board.assignments ?? {}).map(([id, row]) => {
    const files = filesOf(ledger, id)
    const shown = files.slice(0, FILES_SHOWN)
    const rows = shown.map(file => [file.path, short(file.hash)])
    const more = files.length > shown.length ? `\n_+${files.length - shown.length} more files_` : ''
    return [
      `### ${cell(`${id}: ${row.job} for ${row.goal}`)}`,
      `- Seat: ${cell(`${row.agent} (team ${row.team}), state ${row.state}`)}`,
      `- Description: ${cell(row.description)}`,
      table(['File', 'Hash'], rows) + more,
    ].join('\n')
  })
  return `## Work items and files\n\n${blocks.length > 0 ? blocks.join('\n\n') : '_no work_'}\n\n`
}

const askLine = ({ sprint, used, allowed }) =>
  `Client asks in ${sprint}: ${used} of ${allowed ?? 'no limit'}.\n`

function deadlockSection(board, parked, asks) {
  const open = openDeadlocks(board)
  const rows = open.map(d => [d.id, d.goal, d.team ?? '-', d.state, d.reason])
  const forwarded = Object.values(board.deadlocks ?? {}).filter(d => d.state === 'forwarded')
    .map(d => [d.id, d.goal, d.team ?? '-', 'forwarded', (d.forwarded_to ?? []).join(', ')])
  const asked = Object.entries(board.threads ?? {})
    .filter(([, t]) => t.ask_client === true && t.state === 'open'
      && !(t.messages ?? []).some(m => m.role === 'client'))
    .map(([id, t]) => `- ${cell(`${id} (${t.goal}): ${t.topic}`)}; answer on the thread`)
  const questions = [...open.filter(d => d.state === 'with_client')
    .map(d => `- ${cell(`${d.id} (${d.goal}): ${d.question ?? ''}`)}`), ...asked,
  ...parked.map(b => `- ${cell(`${b.id} (${b.item}): ${b.asked.question}`)}`)]
  const stalled = stalledGoals(board).map(s => `- ${cell(`${s.goal}: ${s.reasons.join('; ')}`)}`)
  return [
    '## Deadlocks and questions\n',
    '### Open\n', table(['Deadlock', 'Goal', 'Team', 'State', 'Reason'], rows),
    '### Waiting for the client\n', ...(asks ? [askLine(asks)] : []),
    questions.length > 0 ? `${questions.join('\n')}\n` : '_none_\n',
    '### Stalled, not yet raised\n', stalled.length > 0 ? `${stalled.join('\n')}\n` : '_none_\n',
    '### Forwarded to members\n',
    table(['Deadlock', 'Goal', 'Team', 'State', 'Members'], forwarded),
  ].join('\n')
}

/** A registered seat with no work yet: its registered job is both its primary and current role. */
function registeredRow(seat) {
  const job = jobOfSeat(seat)
  return [seat.agent, job, job, '-', '-']
}

/** Each seat's roles and loans, registered seats with no work, then the idle seats (dutyView). */
function seatSection(board, known) {
  const duty = dutyView(board, known)
  const loans = new Map(duty.temporary.map(loan => [loan.seat, loan]))
  const rows = duty.roles.map(seat => {
    const loan = loans.get(seat.agent)
    return [
      seat.agent, seat.primary, seat.current, seat.doing ?? '-',
      loan === undefined ? '-' : `${loan.job} on ${loan.goal} (${loan.work})`,
    ]
  })
  const listed = new Set(duty.roles.map(seat => seat.agent))
  const fresh = known.filter(seat => !seat.lead && !listed.has(seat.agent))
  rows.push(...fresh.map(registeredRow))
  const idle = duty.idle.length > 0 ? duty.idle.join(', ') : '_none_'
  const head = ['Seat', 'Primary', 'Current', 'Doing', 'Temporary loan']
  return `## Seats and duty\n\n${table(head, rows)}\nIdle: ${idle}. ${duty.line}.\n\n`
}

/** The BA's log of fired seats: who replaced each and what was handed over; none, no section. */
function firedSection(board) {
  const rows = Object.entries(board.fired ?? {}).map(([seat, f]) => [
    seat, f.role, f.team ?? '-', f.replacement, f.by, f.at, cell(f.reason),
    (f.handed ?? []).map(row => `${row.id} (${row.goal}, ${row.job})`).join(', ') || '-',
  ])
  if (rows.length === 0) return []
  const head = ['Seat', 'Role', 'Team', 'Replaced by', 'Fired by', 'At', 'Reason', 'Handed off']
  return [`## Fired seats\n\n${table(head, rows)}\n`]
}

const CENTS = 100
const toCents = value => Math.round(value * CENTS) / CENTS

/** Each team's logged effort per job: the budgetOf totals of its work rows, summed. */
function effortSection(board) {
  const sums = new Map()
  for (const [id, row] of Object.entries(board.assignments ?? {})) {
    const { totals } = budgetOf(board, id)
    const key = `${row.team}/${row.job}`
    const sum = sums.get(key) ?? { team: row.team, job: row.job, points: 0, hours: 0 }
    sum.points += totals.points
    sum.hours += totals.hours
    sums.set(key, sum)
  }
  const rows = [...sums.values()]
    .sort((a, b) => a.team.localeCompare(b.team) || a.job.localeCompare(b.job))
    .map(sum => [sum.team, sum.job, toCents(sum.points), toCents(sum.hours)])
  return `## Effort by team and role\n\n${table(['Team', 'Role', 'Points', 'Hours'], rows)}\n`
}

const CLOSED_SHOWN = 10
const shown = value => (value === null || value === undefined ? '-' : toCents(value))

/** The newest closed items: actual points beside the estimate, and the z-score. */
function closedSection(board) {
  const items = closedItems(board).slice(-CLOSED_SHOWN)
  if (items.length === 0) return []
  const rows = items.map(item => [
    item.work, item.team, shown(item.estimate?.likely), item.ticks, toCents(item.points),
    shown(item.z),
  ])
  const head = ['Work', 'Team', 'Estimate (points)', 'Actual ticks', 'Actual (points)', 'z']
  return [`## Closed items: actual against estimate\n\n${table(head, rows)}\n`]
}

/** Each sized goal's budget with the confidence it buys; none, no section. */
function confidenceSection(board) {
  const rows = goalConfidence(board).map(row => [
    row.goal, row.te, row.sigma, `${row.budget}${row.set ? '' : ' (suggested)'}`,
    `${row.percent}%`, `${row.floor}%`, `${row.ceiling}%`, row.efficiency,
  ])
  if (rows.length === 0) return []
  const head = ['Goal', 'TE', 'Sigma', 'Budget (points)', 'Confidence', 'Floor', 'Ceiling', 'e(x)']
  return [`## Goal budgets and confidence\n\n${table(head, rows)}\n`]
}

function sprintSection(board, loop) {
  const rows = Object.entries(board.sprints ?? {}).map(([id, sprint]) => [
    id, sprint.name, sprint.status, sprint.weeks ?? '-', (sprint.goals ?? []).length,
  ])
  const next = loop?.pause ? `\nThe sprint loop is paused: ${cell(loop.pause.reason)}.\n` : ''
  return `## Sprints\n\n${table(['Sprint', 'Name', 'Status', 'Weeks', 'Goals'], rows)}${next}\n`
}

/** The dashboard text for the board. */
function registryNote(skipped) {
  if (skipped.length === 0) return ''
  const lines = skipped.map(row => `- ${row.file}: ${row.reason}`)
  return `## Seat registry\n\nThe scan skipped ${skipped.length}:\n\n${lines.join('\n')}\n`
}

function blockerSection(raised) {
  const rows = raised.map(b => [b.id, b.item, b.reason, b.raised ?? '-'])
  return `## Blockers\n\n${table(['Blocker', 'Item', 'Reason', 'Raised'], rows)}`
}

export function renderDashboard({
  board, ledger, loop, project = 'project', known = [], skipped = [], blockers = [], parked = [],
  asks,
}) {
  const note = registryNote(skipped)
  return [
    `# Dashboard: ${cell(project)}\n`,
    'Generated from the board on each change. Do not edit: the board and the client\'s',
    'notes are the source of truth.\n',
    deadlockSection(board, parked, asks),
    '',
    blockerSection(blockers),
    '',
    sprintSection(board, loop),
    meetingsSection(board),
    seatSection(board, known),
    ...firedSection(board),
    effortSection(board),
    ...confidenceSection(board),
    ...closedSection(board),
    ...(note === '' ? [] : [note]),
    goalsSection(board),
    '',
    visionSection(board),
    workSection(board, ledger),
  ].join('\n')
}

/** Rewrites the dashboard of the project at `dest` from what is on disk: the board. */
export function writeDashboard(dest) {
  const board = normalizeBoard(readJson(projectPath(dest, BOARD_FILE), emptyBoard()))
  const ledger = readJson(projectPath(dest, CATALOG_FILE), emptyLedger())
  const loop = readJson(projectPath(dest, LOOP_FILE), undefined)
  const { seats: known, skipped } = knownSeats(dest, board)
  const held = readJson(projectPath(dest, BLOCKERS_FILE), emptyBlockers())
  const blockers = Object.values(held.blockers).filter(b => b.state === 'raised')
  const parked = Object.values(held.blockers).filter(b => b.state === 'parked')
  const asks = loop && askCount({ blockers: held, board, loop }, sprintAsksAllowed(dest))
  const text = renderDashboard({
    board, ledger, loop, project: path.basename(dest), known, skipped, blockers, parked, asks,
  })
  const file = projectPath(dest, DASHBOARD_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  writeAtomic(file, text)
  writeMinutes(dest, board)
  return file
}
