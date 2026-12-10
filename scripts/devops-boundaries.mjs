#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { isMain } from './devops-main.mjs'
import { installLine, isInstalled } from './devops-packages.mjs'
import { IMPORT_LANGUAGES } from './devops-imports.mjs'
import {
  encodeImport, extensionTable, importSites, languageOf, moduleNames, moduleOf, targetModule,
} from './devops-research.mjs'
import { resolveDest, walk } from './devops-setup.mjs'
import { git } from './devops-tags.mjs'

export const BOUNDARIES_FILE = path.join('.devops', 'boundaries.json')
const TOP_KEYS = ['schemaVersion', 'about', 'forbidden', 'allowed']
const RULE_KEYS = ['name', 'comment', 'severity', 'from', 'to']
const SIDE_KEYS = ['module', 'path', 'moduleNot', 'pathNot']
const SEVERITIES = ['error', 'warn']
const MAX_PATTERN = 200
const MAX_FILES = 3000
const MAX_FILE_BYTES = 200 * 1024

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const unknown = (value, keys, where) => Object.keys(value)
  .filter(key => !keys.includes(key)).map(key => `${where}.${key} is not a known key`)

function patternProblem(text, where) {
  if (typeof text !== 'string' || text === '' || text.length > MAX_PATTERN) {
    return [`${where} must be a pattern of at most ${MAX_PATTERN} characters`]
  }
  try {
    new RegExp(text)
    return []
  } catch {
    return [`${where} is not a valid regular expression`]
  }
}

function sideProblems(side, where) {
  if (!isObject(side)) return [`${where} must be an object`]
  const given = Object.keys(side).filter(key => SIDE_KEYS.includes(key))
  return [...unknown(side, SIDE_KEYS, where),
    ...(given.length === 0 ? [`${where} needs at least one of ${SIDE_KEYS.join(', ')}`] : []),
    ...given.flatMap(key => patternProblem(side[key], `${where}.${key}`))]
}

function ruleProblems(rule, where, kind) {
  if (!isObject(rule)) return [`${where} must be an object`]
  const named = typeof rule.name === 'string' && rule.name !== ''
  const severity = rule.severity === undefined || SEVERITIES.includes(rule.severity)
  return [...unknown(rule, RULE_KEYS, where),
    ...(named ? [] : [`${where}.name must be text`]),
    ...(severity ? [] : [`${where}.severity must be one of ${SEVERITIES.join(', ')}`]),
    ...(kind === 'allowed' && rule.severity !== undefined
      ? [`${where}.severity is for forbidden rules`] : []),
    ...sideProblems(rule.from, `${where}.from`), ...sideProblems(rule.to, `${where}.to`)]
}

/** Problems with a boundaries file; unknown keys are errors, as in standards.json. */
export function boundaryProblems(data) {
  if (!isObject(data)) return ['boundaries.json must be an object']
  const lists = ['forbidden', 'allowed'].flatMap(kind => {
    const rules = data[kind] ?? []
    if (!Array.isArray(rules)) return [`${kind} must be a list`]
    return rules.flatMap((rule, i) => ruleProblems(rule, `${kind}[${i}]`, kind))
  })
  return [...unknown(data, TOP_KEYS, 'boundaries.json'),
    ...(data.schemaVersion === 1 ? [] : ['schemaVersion must be 1']), ...lists]
}

/** The project's .devops/boundaries.json, validated; null when there is none. */
export function loadBoundaries(dest) {
  let text
  try {
    text = fs.readFileSync(path.join(dest, BOUNDARIES_FILE), 'utf8')
  } catch {
    return null
  }
  const data = JSON.parse(text)
  const problems = boundaryProblems(data)
  if (problems.length > 0) throw new Error(`${BOUNDARIES_FILE}: ${problems.join('; ')}`)
  return { forbidden: data.forbidden ?? [], allowed: data.allowed ?? [] }
}

function sideMatches(side, module, file) {
  const test = (pattern, value) => new RegExp(pattern).test(value)
  if (side.module !== undefined && !test(side.module, module)) return false
  if (side.moduleNot !== undefined && test(side.moduleNot, module)) return false
  if (side.path !== undefined && !test(side.path, file)) return false
  return side.pathNot === undefined || !test(side.pathNot, file)
}

const ruleMatches = (rule, edge) => sideMatches(rule.from, edge.fromModule, edge.from)
  && sideMatches(rule.to, edge.toModule, edge.to)

function violationOf(edge, rule, severity) {
  const why = rule.comment ? ` (${rule.comment})` : ''
  return { ...edge, rule: rule.name, severity,
    message: `${edge.fromModule} may not depend on ${edge.toModule}${why}` }
}

/** The edges that break a forbidden rule, or that match no allowed rule when there are any. */
export function violationsOf(edges, rules) {
  const out = []
  for (const edge of edges) {
    const hit = rules.forbidden.find(rule => ruleMatches(rule, edge))
    if (hit) {
      out.push(violationOf(edge, hit, hit.severity ?? 'error'))
      continue
    }
    const scoped = rules.allowed.filter(rule => sideMatches(rule.from, edge.fromModule, edge.from))
    if (scoped.length > 0 && !scoped.some(rule => ruleMatches(rule, edge))) {
      out.push(violationOf(edge, { name: 'not-allowed' }, 'error'))
    }
  }
  return out
}

/** The module-to-module edges one file's text declares, resolved against `names`, by line. */
export function edgesOfText(rel, text, language, names) {
  const fromModule = moduleOf(rel)
  const edges = []
  for (const { imp, line } of importSites(rel, text, language)) {
    const code = encodeImport(imp)
    const toModule = targetModule(code, names)
    if (!toModule || toModule === fromModule) continue
    const value = code.slice(code.indexOf(':') + 1)
    const to = code.startsWith('path:') || code.startsWith('root:') ? value : toModule
    edges.push({ from: rel, to, fromModule, toModule, line })
  }
  return edges
}

const keyOf = e => `${e.fromModule}\0${e.toModule}\0${e.to}`

const addedEdges = (head, base) => {
  const seen = new Set(base.map(keyOf))
  return head.filter(edge => !seen.has(keyOf(edge)))
}

function moduleIds(dest) {
  return [...new Set(walk(dest).files.map(moduleOf))]
}

/**
 * The violations among the edges a change adds. `files` lists the changed code files; `read` and
 * `readBase` return a file's text now and before (null when it did not exist).
 */
export function newViolations(dest, files, { read, readBase }) {
  const rules = loadBoundaries(dest)
  if (rules === null) return []
  const names = moduleNames(moduleIds(dest))
  const out = []
  for (const { rel, language } of files) {
    const head = edgesOfText(rel, read(rel) ?? '', language, names)
    const base = edgesOfText(rel, readBase(rel) ?? '', language, names)
    out.push(...violationsOf(addedEdges(head, base), rules))
  }
  return out
}

/** The commit `base` and `head` share; a failed lookup is an error, not an empty change. */
export function mergeBase(dest, base, head = 'HEAD') {
  const ran = git(dest, ['merge-base', base, head])
  if (!ran.ok) throw new Error(ran.err || `git merge-base ${base} ${head} failed`)
  return ran.out.trim()
}

/**
 * A reader of files as they were before the change; null where the file did not exist. A range
 * reads the merge base of `base` and `head` (the same baseline as `base...head`), else HEAD.
 */
export function baseReader(dest, base, head = 'HEAD') {
  const ref = base ? mergeBase(dest, base, head) : 'HEAD'
  return rel => {
    const shown = git(dest, ['show', `${ref}:./${rel}`])
    return shown.ok ? shown.out : null
  }
}

function treeReader(dest) {
  return rel => {
    try {
      const full = path.join(dest, rel)
      return fs.statSync(full).size > MAX_FILE_BYTES ? null : fs.readFileSync(full, 'utf8')
    } catch {
      return null
    }
  }
}

/** The names that are code files, with their language. */
export function codeFiles(dest, names) {
  const table = extensionTable(dest)
  return names.flatMap(rel => {
    const language = languageOf(rel, table)
    return language ? [{ rel, language }] : []
  })
}

const mustList = (dest, args) => {
  const ran = git(dest, args)
  if (!ran.ok) throw new Error(ran.err || `git ${args[0]} failed`)
  return ran.out.split('\0').filter(Boolean)
}

/**
 * The files the working tree changes since the merge base with `base`: committed, uncommitted and
 * untracked, the same snapshot the tree reader reads.
 */
function changedNames(dest, base) {
  const since = mergeBase(dest, base)
  const changed = mustList(dest, ['diff', '--name-only', '--no-renames', '-z', since])
  const untracked = mustList(dest, ['ls-files', '--others', '--exclude-standard', '-z'])
  return [...new Set([...changed, ...untracked])]
}

const DEPCRUISE_TIMEOUT_MS = 120000
const DEPCRUISE_MAX_BUFFER = 64 * 1024 * 1024
const ENGINES = ['builtin', 'dependency-cruiser']

function depcruiseBinary(dest) {
  const local = path.join(dest, 'node_modules', '.bin', 'depcruise')
  if (fs.existsSync(local)) return local
  return isInstalled('dependency-cruiser', dest) ? 'depcruise' : null
}

/**
 * The module-to-module edges dependency-cruiser resolves for `rels` (its own resolver follows
 * aliases, tsconfig paths and dynamic imports); null when the program is not installed or fails.
 */
export function depcruiseEdges(dest, rels) {
  const bin = depcruiseBinary(dest)
  if (bin === null || rels.length === 0) return null
  const ran = spawnSync(bin, ['--no-config', '--output-type', 'json', ...rels], {
    cwd: dest, encoding: 'utf8', shell: false, timeout: DEPCRUISE_TIMEOUT_MS,
    maxBuffer: DEPCRUISE_MAX_BUFFER,
  })
  if (ran.stdout === '' || ran.stdout === undefined) return null
  try {
    return JSON.parse(ran.stdout).modules.flatMap(mod => (mod.dependencies ?? [])
      .filter(dep => !dep.couldNotResolve && dep.resolved && !dep.coreModule
        && !dep.resolved.startsWith('node_modules/'))
      .map(dep => ({ from: mod.source, to: dep.resolved, fromModule: moduleOf(mod.source),
        toModule: moduleOf(dep.resolved) }))
      .filter(edge => edge.fromModule !== edge.toModule))
  } catch {
    return null
  }
}

function checkWithDepcruise(dest, rules, files, scope) {
  const edges = depcruiseEdges(dest, files.map(f => f.rel))
  if (edges === null) {
    const install = installLine('dependency-cruiser')
    return { dest, engine: 'builtin', install,
      note: 'dependency-cruiser is not installed or failed; the built-in importer ran.' }
  }
  return { dest, engine: 'dependency-cruiser', scope, violations: violationsOf(edges, rules) }
}

const MAX_LISTED = 20

function tooLarge(dest, rel) {
  try {
    return fs.statSync(path.join(dest, rel)).size > MAX_FILE_BYTES
  } catch {
    return false
  }
}

const isReadable = ({ rel, language }) => IMPORT_LANGUAGES.has(language) || rel.endsWith('.csproj')

/**
 * The code files to check and what was left out: files past the cap, files too large to read and
 * languages whose imports are not read. `complete` is true only when nothing was left out.
 */
function selectFiles(dest, base) {
  const listing = base ? { files: changedNames(dest, base), truncated: false } : walk(dest)
  const all = codeFiles(dest, listing.files)
  const kept = all.slice(0, MAX_FILES)
  const large = kept.filter(f => tooLarge(dest, f.rel)).map(f => f.rel)
  const unsupported = {}
  for (const f of kept.filter(f => !isReadable(f))) {
    unsupported[f.language] = (unsupported[f.language] ?? 0) + 1
  }
  const skipped = { overCap: all.length - kept.length, walkCut: listing.truncated,
    tooLarge: large.slice(0, MAX_LISTED), tooLargeCount: large.length, unsupported }
  const complete = skipped.overCap === 0 && !listing.truncated && large.length === 0
    && Object.keys(unsupported).length === 0
  const code = kept.filter(f => isReadable(f) && !large.includes(f.rel))
  return { code, coverage: { files: code.length, complete, skipped } }
}

const COVERAGE_NOTE =
  'Some files were not checked (see coverage.skipped): this is not a full check.'

function withCoverage(result, coverage) {
  const partial = !coverage.complete
  const scope = partial && result.scope === 'all' ? 'partial' : result.scope
  return { ...result, scope, coverage, ...(partial ? { note: COVERAGE_NOTE } : {}) }
}

/** Every edge in the working tree that breaks the rules, or only the new ones against `base`. */
export function checkBoundaries(destInput, { base, roots, engine = 'builtin' } = {}) {
  if (!ENGINES.includes(engine)) throw new Error(`engine must be one of ${ENGINES.join(', ')}`)
  const dest = resolveDest(destInput, roots)
  const rules = loadBoundaries(dest)
  if (rules === null) {
    return { dest, rules: 0, scope: 'none', violations: [], note: 'No .devops/boundaries.json.' }
  }
  const { code, coverage } = selectFiles(dest, base)
  const count = rules.forbidden.length + rules.allowed.length
  if (engine === 'dependency-cruiser') {
    const scope = base ? `edges from files changed since ${base}` : 'all'
    const via = checkWithDepcruise(dest, rules, code, scope)
    if (via.violations !== undefined) return withCoverage({ ...via, rules: count }, coverage)
    return { ...checkBoundaries(dest, { base, roots }), ...via }
  }
  const readers = { read: treeReader(dest), readBase: base ? baseReader(dest, base) : () => null }
  const violations = newViolations(dest, code, readers)
  const scope = base ? `new since ${base}` : 'all'
  return withCoverage({ dest, rules: count, scope, violations }, coverage)
}

function main(argv) {
  const value = flag => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
  const dest = path.resolve(value('--dest') ?? process.cwd())
  const result = checkBoundaries(dest, { base: value('--base'), engine: value('--engine') })
  console.log(JSON.stringify(result, null, 2))
  return result.violations.some(v => v.severity === 'error') ? 1 : 0
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`devops-boundaries: ${error.message}`)
    process.exitCode = 2
  }
}
