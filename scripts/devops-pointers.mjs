// Pointers let seats act for a lead without a token of their own. A help
// pointer records seats of a finished team working for another team's lead; a
// review pointer records one seat assigned to judge one goal in one step.

const OPEN_ROWS = new Set(['assigned', 'accepted', 'held'])

/** True once the project has issued seat tokens and the person left them on. */
export const authorityOn = board => board?.authority?.on === true

/** The newest sprint; tokens and pointers end when a newer one opens. */
export const sprintOf = board => Object.keys(board.sprints ?? {}).at(-1) ?? 'none'

export const pointersOf = board => board.authority?.pointers ?? {}

/** True while the team still has work of its own that is not finished. */
export const teamBusy = (board, team) => Object.values(board.assignments ?? {})
  .some(row => row.team === team && row.pointer === undefined && OPEN_ROWS.has(row.state))

/** A pointer holds in its sprint; a help pointer also needs its team to stay free. */
export function isLive(board, pointer) {
  if (pointer.state !== 'open' || pointer.sprint !== sprintOf(board)) return false
  return pointer.kind !== 'help' || !teamBusy(board, pointer.helping_team)
}

const liveOf = (board, kind) => Object.entries(pointersOf(board))
  .filter(([, pointer]) => pointer.kind === kind && isLive(board, pointer))

/** The id of the live review pointer of `seat` for `goal` in `step`. */
export const reviewPointer = (board, { seat, goal, step }) => liveOf(board, 'review')
  .find(([, p]) => p.seat === seat && p.goal === goal && p.step === step)?.[0]

/** The id of the live help pointer that sends `seat` to work for `team`. */
export const helpPointer = (board, { seat, team }) => liveOf(board, 'help')
  .find(([, p]) => p.lead_team === team && p.seats.includes(seat))?.[0]

/** Records a pointer on a board that has seat tokens on. */
export function addPointer(board, id, pointer) {
  board.authority.pointers = { ...pointersOf(board), [id]: {
    ...pointer, sprint: sprintOf(board), state: 'open',
  } }
  return id
}

/** The part of a help pointer's share that rows other than `work` have taken. */
const spent = (board, pointer, work) => Object.entries(board.assignments ?? {})
  .filter(([id, row]) => row.pointer === pointer && id !== work)
  .reduce((sum, [, row]) => sum + (row.budget?.amount ?? 0), 0)

/** Refuses a budget that takes a helper's work past the share the lead gave. */
export function checkShare(board, { work, amount, unit }) {
  const id = board.assignments?.[work]?.pointer
  if (id === undefined) return
  const pointer = pointersOf(board)[id]
  if (pointer === undefined) return
  if (unit !== pointer.unit) throw new Error(`${id} shares ${pointer.unit}, not ${unit}`)
  const left = pointer.share - spent(board, id, work)
  if (amount > left) throw new Error(`${id} has ${left} ${pointer.unit} left of its share`)
}
