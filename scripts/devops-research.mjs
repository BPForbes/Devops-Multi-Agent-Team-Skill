#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { loadLanguages, resolveDest, walk } from './devops-setup.mjs'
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
  'devops-assign.mjs': 'planning',
  'devops-assign.test.mjs': 'planning',
  'devops-autopilot.mjs': 'planning',
  'devops-autopilot.test.mjs': 'planning',
  'devops-board.mjs': 'board-state',
  'devops-board.test.mjs': 'board-state',
  'devops-budget.mjs': 'words-comms',
  'devops-budget.test.mjs': 'words-comms',
  'devops-caller.test.mjs': 'permissions-handoff',
  'devops-catalog.mjs': 'mindmap-research',
  'devops-catalog.test.mjs': 'mindmap-research',
  'devops-chain.mjs': 'board-state',
  'devops-chain.test.mjs': 'board-state',
  'devops-claude-settings.mjs': 'setup-config',
  'devops-claude-settings.test.mjs': 'setup-config',
  'devops-cleanup.mjs': 'acceptance-closure',
  'devops-cleanup.test.mjs': 'acceptance-closure',
  'devops-closure.mjs': 'acceptance-closure',
  'devops-closure.test.mjs': 'acceptance-closure',
  'devops-comments.mjs': 'words-comms',
  'devops-comments.test.mjs': 'words-comms',
  'devops-compat.test.mjs': 'setup-config',
  'devops-concerns.mjs': 'board-state',
  'devops-concerns.test.mjs': 'board-state',
  'devops-config.mjs': 'setup-config',
  'devops-config.test.mjs': 'setup-config',
  'devops-dashboard.mjs': 'release',
  'devops-dashboard.test.mjs': 'release',
  'devops-digest.mjs': 'release',
  'devops-digest.test.mjs': 'release',
  'devops-documents.mjs': 'release',
  'devops-documents.test.mjs': 'release',
  'devops-duty-loop.test.mjs': 'people',
  'devops-duty-scale.test.mjs': 'people',
  'devops-duty.mjs': 'people',
  'devops-duty.test.mjs': 'people',
  'devops-envelopes.mjs': 'permissions-handoff',
  'devops-envelopes.test.mjs': 'permissions-handoff',
  'devops-formal.mjs': 'words-comms',
  'devops-formal.test.mjs': 'words-comms',
  'devops-gates.mjs': 'permissions-handoff',
  'devops-gates.test.mjs': 'permissions-handoff',
  'devops-ghas.mjs': 'setup-config',
  'devops-goals.mjs': 'planning',
  'devops-goals.test.mjs': 'planning',
  'devops-handoff.mjs': 'permissions-handoff',
  'devops-handoff.test.mjs': 'permissions-handoff',
  'devops-help.mjs': 'words-comms',
  'devops-help.test.mjs': 'words-comms',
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
  'devops-meetings.mjs': 'words-comms',
  'devops-meetings.test.mjs': 'words-comms',
  'devops-merge-config.test.mjs': 'setup-config',
  'devops-messages.mjs': 'words-comms',
  'devops-mindmap.mjs': 'mindmap-research',
  'devops-mindmap.test.mjs': 'mindmap-research',
  'devops-minutes.mjs': 'release',
  'devops-minutes.test.mjs': 'release',
  'devops-modules.test.mjs': 'mindmap-research',
  'devops-orchestrate.mjs': 'planning',
  'devops-orchestrate.test.mjs': 'planning',
  'devops-permissions-doc.mjs': 'permissions-handoff',
  'devops-permissions-doc.test.mjs': 'permissions-handoff',
  'devops-permissions-handoff.test.mjs': 'permissions-handoff',
  'devops-permissions.mjs': 'permissions-handoff',
  'devops-permissions.test.mjs': 'permissions-handoff',
  'devops-memory-index.mjs': 'permissions-handoff',
  'devops-memory-index.test.mjs': 'permissions-handoff',
  'devops-memory-log.mjs': 'permissions-handoff',
  'devops-memory-log.test.mjs': 'permissions-handoff',
  'devops-memory-store.mjs': 'permissions-handoff',
  'devops-memory.mjs': 'permissions-handoff',
  'devops-memory.test.mjs': 'permissions-handoff',
  'devops-packages.mjs': 'setup-config',
  'devops-packages.test.mjs': 'setup-config',
  'devops-strictness.mjs': 'permissions-handoff',
  'devops-strictness.test.mjs': 'permissions-handoff',
  'devops-publication-words.test.mjs': 'release',
  'devops-publication.mjs': 'release',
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
  'devops-scrum.mjs': 'planning',
  'devops-scrum.test.mjs': 'planning',
  'devops-fire.mjs': 'people',
  'devops-fire.test.mjs': 'people',
  'devops-productivity.mjs': 'people',
  'devops-seat-move.mjs': 'people',
  'devops-seat-move.test.mjs': 'people',
  'devops-seats.mjs': 'people',
  'devops-seats.test.mjs': 'people',
  'devops-security33.test.mjs': 'permissions-handoff',
  'devops-setup-hosts.test.mjs': 'setup-config',
  'devops-setup.mjs': 'setup-config',
  'devops-setup.test.mjs': 'setup-config',
  'devops-signatures.mjs': 'permissions-handoff',
  'devops-signatures.test.mjs': 'permissions-handoff',
  'devops-sprint-e2e.test.mjs': 'planning',
  'devops-sprint.mjs': 'planning',
  'devops-sprint.test.mjs': 'planning',
  'devops-standards.mjs': 'setup-config',
  'devops-standards.test.mjs': 'setup-config',
  'devops-status.mjs': 'board-state',
  'devops-status.test.mjs': 'board-state',
  'devops-store.mjs': 'board-state',
  'devops-store.test.mjs': 'board-state',
  'devops-stories.mjs': 'words-comms',
  'devops-stories.test.mjs': 'words-comms',
  'devops-tags.mjs': 'release',
  'devops-team-gate.mjs': 'permissions-handoff',
  'devops-team-plan.test.mjs': 'planning',
  'devops-teams.mjs': 'people',
  'devops-teams.test.mjs': 'people',
  'devops-test-tmp.mjs': 'shared-misc',
  'devops-test-tmp.test.mjs': 'shared-misc',
  'devops-ticks.mjs': 'board-state',
  'devops-ticks.test.mjs': 'board-state',
  'devops-token.mjs': 'shared-misc',
  'devops-token.test.mjs': 'shared-misc',
  'devops-untrusted-hook.test.mjs': 'permissions-handoff',
  'devops-untrusted.mjs': 'permissions-handoff',
  'devops-untrusted.test.mjs': 'permissions-handoff',
  'devops-versions.test.mjs': 'release',
  'devops-vision.mjs': 'words-comms',
  'devops-vision.test.mjs': 'words-comms',
  'devops-whoami.mjs': 'people',
  'devops-whoami.test.mjs': 'people',
  'devops-words-forms.test.mjs': 'words-comms',
  'devops-words.test.mjs': 'words-comms',
}))
const MAX_FILE_BYTES = 200 * 1024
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

/** The imports a file declares: relative paths, includes, package names and module segments. */
export function importsOf(rel, text, language) {
  const dir = path.posix.dirname(rel)
  const out = []
  const relative = spec => path.posix.normalize(path.posix.join(dir, spec))
  const add = target => { if (target && !target.startsWith('..')) out.push(target) }
  if (['typescript', 'javascript'].includes(language)) {
    for (const m of text.matchAll(/(?:from\s+|require\(\s*|import\(\s*|import\s+)['"](\.{1,2}\/[^'"]*)['"]/g)) add(relative(m[1]))
  } else if (language === 'python') {
    for (const m of text.matchAll(/^\s*from\s+(\.+)([\w.]*)\s+import/gm)) add(path.posix.normalize(path.posix.join(dir, '../'.repeat(m[1].length - 1), m[2].replace(/\./g, '/'))))
    for (const m of text.matchAll(/^\s*(?:from|import)\s+([A-Za-z_]\w*)/gm)) out.push({ name: m[1] })
  } else if (['c', 'cpp'].includes(language)) {
    for (const m of text.matchAll(/^\s*#\s*include\s+"([^"]+)"/gm)) { add(relative(m[1])); out.push({ rootRelative: m[1] }) }
  } else if (language === 'rust') {
    for (const m of text.matchAll(/^\s*(?:pub\s+)?(?:use|extern\s+crate)\s+([A-Za-z_]\w*)/gm)) out.push({ name: m[1] })
  } else if (language === 'go') {
    for (const m of text.matchAll(/"([\w./-]+\/[\w./-]+)"/g)) out.push({ segments: m[1].split('/') })
  } else if (language === 'terraform') {
    for (const m of text.matchAll(/source\s*=\s*"(\.{1,2}\/[^"]+)"/g)) add(relative(m[1]))
  } else if (language === 'csharp' && rel.endsWith('.csproj')) {
    for (const m of text.matchAll(/<ProjectReference\s+Include="([^"]+)"/g)) add(path.posix.dirname(relative(m[1].replace(/\\/g, '/'))))
  }
  return out
}

/** One import as a tagged string, the form the index stores. */
export function encodeImport(imp) {
  if (typeof imp === 'string') return `path:${imp}`
  if (imp.rootRelative) return `root:${imp.rootRelative}`
  if (imp.name) return `name:${imp.name}`
  return `seg:${imp.segments.join('/')}`
}

export function moduleMap(destInput, roots) {
  const dest = resolveDest(destInput, roots)
  const found = walk(dest)
  const table = extensionTable(dest)
  const modules = new Map()
  const moduleNames = new Map()
  for (const rel of found.files) {
    const id = moduleOf(rel)
    const entry = modules.get(id) ?? { id, files: 0, languages: {}, manifests: [] }
    entry.files += 1
    const language = languageOf(rel, table)
    if (language) entry.languages[language] = (entry.languages[language] ?? 0) + 1
    const name = rel.split('/').pop()
    if (['package.json', 'Cargo.toml', 'go.mod', 'pom.xml', 'pyproject.toml', 'composer.json', 'Gemfile', 'mix.exs', 'pubspec.yaml', 'CMakeLists.txt', 'Makefile'].includes(name) || /\.(csproj|fsproj|sln)$/.test(name)) entry.manifests.push(name)
    modules.set(id, entry)
  }
  for (const id of modules.keys()) moduleNames.set(id.split('/').pop().replace(/-/g, '_').toLowerCase(), id)

  const edges = new Map()
  let read = 0
  for (const rel of found.files) {
    const language = languageOf(rel, table)
    if (!language && !rel.endsWith('.csproj')) continue
    if (read >= MAX_FILES_READ) break
    const full = path.join(dest, rel)
    let text
    try {
      if (fs.statSync(full).size > MAX_FILE_BYTES) continue
      text = fs.readFileSync(full, 'utf8')
    } catch { continue }
    read += 1
    const from = moduleOf(rel)
    for (const imp of importsOf(rel, text, rel.endsWith('.csproj') ? 'csharp' : language)) {
      let to
      if (typeof imp === 'string') to = moduleOf(imp)
      else if (imp.rootRelative) to = moduleOf(imp.rootRelative)
      else if (imp.name) to = moduleNames.get(imp.name.toLowerCase())
      else if (imp.segments) to = imp.segments.map(seg => moduleNames.get(seg.toLowerCase())).find(Boolean)
      if (to && modules.has(to) && to !== from) {
        const key = `${from}\u0000${to}`
        edges.set(key, (edges.get(key) ?? 0) + 1)
      }
    }
  }

  const list = [...modules.values()].sort((a, b) => b.files - a.files)
  const shown = list.slice(0, 40)
  const shownIds = new Set(shown.map(m => m.id))
  const edgeList = [...edges].map(([key, count]) => { const [from, to] = key.split('\u0000'); return { from, to, count } }).filter(e => shownIds.has(e.from) && shownIds.has(e.to)).sort((a, b) => b.count - a.count).slice(0, 120)
  const lines = ['graph TD']
  for (const m of shown) {
    const langs = Object.entries(m.languages).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l]) => l).join(', ')
    lines.push(`  ${safeId(m.id)}["${safeLabel(m.id)}<br/>${m.files} files${langs ? ' — ' + safeLabel(langs) : ''}"]`)
  }
  for (const e of edgeList) lines.push(`  ${safeId(e.from)} -->|${e.count}| ${safeId(e.to)}`)
  return { dest, modules: list, edges: edgeList, truncated: list.length > shown.length || edges.size > edgeList.length, mermaid: lines.join('\n'), note: 'Edges come from relative imports, includes, crate/package names and project references; reflection, dynamic imports and namespaces are not seen. Add extension points and forbidden edges by hand from the docs.' }
}

const DECLARATION = /^\s*(?:export\s+|pub(?:\([^)]*\))?\s+|public\s+|private\s+|protected\s+|static\s+|async\s+|abstract\s+|final\s+)*(?:def|fn|func|function|class|struct|interface|trait|enum|impl|type|const|let|var|module|defmodule|defp?|sub|proc|procedure|record|object)\b/
const COMMENT = /^\s*(?:\/\/|\/\*|\*|#|--|;|!|'''|"""|%|\(\*|<!--)/

export const redact = line => line.replace(SECRET_VALUE, '$1$2***')

export function reuseSearch(destInput, terms, roots, { maxPerTerm = 20 } = {}) {
  const dest = resolveDest(destInput, roots)
  if (!Array.isArray(terms) || terms.length === 0 || terms.length > 12) throw new Error('give 1 to 12 terms')
  for (const term of terms) if (typeof term !== 'string' || !/^[A-Za-z0-9_.:$ -]{2,60}$/.test(term)) throw new Error(`term not searchable: ${JSON.stringify(term)}`)
  const found = walk(dest)
  const table = extensionTable(dest)
  const wanted = terms.map(term => ({ term, lower: term.toLowerCase(), squashed: term.toLowerCase().replace(/[\s_.\-:$]/g, '') }))
  const results = wanted.map(w => ({ term: w.term, files: new Set(), matches: [] }))
  let searched = 0
  for (const rel of found.files) {
    if (searched >= MAX_FILES_SEARCHED) break
    if (SECRET_FILE.test(rel)) continue
    const isDoc = DOC_EXTENSIONS.some(ext => rel.toLowerCase().endsWith(ext))
    if (!isDoc && !languageOf(rel, table)) continue
    const full = path.join(dest, rel)
    let text
    try {
      if (fs.statSync(full).size > MAX_SEARCH_BYTES) continue
      text = fs.readFileSync(full, 'utf8')
    } catch { continue }
    if (text.includes('\0')) continue
    searched += 1
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      const lower = lines[i].toLowerCase()
      const squashed = lower.replace(/[\s_.\-:$]/g, '')
      for (let w = 0; w < wanted.length; w++) {
        const hit = lower.includes(wanted[w].lower) || (wanted[w].squashed.length >= 4 && squashed.includes(wanted[w].squashed))
        if (!hit) continue
        results[w].files.add(rel)
        if (results[w].matches.length < maxPerTerm) {
          const kind = isDoc ? 'doc' : COMMENT.test(lines[i]) ? 'doc' : DECLARATION.test(lines[i]) ? 'definition' : 'use'
          results[w].matches.push({ file: rel, line: i + 1, kind, text: redact(lines[i].trim()).slice(0, 160) })
        }
      }
    }
  }
  const order = { definition: 0, doc: 1, use: 2 }
  return {
    dest, searchedFiles: searched,
    results: results.map(r => ({ term: r.term, files: r.files.size, matches: r.matches.sort((a, b) => order[a.kind] - order[b.kind]) })),
    note: 'Name matches only. Also look for the same behaviour under another name (callers of the nearest neighbour) before writing "new, because ...".',
  }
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
