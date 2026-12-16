// The presence job (S-59): every planned seat is present, every idle seat has
// work, and the loop ends only when main holds the pushed work and the client
// signs. Pure rules over the board; the only git it touches is a read.
import { execFileSync } from 'node:child_process'

import { INTEGRATION_BASE } from './devops-closure.mjs'
import { applyDuty, idleSeats, needTeam, openNeeds, roleOf, seatTeam } from './devops-duty.mjs'
import { fireStalled, reissueSeat } from './devops-fire.mjs'
import { normalizeBoard } from './devops-board.mjs'
import { vacancies } from './devops-staffing.mjs'

/** The order an idle seat looks for work in; the first rung that applies is taken. */
export const IDLE_ORDER = Object.freeze(['own-team', 'busiest-team', 'side-work', 'new-role'])
const ANALYST = 'business-analyst'
const BA_NOTE = "a missing business-analyst is the person's word"

const loadOf = (free, team) => free.filter(task => task.team === team).length
const busiestFirst = free => [...free].sort((a, b) =>
  loadOf(free, b.team) - loadOf(free, a.team) || a.id.localeCompare(b.id))

/** Each rung returns the move it makes for `seat`, or undefined when it does not apply. */
const RUNGS = Object.freeze({
  'own-team': (seat, { free }) => {
    const task = free.find(t => t.team === seat.team && t.role === seat.role)
    return task && { task, team: task.team }
  },
  'busiest-team': (seat, { free }) => {
    const task = busiestFirst(free.filter(t => t.team !== seat.team && t.role === seat.role))[0]
    return task && { task, team: task.team }
  },
  'side-work': (seat, ctx) => (ctx.side > 0 ? { task: null, team: seat.team } : undefined),
  'new-role': (seat, { free, reassignRoles }) => {
    const task = reassignRoles ? busiestFirst(free)[0] : undefined
    return task && { task, team: task.team, role: task.role }
  },
})

/** The first rung in IDLE_ORDER that gives `seat` work: its move, else undefined. */
function rungFor(seat, ctx) {
  for (const rung of IDLE_ORDER) {
    const move = RUNGS[rung](seat, ctx)
    if (move !== undefined) return { seat: seat.id, rung, ...move }
  }
  return undefined
}

/**
 * Gives each idle seat the first rung that applies. `seats` are
 * `{ id, team, role }`, `tasks` the unowned `{ id, team, role }`; `sideWork`
 * counts refinement, spike and documentation items left. Seats go in id order.
 */
export function idleLadder({ seats, tasks, sideWork = 0, reassignRoles = true }) {
  const ctx = { free: [...tasks], side: sideWork, reassignRoles }
  const moves = []
  const idle = []
  for (const seat of [...seats].sort((a, b) => a.id.localeCompare(b.id))) {
    const move = rungFor(seat, ctx)
    if (move === undefined) idle.push(seat.id)
    else moves.push(move)
    if (move?.task) ctx.free = ctx.free.filter(task => task !== move.task)
    if (move?.rung === 'side-work') ctx.side -= 1
  }
  return { moves, idle }
}

/** The idle seats and the unowned work on the board, in the ladder's shape. */
export function ladderInput(board, known = []) {
  const seats = idleSeats(board, known).map(id => ({
    id, team: seatTeam(board, id, known), role: roleOf(board, id, known),
  })).filter(seat => seat.role !== undefined)
  const tasks = openNeeds(board, Object.keys(board.goals ?? {})).map(entry => ({
    id: `${entry.goal}/${entry.job}`, goal: entry.goal, job: entry.job,
    role: entry.job, team: needTeam(board, entry),
  }))
  return { seats, tasks }
}

/** Re-issues each vacancy under a new hash; a missing BA is raised to the person instead. */
function reissueVacancies(board, { plan, live, at, mint }) {
  const out = { board, reissued: [], raised: [] }
  for (const gap of vacancies(board, plan, live)) {
    if (gap.primary === ANALYST) {
      out.raised.push({ seat: gap.holder, note: BA_NOTE })
      continue
    }
    const made = reissueSeat(out.board, {
      seat: gap.holder, role: gap.primary, team: gap.team, at, mint,
    })
    out.board = made.board
    out.reissued.push({ ...made.fired, brief: made.brief })
  }
  return out
}

const noteOf = move => {
  const what = move.task === null ? 'side work' : `${move.task.id} on ${move.team}`
  return `seat ${move.seat} took ${what} (${move.rung})`
}

/** Applies the ladder's moves that name a task as temporary work; side work stays a log line. */
function applyMoves(board, moves, { at, mint, known }) {
  const plan = moves.filter(move => move.task !== null).map(({ seat, task }) => ({
    seat, goal: task.goal, job: task.job, description: `Presence: ${task.job} on ${task.goal}`,
  }))
  const done = applyDuty(board, plan, { at, mint, known })
  const failed = new Set(done.skipped.map(row => row.seat))
  return { ...done, moves: moves.filter(move => !failed.has(move.seat)) }
}

/**
 * One presence tick: fires the seats past their lease (`delayed`, from the
 * clock), re-issues every planned seat that is missing, then gives every idle
 * seat work in IDLE_ORDER. Returns the board, the hashes changed and the log
 * lines the Business Analyst keeps. It never pushes or merges.
 */
export function presenceStep(given, ctx) {
  const { plan, live, at, mint, known = [], loopBa, delayed = [] } = ctx
  const stalled = fireStalled(normalizeBoard(given), { delayed, at, known, loopBa, mint })
  const gaps = plan == null ? { board: stalled.board, reissued: [], raised: [] }
    : reissueVacancies(stalled.board, { plan, live, at, mint })
  const { seats, tasks } = ladderInput(gaps.board, known)
  const { sideWork, reassignRoles } = ctx
  const ladder = idleLadder({ seats, tasks, sideWork, reassignRoles })
  const applied = applyMoves(gaps.board, ladder.moves, { at, mint, known })
  const log = [
    ...stalled.fired.map(row => `seat ${row.seat} fired at its lease limit; `
      + `${row.replacement} replaces it`),
    ...gaps.reissued.map(row => `seat ${row.seat} re-issued as ${row.replacement} (${row.role})`),
    ...applied.moves.map(noteOf),
  ].map(note => ({ note }))
  return {
    board: applied.board, fired: stalled.fired, reissued: gaps.reissued,
    raised: [...stalled.raised, ...gaps.raised], skipped: [...stalled.skipped, ...applied.skipped],
    moves: applied.moves, idle: ladder.idle, log,
  }
}

const READ_ONLY = new Set(['log', 'rev-parse', 'merge-base', 'cat-file'])

/** Runs a read-only git command; any other subcommand is refused, so the loop never writes. */
export function gitRead(root, args) {
  if (!READ_ONLY.has(args[0])) throw new Error(`the loop only reads git state, not ${args[0]}`)
  const stdio = ['ignore', 'pipe', 'ignore']
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio })
}

/** The trees on `base`, or undefined when it cannot be read (no fetch is made here). */
export function mainTrees(root, { base = INTEGRATION_BASE, git = gitRead } = {}) {
  try {
    return new Set(git(root, ['log', '--format=%T', base, '--']).split('\n').filter(Boolean))
  } catch {
    return undefined
  }
}

/** The reports whose pushed tree main does not hold; all of them when main cannot be read. */
export function headsMissing(board, trees) {
  return Object.entries(board.reports ?? {})
    .filter(([, report]) => report.pushed_tree !== undefined)
    .filter(([, report]) => trees === undefined || !trees.has(report.pushed_tree))
    .map(([id]) => id)
}

const OPEN_STATES = new Set(['assigned', 'accepted', 'held'])

/**
 * The open goals of the lowest priority number (the highest order) and their
 * open work. Nothing is open once every goal is done and no work row is open.
 */
export function openTop(board) {
  const open = Object.entries(board.goals ?? {}).filter(([, goal]) => goal.state !== 'done')
  const rank = ([, goal]) => goal.priority ?? Infinity
  const top = Math.min(...open.map(rank))
  const goals = open.filter(entry => rank(entry) === top).map(([id]) => id)
  const work = Object.entries(board.assignments ?? {})
    .filter(([, row]) => OPEN_STATES.has(row.state)).map(([id]) => id)
  return { goals: open.length === 0 ? [] : goals, work }
}

/**
 * Whether the loop may end: the highest-order work is done, main holds every
 * pushed head, and the client signed. `blockers` names what is left.
 */
export function loopDone({ tasksDone, missingHeads, signed }) {
  const blockers = [
    ...(tasksDone ? [] : ['tasks-open']),
    ...(missingHeads.length === 0 ? [] : ['main-missing-head']),
    ...(signed ? [] : ['client-sign-off']),
  ]
  return { done: blockers.length === 0, blockers }
}
