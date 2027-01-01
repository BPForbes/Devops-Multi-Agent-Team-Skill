#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AGENT_TEAMS_ENV, LOCAL_SETTINGS_REL, PLUGIN_NAME, enabledPluginIds, readSettings, setEnv,
} from './devops-claude-settings.mjs'
import { isMain } from './devops-main.mjs'
import { memoryExcludes } from './devops-memory-store.mjs'
import { agentNameOf, registryError, registryRoles } from './devops-roles.mjs'
import { writeConfig } from './devops-store.mjs'
import { docsProblems } from './devops-standards.mjs'
import {
  agentBody, renderClaudeAgent, renderCodexAgent, renderCursorAgent, tomlString,
} from './sync-agents.mjs'

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'target', 'dist', 'build', '.venv', 'venv', '__pycache__',
  '.devops', 'devops-skill', '.claude', '.terraform', 'vendor', 'bin', 'obj',
  '.next', '.cache', '.gradle', '.idea',
])
const MAX_DEPTH = 5
const MAX_ENTRIES = 20000

/** The project's .devops/languages.json if installed, else the package's; .devops/languages.local.json is merged over it by id. */
export function loadLanguages(dest) {
  const projectCopy = path.join(dest, '.devops', 'languages.json')
  const base = JSON.parse(fs.readFileSync(fs.existsSync(projectCopy) ? projectCopy : path.join(PACKAGE_ROOT, 'languages.json'), 'utf8'))
  const localPath = path.join(dest, '.devops', 'languages.local.json')
  if (!fs.existsSync(localPath)) return base
  const local = JSON.parse(fs.readFileSync(localPath, 'utf8'))
  const byId = new Map(base.languages.map(l => [l.id, l]))
  for (const entry of local.languages ?? []) byId.set(entry.id, { ...(byId.get(entry.id) ?? {}), ...entry })
  return { ...base, layers: { ...base.layers, ...(local.layers ?? {}) }, languages: [...byId.values()] }
}

export function loadServices(dest) {
  const projectCopy = path.join(dest, '.devops', 'services.json')
  return JSON.parse(fs.readFileSync(fs.existsSync(projectCopy) ? projectCopy : path.join(PACKAGE_ROOT, 'services.json'), 'utf8'))
}

export const VERIFY_ARGS = new Set(['--version', '-version', 'version', '-v', '-V', '--client'])
const MIN_VERIFY_WORDS = 2
const MAX_VERIFY_WORDS = 3
const VERIFY_TIMEOUT_MS = 5000
const VERIFY_MAX_BUFFER = 65536
const VERIFY_TEXT_CHARS = 200

/** Argv for a `tool --version` style check, or null for anything else: paths, shell syntax and other flags are never run. */
export function parseVerify(text) {
  if (typeof text !== 'string') return null
  const words = text.trim().split(/\s+/)
  if (words.length < MIN_VERIFY_WORDS || words.length > MAX_VERIFY_WORDS) return null
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(words[0])) return null
  return words.slice(1).every(word => VERIFY_ARGS.has(word)) ? words : null
}

const KEBAB = /^[a-z][a-z0-9-]*$/
export const COMMENT_CHECKS = [
  'marker-space', 'inline-two-spaces', 'go-doc-name', 'no-trailing', 'rust-safety',
  'jsdoc-no-types', 'hash-only',
]
const isStringList = value => Array.isArray(value) && value.every(item => typeof item === 'string')

/** Problems with the optional comment settings: interface extensions, audit-only names, checks. */
function commentOptionProblems({ interface: interfaces, extensions, checks }) {
  const problems = []
  const extensionList = interfaces === undefined
    || (isStringList(interfaces) && interfaces.every(e => e.startsWith('.')))
  if (!extensionList) problems.push('comments.interface must be a list of extensions (".h")')
  if (extensions !== undefined && !isStringList(extensions)) {
    problems.push('comments.extensions must be a list of extensions or exact file names, '
      + 'audited but not used for detection')
  }
  const knownChecks = checks === undefined
    || (isStringList(checks) && checks.every(c => COMMENT_CHECKS.includes(c)))
  if (!knownChecks) problems.push(`comments.checks must come from: ${COMMENT_CHECKS.join(', ')}`)
  return problems
}

/** `partial` is for an override of a known id: only the fields given are checked. */
export function validateLanguage(lang, ctx, { partial = false } = {}) {
  const problems = []
  const at = `language ${lang?.id ?? '(no id)'}`
  const need = (cond, msg) => { if (!cond) problems.push(`${at}: ${msg}`) }
  need(KEBAB.test(lang?.id ?? ''), 'id must be lower-case kebab')
  const has = key => !partial || key in lang
  if (has('name')) need(typeof lang.name === 'string' && lang.name !== '', 'name')
  if (has('layers')) {
    need(Array.isArray(lang.layers) && lang.layers.length > 0, 'layers')
    for (const layer of lang.layers ?? []) need(layer in ctx.layers, `unknown layer ${layer}`)
  }
  if (has('detect')) {
    const d = lang.detect ?? {}
    need((d.files?.length ?? 0) + (d.extensions?.length ?? 0) + (d.paths?.length ?? 0) > 0, 'detect needs files, extensions or paths')
  }
  if (has('validate')) need(isStringList(lang.validate) && lang.validate.length > 0, 'validate')
  if (has('toolchain')) {
    need(parseVerify(lang.toolchain?.verify) !== null, `toolchain.verify must be "<command> <${[...VERIFY_ARGS].join('|')}>" (got ${JSON.stringify(lang.toolchain?.verify)})`)
    need(isStringList(lang.toolchain?.install) && lang.toolchain.install.length > 0, 'toolchain.install')
  }
  if (has('sandboxImage')) need(lang.sandboxImage === null || (typeof lang.sandboxImage === 'string' && lang.sandboxImage !== ''), 'sandboxImage must be an image name or null')
  if (has('security')) {
    const s = lang.security
    need(s && 'sast' in s && Array.isArray(s.sca) && Array.isArray(s.secrets), 'security needs sast, sca, secrets')
    if (s?.sast === null) need(s.unanalysed === true, 'sast null requires unanalysed: true')
    if (s?.sast && s.sast !== null) need(s.unanalysed !== true, 'a language with a scanner is not unanalysed')
    if (s?.sast?.tool === 'codeql') need(ctx.codeqlLanguages.includes(s.sast.language), `unknown CodeQL language ${s.sast.language}`)
  }
  if (has('comments')) need(isStringList(lang.comments?.line) && Array.isArray(lang.comments?.block), 'comments needs line (list of markers) and block (list of [open, close])')
  const commentProblems = has('comments') ? commentOptionProblems(lang.comments ?? {}) : []
  commentProblems.forEach(message => need(false, message))
  if (has('docs')) need(typeof lang.docs?.format === 'string' && typeof lang.docs?.lineComment === 'string' && typeof lang.docs?.check === 'string', 'docs needs format, lineComment and check (see LANGUAGES.md)')
  const guide = lang.docs?.guide
  const badGuide = guide !== undefined && (typeof guide !== 'string' || guide.trim() === '')
  if (has('docs') && badGuide) need(false, 'docs.guide must be a non-empty string')
  for (const key of ['style', 'sensitiveHints', 'setupNotes', 'seenIn']) if (key in lang) need(isStringList(lang[key]), `${key} must be a list of strings`)
  for (const edge of lang.interactsWith ?? []) need(edge && typeof edge.with === 'string' && typeof edge.via === 'string' && typeof edge.contract === 'string', 'interactsWith entries need with, via, contract')
  return problems
}

export function validateService(svc, ctx) {
  const problems = []
  const at = `service ${svc?.id ?? '(no id)'}`
  const need = (cond, msg) => { if (!cond) problems.push(`${at}: ${msg}`) }
  need(KEBAB.test(svc?.id ?? ''), 'id must be lower-case kebab')
  need(typeof svc?.name === 'string' && svc.name !== '', 'name')
  need(svc?.category in ctx.categories, `unknown category ${svc?.category}`)
  const d = svc?.detect ?? {}
  need((d.files?.length ?? 0) + (d.extensions?.length ?? 0) + (d.paths?.length ?? 0) > 0 || svc?.detectByConfig === true, 'detect needs files, extensions or paths, or detectByConfig: true')
  need(svc?.toolchain?.verify === null || parseVerify(svc?.toolchain?.verify) !== null, `toolchain.verify must be null or "<command> <${[...VERIFY_ARGS].join('|')}>"`)
  need(isStringList(svc?.toolchain?.install), 'toolchain.install')
  need(isStringList(svc?.config?.envVars) && svc.config.envVars.every(name => /^[A-Z][A-Z0-9_]*$/.test(name)), 'config.envVars must be UPPER_SNAKE names only')
  need(isStringList(svc?.setup) && svc.setup.length > 0, 'setup')
  need(typeof svc?.sandbox?.role === 'string', 'sandbox.role')
  need(isStringList(svc?.humanConfirm), 'humanConfirm')
  need(isStringList(svc?.security) && svc.security.length > 0, 'security')
  for (const edge of svc?.interactsWith ?? []) {
    const known = edge.kind === 'service' ? ctx.serviceIds : edge.kind === 'language' ? ctx.languageIds : undefined
    need(known?.has(edge.with), `interactsWith ${edge.kind}:${edge.with} does not resolve`)
  }
  return problems
}

export function walk(root) {
  const files = []
  const dirs = []
  const queue = [[root, 0]]
  while (queue.length > 0 && files.length + dirs.length < MAX_ENTRIES) {
    const [dir, depth] = queue.shift()
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = path.join(dir, entry.name)
      const rel = path.relative(root, full).split(path.sep).join('/')
      if (entry.isDirectory()) {
        dirs.push(rel)
        if (depth < MAX_DEPTH && !SKIP_DIRS.has(entry.name)) queue.push([full, depth + 1])
      } else if (entry.isFile()) {
        files.push(rel)
      }
    }
  }
  return { files, dirs, truncated: queue.length > 0 }
}

function matchesFile(pattern, rel) {
  const name = rel.split('/').pop()
  return pattern.startsWith('*') ? name.endsWith(pattern.slice(1)) : name === pattern
}

function detectIn(items, found) {
  const { files, dirs } = found
  const hits = []
  for (const item of items) {
    const detect = item.detect ?? {}
    const evidence = []
    for (const pattern of detect.files ?? []) {
      const hit = files.find(rel => matchesFile(pattern, rel))
      if (hit) evidence.push(hit)
    }
    for (const wanted of detect.paths ?? []) {
      if (dirs.includes(wanted) || files.includes(wanted)) evidence.push(wanted)
    }
    let count = 0
    const extensions = detect.extensions ?? []
    if (extensions.length > 0) {
      count = files.filter(rel => extensions.some(ext => rel.endsWith(ext))).length
      if (count > 0) evidence.push(`${count} ${extensions.join('|')} file${count === 1 ? '' : 's'}`)
    }
    if (evidence.length > 0) hits.push({ id: item.id, name: item.name, layers: item.layers ?? [item.category], category: item.category, count, evidence })
  }
  return hits.sort((a, b) => b.evidence.length - a.evidence.length || b.count - a.count || a.id.localeCompare(b.id))
}

export function detectLanguages(dest, config = loadLanguages(dest), found = walk(dest)) {
  return detectIn(config.languages, found).map(({ category, ...rest }) => rest)
}

/** API-only services have no files to find and are never auto-detected. */
export function detectServices(dest, services = loadServices(dest), found = walk(dest)) {
  return detectIn(services.services.filter(s => !s.detectByConfig), found).map(({ layers, ...rest }) => rest)
}

/** Rejects `/` and the home directory itself as too broad to be a project. */
export function resolveDest(dest, roots) {
  let real
  try {
    real = fs.realpathSync(path.resolve(dest))
  } catch {
    throw new Error(`not a directory: ${dest}`)
  }
  if (!fs.statSync(real).isDirectory()) throw new Error(`not a directory: ${dest}`)
  if (real === path.parse(real).root || real === fs.realpathSync(os.homedir())) throw new Error(`refusing to use ${real} as a project (too broad); name the project folder`)
  if (roots && !roots.some(root => real === root || real.startsWith(root + path.sep))) {
    throw new Error(`${real} is outside the folders this server may use (${roots.join(', ')})`)
  }
  return real
}

export const lexists = p => { try { fs.lstatSync(p); return true } catch { return false } }

/** Checks the real location, so a symlink cannot lead a write out of `root`. */
export function assertInside(root, target) {
  let probe = target
  while (!lexists(probe)) probe = path.dirname(probe)
  if (fs.lstatSync(probe).isSymbolicLink()) throw new Error(`refusing to write through a symbolic link: ${probe}`)
  const real = fs.realpathSync(probe)
  if (real !== root && !real.startsWith(root + path.sep)) throw new Error(`refusing to write outside the project: ${target}`)
}

function resolveSelected(config, selection, detected) {
  const ids = selection === 'auto' ? detected.map(d => d.id) : Array.isArray(selection) ? selection : selection.split(',').map(s => s.trim()).filter(Boolean)
  const known = new Map(config.languages.map(l => [l.id, l]))
  const unknown = ids.filter(id => !known.has(id))
  if (unknown.length > 0) throw new Error(`unknown language id(s): ${unknown.join(', ')} (run: devops-setup list)`)
  return ids.map(id => known.get(id))
}

function resolveServices(servicesConfig, selection, detected) {
  if (selection === 'none') return []
  const ids = selection === 'auto' ? detected.map(d => d.id) : Array.isArray(selection) ? selection : selection.split(',').map(s => s.trim()).filter(Boolean)
  const known = new Map(servicesConfig.services.map(s => [s.id, s]))
  const unknown = ids.filter(id => !known.has(id))
  if (unknown.length > 0) throw new Error(`unknown service id(s): ${unknown.join(', ')} (run: devops-setup list --services)`)
  return ids.map(id => known.get(id))
}

const bullets = (items, indent = '') => items.map(item => `${indent}- ${item}`).join('\n')
const code = text => '`' + text.replace(/`/g, "'") + '`'

function section(selected, render, empty = '_No language selected. Add rows by hand or re-run with `--lang`._') {
  return selected.length === 0 ? empty : selected.map(render).join('\n\n')
}

const quote = word => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`)

/** Builds the sandbox command only; nothing is executed. `shell` is for display. */
export function sandboxArgv(policy, { phase = 'test', image, cmd, worktree, project, engine } = {}) {
  const phaseOverride = policy.phases?.[phase]
  if (!phaseOverride) throw new Error(`unknown sandbox phase "${phase}" (known: ${Object.keys(policy.phases ?? {}).join(', ')})`)
  const p = { ...policy.default, ...phaseOverride }
  if (typeof image !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/.test(image)) throw new Error('image must be a plain image reference')
  if (!Array.isArray(cmd) || cmd.length === 0 || !cmd.every(word => typeof word === 'string')) throw new Error('cmd must be a non-empty list of strings')
  const usable = value => typeof value === 'string' && path.isAbsolute(value) && !/[:,\0\n]/.test(value)
  if (!usable(worktree)) throw new Error('worktree must be an absolute path without ":" or ","')
  if (project !== undefined && !usable(project)) throw new Error('project must be an absolute path without ":" or ","')
  const chosen = engine ?? p.engine
  if (!['docker', 'podman'].includes(chosen)) throw new Error('engine must be docker or podman')

  const argv = [chosen, 'run', '--rm', '--init', '--network', p.network]
  if (p.readOnlyRoot) argv.push('--read-only')
  for (const cap of p.capDrop ?? []) argv.push('--cap-drop', cap)
  if (p.noNewPrivileges) argv.push('--security-opt', 'no-new-privileges')
  argv.push('--pids-limit', String(p.pidsLimit), '--memory', p.memory, '--cpus', String(p.cpus), '--user', p.user)
  for (const mount of p.tmpfs ?? []) argv.push('--tmpfs', mount)
  argv.push('-e', 'HOME=/tmp')
  const blocked = (p.env?.blockPatterns ?? []).map(word => word.toUpperCase())
  for (const name of p.env?.pass ?? []) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(name) || blocked.some(word => name.includes(word))) throw new Error(`refusing to pass ${name} into the sandbox`)
    argv.push('-e', name)
  }
  argv.push('-v', `${worktree}:${p.workdir}:${p.mounts?.worktree === 'ro' ? 'ro' : 'rw'}`)
  if (project !== undefined) argv.push('-v', `${project}:/project:ro`)
  argv.push('-w', p.workdir, image, ...cmd)

  const flat = argv.join(' ')
  for (const banned of policy.never ?? []) {
    if (flat.includes(banned)) throw new Error(`sandbox command would contain "${banned}", which the policy forbids`)
  }
  return { argv, shell: argv.map(quote).join(' ') }
}

export function renderSandboxDoc(servicesConfig, selected) {
  const { default: d, phases, never, fallbacks, notes } = servicesConfig.sandboxPolicy
  const lines = [
    '# Sandbox',
    '',
    'Every build, test and scan a seat runs goes through the container below, not the host. Generated from `services.json` (`sandboxPolicy`) and `languages.json` (`sandboxImage`). The MCP server and the installer only *print* these commands; a human or a seat with approval runs them.',
    '',
    '## Defaults',
    '',
    bullets([
      `engine \`${d.engine}\` (fallbacks: ${fallbacks.join(', ')})`,
      `network \`${d.network}\`; read-only root; user \`${d.user}\`; all capabilities dropped; no-new-privileges`,
      `pids ${d.pidsLimit}, memory ${d.memory}, cpus ${d.cpus}; tmpfs ${d.tmpfs.join(', ')}`,
      `worktree mounted \`${d.mounts.worktree}\` at \`${d.workdir}\`, project \`${d.mounts.project}\` at \`/project\``,
      `host environment is not passed through; names containing ${d.env.blockPatterns.join(', ')} are refused even if listed`,
    ]),
    '',
    '## Phases',
    '',
    bullets(Object.entries(phases).map(([name, v]) => `\`${name}\`: network \`${v.network}\`${v.note ? ` — ${v.note}` : ''}`)),
    '',
    '## Never',
    '',
    bullets(never.map(code)),
    '',
    ...notes.map(n => `- ${n}`),
    '',
    '## Per language',
    '',
  ]
  if (selected.length === 0) lines.push('_No language selected._')
  for (const lang of selected) {
    if (!lang.sandboxImage) {
      lines.push(`### ${lang.name}`, '', 'No sandbox image: run on the host only with the human\'s OK, and say so in the report.', '')
      continue
    }
    const test = sandboxArgv(servicesConfig.sandboxPolicy, { phase: 'test', image: lang.sandboxImage, cmd: ['sh', '-c', '<one validate command>'], worktree: '/path/to/worktree' })
    const deps = sandboxArgv(servicesConfig.sandboxPolicy, { phase: 'deps', image: lang.sandboxImage, cmd: ['sh', '-c', '<dependency install command>'], worktree: '/path/to/worktree' })
    lines.push(`### ${lang.name}`, '', `Image: \`${lang.sandboxImage}\`. Pin it by digest in your project before relying on it.`, '', '```text', `# deps (network on)`, deps.shell, '', '# build / test / scan (network off)', test.shell, '```', '')
  }
  return lines.join('\n')
}

export function renderProfile(config, selected, dest, ctx = {}) {
  const now = ctx.now ?? new Date()
  const servicesConfig = ctx.servicesConfig
  const servicesSelected = ctx.services ?? []
  const template = fs.readFileSync(path.join(PACKAGE_ROOT, 'templates', 'project.md'), 'utf8')
  const ids = new Set(selected.map(l => l.id))

  const languages = selected.length === 0 ? '_None detected._' : [
    '| Language | Layer(s) | Toolchain check | Install |',
    '|----------|----------|-----------------|---------|',
    ...selected.map(l => `| ${l.name} (\`${l.id}\`) | ${l.layers.join(', ')} | ${code(l.toolchain?.verify ?? '')} | ${(l.toolchain?.install ?? []).map(code).join('<br>')} |`),
  ].join('\n')

  const layers = [...new Set(selected.flatMap(l => l.layers))]
  const departments = layers.length === 0 ? '_None._' : [
    '| Department | Layer | Languages | Owns |',
    '|------------|-------|-----------|------|',
    ...layers.map(layer => {
      const members = selected.filter(l => l.layers.includes(layer)).map(l => l.id)
      return `| **${config.layers[layer]?.department ?? layer}** | ${layer} | ${members.join(', ')} | ${config.layers[layer]?.summary ?? ''} |`
    }),
    '| **rules** | any | any | the project\'s instruction files, PR description text |',
  ].join('\n')

  const validation = section(selected, l => `### ${l.name}\n${bullets((l.validate ?? []).map(code))}`)

  const security = section(selected, l => {
    const s = l.security ?? {}
    const lines = []
    if (s.sast) {
      const extra = [s.sast.language && `language \`${s.sast.language}\``, s.sast.buildMode && `build mode \`${s.sast.buildMode}\``, s.sast.command && `build ${code(s.sast.command)}`, s.sast.suite && `suite \`${s.sast.suite}\``].filter(Boolean).join(', ')
      lines.push(`SAST: **${s.sast.tool}** (${extra})`)
      if ((s.sast.commands ?? []).length > 0) lines.push(`Local run (set DB and SARIF outside the repository): ${s.sast.commands.map(code).join(' then ')}`)
    } else {
      lines.push('SAST: **none** — review by hand and say so in the report')
    }
    if ((s.sca ?? []).length > 0) lines.push(`Dependencies: ${s.sca.map(code).join(', ')}`)
    if ((s.secrets ?? []).length > 0) lines.push(`Secrets: ${s.secrets.map(code).join(', ')}`)
    if (s.note) lines.push(`Note: ${s.note}`)
    if ((l.sensitiveHints ?? []).length > 0) lines.push(`Sensitive areas: ${l.sensitiveHints.join('; ')}`)
    return `### ${l.name}\n${bullets(lines)}`
  })

  const codeqlNotes = selected.some(l => (l.security?.sast?.commands ?? []).length > 0) && (config.codeqlNotes ?? []).length > 0
    ? `${bullets(config.codeqlNotes)}\n\n` : ''
  const docsBody = section(selected, l => {
    const d = l.docs ?? {}
    const lines = [
      `Doc format: ${d.format ?? '_not set_'}`,
      ...(d.guide ? [`Comment style guide: ${d.guide}`] : []),
      `Line comment marker: ${code(d.lineComment ?? '')}`,
      `Doc check (only if the project publishes API docs): ${d.check ?? '_not set_'}`,
    ]
    return `### ${l.name}\n${bullets(lines)}`
  })
  const docs = config.docsNote ? `${config.docsNote}\n\n${docsBody}` : docsBody
  const presets = Object.entries(config.presets ?? {}).map(([id, p]) => `### Preset \`${id}\` (opt-in)\n${bullets(p.rules)}`).join('\n\n')

  const style = section(selected, l => {
    const rules = [...(l.style ?? [])]
    const optIn = (l.optInStyle ?? []).map(o => `_Opt-in (\`${o.id}\`):_ ${o.rule}`)
    return `### ${l.name}\n${bullets([...rules, ...optIn])}`
  })

  const pairs = []
  for (const l of selected) {
    for (const edge of l.interactsWith ?? []) {
      if (ids.has(edge.with)) pairs.push(`**${l.id} ↔ ${edge.with}** via ${edge.via}. Contract: ${edge.contract}.`)
    }
  }
  const sids = new Set(servicesSelected.map(x => x.id))
  for (const svc of servicesSelected) {
    for (const edge of svc.interactsWith ?? []) {
      if ((edge.kind === 'service' && sids.has(edge.with)) || (edge.kind === 'language' && ids.has(edge.with))) {
        pairs.push(`**${svc.id} ↔ ${edge.with}** via ${edge.via}. Contract: ${edge.contract}.`)
      }
    }
  }
  const interactions = pairs.length === 0
    ? '_No two selected languages or services declare a boundary. See `LANGUAGES.md`, "How the layers interact"._'
    : bullets(pairs) + '\n\nA change that moves one of these contracts is staffed on both sides and validated with both sides\' commands.'

  const notes = section(selected, l => `### ${l.name}\n${bullets(l.setupNotes ?? [])}`)

  const services = servicesSelected.length === 0
    ? '_None selected. Ask the assistant to add one (for example "set up Docker and Ollama"), or see `SERVICES.md`._'
    : servicesSelected.map(svc => {
        const lines = []
        if (svc.toolchain?.verify) lines.push(`Check: ${code(svc.toolchain.verify)}`)
        if ((svc.config?.envVars ?? []).length > 0) lines.push(`Environment variable names (values never go in git, prompts, logs or thought files): ${svc.config.envVars.map(code).join(', ')}`)
        lines.push(...(svc.setup ?? []).map((step, i) => `Setup ${i + 1}: ${step}`))
        if ((svc.humanConfirm ?? []).length > 0) lines.push(`**Only the human runs or approves:** ${svc.humanConfirm.map(code).join('; ')}`)
        lines.push(...(svc.security ?? []).map(rule => `Rule: ${rule}`))
        if (svc.sandbox?.role) lines.push(`Sandbox role: ${svc.sandbox.role}`)
        return `### ${svc.name} (\`${svc.id}\`)\n${bullets(lines)}`
      }).join('\n\n')

  let sandbox = '_Sandbox not generated. Re-run install with the sandbox option on._'
  if (ctx.sandbox && servicesConfig) {
    const d = servicesConfig.sandboxPolicy.default
    sandbox = [
      `Seats run build, test and scan commands in a container (\`${d.engine}\`, network \`${d.network}\`, read-only root, all capabilities dropped, no host secrets) and never on the host. The exact commands per language are in \`.devops/sandbox.md\`.`,
      '',
      selected.length === 0 ? '' : '| Language | Image |\n|----------|-------|\n' + selected.map(l => `| ${l.id} | ${l.sandboxImage ? code(l.sandboxImage) : '_none: host only, with the human\'s OK_'} |`).join('\n'),
    ].join('\n')
  }

  const instructionFiles = ['AGENTS.md', 'CLAUDE.md', '.cursorrules', '.cursor/rules', 'CONTRIBUTING.md']
    .filter(name => fs.existsSync(path.join(dest, name))).map(code).join(', ') || '_none found_'

  return template
    .replace('{{DATE}}', now.toISOString().slice(0, 10))
    .replace('{{INSTRUCTION_FILES}}', instructionFiles)
    .replace('{{LANGUAGES}}', languages)
    .replace('{{DEPARTMENTS}}', departments)
    .replace('{{VALIDATION}}', validation)
    .replace('{{SECURITY}}', codeqlNotes + security)
    .replace('{{DOCS}}', docs)
    .replace('{{PRESETS}}', presets)
    .replace('{{SERVICES}}', services)
    .replace('{{SANDBOX}}', sandbox)
    .replace('{{STYLE}}', style)
    .replace('{{INTERACTIONS}}', interactions)
    .replace('{{NOTES}}', notes)
}

/** The only place a program is run: what parseVerify accepts, no shell, bare PATH. */
export function checkTool(verify) {
  const argv = parseVerify(verify)
  if (argv === null) return { checked: false, installed: null, reason: 'no version check defined' }
  const ran = spawnSync(argv[0], argv.slice(1), {
    env: { PATH: process.env.PATH ?? '' },
    timeout: VERIFY_TIMEOUT_MS,
    maxBuffer: VERIFY_MAX_BUFFER,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
  })
  if (ran.error?.code === 'ENOENT') return { checked: true, installed: false, reason: `${argv[0]} not found on PATH` }
  if (ran.error) return { checked: true, installed: false, reason: ran.error.message }
  const output = `${ran.stdout ?? ''}${ran.stderr ?? ''}`.trim()
  const text = output.split('\n')[0]?.slice(0, VERIFY_TEXT_CHARS) ?? ''
  const ok = ran.status === 0
  return {
    checked: true,
    installed: ok,
    version: text,
    reason: ok ? undefined : `exit ${ran.status}`,
  }
}

/** Environment variables are reported by name as set or unset, never by value. */
export function checkToolchain(dest, ids) {
  const config = loadLanguages(dest)
  const services = loadServices(dest)
  const byId = new Map([...config.languages.map(l => [l.id, { kind: 'language', item: l }]), ...services.services.map(s => [s.id, { kind: 'service', item: s }])])
  return ids.map(id => {
    const hit = byId.get(id)
    if (!hit) return { id, error: 'unknown id' }
    const result = { id, kind: hit.kind, ...checkTool(hit.item.toolchain?.verify) }
    if (hit.kind === 'service') result.env = Object.fromEntries((hit.item.config?.envVars ?? []).map(name => [name, process.env[name] !== undefined && process.env[name] !== '' ? 'set' : 'unset']))
    return result
  })
}

const PROFILE_ID = /^\| [^|]*\(`([a-z][a-z0-9-]*)`\) \|/

/** The language ids in the project's profile table (.devops/project.md). */
export function profileIds(dest) {
  const file = path.join(dest, '.devops', 'project.md')
  if (!fs.existsSync(file)) return []
  const ids = fs.readFileSync(file, 'utf8').split('\n').map(line => PROFILE_ID.exec(line)?.[1])
  return [...new Set(ids.filter(id => id !== undefined))]
}

/**
 * The profile's languages whose tool is not on this machine, each with its
 * install lines. A language with no version check is not counted.
 */
export function missingTools(dest, { check = checkToolchain, also = [] } = {}) {
  const ids = [...new Set([...profileIds(dest), ...also])]
  if (ids.length === 0) return []
  const byId = new Map(loadLanguages(dest).languages.map(l => [l.id, l]))
  return check(dest, ids).filter(row => row.checked === true && row.installed === false)
    .map(({ id, reason }) => ({ id, reason, install: byId.get(id)?.toolchain?.install ?? [] }))
}

export function addLocalLanguage(destInput, entry, { apply = false } = {}) {
  const dest = resolveDest(destInput)
  const config = loadLanguages(dest)
  const services = loadServices(dest)
  const exists = config.languages.some(l => l.id === entry?.id)
  const problems = validateLanguage(entry ?? {}, { layers: config.layers, codeqlLanguages: config.codeqlLanguages }, { partial: exists })
  if (!exists) {
    for (const key of ['name', 'layers', 'detect', 'toolchain', 'validate', 'security', 'sandboxImage', 'docs', 'comments']) if (!(key in (entry ?? {}))) problems.push(`language ${entry?.id}: missing ${key}`)
  }
  const known = new Set([...config.languages.map(l => l.id), entry?.id])
  for (const edge of entry?.interactsWith ?? []) if (!known.has(edge.with)) problems.push(`language ${entry?.id}: interactsWith unknown ${edge.with}`)
  void services
  if (problems.length > 0) return { ok: false, problems, applied: false }
  const target = path.join(dest, '.devops', 'languages.local.json')
  if (apply) {
    assertInside(dest, target)
    const current = fs.existsSync(target) ? JSON.parse(fs.readFileSync(target, 'utf8')) : { languages: [] }
    const list = (current.languages ?? []).filter(l => l.id !== entry.id)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    writeConfig(target, JSON.stringify({ ...current, languages: [...list, entry] }, null, 2) + '\n')
  }
  return { ok: true, problems: [], applied: apply, file: target, replaced: exists }
}

const GITIGNORE_BEGIN = '# >>> devops-multi-agent-team (managed block; do not edit between the markers)'
const GITIGNORE_END = '# <<< devops-multi-agent-team'
export const THOUGHTS_FINAL = 'devops-skill/thoughts/final'
export const THOUGHTS_NON_FINAL = 'devops-skill/thoughts/non-final'
export const KIT_DIR = 'devops-skill/kit'
const KIT_SERVER = `${KIT_DIR}/mcp/server.mjs`
/** The package's own MCP config: its path holds only in the package. */
const KIT_LEAVE_OUT = new Set(['.mcp.json'])
/** Folders whose script paths are rewritten for a project that runs from the kit. */
const KIT_PROMPTS = new Set(['skills', 'agents', 'commands'])
const CLAUDE_MANIFESTS = '.claude-plugin'
const MARKETPLACE = 'marketplace.json'
const CURSOR_MANIFEST = '.cursor-plugin/plugin.json'
const PLUGIN_DIR_SCRIPT = 'devops-plugin-dir.mjs'
const MARKET_HASH_CHARS = 8
const KIT_PLUGIN_ID = /@devops-multi-agent-team-[0-9a-f]{8}$/
const OWN_SKILLS = ['devops-multi-agent-team', 'devops-cleanup', 'project-mindmap']
const MODE_LOCAL = '# mode: local-only (nothing the install wrote is committed)'
const MODE_SHARED = '# mode: share-config (.devops/ is committed; tools and copies stay local)'
export const GITIGNORE_LINES = ['_scratch/', '*.scratch*', 'codeql-*.sarif', '.codeql-db-*']
const LEGACY_MARKER = '# devops-multi-agent-team'
const LEGACY_LINE = new RegExp(`^${LEGACY_MARKER}\\s*$`, 'm')
const MCP_FILES = { claude: '.mcp.json', cursor: '.cursor/mcp.json', vscode: '.vscode/mcp.json' }
const CODEX_CONFIG = '.codex/config.toml'
const CLIENTS = [...Object.keys(MCP_FILES), 'codex']
const AGENTS_FILE = 'AGENTS.md'
const AGENTS_BEGIN = '<!-- devops-team:begin -->'
const AGENTS_END = '<!-- devops-team:end -->'
const AGENTS_BLOCK_BYTES = 8192
/** Bytes kept free in the block for the list of rules that did not fit and the end marker. */
const POINTER_RESERVE = 512
const CODEX_TRUST = 'Codex reads .codex/ only in a trusted project: '
  + 'trust this folder when Codex asks'
const TEST_FILE = /\.test\.(mjs|js|ts)$/
const MARKETPLACE_FILE = /^marketplace\.json$/
const TRACKED_SHOWN = 5
const CLAUDE_ROOT = '${CLAUDE_PROJECT_DIR:-.}'
const WORKSPACE = '${workspaceFolder}'
const NOT_GIT = 'not a git repository: the block is in .gitignore; '
  + 'run ensure_gitignore again after git init'

function copyTree(from, to, opts, report) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (opts.skip?.test(entry.name)) continue
    if (entry.isDirectory()) copyTree(source, target, opts, report)
    else if (!entry.isFile()) continue
    else if (opts.transform && entry.name.endsWith('.md')) {
      writeText(target, opts.transform(fs.readFileSync(source, 'utf8')), opts, report)
    } else copyFile(source, target, opts, report)
  }
}

function copyFile(source, target, opts, report) {
  const exists = lexists(target)
  if (exists && fs.readFileSync(source).equals(fs.readFileSync(target))) return report.same.push(target)
  if (exists && !opts.force) return report.skipped.push(target)
  report[exists ? 'replaced' : 'created'].push(target)
  if (opts.dryRun) return
  assertInside(opts.root, target)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.copyFileSync(source, target)
}

function writeText(target, text, opts, report) {
  const exists = lexists(target)
  if (exists && fs.readFileSync(target, 'utf8') === text) return report.same.push(target)
  if (exists && !opts.force) return report.skipped.push(target)
  report[exists ? 'replaced' : 'created'].push(target)
  if (opts.dryRun) return
  assertInside(opts.root, target)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  writeConfig(target, text)
}

function gitIn(dest, args) {
  const ran = spawnSync('git', args, { cwd: dest, encoding: 'utf8' })
  return ran.status === 0 ? ran.stdout : null
}

/** The repository top level, or null when `dest` is not inside a git repository. */
function gitTop(dest) {
  const out = gitIn(dest, ['rev-parse', '--show-toplevel'])
  return out ? fs.realpathSync(out.trim()) : null
}

/** Paths (relative to `dest`) that git already tracks; an ignore rule does not untrack them. */
function trackedPaths(dest, rels) {
  if (rels.length === 0 || !gitTop(dest)) return []
  const out = gitIn(dest, ['ls-files', '-z', '--', ...rels]) ?? ''
  return [...new Set(out.split('\0').filter(Boolean))]
}

/** Where the managed block goes: .git/info/exclude, which git never commits. */
export function ignoreFile(dest) {
  const top = gitTop(dest)
  if (!top) return { file: path.join(dest, '.gitignore'), local: false, prefix: '' }
  const exclude = gitIn(dest, ['rev-parse', '--git-path', 'info/exclude']).trim()
  const prefix = path.relative(top, fs.realpathSync(dest)).split(path.sep).join('/')
  return { file: path.resolve(dest, exclude), local: true, prefix: prefix ? `/${prefix}` : '' }
}

/** Whether a host file is there and the same as the text the install writes. */
function isOwnCopy(target, expected) {
  return lexists(target) && fs.readFileSync(target, 'utf8') === expected
}

const isPackage = dest => fs.realpathSync(dest) === fs.realpathSync(PACKAGE_ROOT)
/** A package script by its path from the root, not part of a longer path. */
const SCRIPT_PATH = /(?<![\w/>.-])scripts\/(?=devops-|sync-|math-engine\b)/g
const scriptPaths = text => text.replace(SCRIPT_PATH, `${KIT_DIR}/scripts/`)
const packagePaths = text => text.replaceAll(`${KIT_DIR}/scripts/`, 'scripts/')
const hostPaths = dest => (isPackage(dest) ? packagePaths : text => text)
/** Codex gets no skills folder, so its prompts link to the skill in the kit. */
const kitLinks = text => scriptPaths(text).replace(/\.\.\/skills\//g, `${KIT_DIR}/skills/`)

/** Commands whose copy in .claude/commands/ would replace a built-in of the host. */
const CLAUDE_BUILTINS = ['config', 'goal', 'code-review']
const ANY_BUILTIN = `(?:${CLAUDE_BUILTINS.join('|')})`
const BUILTIN_WORD = new RegExp(`(?<![\\w./-])/(?=${ANY_BUILTIN}(?![\\w/-]))`, 'g')
const BUILTIN_NAME = new RegExp(`^name: (?=${ANY_BUILTIN}$)`, 'm')
const claudeLinks = text => scriptPaths(text).replace(BUILTIN_WORD, '/devops-')
  .replace(BUILTIN_NAME, 'name: devops-')
const claudeCommand = name => (
  CLAUDE_BUILTINS.includes(name.replace(/\.md$/, '')) ? `devops-${name}` : name)

function cursorRule(name, body) {
  const description = body.split('\n')[0].replace(/^#\s*/, '')
  return `---\ndescription: ${description}\nglobs:\n  - "**/*"\nalwaysApply: true\n---\n\n${body}`
}

/** How each host renders the registry; `shared` hosts load the plugin and get rules. */
const HOSTS = Object.freeze({
  '.claude': { ext: '.md', render: renderClaudeAgent, links: claudeLinks, shared: true },
  '.cursor': { ext: '.md', render: renderCursorAgent, links: scriptPaths, shared: true },
  '.codex': { ext: '.toml', render: renderCodexAgent, links: kitLinks, shared: false },
})

/** One seat file per registry role, rendered for the host. */
function agentFiles(host, links) {
  const { ext, render } = HOSTS[host]
  return registryRoles().map(role => ({
    rel: `${host}/agents/${agentNameOf(role.id)}${ext}`,
    text: render(role, links(agentBody(role, PACKAGE_ROOT))),
  }))
}

/** A directory entry's path from `root`, with forward slashes. */
const relativeEntry = (root, entry) => path
  .relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')

/** Files below a package folder, relative to that folder. */
function packageFiles(dir) {
  return fs.readdirSync(path.join(PACKAGE_ROOT, dir), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relativeEntry(path.join(PACKAGE_ROOT, dir), entry))
}

const packageText = (dir, name) => fs.readFileSync(path.join(PACKAGE_ROOT, dir, name), 'utf8')

/** The rules one host folder gets; no plugin supplies them. */
function ruleFiles(host) {
  return packageFiles('rules').map(rule => {
    const name = rule.replace(/\.md$/, '')
    const body = packageText('rules', rule)
    if (host !== '.cursor') return { rel: `${host}/rules/${rule}`, text: body }
    return { rel: `${host}/rules/${name}.mdc`, text: cursorRule(name, body) }
  })
}

/** The skills, agents and commands one host folder gets with --copy; else the plugin has them. */
function copyFiles(host, links = HOSTS[host].links) {
  const agents = agentFiles(host, links)
  if (!HOSTS[host].shared) return agents
  const commandName = links === claudeLinks ? claudeCommand : name => name
  const skills = packageFiles('skills').map(name => ({
    rel: `${host}/skills/${name}`, text: links(packageText('skills', name)),
  }))
  const commands = packageFiles('commands').map(name => ({
    rel: `${host}/commands/${commandName(name)}`, text: links(packageText('commands', name)),
  }))
  return [...skills, ...agents, ...commands]
}

/** The files the install writes into one host folder, with their text. */
function hostFiles(host, { copy }) {
  const shared = HOSTS[host].shared
  return [...(copy || !shared ? copyFiles(host) : []), ...(shared ? ruleFiles(host) : [])]
}

/** Shared rules for AGENTS.md: whole rule files while they fit the budget, then pointers. */
function agentsBlock(omittedRules) {
  const rules = fs.readdirSync(path.join(PACKAGE_ROOT, 'rules')).filter(f => f.endsWith('.md'))
    .filter(rule => !omittedRules.includes(rule.replace(/\.md$/, '')))
  const head = [
    AGENTS_BEGIN, '## DevOps multi-agent team', '',
    `Role agents: \`.codex/agents/\`. Skill and tools: \`${KIT_DIR}/\`. The human is the`,
    'client: only the client authorizes a push.', '', '',
  ].join('\n')
  let block = head
  const pointers = []
  for (const rule of rules) {
    const body = fs.readFileSync(path.join(PACKAGE_ROOT, 'rules', rule), 'utf8')
    const section = `${body.replace(/^# /gm, '### ').trim()}\n\n`
    const fits = Buffer.byteLength(`${block}${section}`) + POINTER_RESERVE <= AGENTS_BLOCK_BYTES
    if (fits && pointers.length === 0) block += section
    else pointers.push(`- \`${KIT_DIR}/rules/${rule}\``)
  }
  const more = pointers.length > 0 ? `### More rules\n\n${pointers.join('\n')}\n\n` : ''
  return `${block}${more}${AGENTS_END}`
}

/** `current` with the team block replaced, or appended when it has none. */
function withAgentsBlock(current, block) {
  const start = current.indexOf(AGENTS_BEGIN)
  const end = current.indexOf(AGENTS_END, start)
  if (start !== -1 && end !== -1) {
    return `${current.slice(0, start)}${block}${current.slice(end + AGENTS_END.length)}`
  }
  return current === '' ? `${block}\n` : `${current.replace(/\n*$/, '\n\n')}${block}\n`
}

/** Writes the team block into AGENTS.md, which Codex reads; a tracked AGENTS.md is left alone. */
function writeAgentsBlock(dest, { opts, report, skipRules }) {
  const target = path.join(dest, AGENTS_FILE)
  if (trackedPaths(dest, [AGENTS_FILE]).length > 0) {
    return report.warnings.push(`${AGENTS_FILE}: git tracks it, so the team block was not added; `
      + `the rules are in ${KIT_DIR}/rules/`)
  }
  const current = lexists(target) ? fs.readFileSync(target, 'utf8') : ''
  const next = withAgentsBlock(current, agentsBlock(skipRules))
  if (next === current) return report.same.push(target)
  report[current === '' ? 'created' : 'replaced'].push(target)
  if (opts.dryRun) return
  assertInside(opts.root, target)
  writeConfig(target, next)
}

/** Turns teams on in .claude/settings.local.json; a tracked file is left alone. */
function enableAgentTeams(dest, { opts, report }) {
  const target = path.join(dest, LOCAL_SETTINGS_REL)
  if (trackedPaths(dest, [LOCAL_SETTINGS_REL]).length > 0) {
    return report.warnings.push(`${LOCAL_SETTINGS_REL}: git tracks it, so agent teams were not `
      + `turned on; add "env": { "${AGENT_TEAMS_ENV}": "1" } to ~/.claude/settings.json`)
  }
  const existed = lexists(target)
  try {
    const result = setEnv(dest, { name: AGENT_TEAMS_ENV, value: '1', apply: !opts.dryRun })
    if (result.problems.length > 0) {
      return report.warnings.push(`agent teams not turned on: ${result.problems.join('; ')}`)
    }
    if (!result.changed) return report.same.push(target)
    report[existed ? 'replaced' : 'created'].push(target)
  } catch (err) {
    report.warnings.push(`agent teams not turned on: ${err.message}`)
  }
}

/** Every path the install owns in this project, relative to it; a user's own same-named file is left out. */
function ownedPaths(dest, { shareConfig }) {
  const owned = ['devops-skill/', ...(shareConfig ? [] : ['.devops/'])]
  for (const host of Object.keys(HOSTS).filter(h => lexists(path.join(dest, h)))) {
    const skills = OWN_SKILLS.map(skill => `${host}/skills/${skill}/`)
    owned.push(...skills.filter(rel => lexists(path.join(dest, rel))))
    const own = hostFiles(host, { copy: true })
      .filter(f => !f.rel.startsWith(`${host}/skills/`))
      .filter(f => isOwnCopy(path.join(dest, f.rel), f.text))
    owned.push(...own.map(f => f.rel))
    if (host === '.cursor') {
      const hooks = path.join(dest, '.cursor/hooks.json')
      const prePush = path.join(dest, '.cursor/hooks/pre-push')
      if (ownHookTexts(dest).some(text => isOwnCopy(hooks, text))) owned.push('.cursor/hooks.json')
      if (isOwnCopy(prePush, prePushText(dest))) owned.push('.cursor/hooks/pre-push')
    }
  }
  owned.push(...ownedLocalFiles(dest))
  for (const rel of [...Object.values(MCP_FILES), CODEX_CONFIG]) {
    const target = path.join(dest, rel)
    if (!lexists(target) || trackedPaths(dest, [rel]).length > 0) continue
    const text = fs.readFileSync(target, 'utf8')
    if (text.includes(KIT_SERVER) || text.includes(NPX_PACKAGE)) owned.push(rel)
  }
  owned.push(...memoryExcludes(dest, shareConfig))
  const tracked = new Set(trackedPaths(dest, owned.map(rel => rel.replace(/\/$/, ''))))
  return owned.filter(rel => !tracked.has(rel.replace(/\/$/, '')))
}

/** The untracked local settings file, and an AGENTS.md that holds only the team block. */
function ownedLocalFiles(dest) {
  const agents = path.join(dest, AGENTS_FILE)
  const text = lexists(agents) ? fs.readFileSync(agents, 'utf8').trim() : ''
  const onlyBlock = text.startsWith(AGENTS_BEGIN) && text.endsWith(AGENTS_END)
  const candidates = [
    ...(lexists(path.join(dest, LOCAL_SETTINGS_REL)) ? [LOCAL_SETTINGS_REL] : []),
    ...(onlyBlock ? [AGENTS_FILE] : []),
  ].map(rel => rel.split(path.sep).join('/'))
  const tracked = new Set(trackedPaths(dest, candidates))
  return candidates.filter(rel => !tracked.has(rel))
}

/** One block per project folder, so projects that share a repository keep their own blocks. */
const beginFor = prefix => `${GITIGNORE_BEGIN} [${prefix || '/'}]`

/** This project's block in `text`, as line numbers: its own markers. */
function findBlock(text, prefix, { any = false } = {}) {
  const lines = text.split('\n')
  for (let start = 0; start < lines.length; start++) {
    const unnamed = lines[start] === GITIGNORE_BEGIN
    const named = lines[start].startsWith(GITIGNORE_BEGIN)
    if (!named) continue
    const end = lines.indexOf(GITIGNORE_END, start + 1)
    if (end === -1) return null
    const body = lines.slice(start + 1, end)
    const firstPath = body.find(line => line.startsWith('/'))
    const ownPath = firstPath === undefined ? !prefix : firstPath === `${prefix}/devops-skill/`
    const oldStyleMine = unnamed && ownPath
    if (any || lines[start] === beginFor(prefix) || oldStyleMine) return { lines, start, end, body }
    start = end
  }
  return null
}

function modeOf(text, prefix, options) {
  const body = findBlock(text, prefix, options)?.body ?? []
  if (body.includes(MODE_SHARED)) return true
  if (body.includes(MODE_LOCAL)) return false
  return undefined
}

function managedBlock(owned, { prefix, shareConfig }) {
  const anchored = owned.map(rel => `${prefix}/${rel}`)
  const lines = [shareConfig ? MODE_SHARED : MODE_LOCAL, ...anchored, ...GITIGNORE_LINES]
  return [beginFor(prefix), ...lines, GITIGNORE_END].join('\n')
}

/** `text` with this project's managed block (and the oldest marker style) taken out. */
function withoutBlock(text, prefix, options) {
  const found = findBlock(text, prefix, options)
  const before = found?.lines.slice(0, found.start)
  const outside = found && [...before, ...found.lines.slice(found.end + 1)]
  let rest = outside ? outside.join('\n') : text
  const legacy = rest.search(LEGACY_LINE)
  if (legacy !== -1) {
    const blank = rest.indexOf('\n\n', legacy)
    rest = rest.slice(0, legacy) + (blank === -1 ? '' : rest.slice(blank + 2))
  }
  const kept = rest.replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '')
  return kept ? `${kept}\n` : ''
}

function writeIgnore(target, next, current, { opts, report }) {
  if (next === current) return report.same.push(target)
  report[current ? 'replaced' : 'created'].push(target)
  if (opts.dryRun) return
  fs.mkdirSync(path.dirname(target), { recursive: true })
  writeConfig(target, next)
}

/** The project's .gitignore, where an install made before `git init` kept its block. */
const oldGitignore = root => {
  const file = path.join(root, '.gitignore')
  return lexists(file) ? fs.readFileSync(file, 'utf8') : ''
}

/** Removes the ignore block from the tracked .gitignore so the project file stays clean. */
function migrateGitignore(root, opts, report) {
  const target = path.join(root, '.gitignore')
  if (!lexists(target)) return
  const current = fs.readFileSync(target, 'utf8')
  const legacy = LEGACY_LINE.test(current)
  if (!current.includes(GITIGNORE_BEGIN) && !legacy) return
  assertInside(root, target)
  writeIgnore(target, withoutBlock(current, '', { any: true }), current, { opts, report })
  report.warnings.push('removed the old devops-multi-agent-team block from .gitignore; commit it')
}

function warnTracked(root, owned, report) {
  const tracked = trackedPaths(root, owned.map(rel => rel.replace(/\/$/, '')))
  if (tracked.length === 0) return
  const more = tracked.length - TRACKED_SHOWN
  const list = tracked.slice(0, TRACKED_SHOWN).join(', ') + (more > 0 ? `, and ${more} more` : '')
  const paths = owned.map(rel => `'${rel.replace(/\/$/, '')}'`).join(' ')
  const untrack = `git rm -r --cached --ignore-unmatch -- ${paths}`
  report.warnings.push(`git already tracks files kept local (${list}); ignoring does not untrack. `
    + `Not run: to stop tracking them, ask first, then run ${untrack}`)
}

/** Keep everything the install owns out of git: the tools (devops-skill/). */
export function ensureGitignore(root, opts, report) {
  report.commands ??= []
  const where = ignoreFile(root)
  const current = lexists(where.file) ? fs.readFileSync(where.file, 'utf8') : ''
  const shareConfig = opts.shareConfig ?? modeOf(current, where.prefix)
    ?? (where.local ? modeOf(oldGitignore(root), '', { any: true }) : undefined) ?? false
  report.shareConfig = shareConfig
  const owned = ownedPaths(root, { shareConfig })
  const block = managedBlock(owned, { prefix: where.prefix, shareConfig })
  const appendOnly = where.local && current !== '' && !findBlock(current, where.prefix)
  const base = withoutBlock(current, where.prefix)
  const next = appendOnly
    ? `${current.replace(/\n?$/, '\n')}${current.endsWith('\n\n') ? '' : '\n'}${block}\n`
    : `${base}${base ? '\n' : ''}${block}\n`
  if (!where.local) assertInside(root, where.file)
  writeIgnore(where.file, next, current, { opts, report })
  if (where.local) migrateGitignore(root, opts, report)
  else report.warnings.push(NOT_GIT)
  warnTracked(root, owned, report)
}

export function gitignoreOk(root) {
  const { file, prefix } = ignoreFile(root)
  if (!lexists(file)) return false
  return modeOf(fs.readFileSync(file, 'utf8'), prefix) !== undefined
}

/** The folder of package `name`, found in the node_modules of `from` or of a folder above it. */
function packageDir(from, name) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const found = path.join(dir, 'node_modules', name)
    if (lexists(path.join(found, 'package.json'))) return found
    if (path.dirname(dir) === dir) return undefined
  }
}

/** Each runtime dependency of the package at `from`, and theirs, as { name, dir }. */
function runtimeDependencies(from, names, found = new Map()) {
  for (const name of names.filter(each => !found.has(each))) {
    const dir = packageDir(from, name)
    if (dir === undefined) continue
    found.set(name, dir)
    const own = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    runtimeDependencies(dir, Object.keys(own.dependencies ?? {}), found)
  }
  return found
}

/** Copy the tools the project runs (MCP server, scripts, data) into devops-skill/kit/. */
function installKit(dest, opts) {
  const kit = path.join(dest, KIT_DIR)
  const kitReport = { created: [], replaced: [], skipped: [], same: [] }
  const kitPath = lexists(kit) ? fs.realpathSync(kit) : kit
  const kitOpts = { ...opts, force: true }
  const market = path.join(kit, CLAUDE_MANIFESTS, MARKETPLACE)
  if (fs.realpathSync(PACKAGE_ROOT) === kitPath) {
    writeText(market, marketplaceText(dest), kitOpts, kitReport)
    return kitReport
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'))
  for (const entry of ['package.json', ...pkg.files.filter(f => !KIT_LEAVE_OUT.has(f))]) {
    const source = path.join(PACKAGE_ROOT, entry)
    if (!lexists(source)) continue
    const target = path.join(kit, entry)
    const skip = entry === CLAUDE_MANIFESTS ? MARKETPLACE_FILE : TEST_FILE
    const transform = KIT_PROMPTS.has(entry) ? scriptPaths : undefined
    const treeOpts = { ...kitOpts, skip, transform }
    if (fs.statSync(source).isDirectory()) copyTree(source, target, treeOpts, kitReport)
    else copyFile(source, target, kitOpts, kitReport)
  }
  writeText(market, marketplaceText(dest), kitOpts, kitReport)
  const wanted = Object.keys(pkg.dependencies ?? {})
  for (const [name, dir] of runtimeDependencies(PACKAGE_ROOT, wanted)) {
    const to = path.join(kit, 'node_modules', name)
    copyTree(dir, to, { ...kitOpts, skip: TEST_FILE }, kitReport)
  }
  return kitReport
}

const kitSummary = kitReport => ({
  dir: KIT_DIR,
  files: kitReport.created.length + kitReport.replaced.length + kitReport.same.length,
  changed: kitReport.created.length + kitReport.replaced.length,
})

/**
 * The marketplace name of a project's kit. The host keeps one folder per
 * marketplace name for the whole machine, so each project needs its own name.
 */
function marketplaceName(dest) {
  if (isPackage(dest)) return PLUGIN_NAME
  const hash = createHash('sha256').update(fs.realpathSync(dest)).digest('hex')
  return `${PLUGIN_NAME}-${hash.slice(0, MARKET_HASH_CHARS)}`
}

function marketplaceText(dest) {
  const own = JSON.parse(packageText(CLAUDE_MANIFESTS, MARKETPLACE))
  return `${JSON.stringify({ ...own, name: marketplaceName(dest) }, null, 2)}\n`
}

const kitPluginId = dest => `${PLUGIN_NAME}@${marketplaceName(dest)}`

/** Whether the plugin is on for `dest`; another project's kit does not count. */
const pluginOn = dest => enabledPluginIds(dest)
  .some(id => id === kitPluginId(dest) || !KIT_PLUGIN_ID.test(id))

/** The two commands that turn the plugin on for this project only. */
function pluginCommands(dest) {
  const dir = isPackage(dest) ? PACKAGE_ROOT : path.join(dest, KIT_DIR)
  return [
    ['claude', 'plugin', 'marketplace', 'add', dir, '--scope', 'local'],
    ['claude', 'plugin', 'install', kitPluginId(dest), '--scope', 'local'],
  ]
}

const pluginShell = dest => [['cd', dest], ...pluginCommands(dest)]
  .map(argv => argv.map(quote).join(' ')).join(' && ')

/** The skill folders whose every file is in `rels`, then the other files. */
function removable(dest, host, rels) {
  const known = new Set(rels)
  const whole = OWN_SKILLS.map(skill => `${host}/skills/${skill}`).filter(dir => {
    const full = path.join(dest, dir)
    if (!lexists(full)) return false
    return fs.readdirSync(full, { recursive: true, withFileTypes: true })
      .filter(entry => !entry.isDirectory())
      .every(entry => known.has(relativeEntry(dest, entry)))
  })
  return [...whole, ...rels.filter(rel => !whole.some(dir => rel.startsWith(`${dir}/`)))]
}

/** Names the copies an earlier full install left, which now load twice; deletes nothing. */
function reportOldCopies(dest, hosts, report) {
  const paths = hostPaths(dest)
  for (const host of hosts) {
    const written = [...copyFiles(host), ...copyFiles(host, scriptPaths)]
      .filter(f => lexists(path.join(dest, f.rel)))
    const isSame = f => isOwnCopy(path.join(dest, f.rel), paths(f.text))
    const same = [...new Set(written.filter(isSame).map(f => f.rel))]
    const others = [...new Set(written.map(f => f.rel))].filter(rel => !same.includes(rel))
    if (same.length > 0) {
      report.warnings.push(`${host}: ${same.length} file(s) from an earlier full install load `
        + 'next to the plugin. Not run: to remove them, '
        + `rm -r -- ${removable(dest, host, same).map(quote).join(' ')}`)
    }
    if (others.length > 0) {
      const more = others.length > TRACKED_SHOWN ? ', ...' : ''
      report.warnings.push(`${host}: ${others.length} file(s) with the team's names differ from `
        + 'this version (older, or your own), so they were left for you to check: '
        + `${others.slice(0, TRACKED_SHOWN).join(', ')}${more}`)
    }
  }
}

const PLUGIN_HOOKS = 'the Claude Code plugin also runs its hooks, which copied files never did: '
  + "an agent's git push, pull request or new branch is refused until you allow it "
  + '(/devops push-ok, after QA), commits are linted and failed checks are recorded. '
  + '/devops gates off lifts the push gate; --copy installs without the hooks'
const PLUGIN_AND_COPY = 'the Claude Code plugin is already on here, so with --copy each skill, '
  + 'agent and command loads twice'
const CURSOR_TRUST = 'Cursor / Grok Build loads the skill, agents and commands through '
  + '.cursor/hooks.json (workspaceOpen): trust this workspace and reload it. Hosted Cloud Agents '
  + 'read only committed files: use --copy for them'

/** What a slim install leaves to the plugin: how to turn it on, and copies it replaces. */
function planPlugins(dest, { hosts, plugin, copy }, report) {
  const claude = hosts.includes('.claude')
  if (claude && copy && pluginOn(dest)) report.warnings.push(PLUGIN_AND_COPY)
  if (copy) return
  if (hosts.includes('.cursor')) report.warnings.push(CURSOR_TRUST)
  if (claude && !pluginOn(dest)) {
    report.warnings.push(PLUGIN_HOOKS)
    report.commands.push(pluginShell(dest))
  }
  const watched = plugin ? ['.claude'] : hosts.filter(host => HOSTS[host].shared)
  reportOldCopies(dest, watched, report)
}

function copyToHosts(dest, hosts, { opts, report, skipRules, copy }) {
  const skipped = file => skipRules.some(rule => file.rel.includes(`/rules/${rule}.`))
  const paths = hostPaths(dest)
  for (const host of hosts) {
    for (const file of hostFiles(host, { copy }).filter(f => !skipped(f))) {
      writeText(path.join(dest, file.rel), paths(file.text), opts, report)
    }
  }
}

const CODE_MIN = 2
const CODE_MAX = 4

/** An empty story catalog whose project code comes from the folder name's initials. */
function storyCatalog(dest, selected) {
  const name = path.basename(dest)
  const initials = name.match(/[A-Z]|(?<=[-_ ])[a-z]|^[a-z]/g) ?? [name[0] ?? 'X']
  const code = initials.join('').toUpperCase().slice(0, CODE_MAX).padEnd(CODE_MIN, 'X')
  const baseline = { branch: 'main', sha: '' }
  const project = { code, name, language: selected[0]?.name ?? '', baseline }
  return { schemaVersion: 1, project, projects: {}, stories: [] }
}

/** Pins the docs folder in .devops/standards.json and creates the folder if missing. */
function pinDocs(dest, folder, opts, report) {
  const [problem] = docsProblems(folder)
  if (problem !== undefined) throw new Error(problem)
  const file = path.join(dest, '.devops', 'standards.json')
  const current = lexists(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { schemaVersion: 1 }
  writeText(file, `${JSON.stringify({ ...current, docs: folder }, null, 2)}\n`, opts, report)
  const target = path.join(dest, folder)
  assertInside(dest, target)
  if (lexists(target)) return
  report.created.push(target)
  if (!opts.dryRun) fs.mkdirSync(target, { recursive: true })
}

/** The project's own files in .devops/: profile, sandbox doc, standards, local languages, stories. */
function writeProjectData(dest, choice, { opts, report }) {
  const { config, selected, servicesConfig, services, sandbox } = choice
  const keep = { ...opts, force: false }
  const devops = rel => path.join(dest, '.devops', rel)
  writeText(devops('languages.local.json'), '{\n  "languages": []\n}\n', keep, report)
  if (opts.docs === undefined) {
    writeText(devops('standards.json'), '{\n  "schemaVersion": 1\n}\n', keep, report)
  } else {
    pinDocs(dest, opts.docs, { ...opts, force: true }, report)
  }
  writeText(devops('advisor.json'), '{\n  "schemaVersion": 1\n}\n', keep, report)
  const profile = renderProfile(config, selected, dest, { servicesConfig, services, sandbox })
  writeText(devops('project.md'), profile, opts, report)
  if (sandbox) {
    writeText(devops('sandbox.md'), renderSandboxDoc(servicesConfig, selected), opts, report)
  }
  const catalog = `${JSON.stringify(storyCatalog(dest, selected), null, 2)}\n`
  writeText(devops('stories/catalog.json'), catalog, keep, report)
}

function makeThoughtDirs(dest, { opts, report }) {
  for (const dir of [THOUGHTS_NON_FINAL, THOUGHTS_FINAL]) {
    const target = path.join(dest, dir)
    if (lexists(target)) continue
    report.created.push(target)
    if (opts.dryRun) continue
    assertInside(dest, target)
    fs.mkdirSync(target, { recursive: true })
  }
}

/** The languages to install. */
function chooseLanguages(dest, config, { lang, found, report }) {
  const candidates = detectLanguages(dest, config, found)
  report.candidates = candidates.map(c => c.id)
  if (lang !== 'auto') return resolveSelected(config, lang, candidates)
  if (candidates.length > 0) {
    const names = report.candidates.join(', ')
    report.warnings.push(`languages suggested by the files, none installed: ${names}; `
      + 're-run with --lang id,id to choose')
  }
  return []
}

const PRE_PUSH_MARK = '# devops-multi-agent-team pre-push'

/** Script path the Cursor hooks call: this package, or the installed kit. */
function hookScript(dest, name) {
  return isPackage(dest) ? `scripts/${name}` : `${KIT_DIR}/scripts/${name}`
}

/** The Cursor hooks; without the copies, workspaceOpen loads the plugin folder. */
function cursorHookMap(dest, { copy }) {
  const gate = hookScript(dest, 'devops-team-gate.mjs')
  const effort = hookScript(dest, 'devops-effort.mjs')
  const push = hookScript(dest, 'devops-push-gate.mjs')
  const load = { workspaceOpen: [{ command: `node ${hookScript(dest, PLUGIN_DIR_SCRIPT)}` }] }
  return {
    ...(copy ? {} : load),
    stop: [{ command: `node ${effort} hook` }],
    subagentStop: [{ command: `node ${effort} hook` }],
    subagentStart: [{ command: `node ${gate} TaskCreated` }],
    beforeShellExecution: [
      { command: `node ${push} hook`, matcher: 'git|push', failClosed: true },
    ],
  }
}

/** Cursor / Grok Build hooks that call the existing team-gate, effort and push-gate scripts. */
function cursorHooksText(dest, { copy }) {
  return `${JSON.stringify({ version: 1, hooks: cursorHookMap(dest, { copy }) }, null, 2)}\n`
}

const ownHookTexts = dest => [true, false].map(copy => cursorHooksText(dest, { copy }))

function prePushText(dest) {
  const script = hookScript(dest, 'devops-push-gate.mjs')
  return `#!/bin/sh\n${PRE_PUSH_MARK}\nexec node ${script} pre-push "$@"\n`
}

/** Writes .cursor/hooks.json and the git pre-push fallback when the hook slot is free. */
function writeCursorHooks(dest, { copy }, io) {
  const hooks = path.join(dest, '.cursor/hooks.json')
  const current = lexists(hooks) ? fs.readFileSync(hooks, 'utf8') : ''
  const force = io.opts.force || ownHookTexts(dest).includes(current)
  writeText(hooks, cursorHooksText(dest, { copy }), { ...io.opts, force }, io.report)
  if (!copy && current !== '' && !force && !current.includes(PLUGIN_DIR_SCRIPT)) {
    const { workspaceOpen } = cursorHookMap(dest, { copy })
    io.report.warnings.push('.cursor/hooks.json is your own and was kept, so Cursor does not '
      + `load the team yet: add "workspaceOpen": ${JSON.stringify(workspaceOpen)} to its hooks, `
      + 'or use --copy')
  }
  const hook = path.join(dest, '.cursor/hooks/pre-push')
  writeText(hook, prePushText(dest), io.opts, io.report)
  if (!io.opts.dryRun && lexists(hook)) fs.chmodSync(hook, 0o755)
}

function installGitPrePush(dest, { opts, report }) {
  const gitDir = gitIn(dest, ['rev-parse', '--git-path', 'hooks'])
  if (!gitDir) return
  const target = path.resolve(dest, gitDir.trim(), 'pre-push')
  const root = fs.realpathSync(dest)
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    return report.warnings.push('git hooks live outside the project; use .cursor/hooks/pre-push')
  }
  const current = lexists(target) ? fs.readFileSync(target, 'utf8') : ''
  if (current !== '' && !current.includes(PRE_PUSH_MARK)) {
    return report.warnings.push(`${target}: a pre-push hook is already there; left alone`)
  }
  writeText(target, prePushText(dest), opts, report)
  if (!opts.dryRun && lexists(target)) fs.chmodSync(target, 0o755)
}

/** Writes each host folder, the Codex team block and the teams flag. */
function writeHosts(dest, { target, plugin, skipRules, copy }, io) {
  const hosts = hostFolders(dest, target)
  if (!hosts) throw new Error(`--target must be one of ${TARGET_NAMES.join(', ')} (got ${target})`)
  const refused = registryError()
  if (refused !== undefined) io.report.warnings.push(`no agents written: ${refused}`)
  copyToHosts(dest, hosts, { ...io, skipRules, copy })
  if (hosts.includes('.cursor')) writeCursorHooks(dest, { copy }, io)
  if (hosts.includes('.codex')) writeAgentsBlock(dest, { ...io, skipRules })
  if (hosts.includes('.claude') || plugin) enableAgentTeams(dest, io)
  if (hosts.length > 0) installGitPrePush(dest, io)
  planPlugins(dest, { hosts, plugin, copy }, io.report)
}

/** Install the team into a project: its host files, and the tools in devops-skill/kit/. */
export function install(options) {
  const { dest: destInput, roots, target = 'auto', lang = 'auto', services = 'auto' } = options
  const { sandbox = true, skipRules = [], force = false, dryRun = false, shareConfig } = options
  const { kit = true, copy = false, docs } = options
  const dest = resolveDest(destInput, roots)
  const report = {
    dest, created: [], replaced: [], skipped: [], same: [], warnings: [], commands: [],
    languages: [], services: [], dryRun,
  }
  const opts = { force, dryRun, root: dest, docs }
  const config = loadLanguages(dest)
  const servicesConfig = loadServices(dest)
  const found = walk(dest)
  const selected = chooseLanguages(dest, config, { lang, found, report })
  const detected = detectServices(dest, servicesConfig, found)
  const chosen = resolveServices(servicesConfig, services, detected)
  report.languages = selected.map(l => l.id)
  report.services = chosen.map(s => s.id)
  const io = { opts, report }
  writeHosts(dest, { target, plugin: options.plugin, skipRules, copy }, io)
  if (kit) report.kit = kitSummary(installKit(dest, opts))
  writeProjectData(dest, { config, selected, servicesConfig, services: chosen, sandbox }, io)
  makeThoughtDirs(dest, io)
  ensureGitignore(dest, { ...opts, shareConfig }, report)
  return report
}

/** Host folders per --target; `both` keeps its first meaning, .claude and .cursor. */
const TARGETS = Object.freeze({
  auto: null, cursor: ['.cursor'], claude: ['.claude'], codex: ['.codex'],
  both: ['.cursor', '.claude'], all: ['.cursor', '.claude', '.codex'], none: [],
})
export const TARGET_NAMES = Object.freeze(Object.keys(TARGETS))

/** `auto` installs into the host folders the project already has, else .claude and .cursor. */
export function hostFolders(dest, target) {
  if (target !== 'auto') return Object.hasOwn(TARGETS, target) ? TARGETS[target] : undefined
  const has = TARGETS.all.filter(host => lexists(path.join(dest, host)))
  return has.length > 0 ? has : TARGETS.both
}

const SERVER_NAME = 'devops-multi-agent-team'
const NPX_PACKAGE = 'github:BPForbes/Devops-Multi-Agent-Team-Skill'
const NPX_SPEC = ['-y', '-p', NPX_PACKAGE, 'devops-multi-agent-team-mcp']

/** The server entry for one client. */
function serverFor(client, { npx, dest }) {
  if (npx) {
    return {
      command: 'npx', args: NPX_SPEC,
      env: { DEVOPS_MCP_ROOTS: dest, DEVOPS_AGENT_TEAMS: '1' },
    }
  }
  if (client === 'claude') return { command: 'node', args: [`${CLAUDE_ROOT}/${KIT_SERVER}`] }
  const env = { DEVOPS_MCP_ROOTS: WORKSPACE, DEVOPS_AGENT_TEAMS: '1' }
  const own = dest !== undefined && isPackage(dest)
  const server = own ? `${WORKSPACE}/mcp/server.mjs` : `${WORKSPACE}/${KIT_SERVER}`
  return { command: 'node', args: [server], env }
}

/** How to connect without touching a config file that git tracks: a user-level or local-scope entry. */
function localAlternative(client, { dest, npx }) {
  const server = npx
    ? { command: 'npx', args: NPX_SPEC, env: { DEVOPS_MCP_ROOTS: dest } }
    : { command: 'node', args: [path.join(dest, KIT_SERVER)] }
  if (client === 'claude') {
    const env = npx ? ['-e', `DEVOPS_MCP_ROOTS=${dest}`] : []
    const words = ['claude', 'mcp', 'add', SERVER_NAME, '--scope', 'local', ...env, '--']
    return [...words, server.command, ...server.args].map(quote).join(' ')
  }
  const entry = JSON.stringify({ [SERVER_NAME]: server })
  const where = client === 'cursor'
    ? '~/.cursor/mcp.json under "mcpServers"'
    : 'your VS Code user mcp.json under "servers"'
  return `add ${entry} to ${where}`
}

function readConfig(target, rel) {
  if (!lexists(target)) return {}
  try {
    return JSON.parse(fs.readFileSync(target, 'utf8'))
  } catch {
    throw new Error(`${rel} is not valid JSON; fix or remove it, nothing was changed`)
  }
}

function connectOne(client, { dest, npx, dryRun, report }) {
  const rel = MCP_FILES[client]
  const key = client === 'vscode' ? 'servers' : 'mcpServers'
  const target = path.join(dest, rel)
  if (client === 'claude' && dest === fs.realpathSync(PACKAGE_ROOT)) {
    const why = "this is the package's own file; it already starts the server from this folder"
    return report.skipped.push(`${rel}: ${why}`)
  }
  if (trackedPaths(dest, [rel]).length > 0) {
    report.skipped.push(`${rel}: git tracks it, and editing it would commit the server`)
    return report.commands.push(localAlternative(client, { dest, npx }))
  }
  const config = readConfig(target, rel)
  const server = serverFor(client, { npx, dest })
  const entry = client === 'vscode' ? { type: 'stdio', ...server } : server
  const next = { ...config, [key]: { ...(config[key] ?? {}), [SERVER_NAME]: entry } }
  const same = JSON.stringify(config[key]?.[SERVER_NAME]) === JSON.stringify(entry)
  report[same ? 'kept' : 'written'].push(target)
  if (same || dryRun) return
  assertInside(dest, target)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  writeConfig(target, JSON.stringify(next, null, 2) + '\n')
}

/** The [mcp_servers] table Codex starts the server from; its paths are absolute. */
function codexServerTable({ dest, npx }) {
  const server = npx
    ? { command: 'npx', args: NPX_SPEC }
    : { command: 'node', args: [path.join(dest, KIT_SERVER)] }
  return [
    `[mcp_servers.${SERVER_NAME}]`,
    `command = ${tomlString(server.command)}`,
    `args = [${server.args.map(tomlString).join(', ')}]`,
    `env = { DEVOPS_MCP_ROOTS = ${tomlString(dest)}, DEVOPS_AGENT_TEAMS = "1" }`,
  ].join('\n')
}

const TOML_HEADER_RE = /^\[\s*([^\]]+?)\s*\]$/
const NAME_PART = `(?:"${SERVER_NAME}"|'${SERVER_NAME}'|${SERVER_NAME})`
const SERVER_PATH_RE = new RegExp(`^mcp_servers\\s*\\.\\s*${NAME_PART}(?:\\s*[.=]|\\s*$)`)
const SERVER_KEY_RE = new RegExp(`^${NAME_PART}\\s*(?:\\.|=)`)

/** A TOML line without its comment; a `#` inside a quoted string stays. */
function withoutComment(line) {
  let quote = ''
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quote !== '') quote = ch === quote && line[i - 1] !== '\\' ? '' : quote
    else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '#') return line.slice(0, i)
  }
  return line
}

/** Whether a config.toml has an active server entry: its table, or its key under [mcp_servers]. */
function hasCodexServer(text) {
  let table = ''
  for (const raw of text.split('\n')) {
    const line = withoutComment(raw).trim()
    if (line.startsWith('[')) {
      table = line.match(TOML_HEADER_RE)?.[1] ?? ''
      if (SERVER_PATH_RE.test(table)) return true
    } else if (SERVER_PATH_RE.test(line) || (table === 'mcp_servers' && SERVER_KEY_RE.test(line))) {
      return true
    }
  }
  return false
}

/** Appends the server to .codex/config.toml; never changes an existing entry or a tracked file. */
function connectCodex({ dest, npx, dryRun, report }) {
  const target = path.join(dest, CODEX_CONFIG)
  const table = codexServerTable({ dest, npx })
  if (trackedPaths(dest, [CODEX_CONFIG]).length > 0) {
    report.skipped.push(`${CODEX_CONFIG}: git tracks it, and editing it would commit the server`)
    return report.commands.push(`add to ~/.codex/config.toml:\n${table}`)
  }
  const current = lexists(target) ? fs.readFileSync(target, 'utf8') : ''
  report.warnings.push(CODEX_TRUST)
  if (hasCodexServer(current)) return report.kept.push(target)
  report.written.push(target)
  if (dryRun) return
  assertInside(dest, target)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const gap = current === '' ? '' : `${current.replace(/\n*$/, '\n')}\n`
  writeConfig(target, `${gap}${table}\n`)
}

const PLUGIN_SERVER = 'the Claude Code plugin provides the MCP server'

/** Leaves the server to the plugin, and names an entry that would start a second. */
function leaveToPlugin(dest, report) {
  report.skipped.push(`${MCP_FILES.claude}: ${PLUGIN_SERVER}`)
  if (isPackage(dest)) return
  const servers = readConfig(path.join(dest, MCP_FILES.claude), MCP_FILES.claude).mcpServers
  if (servers?.[SERVER_NAME] === undefined) return
  report.warnings.push(`${MCP_FILES.claude} also starts this server, so Claude Code would run `
    + `two: remove its "${SERVER_NAME}" entry`)
}

/**
 * Connect the MCP server for each client in the project's own config files.
 * With `auto`, .mcp.json is left alone when the plugin starts the server.
 */
export function connectClients(options) {
  const { dest: destInput, clients = 'auto', npx = false, dryRun = false, slim = false } = options
  const dest = resolveDest(destInput)
  const byPlugin = clients === 'auto'
    && (slim || hostInstalls(dest).claude.startsWith('plugin'))
  const hosts = (options.hosts ?? hostFolders(dest, 'auto')).map(h => h.slice(1))
  const wanted = clients === 'auto' ? hosts : clients.split(',').map(c => c.trim()).filter(Boolean)
  const unknown = wanted.filter(c => !CLIENTS.includes(c))
  if (unknown.length > 0) {
    throw new Error(`unknown client(s): ${unknown.join(', ')} (${CLIENTS.join(', ')})`)
  }
  const report = { dest, written: [], kept: [], skipped: [], commands: [], warnings: [], same: [] }
  const opts = { dryRun, root: dest }
  if (!npx) report.kit = kitSummary(installKit(dest, opts))
  for (const client of wanted) {
    if (client === 'claude' && byPlugin) leaveToPlugin(dest, report)
    else if (client === 'codex') connectCodex({ dest, npx, dryRun, report })
    else connectOne(client, { dest, npx, dryRun, report })
  }
  const ignoreReport = { created: [], replaced: [], same: [], warnings: [], commands: [] }
  ensureGitignore(dest, opts, ignoreReport)
  report.ignore = [...ignoreReport.created, ...ignoreReport.replaced]
  report.warnings.push(...ignoreReport.warnings)
  report.commands.push(...ignoreReport.commands)
  return report
}

/** One step: install and connect the MCP server. */
export function initProject(options) {
  if (options.plugin) {
    const installed = install({ ...options, target: 'none', kit: false })
    const skipped = [PLUGIN_SERVER]
    return { installed, connected: { written: [], kept: [], skipped, commands: [], warnings: [] } }
  }
  const installed = install({ ...options, target: options.target ?? 'auto' })
  const { dest, clients = 'auto', npx, dryRun, copy } = options
  const written = hostFolders(installed.dest, options.target ?? 'auto')
  const hosts = TARGETS.all
    .filter(host => written.includes(host) || lexists(path.join(installed.dest, host)))
  const connected = connectClients({ dest, clients, npx, dryRun, hosts, slim: !copy })
  return { installed, connected }
}

const CLAUDE_TIMEOUT_MS = 120000

/** Runs pluginCommands in `dest`; returns what went wrong, if anything. */
function runPluginCommands(dest) {
  const run = argv => spawnSync(argv[0], argv.slice(1), {
    cwd: dest, encoding: 'utf8', timeout: CLAUDE_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (run(['claude', '--version']).status !== 0) return 'the claude command is not on PATH'
  for (const argv of pluginCommands(dest)) {
    const ran = run(argv)
    if (ran.status !== 0) {
      const why = `${ran.stderr ?? ''}${ran.stdout ?? ''}`.trim() || `${ran.error?.message}`
      return `"${argv.map(quote).join(' ')}" failed: ${why}`
    }
  }
  return undefined
}

/** Turns the plugin on when the install asked for it, else leaves the command in the report. */
function turnPluginOn(installed) {
  const { dest, commands, warnings, dryRun } = installed
  const at = commands.indexOf(pluginShell(dest))
  if (at === -1 || dryRun) return
  const problem = trackedPaths(dest, [LOCAL_SETTINGS_REL]).length > 0
    ? `git tracks ${LOCAL_SETTINGS_REL}, which the commands change`
    : runPluginCommands(dest)
  if (problem !== undefined) {
    warnings.push(`the Claude Code plugin is not on yet: ${problem}`)
    return
  }
  commands.splice(at, 1)
  installed.pluginEnabled = true
}

const ID_COLUMN = 14
const KIND_COLUMN = 22
const NEXT_STEP = [
  'Next: restart or reload the client, then say "set up the DevOps team in this project".',
  'Fill in .devops/project.md. Nothing needs committing',
  '(with --share-config, commit .devops/ only).',
].join(' ')
const SETUP_NEXT = [
  'Next: restart or reload the client. Fill in .devops/project.md.',
  'Nothing needs committing (with --share-config, commit .devops/ only).',
].join(' ')

/** One provisioning step, as devops-provision describes it. */
export const describeStep = step => `${step.step.padEnd(8)} ${step.status.padEnd(8)} ${step.detail}`

function printConnection({ installed, connected, project }) {
  const { warnings = [], commands = [], pluginEnabled } = installed ?? {}
  if (installed) {
    const { created, replaced, skipped } = installed
    const languages = installed.languages.join(', ') || '(none)'
    const counts = `${created.length} created, ${replaced.length} replaced, ${skipped.length} kept`
    const verb = installed.dryRun ? 'Would install' : 'Installed'
    console.log(`${verb}: ${counts}. Languages: ${languages}`)
  }
  const lines = [
    ...(pluginEnabled ? [`Claude Code plugin on for this project (${LOCAL_SETTINGS_REL})`] : []),
    ...connected.written.map(f => `MCP server written: ${f}`),
    ...connected.kept.map(f => `MCP server already set: ${f}`),
    ...connected.skipped.map(s => `Skipped: ${s}`),
    ...connected.commands.map(c => `Run instead: ${c}`),
    ...commands.map(c => `Run yourself to turn the Claude Code plugin on: ${c}`),
    ...[...warnings, ...connected.warnings].map(w => `warning: ${w}`),
  ]
  const steps = (project?.steps ?? []).map(describeStep)
  for (const line of new Set([...lines, ...steps, project ? SETUP_NEXT : NEXT_STEP])) {
    console.log(line)
  }
}

/** Whether .claude/settings.local.json sets the teams env flag. */
function agentTeamsOn(dest) {
  try {
    return readSettings(dest, LOCAL_SETTINGS_REL).env?.[AGENT_TEAMS_ENV] === '1'
  } catch {
    return false
  }
}

const LOADED = new Set(['plugin', 'copy'])

/**
 * How each plugin host gets the skill, agents and commands: `plugin`, `copy`
 * or `none`; `plugin-off` when the project files wait for the plugin.
 */
function hostInstalls(dest) {
  const has = rel => lexists(path.join(dest, rel))
  const unloaded = host => {
    if (has(`${host}/skills/${PLUGIN_NAME}/SKILL.md`)) return 'copy'
    return ruleFiles(host).some(f => has(f.rel)) ? 'plugin-off' : 'none'
  }
  const hooks = path.join(dest, '.cursor/hooks.json')
  const manifest = isPackage(dest) ? CURSOR_MANIFEST : `${KIT_DIR}/${CURSOR_MANIFEST}`
  const loads = has(manifest) && lexists(hooks)
    && fs.readFileSync(hooks, 'utf8').includes(PLUGIN_DIR_SCRIPT)
  return {
    claude: pluginOn(dest) ? 'plugin' : unloaded('.claude'),
    cursor: loads ? 'plugin' : unloaded('.cursor'),
  }
}

export function status(destInput, roots) {
  const dest = resolveDest(destInput, roots)
  const has = rel => lexists(path.join(dest, rel))
  const installs = hostInstalls(dest)
  return {
    dest,
    cursor: LOADED.has(installs.cursor),
    claude: LOADED.has(installs.claude),
    installs,
    codex: has(`.codex/agents/${agentNameOf('coder')}.toml`),
    agentTeams: agentTeamsOn(dest),
    profile: has('.devops/project.md'),
    sandboxDoc: has('.devops/sandbox.md'),
    kit: has(KIT_SERVER),
    thoughtsDirs: has(THOUGHTS_NON_FINAL) && has(THOUGHTS_FINAL),
    gitignoreOk: gitignoreOk(dest),
    ignoreFile: path.relative(dest, ignoreFile(dest).file) || ignoreFile(dest).file,
    detectedLanguages: detectLanguages(dest).map(d => d.id),
    detectedServices: detectServices(dest).map(d => d.id),
  }
}

function parseArgs(argv) {
  const args = { _: [], dest: process.cwd(), target: 'auto', clients: 'auto', npx: false, lang: 'auto', services: 'auto', phase: 'test', sandbox: true, force: false, dryRun: false, json: false, withServices: false, image: undefined }
  const rest = argv.indexOf('--')
  const own = rest === -1 ? argv : argv.slice(0, rest)
  args.cmd = rest === -1 ? [] : argv.slice(rest + 1)
  for (let i = 0; i < own.length; i++) {
    const a = own[i]
    if (a === '--dest') args.dest = path.resolve(own[++i])
    else if (a === '--target') args.target = own[++i]
    else if (a === '--lang') args.lang = own[++i]
    else if (a === '--services') args.services = own[++i]
    else if (a === '--phase') args.phase = own[++i]
    else if (a === '--client') args.clients = own[++i]
    else if (a === '--npx') args.npx = true
    else if (a === '--share-config') args.shareConfig = true
    else if (a === '--plugin') args.plugin = true
    else if (a.startsWith('--budget')) args.budget = Number(a.split('=')[1] ?? own[++i])
    else if (a === '--copy') args.copy = true
    else if (a === '--docs') args.docs = own[++i] ?? ''
    else if (a === '--skip-rules') args.skipRules = own[++i].split(',').filter(Boolean)
    else if (a === '--no-sandbox') args.sandbox = false
    else if (a === '--force') args.force = true
    else if (a === '--dry-run') args.dryRun = true
    else if (a === '--json') args.json = true
    else if (a === '--with-services') args.withServices = true
    else if (a === '-h' || a === '--help') args._.unshift('help')
    else args._.push(a)
  }
  return args
}

const HELP = `devops-setup <command> [options]

  list [--with-services]     print the languages (and services) this package knows
  detect                     print the languages and services found under --dest
  profile                    print the .devops/project.md the installer would write
  setup [claude|cursor|codex]
                             init for that host (default: --target), turn the Claude Code
                             plugin on with the claude CLI when it is on PATH, then add the
                             languages found, map the code, make the standing teams with their
                             boards and budgets, and list missing tools
                             (--budget N caps the points a seat plans in a sprint)
  init                       install (host folders auto-detected) AND connect the MCP server, in one step
  install                    write the tools into devops-skill/kit/, a plugin that supplies the
                             skill, agents and commands to Claude Code and Cursor, and into
                             --dest what a plugin cannot: rules, hooks, settings, profile and
                             sandbox doc; Claude: agent teams on in
                             .claude/settings.local.json; Codex: .codex/agents/ and a team
                             block in AGENTS.md; all kept out of git locally
  connect                    point .mcp.json, .cursor/mcp.json, .vscode/mcp.json and
                             .codex/config.toml at the kit (--client claude,cursor,vscode,codex);
                             a config file git tracks is left alone
  status                     what is installed in --dest
  check <id,id,...>          is the tool for each language/service id installed? (runs only "<tool> --version")
  sandbox --lang ID [--phase deps|build|test|scan|browser] -- <cmd...>
                             print the sandboxed container command (runs nothing)

options: --dest DIR (default: cwd)
         --target auto|claude|cursor|codex|both|all|none (default auto; both = claude+cursor,
                  all = claude+cursor+codex)
         --lang auto|id,id (default auto)  --services auto|none|id,id (default auto)
         --skip-rules name,name (do not install those rule files; use when the project already has an equivalent)
         --docs DIR (the folder for project documentation, pinned in .devops/standards.json and
                     created if missing; default docs/ when the pin is unset)
         --share-config (commit .devops/ so the team shares the profile and standards;
                         default: nothing the install writes is committed)
         --plugin (Claude Code with the plugin installed: write only .devops/, the agent-teams
                   flag and the ignore block)
         --copy (also copy the skills, agents and commands into .claude/ and .cursor/: for
                 hosted Cloud Agents and hosts without plugins; no plugin hooks in Claude Code)
         --no-sandbox  --force  --dry-run  --json
`

const row = (id, kind, detail) => `${id.padEnd(ID_COLUMN)} ${kind.padEnd(KIND_COLUMN)} ${detail}`

function listCommand(args, config) {
  for (const l of config.languages) console.log(row(l.id, l.layers.join(','), l.name))
  if (!args.withServices) return
  for (const s of loadServices(args.dest).services) console.log(row(s.id, s.category, s.name))
}

function detectCommand(args, config) {
  const languages = detectLanguages(args.dest, config)
  const found = { languages, services: detectServices(args.dest) }
  if (args.json) return console.log(JSON.stringify(args.withServices ? found : found.languages))
  if (found.languages.length === 0) console.log('No known language found.')
  for (const f of found.languages) console.log(row(f.id, f.layers.join(','), f.evidence.join('; ')))
  for (const f of found.services) console.log(row(f.id, 'service', f.evidence.join('; ')))
}

function profileCommand(args, config) {
  const servicesConfig = loadServices(args.dest)
  const selected = resolveSelected(config, args.lang, detectLanguages(args.dest, config))
  const detected = detectServices(args.dest, servicesConfig)
  const services = resolveServices(servicesConfig, args.services, detected)
  const options = { servicesConfig, services, sandbox: args.sandbox }
  console.log(renderProfile(config, selected, args.dest, options))
}

function installCommand(args) {
  const report = install(args)
  if (args.json) return console.log(JSON.stringify(report))
  const verb = args.dryRun ? 'would be' : 'were'
  const languages = report.languages.join(', ') || '(none)'
  console.log(`Languages: ${languages}   Services: ${report.services.join(', ') || '(none)'}`)
  for (const key of ['created', 'replaced', 'skipped']) {
    const why = key === 'skipped' ? ' (exist and differ; use --force)' : ''
    if (report[key].length > 0) console.log(`${report[key].length} file(s) ${verb} ${key}${why}`)
  }
  for (const w of report.warnings) console.log(`warning: ${w}`)
  for (const c of report.commands) console.log(`Run yourself: ${c}`)
  console.log('Next: open .devops/project.md and fill the "Fill in by hand" section.')
}

function connectCommand(args) {
  const out = args._[0] === 'init' ? initProject(args) : { connected: connectClients(args) }
  return reportConnection(args, out)
}

/** The languages setup installs: the ones asked for, else the ones the files show. */
export function setupLanguages({ lang, dest }) {
  if (lang !== 'auto') return lang
  return detectLanguages(dest).map(found => found.id).join(',') || 'auto'
}

async function setupCommand(args) {
  const [, target = args.target] = args._
  const hosts = TARGET_NAMES.filter(name => name !== 'none')
  if (!hosts.includes(target)) throw new Error(`setup takes one of: ${hosts.join(', ')}`)
  const { provision } = await import('./devops-provision.mjs')
  const { checkBudget } = await import('./devops-project.mjs')
  checkBudget(args.budget)
  const out = initProject({ ...args, target, lang: setupLanguages(args) })
  turnPluginOn(out.installed)
  const { dest, budget, dryRun } = args
  out.project = provision(dest, { budget, dryRun, languages: out.installed.languages })
  if (out.project.steps.some(step => step.status === 'failed')) process.exitCode = 1
  return reportConnection(args, out)
}

function reportConnection(args, out) {
  return args.json ? console.log(JSON.stringify(out)) : printConnection(out)
}

function sandboxCommand(args, config) {
  const [id] = args.lang.split(',')
  const lang = config.languages.find(l => l.id === id)
  if (!lang) throw new Error(`unknown language id: ${id}`)
  if (!lang.sandboxImage) {
    throw new Error(`${id} has no sandbox image; run on the host only with the human's OK`)
  }
  const policy = loadServices(args.dest).sandboxPolicy
  const run = { phase: args.phase, image: lang.sandboxImage, cmd: args.cmd }
  const out = sandboxArgv(policy, { ...run, worktree: resolveDest(args.dest) })
  console.log(args.json ? JSON.stringify(out) : out.shell)
}

const toJson = value => console.log(JSON.stringify(value, null, 2))
const COMMANDS = {
  list: listCommand,
  detect: detectCommand,
  profile: profileCommand,
  install: installCommand,
  init: connectCommand,
  setup: setupCommand,
  connect: connectCommand,
  status: args => toJson(status(args.dest)),
  check: args => toJson(checkToolchain(args.dest, (args._[1] ?? '').split(',').filter(Boolean))),
  sandbox: sandboxCommand,
}

function main(argv) {
  const args = parseArgs(argv)
  const command = args._[0] ?? 'help'
  if (command === 'help') return console.log(HELP)
  const run = COMMANDS[command]
  if (run) return run(args, loadLanguages(args.dest))
  console.error(`unknown command: ${command}\n\n${HELP}`)
  process.exitCode = 2
}

if (isMain(import.meta.url)) {
  new Promise(resolve => resolve(main(process.argv.slice(2)))).catch(error => {
    console.error(`devops-setup: ${error.message}`)
    process.exitCode = 1
  })
}
