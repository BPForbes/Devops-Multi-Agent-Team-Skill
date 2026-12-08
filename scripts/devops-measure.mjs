#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isMain } from './devops-main.mjs'
import { findSymbol, projectMap } from './devops-project-map.mjs'
import { moduleMap, reuseSearch } from './devops-research.mjs'

const CHARS_PER_TOKEN = 4
const JSON_INDENT = 2
const PERCENT = 100
export const DEFAULT_TASKS = [
  { name: 'add a lint pattern', files: ['scripts/devops-lint-rules.mjs'],
    terms: ['lintCheck', 'PATTERNS', 'leveled'] },
  { name: 'change a permission check', files: ['scripts/devops-permissions.mjs'],
    terms: ['authorize', 'checkRow', 'TOOL_VERB'] },
  { name: 'extend the board', files: ['scripts/devops-board.mjs'],
    terms: ['normalizeBoard', 'teamSeats', 'isExempt'] },
  { name: 'change standards validation', files: ['scripts/devops-standards.mjs'],
    terms: ['validateStandards', 'loadStandards', 'checkShape'] },
]

const tokens = value => Math.ceil(JSON.stringify(value, null, JSON_INDENT).length / CHARS_PER_TOKEN)

/** A copy of the tracked files, so the "before" run sees no index. */
function plainCopy(dest) {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'measure-'))
  const names = execFileSync('git', ['ls-files', '-z'], { cwd: dest, encoding: 'utf8' })
    .split('\0').filter(Boolean)
  for (const rel of names) {
    const from = path.join(dest, rel)
    if (!fs.existsSync(from)) continue
    fs.mkdirSync(path.dirname(path.join(copy, rel)), { recursive: true })
    fs.copyFileSync(from, path.join(copy, rel))
  }
  return copy
}

function before(copy, task) {
  const map = tokens(moduleMap(copy))
  const search = tokens(reuseSearch(copy, task.terms))
  return { module_map: map, reuse_search: search, total: map + search }
}

function after(dest, task) {
  const map = tokens(projectMap(dest, { files: task.files }))
  const finds = tokens(task.terms.map(term => findSymbol(dest, term)))
  return { project_map: map, symbol_find: finds, total: map + finds }
}

/** Tokens a seat reads per task: module_map plus reuse_search, against project_map plus symbol_find. */
export function measure(dest, tasks = DEFAULT_TASKS) {
  const copy = plainCopy(dest)
  try {
    const rows = tasks.map(task => ({
      task: task.name, before: before(copy, task), after: after(dest, task),
    }))
    const sum = pick => rows.reduce((total, row) => total + pick(row), 0)
    return { rows, before: sum(r => r.before.total), after: sum(r => r.after.total),
      afterMapOnly: sum(r => r.after.project_map) }
  } finally {
    fs.rmSync(copy, { recursive: true, force: true })
  }
}

function print(result) {
  console.log('task | before: module_map + reuse_search | after: project_map + symbol_find')
  for (const r of result.rows) {
    console.log(`${r.task} | ${r.before.total} (${r.before.module_map} + ${r.before.reuse_search})`
      + ` | ${r.after.total} (${r.after.project_map} + ${r.after.symbol_find})`)
  }
  const saved = Math.round((1 - result.after / result.before) * PERCENT)
  console.log(`total tokens | ${result.before} | ${result.after} (${saved}% fewer)`)
  console.log(`project_map alone | ${result.afterMapOnly}`)
}

if (isMain(import.meta.url)) {
  try {
    const at = process.argv.indexOf('--dest')
    const dest = path.resolve(at >= 0 ? process.argv[at + 1] : process.cwd())
    const result = measure(dest)
    if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2))
    else print(result)
  } catch (error) {
    console.error(`devops-measure: ${error.message}`)
    process.exitCode = 2
  }
}
