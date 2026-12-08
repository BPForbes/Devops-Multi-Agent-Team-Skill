const DAMPING = 0.85
const ITERATIONS = 40
const TOLERANCE = 1e-9
const REVERSE_WEIGHT = 0.5

/** Weighted links in both directions: what a file uses counts fully, who uses it half. */
function adjacency(files, refs) {
  const out = new Map(files.map(f => [f, new Map()]))
  for (const { from, to, count } of refs) {
    if (!out.has(from) || !out.has(to) || from === to) continue
    const weight = Math.log1p(count)
    out.get(from).set(to, (out.get(from).get(to) ?? 0) + weight)
    out.get(to).set(from, (out.get(to).get(from) ?? 0) + weight * REVERSE_WEIGHT)
  }
  return out
}

function restartVector(files, focus) {
  const chosen = files.filter(f => focus.has(f))
  const among = chosen.length > 0 ? chosen : files
  return new Map(files.map(f => [f, among.includes(f) ? 1 / among.length : 0]))
}

function step(rank, graph, restart) {
  const next = new Map([...restart].map(([f, r]) => [f, (1 - DAMPING) * r]))
  let dangling = 0
  for (const [file, links] of graph) {
    const total = [...links.values()].reduce((a, b) => a + b, 0)
    if (total === 0) dangling += rank.get(file)
    for (const [to, weight] of links) {
      next.set(to, next.get(to) + DAMPING * rank.get(file) * (weight / total))
    }
  }
  for (const [file, r] of restart) next.set(file, next.get(file) + DAMPING * dangling * r)
  return next
}

/** PageRank over the file graph; `focus` (a Set of files) personalizes where the walk restarts. */
export function pageRank(files, refs, focus = new Set()) {
  const graph = adjacency(files, refs)
  const restart = restartVector(files, focus)
  let rank = new Map(restart)
  for (let i = 0; i < ITERATIONS; i++) {
    const next = step(rank, graph, restart)
    const delta = files.reduce((sum, f) => sum + Math.abs(next.get(f) - rank.get(f)), 0)
    rank = next
    if (delta < TOLERANCE) break
  }
  return rank
}

/** Files in display order: the focus files first, then the rest by rank, ties by path. */
export function rankedFiles(files, refs, focus = new Set()) {
  const rank = pageRank(files, refs, focus)
  const order = (a, b) => rank.get(b) - rank.get(a) || a.localeCompare(b)
  const first = files.filter(f => focus.has(f)).sort(order)
  const rest = files.filter(f => !focus.has(f)).sort(order)
  return [...first, ...rest].map(file => ({ file, rank: rank.get(file) }))
}
