// Who the current call has proven to be, and what it is doing. A seat is proven
// by the server's binding or by its seat token; a typed seat ID proves nothing.

let current = {}

const bound = () => process.env.DEVOPS_SEAT || undefined

/** The seat the running call has proven, or undefined. */
export const provenSeat = () => current.seat ?? bound()

/** What the running call said about itself, for the change log. */
export const callNote = () => current

/** Runs `fn` while the call also carries `note`: seat, actor, what, goal, work. */
export function noting(note, fn) {
  const before = current
  const added = Object.entries(note).filter(([, value]) => value !== undefined)
  current = { ...before, ...Object.fromEntries(added) }
  try {
    return fn()
  } finally {
    current = before
  }
}
