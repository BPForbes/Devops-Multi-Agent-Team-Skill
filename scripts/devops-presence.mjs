// The presence job (S-59): every planned seat is present, every idle seat has
// work, and the loop ends only when main holds the pushed work and the client
// signs. Pure rules over the board; the only git it touches is a read.
import { INTEGRATION_BASE, readGit, treesOn } from './devops-closure.mjs'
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
function reissueVacancies(board, { plan, live, at, mint, loopBa }) {
  const out = { board, reissued: [], raised: [], skipped: [] }
  for (const gap of vacancies(board, plan, live)) {
    if (gap.primary === ANALYST) {
      out.raised.push({ seat: gap.holder, note: BA_NOTE })
      continue
    }
    try {
      const made = reissueSeat(out.board, {
        seat: gap.holder, role: gap.primary, team: gap.team, at, mint, loopBa,
      })
      out.board = made.board
      out.reissued.push({ ...made.fired, handed: made.work, brief: made.brief })
    } catch (error) {
      out.skipped.push({ seat: gap.holder, reason: error.message })
    }
  }
  return out
}

export const moveNote = move => {
  if (move.task === null) return `seat ${move.seat} took side work (${move.rung})`
  const what = `${move.task.id} on ${move.team}`
  if (move.role === undefined) return `seat ${move.seat} took ${what} (${move.rung})`
  return `seat ${move.seat} lent as ${move.role} to ${what}: a temporary loan, role unchanged`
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

/** The team and the handed-off work a log line names. */
const placeOf = row => ` [team ${row.team ?? 'none'}; handed off: `
  + `${row.handed?.length > 0 ? row.handed.map(item => item.id).join(', ') : 'nothing'}]`

/**
 * One presence tick: fires the seats past their lease (`delayed`, from the
 * clock), re-issues every planned seat that is missing, then gives every idle
 * seat work in IDLE_ORDER. Returns the board, the hashes changed and the log
 * lines the Business Analyst keeps. It never pushes or merges.
 */
export function presenceStep(given, ctx) {
  const { plan, live, at, mint, known = [], loopBa, delayed = [] } = ctx
  const stalled = fireStalled(normalizeBoard(given), { delayed, at, known, loopBa, mint })
  const gaps = plan == null
    ? { board: stalled.board, reissued: [], raised: [], skipped: [] }
    : reissueVacancies(stalled.board, { plan, live, at, mint, loopBa })
  const { seats, tasks } = ladderInput(gaps.board, known)
  const { sideWork, reassignRoles } = ctx
  const ladder = idleLadder({ seats, tasks, sideWork, reassignRoles })
  const applied = applyMoves(gaps.board, ladder.moves, { at, mint, known })
  const log = [
    ...stalled.fired.map(row => `seat ${row.seat} fired at its lease limit; `
      + `${row.replacement} replaces it${placeOf(row)}`),
    ...gaps.reissued.map(row => `seat ${row.seat} re-issued as ${row.replacement} `
      + `(${row.role})${placeOf(row)}`),
    ...applied.moves.map(moveNote),
  ].map(note => ({ note }))
  return {
    board: applied.board, fired: stalled.fired, reissued: gaps.reissued,
    raised: [...stalled.raised, ...gaps.raised],
    skipped: [...stalled.skipped, ...gaps.skipped, ...applied.skipped],
    moves: applied.moves, idle: ladder.idle, log,
  }
}

const STALE_AFTER_MS = 24 * 60 * 60 * 1000

/**
 * The trees on the local copy of `base` and which commit that is. No fetch is made, so
 * the copy may lag the real main: `stale` is true when its tip is more than a day old
 * or cannot be read, and `tip` and `at` let the person judge it.
 */
export function mainTrees(root, { base = INTEGRATION_BASE, git = readGit, now = Date.now() } = {}) {
  try {
    const trees = treesOn(root, base, git)
    const tip = git(root, ['rev-parse', '--verify', base]).trim()
    const at = git(root, ['log', '-1', '--format=%cI', base, '--']).trim()
    return { trees, tip, at, stale: now - Date.parse(at) > STALE_AFTER_MS }
  } catch {
    return { trees: undefined, stale: true }
  }
}

/** The reports whose pushed tree main does not hold; all of them when main cannot be read. */
export function headsMissing(board, trees) {
  return Object.entries(board.reports ?? {})
    .filter(([, report]) => report.pushed_tree !== undefined)
    .filter(([, report]) => trees === undefined || !trees.has(report.pushed_tree))
    .map(([id]) => id)
}

/**
 * Whether the loop may end: main holds every pushed head and the client signed.
 * Open goals do not block a signed client: the person's word outranks them.
 * `blockers` names what is left.
 */
export function loopDone({ missingHeads, signed }) {
  const blockers = [
    ...(missingHeads.length === 0 ? [] : ['main-missing-head']),
    ...(signed ? [] : ['client-sign-off']),
  ]
  return { done: blockers.length === 0, blockers }
}
