// The one idle algorithm (S-59): the first rung that gives an idle seat work.
// Pure rules: the callers say who is idle and what is free.
import { closedItems, itemEstimate, rangeMultipliers } from './math-engine/index.mjs'

/** The order an idle seat looks for work in; the first rung that applies is taken. */
export const IDLE_ORDER = Object.freeze(['own-team', 'busiest-team', 'side-work', 'new-role'])
const OPEN_IDEAS = new Set(['with_lead', 'with_ba'])

/** Work left per working seat on `team`: the goals it still has, else the free tasks. */
function shareOf({ free, load, working }, team) {
  const left = load.get(team) ?? free.filter(task => task.team === team).length
  return left / (1 + (working.get(team) ?? 0))
}

/** The tasks, the team with the most work per working seat first; ties keep their order. */
const busiestFirst = (ctx, tasks) => tasks.map((task, at) => ({ task, at }))
  .sort((a, b) => shareOf(ctx, b.task.team) - shareOf(ctx, a.task.team) || a.at - b.at)
  .map(({ task }) => task)

/** Whether the policy lets `seat` take `task`: another team's only once its own team is done. */
const mayHelp = (seat, ctx) => task => task.team === undefined || task.team === seat.team
  || !ctx.unfinished.has(seat.team)

/** The first task that passes `keep` and that the seat may take, in the order `rank` gives. */
function firstFit(seat, ctx, { keep, rank = tasks => tasks }) {
  return rank(ctx.free.filter(keep).filter(mayHelp(seat, ctx))).find(task => ctx.fits(seat, task))
}

/** The seat's own team's tasks, then the others, the busiest team first. */
const ownFirst = (seat, ctx) => tasks => busiestFirst(ctx, tasks)
  .sort((a, b) => Number(b.team === seat.team) - Number(a.team === seat.team))

const sameRole = seat => task => task.role === seat.role

/** Each rung returns the move it makes for `seat`, or undefined when it does not apply. */
const RUNGS = Object.freeze({
  'own-team': (seat, ctx) => {
    const task = firstFit(seat, ctx, { keep: t => t.team === seat.team && sameRole(seat)(t) })
    return task && { task, team: task.team }
  },
  'busiest-team': (seat, ctx) => {
    const task = firstFit(seat, ctx, {
      keep: t => t.team !== seat.team && sameRole(seat)(t), rank: tasks => busiestFirst(ctx, tasks),
    })
    return task && { task, team: task.team }
  },
  'side-work': (seat, { side, claimed }) => (side.length > 0 && !claimed.has(seat.id)
    ? { task: null, item: side[0], team: seat.team } : undefined),
  'new-role': (seat, ctx) => {
    const task = ctx.reassignRoles
      ? firstFit(seat, ctx, { keep: () => true, rank: ownFirst(seat, ctx) })
      : undefined
    return task && { task, team: task.team, role: task.role }
  },
})

/** The first rung in `rungs` that gives `seat` work: its move, else undefined. */
function rungFor(seat, ctx, rungs) {
  for (const rung of rungs) {
    const move = RUNGS[rung](seat, ctx)
    if (move !== undefined) return { seat: seat.id, rung, ...move }
  }
  return undefined
}

/** Takes what `move` used out of the free work. */
function consume(ctx, move) {
  if (move.task) {
    ctx.free = ctx.free.filter(task => task !== move.task)
    ctx.working.set(move.team, (ctx.working.get(move.team) ?? 0) + 1)
  }
  if (move.item) ctx.side = ctx.side.filter(item => item !== move.item)
}

const byId = key => (a, b) => a[key].localeCompare(b[key])

/** One pass over `seats`: the seats that got a move, and those that got none. */
function ladderPass(seats, ctx, { rungs, limit, taken = [] }) {
  const moves = [...taken]
  const idle = []
  for (const seat of seats) {
    if (moves.filter(move => move.task !== null).length >= limit) break
    const move = rungFor(seat, ctx, rungs)
    if (move === undefined) idle.push(seat)
    else moves.push(move)
    if (move !== undefined) consume(ctx, move)
  }
  return { moves, idle }
}

/**
 * Gives each idle seat the first rung that applies. `seats` are
 * `{ id, team, role }`, `tasks` the unowned `{ id, team, role }`, `side` the
 * open side-work items, `load` and `working` (per team: goals left and seats
 * at work) to balance teams, `claimed` the seats already on side work (one
 * item each), `unfinished` the teams with work left, whose seats take no other
 * team's task, `fits(seat, task)` the seat's own-limit check and `limit` the
 * most task moves (side work is not counted). Every seat is offered its own
 * team's work in its role first; then the seats of unfinished teams go before
 * the helpers, in id order. No task or item goes twice.
 */
export function idleLadder(input) {
  const { seats, tasks, side = [], fits = () => true, reassignRoles = true } = input
  const ctx = {
    free: [...tasks], side: [...side], fits, reassignRoles,
    load: input.load ?? new Map(), working: new Map(input.working ?? []),
    claimed: new Set(input.claimed ?? []), unfinished: new Set(input.unfinished ?? []),
  }
  const limit = input.limit ?? Infinity
  const own = ladderPass([...seats].sort(byId('id')), ctx, { rungs: ['own-team'], limit })
  const helper = seat => Number(!ctx.unfinished.has(seat.team))
  const rest = own.idle.sort((a, b) => helper(a) - helper(b))
  const { moves, idle } = ladderPass(rest, ctx, { rungs: IDLE_ORDER, limit, taken: own.moves })
  return { moves: moves.sort(byId('seat')), idle: idle.map(seat => seat.id).sort() }
}

/**
 * The open refinement and spike work on the board: backlog goals in no sprint
 * wait to be refined, and ideas not yet decided wait to be weighed. The board
 * holds no documentation records, so none is listed. The widest sigma comes
 * first (S-70); items with no estimate follow in id order.
 */
export function openSideWork(board) {
  const planned = new Set(Object.values(board.sprints ?? {}).flatMap(row => row.goals ?? []))
  const refine = Object.entries(board.goals ?? {})
    .filter(([id, goal]) => goal.state === 'backlog' && !goal.sprint && !planned.has(id))
    .map(([id]) => ({ id, kind: 'refinement' }))
  const spike = Object.entries(board.ideas ?? {})
    .filter(([, idea]) => OPEN_IDEAS.has(idea.state))
    .map(([id]) => ({ id, kind: 'spike' }))
  const multipliers = rangeMultipliers(closedItems(board))
  return [...refine, ...spike].map(item => {
    const sigma = itemEstimate(board, item.id, multipliers)?.sigma
    return sigma === undefined ? item : { ...item, sigma }
  }).sort((a, b) => (b.sigma ?? -1) - (a.sigma ?? -1) || a.id.localeCompare(b.id))
}

const CLAIM_MS = 24 * 60 * 60 * 1000

/** A claim that is over a day old at `at`: its seat has not finished the item. */
const lapsed = (claim, at) => at !== undefined && Date.parse(at) - Date.parse(claim.at) > CLAIM_MS

/**
 * The claims on side work still open, as [item id, claim]. A claim is dropped
 * when its seat is not in `live` (fired, re-issued or gone) or when it lapsed.
 */
function openClaims(board, { live, at } = {}) {
  const open = new Set(openSideWork(board).map(item => item.id))
  return Object.entries(board.sideClaims ?? {}).filter(([id, claim]) => open.has(id)
    && (live === undefined || live.has(claim.seat)) && !lapsed(claim, at))
}

/** The open side work nobody holds a live claim on. */
export function sideWorkItems(board, options) {
  const held = new Set(openClaims(board, options).map(([id]) => id))
  return openSideWork(board).filter(item => !held.has(item.id))
}

/** The seats that hold a live claim on side work still open. */
export const claimants = (board, options) =>
  new Set(openClaims(board, options).map(([, claim]) => claim.seat))

/** The board with each side-work move claimed by its seat; dead and closed claims drop. */
export function claimSideWork(board, moves, at, options = {}) {
  const made = moves.filter(move => move.task === null)
    .map(({ seat, item }) => [item.id, { seat, kind: item.kind, at }])
  const kept = openClaims(board, { ...options, at })
  return { ...board, sideClaims: Object.fromEntries([...kept, ...made]) }
}

/** The log line for a seat that took side work. */
export const sideNote = move =>
  `seat ${move.seat} took ${move.item.kind} ${move.item.id} (${move.rung})`
