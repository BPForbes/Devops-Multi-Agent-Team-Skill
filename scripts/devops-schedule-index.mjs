// S-08: fast schedule lookups. The schedule is indexed once per tick; each
// seat's lookup is then a binary search, O(log k) for its k meetings. The
// scanning versions stay beside them as the reference the tests compare.

const OPEN = new Set(['due', 'upcoming'])

/** The first index in sorted `values` whose value is above `limit` (upper bound). */
function upperBound(values, limit) {
  let [low, high] = [0, values.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[middle] <= limit) low = middle + 1
    else high = middle
  }
  return low
}

/** One seat's meetings sorted by start, with each prefix's latest end. */
function seatList(rows) {
  const sorted = [...rows].sort((a, b) => a.start - b.start)
  const starts = sorted.map(row => row.start)
  const ends = []
  for (const row of sorted) ends.push(Math.max(ends.at(-1) ?? -Infinity, row.start + row.ticks))
  return { rows: sorted, starts, ends }
}

/** The rows that take time: not waived. */
const takesTime = row => row.status !== 'waived'

/**
 * The index of a schedule at tick index `now`: per seat, the meetings it
 * attends that take time, and the open ones (neither held nor waived).
 */
export function scheduleIndex(rows, now) {
  const busy = new Map()
  const open = new Map()
  for (const row of rows.filter(takesTime)) {
    for (const seat of row.users ?? []) {
      busy.set(seat, [...(busy.get(seat) ?? []), row])
      if (OPEN.has(row.status)) open.set(seat, [...(open.get(seat) ?? []), row])
    }
  }
  const lists = map => new Map([...map].map(([seat, list]) => [seat, seatList(list)]))
  return { now, busy: lists(busy), open: lists(open), forward: forwardsOf(rows) }
}

/** Per seat, the notes it still has to forward: not sent, and not waived. */
function forwardsOf(rows) {
  const owed = new Map()
  for (const row of rows.filter(takesTime)) {
    const by = row.forward?.by
    if (by === undefined || row.forward.status === 'sent') continue
    owed.set(by, [...(owed.get(by) ?? []), row])
  }
  return owed
}

const built = new WeakMap()

/**
 * The index of `rows` at `now`, built once: a second lookup on the same rows
 * at the same tick reuses it, so each seat's lookup stays O(log k).
 */
export function indexFor(rows, now) {
  const kept = built.get(rows)
  if (kept?.now === now) return kept
  const index = scheduleIndex(rows, now)
  built.set(rows, index)
  return index
}

/** The notes `seat` still has to forward, from the index. O(1). */
export const forwardIndexed = (index, seat) => index.forward.get(seat) ?? []

/** The open meetings `seat` attends that have started: due now. O(log k). */
export function dueIndexed(index, seat) {
  const list = index.open.get(seat)
  if (list === undefined) return []
  return list.rows.slice(0, upperBound(list.starts, index.now))
}

/** The same answer by scanning every row: the reference for dueIndexed. */
export const dueScan = (rows, seat, now) => rows
  .filter(row => OPEN.has(row.status) && row.start <= now && (row.users ?? []).includes(seat))
  .sort((a, b) => a.start - b.start)

/**
 * The first meeting of `seat` that overlaps [start, start + ticks), or
 * undefined. Every meeting starting before the window ends is a candidate;
 * the prefix's latest end says whether any reaches into it. O(log k).
 */
export function clashIndexed(index, seat, { start, ticks }) {
  const list = index.busy.get(seat)
  if (list === undefined) return undefined
  const before = upperBound(list.starts, start + ticks - 1)
  if (before === 0 || list.ends[before - 1] <= start) return undefined
  return list.rows.slice(0, before).find(row => row.start + row.ticks > start)
}

/** The same answer by scanning every row: the reference for clashIndexed. */
export const clashScan = (rows, seat, { start, ticks }) => rows
  .filter(row => takesTime(row) && (row.users ?? []).includes(seat))
  .sort((a, b) => a.start - b.start)
  .find(row => row.start < start + ticks && start < row.start + row.ticks)
