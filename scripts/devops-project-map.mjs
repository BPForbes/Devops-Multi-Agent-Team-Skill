#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { freshIndex, readIndex, refreshIndex, symbolFind } from './devops-index.mjs'
import { isMain } from './devops-main.mjs'
import { installLine, isInstalled } from './devops-packages.mjs'
import { rankedFiles } from './devops-rank.mjs'
import { moduleOf, safeId, safeLabel } from './devops-research.mjs'
import { resolveDest } from './devops-setup.mjs'
import { loadStandards } from './devops-standards.mjs'

const CHARS_PER_TOKEN = 4
const MAX_SHOWN_PER_FILE = 6
const RANK_DIGITS = 6
const MAX_MAP_EDGES = 60
const TOPIC_WORD = /[A-Za-z0-9]{3,}/g
const MAX_TOPIC_WORDS = 12
const KIND_ORDER = ['class', 'interface', 'struct', 'trait', 'type', 'enum', 'function', 'method']

const SEPARATOR_TOKENS = 1
const tokensOf = text => Math.ceil(text.length / CHARS_PER_TOKEN)

/**
 * The fresh index, or one refreshed first (changed files only). With `refresh` false, the stored
 * index as it is, stale or not; null when there is none.
 */
export function ensureIndex(dest, { refresh = true, tools } = {}) {
  if (!refresh) return readIndex(dest)
  const fresh = freshIndex(dest)
  if (fresh !== null) return fresh
  refreshIndex(dest, { tools })
  return readIndex(dest)
}

function topicFiles(index, topic) {
  const words = (topic.match(TOPIC_WORD) ?? []).slice(0, MAX_TOPIC_WORDS).map(w => w.toLowerCase())
  const hit = new Set()
  for (const s of index.symbols) {
    if (words.some(w => s.name.toLowerCase().includes(w))) hit.add(s.file)
  }
  for (const rel of Object.keys(index.files)) {
    if (words.some(w => rel.toLowerCase().includes(w))) hit.add(rel)
  }
  return hit
}

function focusOf(index, query) {
  const focus = new Set((query.files ?? []).filter(f => index.files[f]))
  if (query.topic) for (const f of topicFiles(index, query.topic)) focus.add(f)
  if (query.symbol) for (const d of symbolFind(index, query.symbol).definitions) focus.add(d.file)
  return focus
}

function symbolOrder(index, inbound) {
  return (a, b) => Number(b.exported) - Number(a.exported)
    || (inbound.get(b.name) ?? 0) - (inbound.get(a.name) ?? 0)
    || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.line - b.line
}

function inboundCounts(index) {
  const inbound = new Map()
  for (const r of index.refs) {
    if (r.symbol) inbound.set(r.symbol, (inbound.get(r.symbol) ?? 0) + r.count)
  }
  return inbound
}

const symbolText = s => `${s.kind} ${s.scope ? `${s.scope}.` : ''}${s.name}:${s.line}`

function fitBudget(index, order, { budget, focus }) {
  const inbound = inboundCounts(index)
  const byFile = new Map()
  for (const s of index.symbols) byFile.set(s.file, [...(byFile.get(s.file) ?? []), s])
  const lines = []
  const shown = []
  let used = 0
  for (const { file, rank } of order) {
    if (!byFile.has(file) && !focus.has(file)) continue
    const head = file
    const headCost = tokensOf(head) + SEPARATOR_TOKENS
    if (used + headCost > budget) break
    const chosen = []
    used += headCost
    const sorted = (byFile.get(file) ?? []).sort(symbolOrder(index, inbound))
    for (const s of sorted.slice(0, MAX_SHOWN_PER_FILE)) {
      const cost = tokensOf(symbolText(s)) + SEPARATOR_TOKENS
      if (used + cost > budget) break
      chosen.push(s)
      used += cost
    }
    lines.push(chosen.length > 0 ? `${head}\n  ${chosen.map(symbolText).join('; ')}` : head)
    shown.push({ file, rank: Number(rank.toFixed(RANK_DIGITS)) })
  }
  return { text: lines.join('\n'), files: shown, tokens: used }
}

function mermaidFor(index, shown) {
  const inside = new Set(shown.map(f => f.file))
  const edges = new Map()
  for (const r of index.refs) {
    if (!inside.has(r.from) || !inside.has(r.to)) continue
    const key = `${moduleOf(r.from)}\u0000${moduleOf(r.to)}`
    if (moduleOf(r.from) !== moduleOf(r.to)) edges.set(key, (edges.get(key) ?? 0) + r.count)
  }
  const lines = ['graph TD']
  const modules = new Set(shown.map(f => moduleOf(f.file)))
  for (const m of modules) lines.push(`  ${safeId(m)}["${safeLabel(m)}"]`)
  const top = [...edges].sort((a, b) => b[1] - a[1]).slice(0, MAX_MAP_EDGES)
  for (const [key, count] of top) {
    const [from, to] = key.split('\u0000')
    lines.push(`  ${safeId(from)} -->|${count}| ${safeId(to)}`)
  }
  return lines.join('\n')
}

/** The ranked, budgeted map for files, a topic or a symbol, in tree text and Mermaid form. */
export function projectMap(destInput, query = {}, roots) {
  const dest = resolveDest(destInput, roots)
  const index = ensureIndex(dest, { refresh: query.refresh !== false, tools: query.tools })
  if (index === null) throw new Error('no index yet: run project_map with refresh')
  const budget = query.maxTokens ?? loadStandards(dest).map.maxTokens
  const focus = focusOf(index, query)
  const order = rankedFiles(Object.keys(index.files), index.refs, focus)
  const fit = fitBudget(index, order, { budget, focus })
  const methods = [...new Set(fit.files.map(f => index.files[f.file].method).filter(Boolean))]
  return {
    dest, budget, tokens: fit.tokens, focus: [...focus].sort(), files: fit.files, text: fit.text,
    ...(query.mermaid ? { mermaid: mermaidFor(index, fit.files) } : {}), methods,
    truncated: fit.files.length < order.length,
    note: `Precision by method: ${methods.join(', ') || 'none'}. Ranked by PageRank over file `
      + 'references, personalized to the focus files.',
  }
}

/** symbolFind for a project folder, refreshing the index first when it is stale. */
export function findSymbol(destInput, name, roots) {
  const dest = resolveDest(destInput, roots)
  return { dest, ...symbolFind(ensureIndex(dest), name) }
}

const DIGEST_FILE = path.join('.devops', 'index', 'digest.txt')
const DIGEST_TIMEOUT_MS = 120000
const DEFAULT_DIGEST_FILES = 20
const MAX_ERROR_CHARS = 300

function runGitingest(dest, files) {
  const patterns = files.flatMap(f => ['-i', f])
  const out = path.join(dest, DIGEST_FILE)
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' }
  const ran = spawnSync('gitingest', [dest, '-o', out, ...patterns], {
    env, encoding: 'utf8', shell: false, timeout: DIGEST_TIMEOUT_MS,
  })
  return { ok: ran.status === 0, out, err: (ran.stderr ?? '').trim().slice(0, MAX_ERROR_CHARS) }
}

/**
 * A plain-text digest of the ranked files, made by the local gitingest program when it is
 * installed; otherwise the install line. Nothing is sent anywhere.
 */
export function projectDigest(destInput, query = {}, roots) {
  const dest = resolveDest(destInput, roots)
  const run = query.run ?? runGitingest
  if (query.run === undefined && !isInstalled('gitingest', dest)) {
    return { dest, installed: false, install: installLine('gitingest'),
      note: 'gitingest is optional and runs locally; install it to get a digest.' }
  }
  const map = projectMap(dest, query, roots)
  const limit = query.maxFiles ?? DEFAULT_DIGEST_FILES
  const files = map.files.map(f => f.file).filter(f => !f.startsWith('-')).slice(0, limit)
  const made = run(dest, files)
  if (!made.ok) throw new Error(`gitingest failed: ${made.err}`)
  const bytes = fs.existsSync(made.out) ? fs.statSync(made.out).size : 0
  return { dest, installed: true, files, digest: path.relative(dest, made.out), bytes,
    note: 'Written under .devops/index; it stays on this machine.' }
}

const USAGE = 'usage: devops-project-map map|find|digest [--dest DIR] [--file F]... [--topic T] '
  + '[--symbol S] [--max-tokens N] [--json] | find NAME'

function optionsOf(argv) {
  const values = flag => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]] : []))
  const [tokens] = values('--max-tokens')
  return {
    dest: path.resolve(values('--dest')[0] ?? process.cwd()), files: values('--file'),
    topic: values('--topic')[0], symbol: values('--symbol')[0], mermaid: argv.includes('--mermaid'),
    maxTokens: tokens === undefined ? undefined : Number(tokens),
  }
}

function main(argv) {
  const [command, name] = argv
  const { dest, ...query } = optionsOf(argv)
  if (!['map', 'find', 'digest'].includes(command)) throw new Error(USAGE)
  const run = { map: () => projectMap(dest, query), find: () => findSymbol(dest, name),
    digest: () => projectDigest(dest, query) }
  const out = run[command]()
  const asJson = argv.includes('--json') || command !== 'map'
  console.log(asJson ? JSON.stringify(out, null, 2) : out.text)
}

if (isMain(import.meta.url)) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(`devops-project-map: ${error.message}`)
    process.exitCode = 2
  }
}
