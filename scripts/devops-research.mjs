#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { loadLanguages, resolveDest, walk } from './devops-setup.mjs'
import { freshIndex, symbolFind } from './devops-index.mjs'
import { isTrackedUse } from './devops-extract.mjs'
import { importSites, importsOf } from './devops-imports.mjs'
import { isMain } from './devops-main.mjs'

const CONTAINERS = new Set(['src', 'packages', 'crates', 'apps', 'services', 'lib', 'libs', 'internal', 'cmd', 'modules', 'projects', 'plugins', 'drivers', 'kernel', 'userland'])
/**
 * The feature area of each devops script under scripts/. A script not listed
 * here stays in the bare `scripts` module. Adding a script means adding a row.
 */
export const SCRIPT_AREA = new Map(Object.entries({
  'devops-acceptance-cli.test.mjs': 'acceptance-closure',
  'devops-acceptance-closure.test.mjs': 'acceptance-closure',
  'devops-acceptance-comments.test.mjs': 'acceptance-closure',
  'devops-acceptance-duty.test.mjs': 'acceptance-closure',
  'devops-acceptance-e2e.test.mjs': 'acceptance-closure',
  'devops-acceptance-fixture.mjs': 'acceptance-closure',
  'devops-acceptance-hours.test.mjs': 'acceptance-closure',
  'devops-acceptance-status.test.mjs': 'acceptance-closure',
  'devops-acceptance-stories.test.mjs': 'acceptance-closure',
  'devops-allocation.mjs': 'planning',
  'devops-allocation.test.mjs': 'planning',
  'devops-autopilot.mjs': 'planning',
  'devops-autopilot.test.mjs': 'planning',
  'devops-board.mjs': 'board-state',
  'devops-board.test.mjs': 'board-state',
  'devops-budget.mjs': 'words-comms',
  'devops-budget.test.mjs': 'words-comms',
  'devops-brief.mjs': 'board-state',
  'devops-brief.test.mjs': 'board-state',
  'devops-s66.test.mjs': 'board-state',
  'devops-s70.test.mjs': 'board-state',
  'devops-calibration.test.mjs': 'board-state',
  'devops-capacity.test.mjs': 'board-state',
  'devops-confidence.test.mjs': 'words-comms',
  'devops-caller.test.mjs': 'permissions-handoff',
  'devops-catalog.mjs': 'mindmap-research',
  'devops-catalog.test.mjs': 'mindmap-research',
  'devops-chain.mjs': 'board-state',
  'devops-chain.test.mjs': 'board-state',
  'devops-claude-settings.mjs': 'setup-config',
  'devops-claude-settings.test.mjs': 'setup-config',
  'devops-cleanup.mjs': 'acceptance-closure',
  'devops-cleanup.test.mjs': 'acceptance-closure',
  'devops-clock-line.mjs': 'board-state',
  'devops-clock-line.test.mjs': 'board-state',
  'devops-clock-sprint-steps.mjs': 'board-state',
  'devops-clock-words.test.mjs': 'board-state',
  'devops-clock.mjs': 'board-state',
  'devops-clock.test.mjs': 'board-state',
  'devops-closure.mjs': 'acceptance-closure',
  'devops-closure.test.mjs': 'acceptance-closure',
  'devops-diffsize.mjs': 'acceptance-closure',
  'devops-diffsize.test.mjs': 'acceptance-closure',
  'devops-comments.mjs': 'words-comms',
  'devops-comments.test.mjs': 'words-comms',
  'devops-compat.test.mjs': 'setup-config',
  'devops-concerns.mjs': 'board-state',
  'devops-concerns.test.mjs': 'board-state',
  'devops-gitdiagram.mjs': 'mindmap-research',
  'devops-gitdiagram.test.mjs': 'mindmap-research',
  'devops-boundaries.mjs': 'mindmap-research',
  'devops-imports.mjs': 'mindmap-research',
  'devops-imports.test.mjs': 'mindmap-research',
  'devops-boundaries.test.mjs': 'mindmap-research',
  'devops-config.mjs': 'setup-config',
  'devops-advisor-config.mjs': 'setup-config',
  'devops-advisor-config.test.mjs': 'setup-config',
  'devops-measure.mjs': 'mindmap-research',
  'devops-measure.test.mjs': 'mindmap-research',
  'devops-config.test.mjs': 'setup-config',
  'devops-dashboard.mjs': 'release',
  'devops-dashboard.test.mjs': 'release',
  'devops-documents.mjs': 'release',
  'devops-documents.test.mjs': 'release',
  'devops-duty-loop.test.mjs': 'people',
  'devops-duty-scale.test.mjs': 'people',
  'devops-duty.mjs': 'people',
  'devops-duty.test.mjs': 'people',
  'devops-idle.mjs': 'people',
  'devops-effort.mjs': 'board-state',
  'devops-effort.test.mjs': 'board-state',
  'devops-authority.mjs': 'permissions-handoff',
  'devops-authority.test.mjs': 'permissions-handoff',
  'devops-changes.mjs': 'permissions-handoff',
  'devops-jwt.mjs': 'permissions-handoff',
  'devops-pointers.mjs': 'permissions-handoff',
  'devops-proof.mjs': 'permissions-handoff',
  'devops-envelopes.mjs': 'permissions-handoff',
  'devops-envelopes.test.mjs': 'permissions-handoff',
  'devops-formal.mjs': 'words-comms',
  'devops-formal.test.mjs': 'words-comms',
  'devops-gates.mjs': 'permissions-handoff',
  'devops-gates.test.mjs': 'permissions-handoff',
  'devops-ghas.mjs': 'setup-config',
  'devops-handoff.mjs': 'permissions-handoff',
  'devops-cross-team.test.mjs': 'permissions-handoff',
  'devops-handoff.test.mjs': 'permissions-handoff',
  'devops-pipeline.mjs': 'permissions-handoff',
  'devops-pipeline.test.mjs': 'permissions-handoff',
  'devops-identity.mjs': 'people',
  'devops-identity.test.mjs': 'people',
  'devops-ids.mjs': 'board-state',
  'devops-ids.test.mjs': 'board-state',
  'devops-items.mjs': 'board-state',
  'devops-items.test.mjs': 'board-state',
  'devops-lint-rules.mjs': 'setup-config',
  'devops-lint.mjs': 'setup-config',
  'devops-lint.test.mjs': 'setup-config',
  'devops-log-words.test.mjs': 'board-state',
  'devops-log.mjs': 'board-state',
  'devops-log.test.mjs': 'board-state',
  'devops-loop.mjs': 'planning',
  'devops-loop.test.mjs': 'planning',
  'devops-math-wiring.test.mjs': 'planning',
  'devops-lru.mjs': 'board-state',
  'devops-lru.test.mjs': 'board-state',
  'devops-extract.mjs': 'mindmap-research',
  'devops-index-schema.mjs': 'mindmap-research',
  'devops-index.mjs': 'mindmap-research',
  'devops-index.test.mjs': 'mindmap-research',
  'devops-main.mjs': 'shared-misc',
  'devops-scip.mjs': 'mindmap-research',
  'devops-treesitter.mjs': 'mindmap-research',
  'devops-markdown.mjs': 'release',
  'devops-meeting-rules.mjs': 'board-state',
  'devops-meeting-gate.mjs': 'permissions-handoff',
  'devops-meeting-gate.test.mjs': 'permissions-handoff',
  'devops-meetings.mjs': 'words-comms',
  'devops-meetings.test.mjs': 'words-comms',
  'devops-merge-config.test.mjs': 'setup-config',
  'devops-messages.mjs': 'words-comms',
  'devops-mindmap.mjs': 'mindmap-research',
  'devops-mindmap.test.mjs': 'mindmap-research',
  'devops-minutes.mjs': 'release',
  'devops-minutes.test.mjs': 'release',
  'devops-modules.test.mjs': 'mindmap-research',
  'devops-no-ticks.test.mjs': 'board-state',
  'devops-orchestrate.mjs': 'planning',
  'devops-orchestrate.test.mjs': 'planning',
  'devops-permissions-doc.mjs': 'permissions-handoff',
  'devops-permissions-doc.test.mjs': 'permissions-handoff',
  'devops-permissions-handoff.test.mjs': 'permissions-handoff',
  'devops-permissions.mjs': 'permissions-handoff',
  'devops-permissions.test.mjs': 'permissions-handoff',
  'devops-packages.mjs': 'setup-config',
  'devops-project-map.mjs': 'mindmap-research',
  'devops-project-map.test.mjs': 'mindmap-research',
  'devops-rank.mjs': 'mindmap-research',
  'devops-packages.test.mjs': 'setup-config',
  'devops-memory-index.mjs': 'permissions-handoff',
  'devops-memory-index.test.mjs': 'permissions-handoff',
  'devops-memory-log.mjs': 'permissions-handoff',
  'devops-memory-log.test.mjs': 'permissions-handoff',
  'devops-memory-store.mjs': 'permissions-handoff',
  'devops-memory.mjs': 'permissions-handoff',
  'devops-memory.test.mjs': 'permissions-handoff',
  'devops-strictness.mjs': 'permissions-handoff',
  'devops-strictness.test.mjs': 'permissions-handoff',
  'devops-publication-words.test.mjs': 'release',
  'devops-publication.mjs': 'release',
  'devops-push-gate.mjs': 'permissions-handoff',
  'devops-push-gate.test.mjs': 'permissions-handoff',
  'devops-publication.test.mjs': 'release',
  'devops-research.mjs': 'mindmap-research',
  'devops-review-fixes.test.mjs': 'permissions-handoff',
  'devops-review-fixture.mjs': 'permissions-handoff',
  'devops-review33.test.mjs': 'permissions-handoff',
  'devops-ring.mjs': 'acceptance-closure',
  'devops-ring.test.mjs': 'acceptance-closure',
  'devops-role-balance.test.mjs': 'people',
  'devops-roles.mjs': 'people',
  'devops-roles.test.mjs': 'people',
  'devops-roster.mjs': 'people',
  'devops-roster.test.mjs': 'people',
  'devops-schema-lite.mjs': 'setup-config',
  'devops-schema-lite.test.mjs': 'setup-config',
  'devops-schedule-load.mjs': 'board-state',
  'devops-schedule-index.mjs': 'board-state',
  'devops-schedule-cache.mjs': 'board-state',
  'devops-schedule-cache.test.mjs': 'board-state',
  'devops-schedule-index.test.mjs': 'board-state',
  'devops-schedule-helpers.test.mjs': 'board-state',
  'devops-schedule-notes.test.mjs': 'board-state',
  'devops-schedule.mjs': 'board-state',
  'devops-schedule.test.mjs': 'board-state',
  'devops-scrum.mjs': 'planning',
  'devops-scrum.test.mjs': 'planning',
  'devops-timeboxes.test.mjs': 'planning',
  'devops-communication.test.mjs': 'planning',
  'devops-fire.mjs': 'people',
  'devops-fire.test.mjs': 'people',
  'devops-productivity.mjs': 'people',
  'devops-seat-move.mjs': 'people',
  'devops-seat-move.test.mjs': 'people',
  'devops-project.mjs': 'people',
  'devops-project.test.mjs': 'people',
  'devops-provision.mjs': 'people',
  'devops-provision.test.mjs': 'people',
  'devops-standing.test.mjs': 'people',
  'devops-seats.mjs': 'people',
  'devops-seats.test.mjs': 'people',
  'devops-security33.test.mjs': 'permissions-handoff',
  'devops-plugin-dir.mjs': 'setup-config',
  'devops-plugin.test.mjs': 'setup-config',
  'devops-setup-hosts.test.mjs': 'setup-config',
  'devops-setup.mjs': 'setup-config',
  'devops-setup.test.mjs': 'setup-config',
  'devops-signatures.mjs': 'permissions-handoff',
  'devops-signatures.test.mjs': 'permissions-handoff',
  'devops-standards.mjs': 'setup-config',
  'devops-standards.test.mjs': 'setup-config',
  'devops-docs-pin.test.mjs': 'setup-config',
  'devops-status.mjs': 'board-state',
  'devops-status.test.mjs': 'board-state',
  'devops-story-gaps.test.mjs': 'words-comms',
  'devops-store.mjs': 'board-state',
  'devops-store.test.mjs': 'board-state',
  'devops-atomic-writes.test.mjs': 'board-state',
  'devops-stories.mjs': 'words-comms',
  'devops-ideas.mjs': 'words-comms',
  'devops-ideas.test.mjs': 'words-comms',
  'devops-client-asks.mjs': 'words-comms',
  'devops-client-asks.test.mjs': 'words-comms',
  'devops-client-route.mjs': 'words-comms',
  'devops-client-route.test.mjs': 'words-comms',
  'devops-presence.mjs': 'people',
  'devops-lend.mjs': 'people',
  'devops-lend.test.mjs': 'people',
  'devops-lend-words.test.mjs': 'people',
  'devops-review-fallback.test.mjs': 'people',
  'devops-loans.mjs': 'people',
  'devops-receive.mjs': 'people',
  'devops-forecast.mjs': 'board-state',
  'devops-progress.mjs': 'people',
  'devops-progress.test.mjs': 'people',
  'devops-presence.test.mjs': 'people',
  'devops-staffing.mjs': 'people',
  'devops-staffing.test.mjs': 'people',
  'devops-story-board.mjs': 'board-state',
  'devops-story-board.test.mjs': 'board-state',
  'devops-stories.test.mjs': 'words-comms',
  'devops-tags.mjs': 'release',
  'devops-team-gate.mjs': 'permissions-handoff',
  'devops-team-plan.test.mjs': 'planning',
  'devops-teams.mjs': 'people',
  'devops-teams.test.mjs': 'people',
  'devops-test-tmp.mjs': 'shared-misc',
  'devops-test-tmp.test.mjs': 'shared-misc',
  'devops-token.mjs': 'shared-misc',
  'devops-token.test.mjs': 'shared-misc',
  'devops-untrusted-hook.test.mjs': 'permissions-handoff',
  'devops-untrusted.mjs': 'permissions-handoff',
  'devops-untrusted.test.mjs': 'permissions-handoff',
  'devops-versions.test.mjs': 'release',
  'devops-dictionary.mjs': 'words-comms',
  'devops-blockers.mjs': 'words-comms',
  'devops-blocker-research.mjs': 'words-comms',
  'devops-advice.mjs': 'words-comms',
  'devops-retries.mjs': 'words-comms',
  'devops-run-budget.mjs': 'words-comms',
  'devops-passing.mjs': 'words-comms',
  'devops-blocker-readers.mjs': 'words-comms',
  'devops-blockers.test.mjs': 'words-comms',
  'devops-blocker-research.test.mjs': 'words-comms',
  'devops-advice.test.mjs': 'words-comms',
  'devops-retries.test.mjs': 'words-comms',
  'devops-run-budget.test.mjs': 'words-comms',
  'devops-passing.test.mjs': 'words-comms',
  'devops-package-requests.mjs': 'words-comms',
  'devops-package-requests.test.mjs': 'words-comms',
  'devops-dictionary.test.mjs': 'words-comms',
  'devops-vision.mjs': 'words-comms',
  'devops-vision.test.mjs': 'words-comms',
  'devops-whoami.mjs': 'people',
  'devops-whoami.test.mjs': 'people',
  'devops-words-forms.test.mjs': 'words-comms',
  'devops-words.test.mjs': 'words-comms',
}))
const MAX_FILE_BYTES = 200 * 1024
const MAX_MATCH_CHARS = 160
const MAX_SEARCH_BYTES = 512 * 1024
const MAX_FILES_READ = 3000
const MAX_FILES_SEARCHED = 6000
const DOC_EXTENSIONS = ['.md', '.markdown', '.tex', '.rst', '.adoc', '.txt']
export const SECRET_FILE = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx|jks)|id_(rsa|dsa|ecdsa|ed25519)|credentials?(\..*)?|secrets?(\..*)?)$/i
const SECRET_VALUE = /((?:secret|token|passw(?:or)?d|api[_-]?key|private[_-]?key)["']?\s*[:=]\s*)(["']?)[^\s"',;]{4,}/gi

export function extensionTable(dest) {
  const table = new Map()
  for (const lang of loadLanguages(dest).languages) for (const ext of lang.detect?.extensions ?? []) if (!table.has(ext)) table.set(ext, lang.id)
  return table
}

export const languageOf = (rel, table) => {
  const lower = rel.toLowerCase()
  let best
  for (const [ext, id] of table) if (lower.endsWith(ext.toLowerCase()) && (best === undefined || ext.length > best.ext.length)) best = { ext, id }
  return best?.id
}

export function moduleOf(rel) {
  const parts = rel.split('/')
  if (parts.length === 1) return '(root)'
  if (CONTAINERS.has(parts[0]) && parts.length > 2) return `${parts[0]}/${parts[1]}`
  if (parts[0] === 'scripts' && parts.length === 2 && SCRIPT_AREA.has(parts[1])) {
    return `scripts/${SCRIPT_AREA.get(parts[1])}`
  }
  return parts[0]
}

const uniqSorted = list => [...new Set(list)].sort()

function migrateWork(work, report, id) {
  if (!(work.modules ?? []).includes('scripts') || !(work.files ?? []).length) return work
  const files = work.files.map(file => (
    file.module === 'scripts' ? { ...file, module: moduleOf(file.path) } : file
  ))
  const kept = work.modules.filter(m => m !== 'scripts')
  const modules = uniqSorted([...kept, ...files.map(file => file.module)])
  if (modules.join() !== uniqSorted(work.modules).join()) {
    report.push({ kind: 'work', work: id, action: 'modules moved', to: modules })
  }
  return { ...work, modules, files }
}

function migrateTask(task, report) {
  const modules = task.scope?.modules ?? []
  if (task.owner !== 'scripts' && !modules.includes('scripts')) return task
  const fileAreas = (task.scope?.files ?? []).map(moduleOf)
  const kept = fileAreas.length > 0
    ? [...modules.filter(m => m !== 'scripts'), ...fileAreas]
    : modules
  const scope = { ...task.scope, modules: uniqSorted(kept) }
  report.push({ kind: 'task', task: task.id, action: 'remeasured', scope: scope.modules })
  const remeasured = { ...task, owner: null, scope }
  delete remeasured.measure
  return remeasured
}

function migrateLedger(ledger, report) {
  const works = Object.entries(ledger.works ?? {})
    .map(([id, work]) => [id, migrateWork(work, report, id)])
  const holdings = Object.entries(ledger.holdings ?? {}).map(([agent, held]) => {
    const { scripts, ...rest } = held
    if (scripts) report.push({ kind: 'holding', agent, work: scripts.work, action: 'released' })
    return [agent, rest]
  })
  const notices = Object.entries(ledger.notices ?? {}).map(([agent, list]) => {
    const kept = list.filter(notice => notice.body?.module !== 'scripts')
    if (kept.length !== list.length) report.push({ kind: 'notice', agent, action: 'dropped' })
    return [agent, kept]
  })
  return {
    ...ledger,
    works: Object.fromEntries(works),
    holdings: Object.fromEntries(holdings),
    notices: Object.fromEntries(notices),
  }
}

function migrateLoop(loop, report) {
  const carry = Object.entries(loop.carry ?? {}).filter(([key, team]) => {
    const bare = key === 'scripts' || team.module === 'scripts'
    if (bare) report.push({ kind: 'carry', team: key, action: 'dropped' })
    return !bare
  })
  return { ...loop, carry: Object.fromEntries(carry) }
}

function migrateDraft(draft, report) {
  const tasks = (draft.tasks ?? []).map(task => migrateTask(task, report))
  const caps = { ...draft.caps }
  if (caps.scripts !== undefined) {
    delete caps.scripts
    report.push({ kind: 'cap', module: 'scripts', action: 'dropped' })
  }
  for (const team of draft.plan?.teams ?? []) {
    if (team.module === 'scripts') report.push({ kind: 'team', team: team.name, action: 'replan' })
  }
  return { ...draft, tasks, caps }
}

/**
 * Moves state written under the bare `scripts` module to the area ids. A file
 * that is not a devops script stays in `scripts`, so only entries that moved
 * are rewritten. A holding, notice, carried team or cap cannot be split across
 * areas: it is released or dropped and reported for the next allocation.
 */
export function migrateScriptsModule({ ledger, loop, draft }) {
  const report = []
  const nextLedger = ledger && migrateLedger(ledger, report)
  const nextLoop = loop && migrateLoop(loop, report)
  const nextDraft = draft && migrateDraft(draft, report)
  return { ledger: nextLedger, loop: nextLoop, draft: nextDraft, report }
}

export const safeId = id => 'm_' + id.replace(/[^A-Za-z0-9]/g, '_')
export const safeLabel = text => text.replace(/["\[\]()]/g, '')

export { importSites, importsOf }

/** One import as a tagged string, the form the index stores. */
export function encodeImport(imp) {
  if (typeof imp === 'string') return `path:${imp}`
  if (imp.rootRelative) return `root:${imp.rootRelative}`
  if (imp.name) return `name:${imp.name}`
  return `seg:${imp.segments.join('/')}`
}

const MANIFESTS = new Set(['package.json', 'Cargo.toml', 'go.mod', 'pom.xml', 'pyproject.toml',
  'composer.json', 'Gemfile', 'mix.exs', 'pubspec.yaml', 'CMakeLists.txt', 'Makefile'])
const MAX_MODULES_SHOWN = 40
const MAX_EDGES_SHOWN = 120
const MAX_LANGS_SHOWN = 3

/** Whether a file name is a build or package manifest. */
export const isManifest = name => MANIFESTS.has(name) || /\.(csproj|fsproj|sln)$/.test(name)

function readCapped(full) {
  try {
    if (fs.statSync(full).size > MAX_FILE_BYTES) return undefined
    return fs.readFileSync(full, 'utf8')
  } catch {
    return undefined
  }
}

function walkEntries(dest, files, table) {
  let read = 0
  return files.map(rel => {
    const language = languageOf(rel, table)
    const entry = { rel, language, manifest: isManifest(rel.split('/').pop()), imports: [] }
    const importable = language !== undefined || rel.endsWith('.csproj')
    const text = importable && read < MAX_FILES_READ ? readCapped(path.join(dest, rel)) : undefined
    if (text === undefined) return entry
    read += 1
    const parser = rel.endsWith('.csproj') ? 'csharp' : language
    return { ...entry, imports: importsOf(rel, text, parser).map(encodeImport) }
  })
}

function indexedEntries(dest) {
  const index = freshIndex(dest)
  if (index === null) return null
  return Object.entries(index.files).map(([rel, file]) => ({
    rel, language: file.language, manifest: isManifest(rel.split('/').pop()),
    imports: file.imports ?? [],
  }))
}

function moduleTable(entries) {
  const modules = new Map()
  for (const { rel, language, manifest } of entries) {
    const id = moduleOf(rel)
    const mod = modules.get(id) ?? { id, files: 0, languages: {}, manifests: [] }
    mod.files += 1
    if (language) mod.languages[language] = (mod.languages[language] ?? 0) + 1
    if (manifest) mod.manifests.push(rel.split('/').pop())
    modules.set(id, mod)
  }
  return modules
}

/** The longest leading part of a dotted name (src.core.engine) that is a module id (src/core). */
function dottedModule(value, ids) {
  const parts = value.split('.')
  for (let n = parts.length; n > 1; n--) {
    const id = parts.slice(0, n).join('/')
    if (ids.has(id)) return id
  }
  return undefined
}

/** The module an encoded import points at, or undefined when it names none of the modules. */
export function targetModule(code, names) {
  const at = code.indexOf(':')
  const kind = code.slice(0, at)
  const value = code.slice(at + 1)
  const ids = names.ids ?? new Set(names.values())
  if (kind === 'path' || kind === 'root') return ids.has(value) ? value : moduleOf(value)
  if (kind === 'name') {
    return dottedModule(value, ids) ?? names.get(value.split('.')[0].toLowerCase())
  }
  return value.split('/').map(seg => names.get(seg.toLowerCase())).find(Boolean)
}

/** Module ids by the lower-case name an import may use for them; `ids` holds every id. */
export function moduleNames(idList) {
  const ids = [...idList]
  const names = new Map()
  for (const id of ids) names.set(id.split('/').pop().replace(/-/g, '_').toLowerCase(), id)
  names.ids = new Set(ids)
  return names
}

function moduleEdges(entries, modules) {
  const names = moduleNames(modules.keys())
  const edges = new Map()
  for (const { rel, imports } of entries) {
    const from = moduleOf(rel)
    for (const code of imports) {
      const to = targetModule(code, names)
      if (!to || !modules.has(to) || to === from) continue
      const key = `${from}\u0000${to}`
      edges.set(key, (edges.get(key) ?? 0) + 1)
    }
  }
  return edges
}

function mermaidOf(shown, edgeList) {
  const lines = ['graph TD']
  for (const m of shown) {
    const langs = Object.entries(m.languages).sort((a, b) => b[1] - a[1])
      .slice(0, MAX_LANGS_SHOWN).map(([l]) => l).join(', ')
    const tail = langs ? ` — ${safeLabel(langs)}` : ''
    lines.push(`  ${safeId(m.id)}["${safeLabel(m.id)}<br/>${m.files} files${tail}"]`)
  }
  for (const e of edgeList) lines.push(`  ${safeId(e.from)} -->|${e.count}| ${safeId(e.to)}`)
  return lines.join('\n')
}

const MAP_NOTE = 'Edges come from relative imports, includes, crate/package names and project '
  + 'references; reflection, dynamic imports and namespaces are not seen. Add extension points '
  + 'and forbidden edges by hand from the docs.'

function renderModuleMap(dest, entries) {
  const modules = moduleTable(entries)
  const edges = moduleEdges(entries, modules)
  const list = [...modules.values()].sort((a, b) => b.files - a.files)
  const shown = list.slice(0, MAX_MODULES_SHOWN)
  const shownIds = new Set(shown.map(m => m.id))
  const edgeList = [...edges]
    .map(([key, count]) => { const [from, to] = key.split('\u0000'); return { from, to, count } })
    .filter(e => shownIds.has(e.from) && shownIds.has(e.to))
    .sort((a, b) => b.count - a.count).slice(0, MAX_EDGES_SHOWN)
  return {
    dest, modules: list, edges: edgeList,
    truncated: list.length > shown.length || edges.size > edgeList.length,
    mermaid: mermaidOf(shown, edgeList), note: MAP_NOTE,
  }
}

/** The modules and the imports between them, from the fresh index when there is one. */
export function moduleMap(destInput, roots) {
  const dest = resolveDest(destInput, roots)
  const entries = indexedEntries(dest)
    ?? walkEntries(dest, walk(dest).files, extensionTable(dest))
  return renderModuleMap(dest, entries)
}

const DECLARATION = /^\s*(?:export\s+|pub(?:\([^)]*\))?\s+|public\s+|private\s+|protected\s+|static\s+|async\s+|abstract\s+|final\s+)*(?:def|fn|func|function|class|struct|interface|trait|enum|impl|type|const|let|var|module|defmodule|defp?|sub|proc|procedure|record|object)\b/
const COMMENT = /^\s*(?:\/\/|\/\*|\*|#|--|;|!|'''|"""|%|\(\*|<!--)/

export const redact = line => line.replace(SECRET_VALUE, '$1$2***')

const lineAt = (dest, rel, n) => readCapped(path.join(dest, rel))?.split('\n')[n - 1]
const shorten = line => redact((line ?? '').trim()).slice(0, MAX_MATCH_CHARS)

function firstUse(dest, rel, term) {
  const lines = readCapped(path.join(dest, rel))?.split('\n') ?? []
  const at = lines.findIndex(line => line.includes(term))
  if (at < 0) return []
  return [{ file: rel, line: at + 1, kind: 'use', text: shorten(lines[at]) }]
}

const notSecret = row => !SECRET_FILE.test(row.file)

/**
 * The term from the index, or null when the index has no definition outside secret files.
 * `complete` is false when the index does not record uses of the name, so the text search adds
 * the callers it would miss.
 */
function indexedResult(dest, index, term, maxPerTerm) {
  const found = symbolFind(index, term)
  const definitions = found.definitions.filter(notSecret)
  if (definitions.length === 0) return null
  const defs = definitions.map(d => ({
    file: d.file, line: d.line, kind: 'definition', text: shorten(lineAt(dest, d.file, d.line)),
  }))
  const uses = found.usedBy.filter(notSecret).flatMap(u => firstUse(dest, u.file, u.symbol))
  const complete = definitions.every(d => isTrackedUse(d.name))
  const fileSet = new Set([...defs, ...uses].map(m => m.file))
  return { term, fileSet, complete, matches: [...defs, ...uses].slice(0, maxPerTerm) }
}

function mergeResults(indexed, text, maxPerTerm) {
  if (!indexed) return text
  const { term, fileSet, matches } = indexed
  const extra = indexed.complete ? [] : text.matches
  const seen = new Set(matches.map(m => `${m.file}:${m.line}`))
  const added = extra.filter(m => !seen.has(`${m.file}:${m.line}`))
  const files = new Set([...fileSet, ...(indexed.complete ? [] : text.fileSet)])
  return { term, files: files.size, matches: [...matches, ...added].slice(0, maxPerTerm) }
}

const squashed = text => text.toLowerCase().replace(/[\s_.\-:$]/g, '')
const MIN_SQUASHED = 4
const MATCH_ORDER = { definition: 0, doc: 1, use: 2 }

function readSearchable(dest, rel) {
  try {
    const full = path.join(dest, rel)
    if (fs.statSync(full).size > MAX_SEARCH_BYTES) return undefined
    const text = fs.readFileSync(full, 'utf8')
    return text.includes('\0') ? undefined : text
  } catch {
    return undefined
  }
}

const isDocFile = rel => DOC_EXTENSIONS.some(ext => rel.toLowerCase().endsWith(ext))

function kindOfLine(line, rel) {
  if (isDocFile(rel) || COMMENT.test(line)) return 'doc'
  return DECLARATION.test(line) ? 'definition' : 'use'
}

function searchLines(rel, text, ctx) {
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    const lower = line.toLowerCase()
    const flat = squashed(line)
    ctx.wanted.forEach((w, n) => {
      const loose = w.squashed.length >= MIN_SQUASHED && flat.includes(w.squashed)
      if (!lower.includes(w.lower) && !loose) return
      const result = ctx.results[n]
      result.files.add(rel)
      if (result.matches.length >= ctx.maxPerTerm) return
      const kind = kindOfLine(line, rel)
      result.matches.push({ file: rel, line: i + 1, kind, text: shorten(line) })
    })
  })
}

function textSearch(dest, terms, maxPerTerm) {
  const table = extensionTable(dest)
  const wanted = terms.map(term => ({ term, lower: term.toLowerCase(), squashed: squashed(term) }))
  const results = wanted.map(w => ({ term: w.term, files: new Set(), matches: [] }))
  const ctx = { wanted, results, maxPerTerm }
  let searched = 0
  for (const rel of walk(dest).files) {
    if (searched >= MAX_FILES_SEARCHED) break
    if (SECRET_FILE.test(rel) || (!isDocFile(rel) && !languageOf(rel, table))) continue
    const text = readSearchable(dest, rel)
    if (text === undefined) continue
    searched += 1
    searchLines(rel, text, ctx)
  }
  const sorted = r => r.matches.sort((a, b) => MATCH_ORDER[a.kind] - MATCH_ORDER[b.kind])
  return {
    searchedFiles: searched,
    results: results.map(r => ({
      term: r.term, files: r.files.size, fileSet: r.files, matches: sorted(r),
    })),
  }
}

const REUSE_NOTE = 'Name matches only. Also look for the same behaviour under another name '
  + '(callers of the nearest neighbour) before writing "new, because ...".'
const MAX_TERMS = 12
const DEFAULT_PER_TERM = 20
const SEARCHABLE_TERM = /^[A-Za-z0-9_.:$ -]{2,60}$/

function checkTerms(terms) {
  if (!Array.isArray(terms) || terms.length === 0 || terms.length > MAX_TERMS) {
    throw new Error('give 1 to 12 terms')
  }
  for (const term of terms) {
    if (typeof term !== 'string' || !SEARCHABLE_TERM.test(term)) {
      throw new Error(`term not searchable: ${JSON.stringify(term)}`)
    }
  }
}

/** Terms the index answers by symbol come first; the rest fall back to the text search. */
export function reuseSearch(destInput, terms, roots, { maxPerTerm = DEFAULT_PER_TERM } = {}) {
  const dest = resolveDest(destInput, roots)
  checkTerms(terms)
  const index = freshIndex(dest)
  const fast = terms.map(term => (index ? indexedResult(dest, index, term, maxPerTerm) : null))
  const open = terms.filter((_, i) => fast[i] === null || !fast[i].complete)
  const none = { searchedFiles: 0, results: [] }
  const text = open.length > 0 ? textSearch(dest, open, maxPerTerm) : none
  const byTerm = new Map(text.results.map(r => [r.term, r]))
  const results = terms.map((term, i) => mergeResults(fast[i], byTerm.get(term), maxPerTerm))
    .map(({ fileSet, ...result }) => result)
  return { dest, searchedFiles: text.searchedFiles, results, note: REUSE_NOTE }
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2)
  const command = args.shift()
  const destIndex = args.indexOf('--dest')
  const dest = destIndex === -1 ? process.cwd() : path.resolve(args.splice(destIndex, 2)[1])
  const json = args.includes('--json') && args.splice(args.indexOf('--json'), 1)
  try {
    if (command === 'module-map') {
      const result = moduleMap(dest)
      console.log(json ? JSON.stringify(result) : result.mermaid)
    } else if (command === 'reuse-search') {
      console.log(JSON.stringify(reuseSearch(dest, args), null, 2))
    } else {
      console.error('usage: devops-research module-map|reuse-search --dest DIR [terms...]')
      process.exitCode = 2
    }
  } catch (error) {
    console.error(`devops-research: ${error.message}`)
    process.exitCode = 1
  }
}
