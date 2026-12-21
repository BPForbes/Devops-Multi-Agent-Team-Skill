// The presence job (S-59): every planned seat is present, every idle seat has
// work, and the loop ends only when every team's goals are signed, main holds
// the pushed work and the client is satisfied. Pure rules over the board; the
// only git it touches is a read.
import { INTEGRATION_BASE, readGit, treesOn } from './devops-closure.mjs'
import { applyDuty, claimMoves, idleInput } from './devops-duty.mjs'
import { emptyBlockers, openBlockerOn } from './devops-blockers.mjs'
import { OPEN_WORK_STATES, normalizeBoard } from './devops-board.mjs'
import { fireStalled, reissueSeat } from './devops-fire.mjs'
import { idleLadder, sideNote } from './devops-idle.mjs'
import { vacancies } from './devops-staffing.mjs'

const ANALYST = 'business-analyst'
const BA_NOTE = "a missing business-analyst is the person's word"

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
  if (move.task === null) return sideNote(move)
  const what = `${move.task.id} on ${move.team}`
  if (move.role === undefined) return `seat ${move.seat} took ${what} (${move.rung})`
  return `seat ${move.seat} lent as ${move.role} to ${what}: a temporary loan, role unchanged`
}

/** Applies the ladder's moves that name a task as temporary work; side work becomes a claim. */
function applyMoves(given, moves, { at, mint, known }) {
  const plan = moves.filter(move => move.task !== null).map(({ seat, task }) => ({
    seat, goal: task.goal, job: task.job, description: `Presence: ${task.job} on ${task.goal}`,
  }))
  const done = applyDuty(given, plan, { at, mint, known })
  const failed = new Set(done.skipped.map(row => row.seat))
  const board = claimMoves(done.board, moves, { at, known })
  return { ...done, board, moves: moves.filter(move => !failed.has(move.seat)) }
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
  const input = idleInput(gaps.board, { known, at })
  const ladder = idleLadder({ ...input, reassignRoles: ctx.reassignRoles })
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

/** A work row or its goal carries an open blocker: the loop parks it and moves on. */
const isParked = (blockers, id, row) =>
  openBlockerOn(blockers, id) !== undefined || openBlockerOn(blockers, row.goal) !== undefined

/**
 * The open work (OPEN_WORK_STATES) of goals still being worked that holds a
 * signed loop open, by id. Work on a done goal, work paused by a seat move
 * (`held`) and work that or whose goal has an open blocker are parked: the
 * loop moves on. A goal with no work started is not listed here; its team
 * holds the loop through its progress until the client signs the goal.
 */
export function openUnblockedWork(board, blockers = emptyBlockers()) {
  const live = row => board.goals?.[row.goal]?.state !== 'done'
  return Object.entries(board.assignments ?? {})
    .filter(([id, row]) => OPEN_WORK_STATES.has(row.state) && live(row)
      && !isParked(blockers, id, row))
    .map(([id]) => id).sort()
}

/**
 * Whether the loop may end: no unblocked work is open, every team's goals are
 * signed (`teamsOpen` lists the teams with one unsigned), main holds every
 * pushed head and the client is satisfied, which waives no goal's signature.
 * `blockers` names what is left.
 */
export function loopDone({ workOpen = [], missingHeads, signed, teamsOpen = [] }) {
  const blockers = [
    ...(workOpen.length === 0 ? [] : ['tasks-open']),
    ...(teamsOpen.length === 0 ? [] : ['team-open']),
    ...(missingHeads.length === 0 ? [] : ['main-missing-head']),
    ...(signed ? [] : ['client-sign-off']),
  ]
  return { done: blockers.length === 0, blockers }
}
