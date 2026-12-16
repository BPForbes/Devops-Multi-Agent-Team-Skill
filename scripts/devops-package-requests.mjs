// Package requests: Security scans first. The team lead confirms the need.
// Only then may Orchestration install in the background. A refusal stands
// unless the client allows the package. A required tool the maintainers list
// in packages.json skips the scan and is installed with its own listed line.
// Pure rules; the words persist them.
import path from 'node:path'

import { mintId } from './devops-board.mjs'
import { need } from './devops-store.mjs'

export const PACKAGE_REQUESTS_FILE = path.join('.devops', 'package-requests.json')

export const emptyRequests = () => ({ requests: {} })

const filled = text => typeof text === 'string' && text.trim() !== ''
const SCAN_VERDICTS = ['clear', 'flagged']
const LEAD_DECISIONS = ['needed', 'not-needed']
const INSTALL_RESULTS = ['started', 'installed', 'failed']

function requestOf(state, id, goal) {
  const request = state.requests[id]
  need(request !== undefined, `unknown package request: ${id}`)
  need(goal === undefined || request.goal === goal, `${id} belongs to ${request.goal}, not ${goal}`)
  return request
}

const saved = (state, request) => ({ requests: { ...state.requests, [request.id]: request } })

/**
 * A seat asks for a package on a goal, and says why. The loop does not pause
 * for it. A package the maintainers list (`listed`) needs no scan and no
 * lead decision: it is approved on request.
 */
export function requestPackage(state, { goal, work, name, by, why, at, mint, listed = [] }) {
  need(filled(name), 'a package request names the package')
  need(filled(why), 'a package request says why it is needed')
  const maintainer = listed.includes(name.trim())
  const open = Object.values(state.requests).find(r => r.name === name.trim()
    && !['installed', 'refused', 'failed'].includes(r.state))
  need(open === undefined, `${name.trim()} is already requested (${open?.id})`)
  const id = mintId('package', state.requests, mint)
  const request = {
    id, goal, ...(filled(work) ? { work } : {}), name: name.trim(), by, why: why.trim(),
    state: maintainer ? 'approved' : 'requested', requested: at,
    ...(maintainer ? { maintainer: true } : {}),
  }
  return { state: saved(state, request), id, request }
}

/** Security scans the package first. A flagged package is refused. */
export function scanPackage(state, { id, goal, by, verdict, notes, at }) {
  const request = requestOf(state, id, goal)
  need(request.state === 'requested', `${id} is ${request.state}; Security scans a new request`)
  need(SCAN_VERDICTS.includes(verdict), `the scan verdict is ${SCAN_VERDICTS.join(' or ')}`)
  need(verdict === 'clear' || filled(notes), 'a flagged scan says what was found')
  const scan = { by, verdict, at, ...(filled(notes) ? { notes: notes.trim() } : {}) }
  const next = verdict === 'clear'
    ? { ...request, scan, state: 'scanned' }
    : { ...request, scan, state: 'refused', refusedBy: 'security' }
  return { state: saved(state, next), request: next }
}

/** The team lead confirms the package is needed, after a clear scan. */
export function leadDecision(state, { id, goal, by, decision, note, at }) {
  const request = requestOf(state, id, goal)
  need(request.state === 'scanned',
    `${id} is ${request.state}; the lead decides after a clear scan`)
  need(LEAD_DECISIONS.includes(decision), `the lead's decision is ${LEAD_DECISIONS.join(' or ')}`)
  const lead = { by, decision, at, ...(filled(note) ? { note: note.trim() } : {}) }
  const next = decision === 'needed'
    ? { ...request, lead, state: 'approved' }
    : { ...request, lead, state: 'refused', refusedBy: 'lead' }
  return { state: saved(state, next), request: next }
}

/** The client allows a package that Security or the lead refused. */
export function clientOverride(state, { id, reason, at }) {
  const request = requestOf(state, id)
  need(request.state === 'refused',
    `${id} is ${request.state}; only a refused package is overridden`)
  const next = { ...request, state: 'approved', client: { decision: 'allowed', at,
    reason: reason ?? '' } }
  return { state: saved(state, next), request: next }
}

/** The approved requests Orchestration still has to install. */
export const pendingInstalls = state => Object.values(state.requests)
  .filter(r => r.state === 'approved')

/**
 * Orchestration reports the background install. `installed` returns the ping
 * for the seat that asked; `failed` returns the blocker to note for it.
 */
export function installResult(state, { id, result, note, at }) {
  const request = requestOf(state, id)
  need(INSTALL_RESULTS.includes(result), `the result is ${INSTALL_RESULTS.join(', ')}`)
  const allowed = result === 'started' ? ['approved'] : ['approved', 'installing']
  need(allowed.includes(request.state),
    `${id} is ${request.state}; a package is installed only once it is approved`)
  const install = { result, at, ...(filled(note) ? { note: note.trim() } : {}) }
  const stateOf = { started: 'installing', installed: 'installed', failed: 'failed' }
  const next = { ...request, install, state: stateOf[result] }
  const out = { state: saved(state, next), request: next }
  if (result === 'installed') {
    out.ping = {
      to: request.by, goal: request.goal,
      message: `${request.name} is installed. Finish at a good stopping place, then return to `
        + 'the work that needed it.',
    }
  }
  if (result === 'failed') {
    out.blocker = {
      by: request.by, item: request.work ?? request.goal,
      reason: `${request.name} could not be installed${filled(note) ? `: ${note.trim()}` : ''}. `
        + 'Look for a similar solution in the meantime.',
    }
  }
  return out
}

/** Whether a package may be installed now: only an approved request allows it. */
export const mayInstall = (state, name) => Object.values(state.requests)
  .some(r => r.name === name && ['approved', 'installing'].includes(r.state))

const SAFE_NAME = /^[@A-Za-z0-9][\w@./+-]{0,99}$/
const MANAGERS = Object.freeze([
  { file: 'package.json', tool: 'npm', make: name => ['npm', 'install', name] },
  { file: 'pyproject.toml', tool: 'pip', make: name => ['pip', 'install', name] },
  { file: 'requirements.txt', tool: 'pip', make: name => ['pip', 'install', name] },
  { file: 'Cargo.toml', tool: 'cargo', make: name => ['cargo', 'add', name] },
  { file: 'go.mod', tool: 'go', make: name => ['go', 'get', name] },
])

const LISTED_MANAGERS = Object.freeze(['npm', 'pip', 'apt', 'go', 'brew'])

/** The install line of a listed package from the first manager in LISTED_MANAGERS, with its tool. */
function listedLine(install) {
  const tool = LISTED_MANAGERS.find(manager => install?.[manager] !== undefined)
  return tool === undefined ? undefined : { tool, command: install[tool] }
}

/** The plan row of a maintainer-listed request: its own line, or none and why. */
function listedPlan({ id, name }, install, note) {
  const line = listedLine(install)
  if (line === undefined) return { id, name, command: null,
    note: 'packages.json gives no install line for it; install it by hand' }
  return { id, name, ...line, note }
}

/**
 * The install command for each approved package, printed for the person or a
 * sandbox to run. Nothing here runs it. A maintainer-listed request prints its
 * own install line from packages.json (`listed`: id to install lines) and
 * never one inferred from the manifest; so does any request for a package
 * that file lists, whatever its tier. Any other request uses the first
 * package manager `manifests` match, and a name that is not a plain package
 * name is refused so a printed command cannot carry more.
 */
export function installPlan(state, { manifests, listed = {} }) {
  const manager = MANAGERS.find(m => manifests.includes(m.file))
  const note = 'run in a sandbox, then report the result with package_result'
  return pendingInstalls(state).map(request => {
    const { id, name } = request
    if (request.maintainer === true || Object.hasOwn(listed, name)) {
      return listedPlan(request, listed[name], note)
    }
    if (manager === undefined) return { id, name, command: null,
      note: 'no package manifest found; name the manager before installing' }
    if (!SAFE_NAME.test(name)) return { id, name, command: null,
      note: 'not a plain package name; it is not printed as a command' }
    return { id, name, tool: manager.tool, command: manager.make(name).join(' '), note }
  })
}
