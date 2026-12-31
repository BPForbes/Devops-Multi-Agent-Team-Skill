#!/usr/bin/env node
// The team hooks (orchestrator-design.md 16.33). The board's words stay
// the authority; these only stop a teammate from closing, creating or idling
// past what the board allows. Input it cannot read is allowed (exit 0).
import fs from 'node:fs'

import { teamPlan } from './devops-autopilot.mjs'
import { normalizeBoard } from './devops-board.mjs'
import { dutyPlan, seatFor } from './devops-duty.mjs'
import { liveLends } from './devops-loans.mjs'
import { isMain, parseInput } from './devops-main.mjs'
import { readBoard, readLoop, teamsEnabled } from './devops-orchestrate.mjs'
import { progressOf } from './devops-progress.mjs'
import { doneRefusal } from './devops-scrum.mjs'
import { knownSeats } from './devops-seats.mjs'

export { parseInput }

/** The exit code that keeps the task open, rolls it back or keeps the teammate working. */
const BLOCK = 2
const GOAL_RE = /\bgoal-[0-9a-f]{6}\b/
const WORK_RE = /\bwork-[0-9a-f]{6}\b/
const TEAMMATE_RE = /^([a-z][a-z-]*)-([0-9a-f]{6})$/
const TEAM_TEAMMATE_RE = /^team-([0-9a-f]{6})$/
const TASK_FIELDS = ['task_subject', 'task_description', 'task_id', 'subject', 'description']
const DONE_STATES = new Set(['accepted', 'done'])

/** The first goal and work ids the task's own fields name, flat or under `task`. */
export function idsOf(input) {
  const nested = input.task !== null && typeof input.task === 'object' ? input.task : {}
  const sources = [input, nested]
  const named = sources.flatMap(source => TASK_FIELDS.map(field => source[field]))
  const text = [...named, typeof input.task === 'string' ? input.task : '']
    .filter(value => typeof value === 'string').join('\n')
  return { goal: text.match(GOAL_RE)?.[0], work: text.match(WORK_RE)?.[0] }
}

/** The board's refusal of completing a work row that is not accepted yet. */
function workRefusal(board, work) {
  const row = normalizeBoard(board).assignments[work]
  if (row === undefined || DONE_STATES.has(row.state)) return undefined
  return `${work} is ${row.state}: its seat accepts it before it is done`
}

function onTaskCompleted(state, input) {
  const { goal, work } = idsOf(input)
  if (work !== undefined && normalizeBoard(state.board).assignments[work] !== undefined) {
    return workRefusal(state.board, work)
  }
  if (goal === undefined) return undefined
  return doneRefusal(state.board, goal, { waivers: state.loop?.waivers })
}

/**
 * The team that does the row's work: the one the seat is lent to, else the
 * row's own.
 */
const workingTeam = (board, work, row) =>
  liveLends(board).find(lend => lend.work === work)?.to ?? row.team

function onTaskCreated(state, input) {
  if (!teamsEnabled()) return undefined
  const { work } = idsOf(input)
  const row = work === undefined ? undefined : normalizeBoard(state.board).assignments[work]
  if (row === undefined) return undefined
  const plan = teamPlan(state.board, state.loop, { known: state.known, enabled: true })
  const name = workingTeam(state.board, work, row)
  const team = plan.teammates.find(each => each.team === name)
  if (plan.finished?.some(each => each.team === name)) {
    return `team ${name} is finished: leave ${work} on the board`
  }
  if (team === undefined) {
    return `team ${name} waits past the teammate cap: leave ${work} on the board`
  }
  const seated = (team.seats ?? []).some(seat => seat.role === row.job || seat.agent === row.agent)
  if (seated) return undefined
  return `no seat on ${name} holds ${row.job}: `
    + `leave ${work} on the board until that seat is started`
}

/**
 * The accepted work `team` holds: its members' rows and the rows of seats
 * lent to it.
 */
function heldWork(state, team) {
  const members = new Set((state.known ?? [])
    .filter(entry => (entry.teams ?? [entry.team]).includes(team))
    .map(entry => entry.agent))
  const lentTo = new Map(liveLends(state.board).map(lend => [lend.work, lend.to]))
  const mine = (id, row) => (lentTo.has(id) ? lentTo.get(id) === team : members.has(row.agent))
  return Object.entries(normalizeBoard(state.board).assignments)
    .filter(([id, row]) => row.state === 'accepted' && mine(id, row))
    .map(([id]) => id)
}

function teamIdleRefusal(state, name, team) {
  const open = heldWork(state, team)
  if (open.length > 0) {
    return `${name} still holds accepted work: ${open.join(', ')}; `
      + 'finish it, or hand it back on the board'
  }
  if (progressOf(state.board, team).finished) return undefined
  const members = (state.known ?? [])
    .filter(entry => (entry.teams ?? [entry.team]).includes(team))
  for (const entry of members) {
    const refused = dutyRefusal(state, name, entry.agent)
    if (refused !== undefined) return refused
  }
  return undefined
}

function onTeammateIdle(state, input) {
  const name = String(input.teammate_name ?? '')
  const teamMatch = name.match(TEAM_TEAMMATE_RE)
  if (teamMatch !== null) return teamIdleRefusal(state, name, `team-${teamMatch[1]}`)
  const parts = name.match(TEAMMATE_RE)
  if (parts === null) return undefined
  const [, role, short] = parts
  const seat = seatFor(state.board, { team: `team-${short}`, role, known: state.known })
  const open = Object.entries(normalizeBoard(state.board).assignments)
    .filter(([, row]) => seat !== undefined && row.agent === seat && row.state === 'accepted')
    .map(([id]) => id)
  if (open.length > 0) {
    return `${name} (${seat}) still holds accepted work: ${open.join(', ')}; `
      + 'finish it, or hand it back on the board'
  }
  return dutyRefusal(state, name, seat)
}

/** Keeps an idle seat working while the duty plan has work for it (16.36). */
function dutyRefusal(state, name, seat) {
  if (seat === undefined || state.loop.state === 'satisfied') return undefined
  const duty = dutyPlan(state.board, undefined, { known: state.known })
    .find(row => row.seat === seat)
  if (duty === undefined) return undefined
  return `${name} (${seat}) is idle while ${duty.goal} needs ${duty.job} work: `
    + 'Orchestration lends it (duty_run with assign); take it until the client signs off'
}

const HANDLERS = Object.freeze({
  TaskCompleted: onTaskCompleted, TaskCreated: onTaskCreated, TeammateIdle: onTeammateIdle,
})
const EVENT_ALIAS = Object.freeze({
  subagentStart: 'TaskCreated', SubagentStart: 'TaskCreated',
})

/** The board, the loop and the known seats of the project at `dest`. */
export function projectState(dest) {
  const board = readBoard(dest)
  return { board, loop: readLoop(dest), known: knownSeats(dest, board).seats }
}

/**
 * The reason to block `event` for the hook input `text`, or undefined to
 * allow it. `stateOf(dest)` reads the project; any failure allows.
 */
export function decide(event, text, stateOf = projectState) {
  return answer(HANDLERS, { event, text, stateOf })
}

/**
 * The stop reason of a finished team that holds no accepted work, else
 * undefined.
 */
function finishedStop(state, input) {
  const team = String(input.teammate_name ?? '').match(TEAM_TEAMMATE_RE)?.[0]
  if (team === undefined || heldWork(state, team).length > 0) return undefined
  const { finished, signed, allocated } = progressOf(state.board, team)
  return finished ? `${team} is finished: p_t = 1, the client signed ${signed} of ${allocated} `
    + 'allocated goals' : undefined
}

/**
 * The hook's answer that lets a finished team's teammate stop, or undefined.
 * `continue: false` holds even when another TeammateIdle hook blocks.
 */
export function stopAnswer(event, text, stateOf = projectState) {
  const reason = answer({ TeammateIdle: finishedStop }, { event, text, stateOf })
  return reason === undefined ? undefined : { continue: false, stopReason: reason }
}

/**
 * The answer a permitted Cursor `subagentStart` must print: its permission hooks block on an empty or
 * invalid one. Undefined for the other task hooks, which decide by exit code.
 */
function permitAnswer(text) {
  const event = parseInput(text)?.hook_event_name
  return event === 'subagentStart' ? { permission: 'allow' } : undefined
}

/**
 * What the event's handler says for the hook input; any failure is no
 * answer.
 */
function answer(handlers, { event, text, stateOf }) {
  try {
    const input = parseInput(text)
    const named = event ?? input?.hook_event_name
    const handler = handlers[EVENT_ALIAS[named] ?? named]
    if (input === undefined || handler === undefined) return undefined
    const dest = input.cwd ?? input.workspace_roots?.[0]
      ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd()
    const state = stateOf(dest)
    return state.loop === undefined ? undefined : handler(state, input)
  } catch {
    return undefined
  }
}

/** The hook input on stdin, or nothing when it cannot be read. */
function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

function main(argv) {
  const text = readStdin()
  const reason = decide(argv[2], text)
  if (reason === undefined) {
    const reply = permitAnswer(text) ?? stopAnswer(argv[2], text)
    if (reply !== undefined) process.stdout.write(`${JSON.stringify(reply)}\n`)
    return
  }
  process.stderr.write(`${reason}\n`)
  process.exitCode = BLOCK
}

if (isMain(import.meta.url)) main(process.argv)
