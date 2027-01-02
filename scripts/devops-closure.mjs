import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { clientSigned, listedAuthors, need, normalizeBoard } from './devops-board.mjs'
import {
  changedPaths, choiceOf, commitOf, mergeBase, publicationOf, setChoice, treeOf,
} from './devops-publication.mjs'
import { reportedBugs, verdictGaps } from './devops-scrum.mjs'
import { DOCS_DEFAULT, loadStandards } from './devops-standards.mjs'
import { filled } from './devops-store.mjs'

export const CLOSURE_KEY = 'devops.closure'
/** The levels, strictest first: what may close without the person grows to the right. */
export const CLOSURE_LEVELS = Object.freeze([
  'all', 'bugs-evidenced', 'basic-evidenced', 'all-but-risky',
])
/** What each level lets close without the person. */
export const CLOSURE_LADDER = Object.freeze({
  all: 'nothing: every goal needs the person',
  'bugs-evidenced': 'a bug goal with evidence',
  'basic-evidenced': 'a bug or docs-only goal with evidence',
  'all-but-risky': 'any goal with evidence except sensitive paths, overrides or risks',
})
const SENSITIVE_PATHS = Object.freeze([
  /^hooks\//i, /^mcp\//i, /^\.github\//i, /^\.devops\//i, /^\.claude(-plugin)?\//i,
  /^(agents|commands|rules|skills)\//i, /^package(-lock)?\.json$/i, /^standards\.json$/i,
  /^scripts\/devops-(signatures|chain|identity|permissions|token|closure|publication|concerns)/i,
  /^docs\/schemas\//i,
])
const TESTS_PATH = /\.test\.(mjs|js|ts)$/i
const ROOT_DOCS = /^(README|CHANGELOG)[^/]*\.md$/i
const escapeRe = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Whether a path is documentation: inside the pinned folder, or the root README or CHANGELOG. */
export function docsMatcher(folder = DOCS_DEFAULT) {
  const prefix = new RegExp(`^${escapeRe(folder.replace(/\/+$/, ''))}/`, 'i')
  return p => prefix.test(p) || ROOT_DOCS.test(p)
}
const MAX_PATH_LENGTH = 512
const MAX_PATTERN_LENGTH = 200
const MAX_PROFILE_LINE = 2000
const MAX_PROFILE_BYTES = 65536
const QUANTIFIERS = new Set(['*', '+', '?', '{'])
const LAZY_AFTER = new Set(['*', '+', '?', '}'])
const MAX_QUANTIFIERS = 2
const CLOSURE_SETTING = { key: CLOSURE_KEY, choices: CLOSURE_LEVELS, label: 'closure level' }
const FALLBACK = 'all'
/** The integration base a change is measured against when the goal has no recorded base. */
export const INTEGRATION_BASE = 'origin/main'
const PROFILE = '.devops/project.md'
const PROFILE_LINE = /sensitive paths/i
const BACKTICKED = /`([^`]+)`/g

/** The options each read-only git subcommand may take; any other option is refused. */
const READ_FLAGS = Object.freeze({
  log: new Set(['--format=%T', '--format=%H', '--format=%cI', '-1']),
  'rev-parse': new Set(['--verify']),
  'merge-base': new Set(['--is-ancestor']),
  diff: new Set(['--numstat', '--no-renames', '--no-ext-diff', '--no-textconv']),
})
const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._/@^~{}-]*$/

/** Output cap of one read-only git call: a numstat of a big change is not 1 MiB. */
const BYTES_PER_MIB = 1024 * 1024
const GIT_MAX_BUFFER = 256 * BYTES_PER_MIB

const KEPT_ENV = new Set(['PATH', 'SYSTEMROOT', 'LANG', 'LC_ALL'])

/** The environment a read-only git child gets: no GIT_* variable (config, exec path, dir) passes. */
const gitEnv = () => Object.fromEntries(
  Object.entries(process.env).filter(([name]) => KEPT_ENV.has(name)),
)

/**
 * Runs a read-only git command or refuses it. Only the subcommands and options in
 * READ_FLAGS pass (no `--output`, no option that takes a path or runs a program), a
 * word that starts with a dash is an option and never a ref, and `--end-of-options`
 * goes before every ref.
 */
export function readGit(root, args) {
  const [sub, ...rest] = args
  const flags = Object.hasOwn(READ_FLAGS, sub) ? READ_FLAGS[sub] : undefined
  need(flags !== undefined, `the loop only reads git state, not ${sub}`)
  const words = rest.at(-1) === '--' ? rest.slice(0, -1) : rest
  const options = words.filter(word => word.startsWith('-'))
  const refs = words.filter(word => !word.startsWith('-'))
  for (const word of options) need(flags.has(word), `not allowed in a read-only git call: ${word}`)
  for (const word of refs) {
    need(SAFE_REF.test(word) && !word.includes('..'), `not a plain ref: ${word}`)
  }
  const argv = [sub, ...options, '--end-of-options', ...refs, ...rest.slice(words.length)]
  const stdio = ['ignore', 'pipe', 'ignore']
  return execFileSync('git', argv, {
    cwd: root, encoding: 'utf8', stdio, env: gitEnv(), maxBuffer: GIT_MAX_BUFFER,
  })
}

/** The trees of the commits on `base`, read with `git`; no fetch is made. */
export function treesOn(root, base, git = readGit) {
  const out = git(root, ['log', '--format=%T', base, '--'])
  return new Set(out.split('\n').filter(Boolean))
}

/** The closure level; a missing or unknown value is `all`. */
export function closureOf(dest) {
  return choiceOf(dest, { ...CLOSURE_SETTING, fallback: FALLBACK })
}

/** Sets the closure level. Only the person's word reaches this (wiring/W2.md). */
export function setClosure(dest, level) {
  return setChoice(dest, CLOSURE_SETTING, level)
}

/** The level and the ladder, as the `closure` word shows them. */
export function closureView(dest) {
  return { level: closureOf(dest), levels: CLOSURE_LADDER }
}

/** The profile's text: undefined when there is none, EVERYTHING's refusal. */
function profileText(dest) {
  const file = path.join(dest, PROFILE)
  let stat
  try {
    stat = fs.lstatSync(file)
  } catch {
    return undefined
  }
  if (!stat.isFile() || stat.size > MAX_PROFILE_BYTES) return null
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

/** The patterns the project profile adds on its "Sensitive paths" line (each in backticks. */
export function profileSensitive(dest) {
  const text = profileText(dest)
  if (text === undefined) return []
  if (text === null) return [EVERYTHING]
  const line = text.split('\n').find(l => PROFILE_LINE.test(l)) ?? ''
  if (line.length > MAX_PROFILE_LINE) return [EVERYTHING]
  return [...line.matchAll(BACKTICKED)].map(([, source]) => compiled(source))
}

const EVERYTHING = /./

/** True when a pattern cannot backtrack for long on a path. */
function boundedWork(source) {
  const scan = { groups: [], count: 0, inClass: false, last: '' }
  for (let at = 0; at < source.length; at += 1) {
    at = scanChar(scan, source, at)
    if (at < 0) return false
  }
  return scan.count <= MAX_QUANTIFIERS
}

/** Marks the group being scanned as holding a quantifier or an alternation. */
function markBusy(scan) {
  if (scan.groups.length > 0) scan.groups[scan.groups.length - 1] = true
}

/** Scans one pattern character; returns the next index to read, or -1 for an unbounded shape. */
function scanChar(scan, source, at) {
  const char = source[at]
  const quantifier = QUANTIFIERS.has(char) && !(char === '?' && LAZY_AFTER.has(scan.last))
  if (char === '\\') scan.last = 'x'
  else if (scan.inClass) scan.inClass = char !== ']'
  else if (char === '[') scan.inClass = true
  else if (char === '(') return openGroup(scan, source, at)
  else if (char === ')') closeGroup(scan)
  else if (char === '|') markBusy(scan)
  else if (quantifier) return quantify(scan, char, at)
  else scan.last = 'x'
  return char === '\\' ? at + 1 : at
}

function openGroup(scan, source, at) {
  scan.groups.push(false)
  scan.last = '('
  return source[at + 1] === '?' ? at + 2 : at
}

function closeGroup(scan) {
  const busy = scan.groups.pop() === true
  if (busy) markBusy(scan)
  scan.last = busy ? 'busy' : 'plain'
}

function quantify(scan, char, at) {
  scan.count += 1
  if (scan.last === 'busy') return -1
  markBusy(scan)
  scan.last = char
  return at
}

function compiled(source) {
  if (source.length > MAX_PATTERN_LENGTH || !boundedWork(source)) return EVERYTHING
  try {
    return new RegExp(source, 'i')
  } catch {
    return EVERYTHING
  }
}

/** A repo-relative path in normal form, or a refusal: no absolute, `..`, `./`, `//` or backslash. */
function normalPath(candidate) {
  const ok = typeof candidate === 'string' && candidate !== '' && !candidate.includes('\\')
    && !candidate.includes('\0') && !path.posix.isAbsolute(candidate)
  const normal = ok ? path.posix.normalize(candidate) : undefined
  need(normal === candidate && !normal.startsWith('../') && normal !== '..' && normal !== '.',
    `not a normal repo path: ${String(candidate)}`)
  return normal
}

/** The server's own base, never a claim. */
function serverBase(dest, goal, fixed) {
  if (typeof goal?.base_commit === 'string') return goal.base_commit
  const publication = publicationOf(dest)
  const forked = publication === undefined ? undefined : mergeBase(dest, publication, fixed.commit)
  return forked ?? INTEGRATION_BASE
}

/** The goal's starting commit to record on first accept: the publication tip, else the remote base. */
export function baseCommitOf(dest) {
  const publication = publicationOf(dest)
  for (const ref of [publication, INTEGRATION_BASE]) {
    if (ref === undefined) continue
    try {
      return commitOf(dest, ref)
    } catch {
      continue
    }
  }
  return undefined
}

/** The paths a policy close rests on, from git. */
export function derivedPaths(dest, row, supplied) {
  const { found, fixed } = row?.concerns ?? {}
  if (fixed?.tree === undefined) return undefined
  const base = serverBase(dest, row, fixed)
  const own = changedPaths(dest, base, fixed.tree)
  need(Array.isArray(own), `git cannot compare ${base} with the fixed tree`)
  if (own.length === 0) return own
  const claimed = found?.commit === undefined ? [] : changedPaths(dest, found.commit, fixed.tree)
  const derived = [...new Set([...own, ...(Array.isArray(claimed) ? claimed : [])])]
  const known = new Set(derived)
  for (const given of supplied ?? []) {
    need(known.has(normalPath(given)), `${given} is not in the goal's change`)
  }
  return derived
}

/** The check records a `check` entry may name: QA's hand-off to Security and a clear sign-off. */
const CHECK_RECORDS = Object.freeze({
  'qa-to-security': () => true,
  'security-signoff': payload => payload.result === 'clear',
})
const GATE_KINDS = Object.freeze(['review-to-qa', 'qa-to-security', 'security-signoff'])
const HOLDING_STATES = Object.freeze(['accepted', 'done'])

/** A hand-off's claims are only claims: its sender must hold (or have held) the job it names. */
function senderHolds(board, goal, payload) {
  const { agent, job, team } = payload.from ?? {}
  const held = Object.values(board.assignments ?? {}).some(w => w.agent === agent
    && w.goal === goal && w.job === job && w.team === team && HOLDING_STATES.includes(w.state))
  const authored = listedAuthors(board, goal).includes(agent)
  return held && !authored
}

/** The hand-off was made on the fixed tree: it names that tree itself. */
const onFixedTree = (payload, row) => payload.tree !== undefined
  && payload.tree === row.concerns?.fixed?.tree

/** Resolves a `check` entry against the board's hand-offs; the result comes from the record. */
function resolvedCheck(board, goal, entry) {
  const payload = board.handoffs?.[entry.ref]?.payload
  const row = board.goals[goal]
  const holds = payload?.goal === goal && CHECK_RECORDS[payload.kind]?.(payload) === true
    && onFixedTree(payload, row) && senderHolds(board, goal, payload)
  if (!holds) return []
  return [{ type: 'check', ref: entry.ref, kind: payload.kind, by: payload.from?.agent }]
}

/** The latest hand-off of each gate kind must come from a seat holding that job, on the fixed tree. */
function chainGaps(board, goal) {
  const mine = Object.values(board.handoffs ?? {}).filter(h => h.payload?.goal === goal)
  return GATE_KINDS.flatMap(kind => {
    const latest = mine.filter(h => h.payload.kind === kind).at(-1)?.payload
    if (latest === undefined) return []
    const from = latest.from?.agent
    if (!senderHolds(board, goal, latest)) {
      return [`${kind} from ${from} is not from a seat holding that job on ${goal}`]
    }
    return onFixedTree(latest, board.goals[goal]) ? [] : [`${kind} was not made on the fixed tree`]
  })
}

/** The supplied evidence that holds: checks resolved from the board, reproduction notes. */
function supplied(board, goal, evidence) {
  return (Array.isArray(evidence) ? evidence : []).flatMap(entry => {
    if (entry?.type === 'check') return resolvedCheck(board, goal, entry)
    const note = entry?.type === 'repro' && filled(entry.note)
    return note ? [{ type: 'repro', note: entry.note }] : []
  })
}

/** The goal's fixed-in place as an evidence entry, read from the board, never supplied. */
function fixedIn(row) {
  const { commit, tree } = row.concerns?.fixed ?? {}
  return commit === undefined ? [] : [{ type: 'fixed-in', commit, ...(tree ? { tree } : {}) }]
}

const has = (list, type) => list.some(e => e.type === type)

/** The evidence a goal of this kind must show; the reasons it falls short. */
function evidenceGaps(row, found) {
  const gaps = has(found, 'check') ? [] : ['no check record names this goal']
  return row.kind === 'bug' && !has(found, 'fixed-in')
    ? [...gaps, 'no fixed-in commit recorded'] : gaps
}

const isDocsOnly = (paths, docs) => paths.length > 0 && paths.every(docs)
const KINDS_BY_LEVEL = Object.freeze({
  'bugs-evidenced': row => row.kind === 'bug',
  'basic-evidenced': (row, paths, docs) => row.kind === 'bug' || isDocsOnly(paths, docs),
  'all-but-risky': () => true,
})

/** Review, QA and Security hand-offs the Done chain needs; a missing one is a reason. */
function checkGaps(board, goal) {
  try {
    return verdictGaps(board, board.goals[goal].sprint, goal).map(gap => gap.detail)
  } catch (error) {
    return [error.message]
  }
}

/** The fixed tree must be the one the person's push-ok covered. */
function pushedGaps(board, goal) {
  const pushed = Object.values(board.reports)
    .filter(r => r.goal === goal && r.pushed_tree !== undefined)
    .sort((a, b) => String(a.pushed_at).localeCompare(String(b.pushed_at))).at(-1)
  if (pushed === undefined) return ['the fix is not pushed: no push-ok covers it yet']
  const same = pushed.pushed_tree === board.goals[goal].concerns?.fixed?.tree
  return same ? [] : ['the fixed tree is not the tree the person\'s push covered']
}

/** Reasons a goal is never closed by policy: security, paths, overrides, risks, open bugs. */
function riskGaps(board, goal, { paths, sensitive, docs }) {
  const row = board.goals[goal]
  const floor = [...SENSITIVE_PATHS, ...sensitive]
  const guarded = p => p.length > MAX_PATH_LENGTH || floor.some(re => re.test(p))
  const covered = p => TESTS_PATH.test(p) || docs(p)
  const reasons = [
    ...paths.filter(guarded).map(p => `touches a sensitive path: ${p}`),
    ...paths.filter(p => !guarded(p) && !covered(p))
      .map(p => `outside what a policy close covers (tests, docs, README, CHANGELOG): ${p}`),
  ]
  const signed = row.signoffs ?? []
  const waived = signed.some(s => s.override !== undefined || s.risk !== undefined)
  if (waived) reasons.push('carries an override or a recorded risk')
  if ((row.risks ?? []).length > 0) reasons.push('has recorded risks')
  const open = reportedBugs(board, goal)
  if (open.length > 0) reasons.push(`has open bugs: ${open.join(', ')}`)
  if (signed.at(-1)?.step !== 'ba_final') {
    reasons.push('the Done chain has not reached the BA final signature')
  }
  return [
    ...reasons, ...pushedGaps(board, goal), ...checkGaps(board, goal), ...chainGaps(board, goal),
  ]
}

/** The paths as normal repo paths, or undefined when none were given (fail closed). */
function checkedPaths(paths) {
  return Array.isArray(paths) && paths.length > 0 ? paths.map(normalPath) : undefined
}

/** The evidence was recorded for the tree the fix branch points at now, or it is stale. */
function staleGaps(row, current) {
  const recorded = row.concerns?.fixed?.tree
  if (current === undefined) return ['the fix branch cannot be read: the evidence may be stale']
  if (recorded === current) return []
  return ['the evidence is stale: the fix branch moved after it was recorded']
}

/** What the policy finds against closing `goal` at `level` with `evidence` and the `paths` its chang... */
export function policyCheck(board, {
  goal, level, evidence, paths, current, sensitive = [], docs = docsMatcher(),
}) {
  const row = board.goals[goal]
  const rule = KINDS_BY_LEVEL[level]
  const stop = reasons => ({ reasons, evidence: [] })
  if (rule === undefined) return stop(['the closure level is all: the person closes'])
  const normal = checkedPaths(paths)
  if (normal === undefined) return stop(['the changed paths are not known'])
  const found = [...fixedIn(row), ...supplied(board, goal, evidence)]
  const reasons = [
    ...riskGaps(board, goal, { paths: normal, sensitive, docs }), ...evidenceGaps(row, found),
    ...staleGaps(row, current),
  ]
  if (!rule(row, normal, docs)) reasons.push(`level ${level} does not cover this goal`)
  return { reasons, evidence: found }
}

/** The merge report still waiting on the person for `goal`, if any: a policy close leaves it live. */
function liveReportOf(board, goal) {
  const [id, report] = Object.entries(board.reports)
    .find(([, r]) => r.goal === goal && r.state === 'to_person') ?? []
  return id === undefined ? {} : { report: id, report_state: report.state, awaits_push_ok: true }
}

/** Closes a goal: with the person's client sign-off (`by: 'client'`). */
export function closeGoal(board, {
  goal, level, evidence, paths, current, sensitive, at, docs,
}) {
  const next = normalizeBoard(structuredClone(board))
  const row = next.goals[goal]
  need(row !== undefined, `unknown goal: ${goal}`)
  need(row.closed === undefined, `${goal} is already closed`)
  const stored = CLOSURE_LEVELS.includes(level) ? level : FALLBACK
  if (clientSigned(row)) {
    row.closed = { at, by: 'client', level: stored, evidence: supplied(next, goal, evidence) }
    row.archived = true
    return next
  }
  const found = policyCheck(next, {
    goal, level: stored, evidence, paths, current, sensitive, docs,
  })
  need(found.reasons.length === 0, `${goal} needs the person: ${found.reasons.join('; ')}`)
  row.closed = {
    at, by: 'policy', level: stored, evidence: found.evidence, ...liveReportOf(next, goal),
  }
  return next
}

/** The `close` word's board change. */
export function closeFor(dest, board, { goal, evidence, paths, at }) {
  const level = closureOf(dest)
  const row = board.goals[goal]
  const needsPaths = level !== FALLBACK && row !== undefined && !clientSigned(row)
  return closeGoal(board, {
    goal, level, evidence, at, sensitive: profileSensitive(dest),
    docs: docsMatcher(loadStandards(dest).docs),
    paths: needsPaths ? derivedPaths(dest, row, paths) : undefined,
    current: needsPaths ? currentTreeOf(dest, row) : undefined,
  })
}

/** The tree the goal's fix branch points at now, or undefined when it cannot be read. */
function currentTreeOf(dest, row) {
  const branch = row.concerns?.fixed?.branch
  if (branch === undefined) return undefined
  try {
    return treeOf(dest, branch)
  } catch {
    return undefined
  }
}
