#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { isMain } from './devops-main.mjs'
import { PACKAGE_ROOT, checkTool, loadServices } from './devops-setup.mjs'

export const TIERS = ['default', 'required', 'recommended']
export const KINDS = ['npm', 'pip', 'binary', 'builtin', 'remote']
export const INSTALL_MANAGERS = ['npm', 'pip', 'brew', 'apt', 'go']
const ROW_KEYS = [
  'id', 'tier', 'kind', 'license', 'purpose', 'usedBy', 'detect', 'install', 'note', 'npmName',
]
const DETECT_KEYS = ['command', 'module', 'service', 'url']
const ID = /^[a-z][a-z0-9-]*$/

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const isText = v => typeof v === 'string' && v !== ''
const unknown = (value, known, where) => Object.keys(value)
  .filter(key => !known.includes(key)).map(key => `${where}.${key} is not a known key`)

function detectProblems(detect, where) {
  if (!isObject(detect)) return [`${where}.detect must be an object`]
  const given = Object.keys(detect).filter(key => DETECT_KEYS.includes(key))
  const text = given.every(key => isText(detect[key]))
  const one = given.length === 1 ? [] : [`${where}.detect needs exactly one of ${DETECT_KEYS}`]
  return [...unknown(detect, DETECT_KEYS, `${where}.detect`), ...one,
    ...(text ? [] : [`${where}.detect values must be text`])]
}

function installProblems(install, where) {
  if (install === undefined) return []
  if (!isObject(install)) return [`${where}.install must be an object`]
  const lines = Object.values(install).every(isText)
  const known = Object.keys(install).filter(key => INSTALL_MANAGERS.includes(key))
  return [...unknown(install, INSTALL_MANAGERS, `${where}.install`),
    ...(known.length > 0 ? [] : [`${where}.install needs at least one install line`]),
    ...(lines ? [] : [`${where}.install lines must be text`])]
}

/** `npmName` is the registry name of an npm package whose id is a command, such as tsc. */
function npmNameProblems(row, where) {
  if (row.npmName === undefined) return []
  if (row.kind !== 'npm') return [`${where}.npmName belongs to an npm package`]
  return isText(row.npmName) ? [] : [`${where}.npmName must be text`]
}

function fieldProblems(row, where) {
  const listed = Array.isArray(row.usedBy) && row.usedBy.every(isText)
  const named = typeof row.id === 'string' && ID.test(row.id)
  return [
    ...(named ? [] : [`${where}.id must be a lowercase name`]),
    ...(TIERS.includes(row.tier) ? [] : [`${where}.tier must be one of ${TIERS}`]),
    ...(KINDS.includes(row.kind) ? [] : [`${where}.kind must be one of ${KINDS}`]),
    ...(isText(row.license) ? [] : [`${where}.license must be an SPDX id`]),
    ...(isText(row.purpose) ? [] : [`${where}.purpose must be text`]),
    ...(listed ? [] : [`${where}.usedBy must be a list of feature ids`]),
  ]
}

function rowProblems(row, index) {
  const where = `packages[${index}]`
  if (!isObject(row)) return [`${where} must be an object`]
  const needsInstall = row.tier !== 'default' && row.kind !== 'remote' && row.install === undefined
  return [...unknown(row, ROW_KEYS, where), ...fieldProblems(row, where),
    ...npmNameProblems(row, where), ...detectProblems(row.detect, where),
    ...installProblems(row.install, where),
    ...(needsInstall ? [`${where}.install is needed for a ${row.tier} package`] : [])]
}

/** Problems with a packages file; unknown keys are errors, as in standards.json. */
export function packageProblems(data) {
  if (!isObject(data)) return ['packages.json must be an object']
  const rows = Array.isArray(data.packages) ? data.packages : []
  const ids = rows.map(row => row?.id)
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i).map(id => `duplicate id ${id}`)
  return [
    ...unknown(data, ['schemaVersion', 'about', 'packages'], 'packages.json'),
    ...(data.schemaVersion === 1 ? [] : ['schemaVersion must be 1']),
    ...(Array.isArray(data.packages) ? [] : ['packages must be a list']),
    ...rows.flatMap(rowProblems), ...dupes,
  ]
}

/** The shipped packages.json, checked; throws with every problem named. */
export function loadPackages() {
  const data = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'packages.json'), 'utf8'))
  const problems = packageProblems(data)
  if (problems.length > 0) throw new Error(`packages.json: ${problems.join('; ')}`)
  return data.packages
}

/** The folder of an installed npm module, found under dest or this package; null if absent. */
export function moduleDir(name, dest) {
  for (const base of [dest, PACKAGE_ROOT]) {
    for (let dir = path.resolve(base); ; dir = path.dirname(dir)) {
      const found = path.join(dir, 'node_modules', name)
      if (fs.existsSync(path.join(found, 'package.json'))) return found
      if (dir === path.dirname(dir)) break
    }
  }
  return null
}

const moduleInstalled = (name, dest) => moduleDir(name, dest) !== null

function verifyOf(detect, dest) {
  if (detect.command !== undefined) return detect.command
  return loadServices(dest).services.find(s => s.id === detect.service)?.toolchain?.verify
}

/** Whether one package is present, using the setup script's own tool check. */
export function detectOne(row, dest) {
  if (row.detect.module !== undefined) return moduleInstalled(row.detect.module, dest)
  if (row.detect.url !== undefined) return true
  return checkTool(verifyOf(row.detect, dest)).installed === true
}

/** Whether the package with this id is installed; false for an id that is not listed. */
export function isInstalled(id, dest = process.cwd()) {
  const row = loadPackages().find(r => r.id === id)
  return row !== undefined && detectOne(row, dest)
}

/** Each package with `installed` true or false. */
export function detectPackages(dest = process.cwd()) {
  return loadPackages().map(row => ({ ...row, installed: detectOne(row, dest) }))
}

/** Per tier, the packages installed and missing (by id). */
export function packageReport(dest = process.cwd()) {
  const found = detectPackages(dest)
  return Object.fromEntries(TIERS.map(tier => {
    const rows = found.filter(row => row.tier === tier)
    const ids = want => rows.filter(row => row.installed === want).map(row => row.id)
    return [tier, { installed: ids(true), missing: ids(false) }]
  }))
}

/** The first install line of the package with this id, or undefined. */
export function installLine(id) {
  const row = loadPackages().find(r => r.id === id)
  return row?.install === undefined ? undefined : Object.values(row.install)[0]
}

/** Missing recommended packages, each with its install line and what it unlocks. */
export function recommendations(dest = process.cwd()) {
  return detectPackages(dest)
    .filter(row => row.tier === 'recommended' && !row.installed)
    .map(row => ({
      id: row.id, license: row.license, purpose: row.purpose, unlocks: row.usedBy,
      install: Object.values(row.install)[0], installAll: row.install,
    }))
}

/** The missing required packages a feature needs, each with why and how to install. */
export function requiredProblems(feature, dest = process.cwd()) {
  return detectPackages(dest)
    .filter(row => row.tier === 'required' && !row.installed && row.usedBy.includes(feature))
    .map(row => ({ id: row.id, purpose: row.purpose, install: row.install }))
}

const USAGE = 'usage: devops-packages report|recommend [--dest DIR] [--json]'

function printReport(report) {
  for (const [tier, { installed, missing }] of Object.entries(report)) {
    const names = ids => ids.join(', ') || '(none)'
    console.log(`${tier}: installed ${names(installed)}; missing ${names(missing)}`)
  }
}

function printRecommend(list) {
  if (list.length === 0) console.log('every recommended package is installed')
  for (const r of list) {
    console.log(`${r.id} (${r.license}): ${r.purpose}`)
    console.log(`  unlocks ${r.unlocks.join(', ')}\n  ${r.install}`)
  }
}

/** The command line: `report` or `recommend`, as text or --json. */
function main(argv) {
  const [command] = argv
  const at = argv.indexOf('--dest')
  const dest = at >= 0 ? argv[at + 1] : process.cwd()
  if (!['report', 'recommend'].includes(command)) throw new Error(USAGE)
  const out = command === 'report' ? packageReport(dest) : recommendations(dest)
  if (argv.includes('--json')) return console.log(JSON.stringify(out, null, 2))
  return command === 'report' ? printReport(out) : printRecommend(out)
}

if (isMain(import.meta.url)) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(`devops-packages: ${error.message}`)
    process.exitCode = 2
  }
}
