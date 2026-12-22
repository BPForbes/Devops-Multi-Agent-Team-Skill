// The advisor's settings: which higher model a seat consults, and how. The
// project's .devops/advisor.json goes over the package's advisor.json. A model
// an earlier version stored in .devops/standards.json (`advisor.model`) is
// still read, under the advisor file, and is not moved.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { assertInside } from './devops-setup.mjs'
import { loadStandards } from './devops-standards.mjs'
import { writeConfig } from './devops-store.mjs'

export const ADVISOR_FILE = '.devops/advisor.json'
const PACKAGE_FILE = fileURLToPath(new URL('../advisor.json', import.meta.url))
const DEFAULT_SOURCE = 'advisor.json (default)'
const LEGACY_SOURCE = '.devops/standards.json'
const MAX_MODEL = 80
const MODEL_RE = /^[\w.:@/[\]-]+$/
const SETTINGS = ['model', 'method']
const WRITE_OPS = ['set', 'unset']

// `/advisor` cannot be run or detected by the server, so `subagent`, which
// needs neither, is the default.
const HOW = {
  subagent: model => 'spawn a one-off, read-only subagent (Read, Grep and Glob only; no new '
    + `role or agent file) with model \`${model}\`, or ask Orchestration to if you cannot spawn`,
  advisor: model => `consult the advisor (the client sets it with \`/advisor ${model}\`; off from `
    + '2027-01-05 unless CLAUDE_CODE_ENABLE_DEPRECATED_ADVISOR=1)',
}
export const ADVISOR_METHODS = Object.freeze(Object.keys(HOW))

/** How a seat consults `model` by `method`, as a clause of an instruction. */
export const consultStep = (method, model) => HOW[method](model)

const validModel = model => typeof model === 'string' && model.length <= MAX_MODEL
  && MODEL_RE.test(model)

/** Problems with an advisor file; unknown keys are errors, as in standards.json. */
export function advisorProblems(settings) {
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) {
    return ['the advisor settings must be a JSON object']
  }
  const { schemaVersion, model, method } = settings
  const problems = Object.keys(settings)
    .filter(key => key !== 'schemaVersion' && !SETTINGS.includes(key))
    .map(key => `advisor.${key} is not a known setting`)
  if (schemaVersion !== 1) problems.push('schemaVersion must be 1')
  if (model !== undefined && !validModel(model)) {
    problems.push(`advisor.model must be a model name without spaces, at most ${MAX_MODEL} long`)
  }
  if (method !== undefined && !ADVISOR_METHODS.includes(method)) {
    problems.push(`advisor.method must be one of: ${ADVISOR_METHODS.join(', ')}`)
  }
  return problems
}

function readFile(file, label) {
  let settings
  try {
    settings = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`)
  }
  const problems = advisorProblems(settings)
  if (problems.length > 0) throw new Error(`${label}: ${problems.join('; ')}`)
  return settings
}

const projectSettings = dest => (fs.existsSync(path.join(dest, ADVISOR_FILE))
  ? readFile(path.join(dest, ADVISOR_FILE), ADVISOR_FILE) : { schemaVersion: 1 })

/** Each setting in effect with the file it comes from, as { value, source }. */
function layered(dest, own) {
  const base = readFile(PACKAGE_FILE, 'advisor.json')
  const legacy = { model: loadStandards(dest).advisor?.model }
  return Object.fromEntries(SETTINGS.map(key => {
    if (own[key] !== undefined) return [key, { value: own[key], source: ADVISOR_FILE }]
    if (legacy[key] !== undefined) return [key, { value: legacy[key], source: LEGACY_SOURCE }]
    return [key, { value: base[key], source: DEFAULT_SOURCE }]
  }))
}

const valuesOf = layers => Object.fromEntries(
  Object.entries(layers).map(([key, layer]) => [key, layer.value]))

/** The model and method in effect for the project at `dest`. */
export const loadAdvisor = dest => valuesOf(layered(dest, projectSettings(dest)))

/** `advisor` or `advisor.KEY` for config_get, as { value, source }. */
export function getAdvisorSetting(dest, keys) {
  const layers = layered(dest, projectSettings(dest))
  if (keys.length === 1) return { value: valuesOf(layers), source: 'merged' }
  const [, key] = keys
  if (keys.length > 2 || !SETTINGS.includes(key)) throw new Error(`no setting at ${keys.join('.')}`)
  return layers[key]
}

function changeProblems(after, { op, keys }) {
  if (!WRITE_OPS.includes(op)) return [`the advisor settings take ${WRITE_OPS.join(' or ')}`]
  if (keys.length !== 2 || !SETTINGS.includes(keys[1])) {
    const known = SETTINGS.map(key => `advisor.${key}`).join(' or ')
    return [`${keys.join('.')} is not a known setting; set ${known}`]
  }
  return advisorProblems(after)
}

function writeSettings(dest, settings) {
  const file = path.join(dest, ADVISOR_FILE)
  assertInside(dest, file)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  writeConfig(file, JSON.stringify(settings, null, 2) + '\n')
}

/** config_set for `advisor.*`: plans unless `apply`; never writes a refused value. */
export function changeAdvisorSetting(dest, { op, keys, value, apply }) {
  const before = projectSettings(dest)
  const after = { ...before }
  const key = keys[1]
  if (op === 'unset') delete after[key]
  else after[key] = value
  const problems = changeProblems(after, { op, keys })
  const was = layered(dest, before)[key]?.value
  const now = problems.length > 0 ? was : layered(dest, after)[key].value
  const changed = JSON.stringify(before) !== JSON.stringify(after)
  const written = apply && changed && problems.length === 0
  if (written) writeSettings(dest, after)
  const at = { dest, file: ADVISOR_FILE, op, path: keys.join('.') }
  return { ...at, was, now, changed, problems, written }
}
