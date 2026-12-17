// The one idle algorithm (S-59): the first rung that gives an idle seat work.
// Pure rules: the callers say who is idle and what is free.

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

/** The first task that passes `keep` and that the seat may take, in the order `rank` gives. */
function firstFit(seat, ctx, { keep, rank = tasks => tasks }) {
  return rank(ctx.free.filter(keep)).find(task => ctx.fits(seat, task))
}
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
      ? firstFit(seat, ctx, { keep: () => true, rank: tasks => busiestFirst(ctx, tasks) })
      : undefined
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

/** Takes what `move` used out of the free work. */
function consume(ctx, move) {
  if (move.task) {
    ctx.free = ctx.free.filter(task => task !== move.task)
    ctx.working.set(move.team, (ctx.working.get(move.team) ?? 0) + 1)
  }
  if (move.item) ctx.side = ctx.side.filter(item => item !== move.item)
}

/**
 * Gives each idle seat the first rung that applies. `seats` are
 * `{ id, team, role }`, `tasks` the unowned `{ id, team, role }`, `side` the
 * open side-work items, `load` and `working` (per team: goals left and seats
 * at work) to balance teams, `claimed` the seats already on side work (one
 * item each), `fits(seat, task)` the seat's own-limit check and
 * `limit` the most moves. Seats go in id order; no task or item goes twice.
 */
export function idleLadder(input) {
  const { seats, tasks, side = [], fits = () => true, reassignRoles = true } = input
  const ctx = {
    free: [...tasks], side: [...side], fits, reassignRoles,
    load: input.load ?? new Map(), working: new Map(input.working ?? []),
    claimed: new Set(input.claimed ?? []),
  }
  const moves = []
  const idle = []
  for (const seat of [...seats].sort((a, b) => a.id.localeCompare(b.id))) {
    if (moves.length >= (input.limit ?? Infinity)) break
    const move = rungFor(seat, ctx)
    if (move === undefined) idle.push(seat.id)
    else moves.push(move)
    if (move !== undefined) consume(ctx, move)
  }
  return { moves, idle }
}

/**
 * The open refinement and spike work on the board: backlog goals in no sprint
 * wait to be refined, and ideas not yet decided wait to be weighed. The board
 * holds no documentation records, so none is listed.
 */
export function openSideWork(board) {
  const planned = new Set(Object.values(board.sprints ?? {}).flatMap(row => row.goals ?? []))
  const refine = Object.entries(board.goals ?? {})
    .filter(([id, goal]) => goal.state === 'backlog' && !goal.sprint && !planned.has(id))
    .map(([id]) => ({ id, kind: 'refinement' }))
  const spike = Object.entries(board.ideas ?? {})
    .filter(([, idea]) => OPEN_IDEAS.has(idea.state))
    .map(([id]) => ({ id, kind: 'spike' }))
  return [...refine, ...spike].sort((a, b) => a.id.localeCompare(b.id))
}

/** The open side work nobody has claimed yet. */
export const sideWorkItems = board => openSideWork(board)
  .filter(item => board.sideClaims?.[item.id] === undefined)

/** The seats that hold a claim on side work still open. */
export function claimants(board) {
  const open = new Set(openSideWork(board).map(item => item.id))
  return new Set(Object.entries(board.sideClaims ?? {})
    .filter(([id]) => open.has(id)).map(([, claim]) => claim.seat))
}

/** The board with each side-work move claimed by its seat; claims on closed items drop. */
export function claimSideWork(board, moves, at) {
  const open = new Set(openSideWork(board).map(item => item.id))
  const kept = Object.entries(board.sideClaims ?? {}).filter(([id]) => open.has(id))
  const made = moves.filter(move => move.task === null)
    .map(({ seat, item }) => [item.id, { seat, kind: item.kind, at }])
  return { ...board, sideClaims: Object.fromEntries([...kept, ...made]) }
}

/** The log line for a seat that took side work. */
export const sideNote = move =>
  `seat ${move.seat} took ${move.item.kind} ${move.item.id} (${move.rung})`
