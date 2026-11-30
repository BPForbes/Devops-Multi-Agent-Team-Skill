// Publication signatures, kept in an LRU cache per sprint (see
// devops-lru.mjs).
import { need, normalizeBoard } from './devops-board.mjs'
import { LruCache } from './devops-lru.mjs'
import { holdsRole } from './devops-permissions.mjs'

/** The chain, in the order the signatures are given. */
export const CHAIN = Object.freeze([
  'orchestration', 'researcher', 'coder', 'reviewer', 'qa', 'security', 'ba', 'client',
])

const recordOf = (board, sprint) => normalizeBoard(board).publications[sprint]
  ?? { signs: [], denials: [] }

/** The sprint's signatures as an LRU cache, most recent first. */
const cacheOf = (record) => LruCache.from(
  record.signs.map(sig => ({ key: `${sig.tree}:${sig.role}`, value: sig })),
  CHAIN.length,
)

/**
 * Stores the cache back on the board: signatures most recent first, the denials
 * kept.
 */
function saved(board, sprint, cache, denials) {
  const next = normalizeBoard(structuredClone(board))
  next.publications[sprint] = {
    signs: cache.entries().map(entry => entry.value),
    denials,
  }
  return next
}

export { holdsRole }

/**
 * Whether `by` already signed another role on `tree`: a seat signs once per
 * tree.
 */
const signedTree = (cache, by, tree) => CHAIN.some(role => {
  const sig = cache.index.get(`${tree}:${role}`)?.value
  return sig !== undefined && sig.by === by && by !== 'orchestration'
})

/**
 * Where the chain stands for `tree`: complete, or the next role it waits for.
 * `signs` lists the signatures for this tree, in chain order.
 */
export function chainGate(board, sprint, tree) {
  const record = recordOf(board, sprint)
  const cache = cacheOf(record)
  const signs = CHAIN.map(role => cache.index.get(`${tree}:${role}`)?.value)
    .filter(sig => sig !== undefined)
  const next = CHAIN.find(role => !cache.has(`${tree}:${role}`))
  return { sprint, tree, complete: next === undefined, next: next ?? null, signs }
}

/**
 * Records the signature of `role` on `tree`. Only the next role in the chain
 * may sign, and only the seat that holds it. The client signs through
 * approveChain.
 */
export function signChain(board, { sprint, role, by, tree, at, ba, mayJudge }) {
  need(CHAIN.includes(role), `signature roles: ${CHAIN.join(', ')}`)
  need(role !== 'client', 'the client signs with publish-approve')
  need(typeof by === 'string' && by !== '', 'a signature names who signs')
  need(typeof tree === 'string' && tree !== '', 'a signature names the tree it signs')
  need(holdsRole(board, by, role, { ba, mayJudge }), `${by} does not hold the ${role} role`)
  const gate = chainGate(board, sprint, tree)
  need(gate.next !== null, `sprint ${sprint} is already signed for this tree`)
  need(gate.next === role, `the next signature is ${gate.next}, not ${role}`)
  const record = recordOf(board, sprint)
  const cache = cacheOf(record)
  need(!signedTree(cache, by, tree), `${by} already signed this tree: a seat signs once`)
  cache.put(`${tree}:${role}`, { role, by, tree, at })
  return saved(board, sprint, cache, record.denials)
}

/**
 * The client's approval: the person's signature on the chain's last step. Only
 * the person's word records it.
 */
export function approveChain(board, { sprint, tree, at }) {
  need(typeof tree === 'string' && tree !== '', 'an approval names the tree it approves')
  const gate = chainGate(board, sprint, tree)
  need(gate.next === 'client', `the next signature is ${gate.next ?? 'none'}, not client`)
  const record = recordOf(board, sprint)
  const cache = cacheOf(record)
  cache.put(`${tree}:client`, { role: 'client', by: 'client', tree, at })
  return saved(board, sprint, cache, record.denials)
}

/**
 * A role denies the work on `tree`: its signature and every later one on that
 * tree are removed, so the chain is signed again from that role. The denial is
 * kept on the record. Signatures for other trees are left to LRU eviction.
 */
export function denyChain(board, { sprint, role, by, reason, tree, at, ba, mayJudge }) {
  need(CHAIN.includes(role), `signature roles: ${CHAIN.join(', ')}`)
  need(typeof reason === 'string' && reason.trim() !== '', 'a denial says why')
  need(holdsRole(board, by, role, { ba, mayJudge }), `${by} does not hold the ${role} role`)
  const from = CHAIN.indexOf(role)
  const record = recordOf(board, sprint)
  const cache = cacheOf(record)
  cache.removeWhere(sig => sig.tree === tree && CHAIN.indexOf(sig.role) >= from)
  const denial = { role, by, reason: reason.trim(), tree, at }
  return saved(board, sprint, cache, [...record.denials, denial])
}
