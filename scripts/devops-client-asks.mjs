// S-58: the questions put to the client in a sprint, over every channel that
// counts toward the sprint's limit. Derived from the records, so none is stored
// twice. Only a park is refused at the limit; the other two are only counted.

const same = question => question.trim().replace(/\s+/g, ' ').toLowerCase()

const parkedAsks = blockers => Object.values(blockers?.blockers ?? {})
  .flatMap(b => [...(b.earlier ?? []), ...(b.asked ? [b.asked] : [])])

const deadlockAsks = board => Object.values(board?.deadlocks ?? {})
  .filter(d => d.asked_sprint !== undefined)
  .map(d => ({ sprint: d.asked_sprint, question: d.question }))

const reportAsks = loop => Object.values(loop?.reports ?? {})
  .filter(r => r.ba?.askClient !== undefined)
  .map(r => ({ sprint: r.ba.asked_sprint, question: r.ba.askClient }))

/** The sprint an ask made now counts in. */
export const askSprint = loop => loop?.sprints?.at(-1) ?? 'none'

/**
 * The distinct questions asked in `sprint`: the same words count once, however
 * often they were sent or filed.
 */
export function askedIn({ blockers, board, loop }, sprint) {
  const asks = [...parkedAsks(blockers), ...deadlockAsks(board), ...reportAsks(loop)]
  return new Set(asks.filter(a => a.sprint === sprint).map(a => same(a.question)))
}

/** True when `question` is free to ask: already counted, or under `allowed`. */
export const fitsLimit = (asked, question, allowed) =>
  asked.has(same(question)) || asked.size < allowed

/** The count shown to people; `allowed` is null when the level sets no limit. */
export function askCount(records, allowed) {
  const sprint = askSprint(records.loop)
  return { sprint, used: askedIn(records, sprint).size,
    allowed: Number.isFinite(allowed) ? allowed : null }
}
