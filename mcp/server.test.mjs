import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { tempDir } from '../scripts/devops-test-tmp.mjs'
import { outputProblem, outputSchemaOf, structured } from './output-shapes.mjs'
// Loading the server registers the formats its tools declare.
import './server.mjs'
import { makeHandoff } from '../scripts/devops-handoff.mjs'
import { CLOCK_FILE, initialClock } from '../scripts/devops-clock.mjs'
import {
  allocatedTo, hookKeyEnv, personCall, signGoals,
} from '../scripts/devops-acceptance-fixture.mjs'
import { ARTIFACTS, REVIEW_FIXTURE, securityReviewOf } from '../scripts/devops-review-fixture.mjs'

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs')

function tmp(files = {}) {
  const dir = tempDir('dmat-mcp-', { real: true })
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  return dir
}

/** Forwards the shape recording switch to the server child. */
const recording = () => (process.env.DEVOPS_RECORD_SHAPES
  ? { DEVOPS_RECORD_SHAPES: process.env.DEVOPS_RECORD_SHAPES } : {})

function client({ env = {}, cwd = os.tmpdir(), capabilities = {}, onRequest } = {}) {
  const child = spawn(process.execPath, [SERVER], {
    cwd, env: { PATH: process.env.PATH, ...recording(), ...env },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const waiting = new Map()
  const notes = []
  let buffer = ''
  let id = 0
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    buffer += chunk
    let i
    while ((i = buffer.indexOf('\n')) !== -1) {
      const message = JSON.parse(buffer.slice(0, i))
      buffer = buffer.slice(i + 1)
      if (message.method && message.id !== undefined) {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: onRequest?.(message) ?? {} }) + '\n')
      } else if (message.method) {
        notes.push(message)
      } else if (waiting.has(message.id)) {
        waiting.get(message.id)(message)
        waiting.delete(message.id)
      } else if (message.id === undefined) {
        notes.push({ stray: message })
      }
    }
  })
  const rpc = (method, params) => new Promise(resolve => {
    const mine = ++id
    waiting.set(mine, resolve)
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: mine, method, params }) + '\n')
  })
  const call = async (name, args = {}) => {
    const response = await rpc('tools/call', { name, arguments: args })
    const text = response.result?.content?.[0]?.text ?? ''
    const json = () => unfence(JSON.parse(text))
    return { isError: response.result?.isError === true, text, json, response }
  }
  const ready = async () => {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities, clientInfo: { name: 'test', version: '0' } })
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
    return { rpc, call, notes, child, close: () => child.kill() }
  }
  return ready()
}

const FENCE = /^<untrusted[^>]*>\n([\s\S]*)\n<\/untrusted>$/

/** A tool result with its untrusted fences removed, so a test reads the values themselves. */
function unfence(value) {
  if (typeof value === 'string') return FENCE.exec(value)?.[1] ?? value
  if (Array.isArray(value)) return value.map(unfence)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, unfence(item)]))
}

test('initialize negotiates, lists 34 tools, prompts and resources', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const tools = (await c.rpc('tools/list')).result.tools.map(t => t.name)
    for (const name of ['detect_project', 'install_devops_team', 'ensure_gitignore', 'add_language', 'check_toolchain', 'sandbox_plan', 'list_languages', 'list_services', 'module_map', 'reuse_search', 'tag_history', 'tag_plan', 'tag_create', 'ghas_plan', 'comment_audit', 'story_parse', 'story_graph', 'story_new', 'story_link', 'story_check', 'story_guidance', 'cleanup_brief', 'cleanup_scan', 'formal_check', 'mindmap_overview', 'mindmap_tree', 'mindmap_note', 'mindmap_build', 'mindmap_status', 'mindmap_query']) assert.ok(tools.includes(name), name)
    const added = ['lint_check', 'lint_commands', 'config_get', 'config_set']
    for (const name of added) assert.ok(tools.includes(name), name)
    assert.equal(tools.length, 175)
    const catalogTools = [
      'catalog_index', 'catalog_release', 'catalog_pull', 'catalog_request', 'catalog_decide',
      'catalog_finalize', 'goal_trail',
      'autopilot_draft', 'autopilot_steer', 'autopilot_allocate', 'autopilot_status',
      'loop_status', 'loop_report_sign', 'loop_advance', 'word_outcome',
      'goal_vision', 'deadlock_scan', 'rework_escalate', 'deadlock_raise', 'deadlock_resolve',
      'deadlock_forward', 'blocker_research', 'blocker_try', 'blocker_pair', 'blocker_pass',
      'blocker_consult', 'blocker_advice', 'blocker_concern', 'blocker_park', 'retry_step',
      'pass_send', 'pass_retry', 'package_plan', 'advice_sign', 'advice_check',
    ]
    for (const name of catalogTools) assert.ok(tools.includes(name), name)
    const scrum = [
      'allocation_plan', 'board_spin_up', 'meeting_schedule', 'meeting_hold', 'goal_signoff',
      'report_forward', 'goal_merge', 'goal_done', 'report_prepare', 'report_new_approach',
      'goal_scan', 'goal_raise', 'bug_report', 'bug_issue', 'bug_filed', 'work_decide',
    ]
    for (const name of scrum) {
      assert.ok(tools.includes(name), name)
    }
    for (const name of ['clock_status', 'clock_advance', 'clock_report']) {
      assert.ok(tools.includes(name), name)
    }
    const teamTools = ['team_board_open', 'team_item_add', 'team_item_move', 'team_item_signoff']
    for (const name of [...teamTools, 'needs_attention']) assert.ok(tools.includes(name), name)
    const writers = (await c.rpc('tools/list')).result.tools.filter(t => t.name === 'install_devops_team')
    assert.equal(writers[0].annotations.destructiveHint, false)
    assert.ok((await c.rpc('prompts/list')).result.prompts.some(p => p.name === 'setup_project'))
    const prompt = await c.rpc('prompts/get', { name: 'setup_project', arguments: { services: 'docker,ollama' } })
    assert.match(prompt.result.messages[0].content.text, /apply=false/)
    const languages = await c.rpc('resources/read', { uri: 'devops://languages' })
    assert.ok(JSON.parse(languages.result.contents[0].text).languages.length >= 39)
    assert.equal((await c.rpc('nope/method')).error.code, -32601)
  } finally { c.close() }
})

test('chat flow: detect, plan writes nothing, apply writes, gitignore is in place', async () => {
  const root = tmp({ 'Cargo.toml': '[package]\n', 'src/lib.rs': '', 'Dockerfile': 'FROM scratch\n' })
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const detected = (await c.call('detect_project')).json()
    assert.ok(detected.languages.some(l => l.id === 'rust'))
    assert.ok(detected.services.some(s => s.id === 'docker'))
    assert.equal(detected.gitignoreOk, false)

    const plan = (await c.call('install_devops_team', { target: 'claude' })).json()
    assert.equal(plan.dryRun, true)
    assert.ok(plan.created.length > 20)
    assert.ok(!fs.existsSync(path.join(root, '.devops')), 'a plan writes nothing')

    const applied = (await c.call('install_devops_team', { target: 'claude', apply: true })).json()
    assert.equal(applied.dryRun, false)
    assert.ok(fs.existsSync(path.join(root, '.devops/project.md')))
    assert.ok(fs.existsSync(path.join(root, '.claude/skills/devops-multi-agent-team/SKILL.md')))
    assert.ok(!fs.existsSync(path.join(root, '.cursor')), 'only the chosen host')
    assert.equal((await c.call('status')).json().gitignoreOk, true)

    const again = (await c.call('ensure_gitignore', { apply: true })).json()
    assert.equal(again.replaced.length + again.created.length, 0)

    const profile = (await c.call('get_profile', { languages: ['rust'], services: 'none' })).text
    assert.match(profile, /cargo clippy/)
  } finally { c.close() }
})

test('the server will not leave its folders', async () => {
  const root = tmp()
  const other = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const outside = await c.call('install_devops_team', { dest: other, apply: true })
    assert.ok(outside.isError)
    assert.match(outside.text, /outside the folders/)
    assert.ok(!fs.existsSync(path.join(other, '.devops')))
    assert.ok((await c.call('detect_project', { dest: '/' })).isError)
    assert.ok((await c.call('install_devops_team', { dest: path.join(root, '..') })).isError)
    const escape = path.join(root, 'link')
    fs.symlinkSync(other, escape)
    assert.ok((await c.call('install_devops_team', { dest: escape, apply: true })).isError, 'a symlink out of the root is outside')
  } finally { c.close() }
})

test('bad arguments are errors, not crashes', async () => {
  const c = await client({ env: { DEVOPS_MCP_ROOTS: tmp() } })
  try {
    assert.ok((await c.call('install_devops_team', { languages: ['rust; rm -rf /'] })).isError)
    assert.ok((await c.call('install_devops_team', { languages: ['nope-lang'] })).isError)
    assert.ok((await c.call('get_language', { id: 'nope' })).isError)
    assert.ok((await c.call('check_toolchain', { ids: ['../etc'] })).isError)
    assert.equal((await c.rpc('tools/call', { name: 'nope', arguments: {} })).error.code, -32602)
    assert.equal((await c.call('list_languages')).isError, false)
  } finally { c.close() }
})

test('add_language validates, saves on apply, and the language then works anywhere', async () => {
  const root = tmp({ 'main.elm': 'module Main exposing (..)\n', 'elm.json': '{}' })
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const entry = {
      id: 'elm', name: 'Elm', layers: ['web'], detect: { files: ['elm.json'], extensions: ['.elm'] },
      toolchain: { install: ['npm i -g elm elm-format elm-test'], verify: 'elm --version' },
      validate: ['elm make src/Main.elm --output=/dev/null', 'elm-format --validate src', 'elm-test'],
      sandboxImage: 'node:22-slim', docs: { format: 'elm-format doc comments ({-| … -})', lineComment: '--', check: 'elm-review' }, comments: { line: ['--'], block: [['{-', '-}']] }, security: { sast: null, sca: [], secrets: ['gitleaks detect --redact'], unanalysed: true }, interactsWith: [{ with: 'javascript', via: 'ports', contract: 'the port names' }],
    }
    const evil = { ...entry, toolchain: { install: ['x'], verify: 'sh -c "id"' } }
    const rejected = (await c.call('add_language', { entry: evil, apply: true })).json()
    assert.equal(rejected.ok, false)
    assert.match(rejected.problems.join('\n'), /toolchain\.verify/)
    assert.ok(!fs.existsSync(path.join(root, '.devops')))

    assert.equal((await c.call('add_language', { entry })).json().applied, false)
    assert.ok(!fs.existsSync(path.join(root, '.devops')))
    assert.equal((await c.call('add_language', { entry, apply: true })).json().applied, true)
    const found = (await c.call('detect_project')).json().languages.map(l => l.id)
    assert.ok(found.includes('elm'))
    assert.equal((await c.call('get_language', { id: 'elm' })).json().name, 'Elm')
  } finally { c.close() }
})

test('check_toolchain reports tools and env vars by name, never values', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root, ANTHROPIC_API_KEY: 'sk-test-should-never-appear' } })
  try {
    const result = await c.call('check_toolchain', { ids: ['javascript', 'anthropic', 'zig'] })
    assert.ok(!result.text.includes('sk-test-should-never-appear'))
    const rows = Object.fromEntries(result.json().tools.map(r => [r.id, r]))
    assert.equal(rows.javascript.checked, true)
    assert.equal(rows.anthropic.env.ANTHROPIC_API_KEY, 'set')
    assert.equal(rows.anthropic.checked, false)
  } finally { c.close() }
})

test('packages_report gives the tiers; detect_project lists recommended installs', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const report = (await c.call('packages_report')).json()
    assert.deepEqual(Object.keys(report.tiers), ['default', 'required', 'recommended'])
    assert.ok(report.tiers.default.installed.includes('ajv'))
    for (const r of report.recommendations) assert.ok(r.install && r.unlocks.length > 0)
    const detected = (await c.call('detect_project')).json()
    assert.deepEqual(detected.recommendedPackages.map(r => r.id),
      report.recommendations.map(r => r.id))
  } finally { c.close() }
})

test('project_map and symbol_find work over the index and need no tools', async () => {
  const api = "import { coreEngine } from './core.js'\n"
    + 'export function apiHandler() { coreEngine() }\n'
  const root = tmp({ 'src/core.js': 'export function coreEngine() {}\n', 'src/api.js': api })
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const map = (await c.call('project_map', { files: ['src/api.js'], maxTokens: 200 })).json()
    assert.equal(map.files[0].file, 'src/api.js')
    assert.ok(map.tokens <= 200)
    const found = (await c.call('symbol_find', { name: 'coreEngine' })).json()
    assert.equal(found.definitions[0].file, 'src/core.js')
    assert.deepEqual(found.usedBy.map(u => u.file), ['src/api.js'])
  } finally { c.close() }
})

test('boundaries_check reports a dependency the rules forbid', async () => {
  const rules = { schemaVersion: 1, forbidden: [{ name: 'ui-not-core',
    from: { module: '^ui$' }, to: { module: '^core$' } }] }
  const root = tmp({
    'core/engine.js': 'export function engineRun() {}\n',
    'ui/page.js': "import { engineRun } from '../core/engine.js'\nexport const p = engineRun\n",
    '.devops/boundaries.json': JSON.stringify(rules),
  })
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const out = (await c.call('boundaries_check')).json()
    assert.equal(out.violations.length, 1)
    assert.equal(out.violations[0].rule, 'ui-not-core')
  } finally { c.close() }
})

test('sandbox_plan prints a locked-down command and runs nothing', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const plan = (await c.call('sandbox_plan', { language: 'rust', command: ['cargo', 'test', '--locked'] })).json()
    assert.match(plan.shell, /--network none/)
    assert.match(plan.shell, new RegExp(`-v ${root}:/work:rw`))
    assert.ok(plan.shell.endsWith('cargo test --locked'))
    assert.ok((await c.call('sandbox_plan', { language: 'containers', command: ['docker', 'build', '.'] })).isError, 'no image, no sandbox')
    assert.ok((await c.call('sandbox_plan', { language: 'rust', command: ['cargo', 'test'], phase: 'push' })).isError)
  } finally { c.close() }
})

test('without DEVOPS_MCP_ROOTS the client\'s MCP roots decide', async () => {
  const root = tmp({ 'go.mod': 'module x\n' })
  const elsewhere = tmp()
  const c = await client({ cwd: elsewhere, capabilities: { roots: {} }, onRequest: m => (m.method === 'roots/list' ? { roots: [{ uri: `file://${root}`, name: 'p' }] } : {}) })
  try {
    await new Promise(r => setTimeout(r, 200))
    const detected = (await c.call('detect_project')).json()
    assert.equal(detected.dest, root)
    assert.ok(detected.languages.some(l => l.id === 'go'))
    assert.ok((await c.call('detect_project', { dest: elsewhere })).isError)
  } finally { c.close() }
})

test('research, tag and security tools work through chat and stay inside the folder', async () => {
  const root = tmp({ 'src/parser.ts': 'export function parseHeader() {}\n', 'web/package.json': '{}', 'web/app.ts': '' })
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    assert.match((await c.call('module_map')).json().mermaid, /^graph TD/)
    const found = (await c.call('reuse_search', { terms: ['parse header'] })).json()
    assert.ok(found.results[0].matches.some(m => m.kind === 'definition'))
    assert.ok((await c.call('reuse_search', { terms: [] })).isError)

    assert.match((await c.call('mindmap_overview')).json().overview, /at a glance/)
    const built = (await c.call('mindmap_build', { save: true })).json()
    assert.match(built.summary, /# Repository mind map/)
    assert.ok(fs.existsSync(path.join(root, '.devops', 'mindmap', 'MINDMAP.md')))
    assert.equal((await c.call('mindmap_status')).json().stale, false)
    assert.equal((await c.call('mindmap_query', { symbol: 'parseHeader' })).json().definitions[0].file, 'src/parser.ts')
    assert.ok((await c.call('mindmap_query', { symbol: 'a', file: 'b' })).isError)
    assert.equal((await c.call('mindmap_tree', { node: 'parseHeader' })).json().node.id, 'symbol:src/parser.ts#parseHeader')
    assert.equal((await c.call('mindmap_note', { node: 'parseHeader', text: 'Reads one header.' })).json().applied, false)
    assert.ok(!fs.existsSync(path.join(root, '.devops', 'mindmap', 'NOTES.md')))

    const plan = (await c.call('ghas_plan')).json()
    assert.equal(plan.applied, false)
    assert.ok(!fs.existsSync(path.join(root, '.github')))
    assert.equal((await c.call('ghas_plan', { apply: true })).json().applied, true)
    assert.ok(fs.existsSync(path.join(root, '.github/workflows/dependency-review.yml')))
    assert.ok((await c.call('ghas_plan', { dest: os.tmpdir(), apply: true })).isError)

    const notGit = await c.call('tag_history')
    assert.ok(notGit.isError, 'not a repository')
  } finally { c.close() }

  const off = await client({ env: { DEVOPS_MCP_ROOTS: root, DEVOPS_MCP_NO_GIT: '1' } })
  try {
    assert.match((await off.call('tag_plan')).text, /disabled/)
  } finally { off.close() }
})

test('comment_audit works through chat on a staged change and is read-only', async () => {
  const root = tmp({ 'src/a.ts': '// Increment i by 1\ni++\n// Not sure about this?\n' })
  const { execFileSync } = await import('node:child_process')
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root })
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: root })
  execFileSync('git', ['add', '-A'], { cwd: root })
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const result = (await c.call('comment_audit', { staged: true })).json()
    assert.ok(result.blocking >= 2)
    assert.ok(result.findings.some(f => f.rule === 'restates-code' && /^issue \(blocking\)/.test(f.remark)))
    assert.ok(result.findings.some(f => f.rule === 'question'))
    assert.ok((await c.call('comment_audit', { base: '--output=x' })).isError)
  } finally { c.close() }
  const off = await client({ env: { DEVOPS_MCP_ROOTS: root, DEVOPS_MCP_NO_GIT: '1' } })
  try { assert.match((await off.call('comment_audit', { staged: true })).text, /disabled/) } finally { off.close() }
})

test('stories through chat: create, link, graph two projects, check, guide', async () => {
  const root = tmp({ 'Makefile': 'CC=cc\nall: build\n' })
  const { execFileSync } = await import('node:child_process')
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root })
  execFileSync('git', ['add', '-A'], { cwd: root })
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base'], { cwd: root })
  const other = tmp({})
  const c = await client({ env: { DEVOPS_MCP_ROOTS: [root, other].join(path.delimiter) } })
  try {
    await c.call('install_devops_team', { dest: root, target: 'claude', apply: true })
    await c.call('install_devops_team', { dest: other, target: 'claude', apply: true })
    assert.equal((await c.call('story_new', { dest: root, id: 'CLI-01', title: 'first' })).json().applied, false)
    assert.ok(!fs.existsSync(path.join(root, '.devops/stories/CLI-01.md')))
    await c.call('story_new', { dest: root, id: 'CLI-01', title: 'first', apply: true })
    await c.call('story_new', { dest: root, id: 'CLI-02', title: 'second', dependsOn: ['CLI-01'], apply: true })
    await c.call('story_new', { dest: other, id: 'SRV-01', title: 'consumer', dependsOn: ['CLI-02'], apply: true })
    assert.ok((await c.call('story_new', { dest: root, id: 'CLI-01', title: 'dup', apply: true })).isError)
    await c.call('story_link', { dest: root, from: 'CLI-02', to: 'CLI-01', relation: 'depends-on', apply: true })
    await c.call('story_link', { dest: root, from: 'CLI-02', to: 'SRV-01', relation: 'shares-contract', apply: true })
    const one = (await c.call('story_graph', { dest: root })).json()
    assert.deepEqual(one.levels[0], ['CLI-01'])
    const both = (await c.call('story_graph', { dests: [root, other] })).json()
    assert.ok(both.stories === 3 && both.crossProject.some(e => e.from === 'CLI-02' && e.to === 'SRV-01'))
    assert.ok(
      both.problems.some(p => p.startsWith('inverse-missing')),
      'SRV-01 depends on CLI-02, but CLI-02 does not list it as needed by; graph: '
        + JSON.stringify({ problems: both.problems, warnings: both.warnings }),
    )
    const parsed = (await c.call('story_parse', { text: '> **Catalog entry SRV-22** · project: **SERVER · C**\n| **Status** | PROPOSED |\n| **Depends on** | CLI-02 |', title: 'SRV-22: x' })).json()
    assert.deepEqual([parsed.id, parsed.status, parsed.dependsOn], ['SRV-22', 'PROPOSED', ['CLI-02']])
    assert.equal((await c.call('story_check', { dest: root, id: 'CLI-01' })).json().ok, false)
    assert.match((await c.call('story_guidance', { dest: root })).json().text, /Ready to start: CLI-01/)
    assert.ok((await c.call('story_graph', { dests: [os.tmpdir()] })).isError)
  } finally { c.close() }
})

test('the setup script travels in the MCP instructions, a resource and the prompt', async () => {
  const c = await client({ env: { DEVOPS_MCP_ROOTS: tmp() } })
  try {
    const init = await c.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } })
    const text = init.result.instructions
    for (const step of ['SETUP SCRIPT', 'detect_project', 'install_devops_team with apply=false', 'check_toolchain', 'devops-skill/thoughts/non-final/']) assert.ok(text.includes(step), step)
    const resource = await c.rpc('resources/read', { uri: 'devops://setup' })
    assert.ok(resource.result.contents[0].text.startsWith('SETUP SCRIPT'))
    const prompt = await c.rpc('prompts/get', { name: 'setup_project', arguments: { services: 'docker' } })
    assert.ok(prompt.result.messages[0].content.text.includes('SETUP SCRIPT'))
    assert.ok(prompt.result.messages[0].content.text.includes('docker'))
  } finally { c.close() }
})

test('cleanup through chat: a plain-English statement, a scan, a saved baseline and a comparison', async () => {
  const block = ['const rows = input.filter(r => r.active)', 'const grouped = new Map()', 'for (const row of rows) {', '  const key = row.team + ":" + row.region', '  grouped.set(key, (grouped.get(key) ?? 0) + row.amount)', '}', 'const sorted = [...grouped.entries()].sort((a, b) => b[1] - a[1])', 'return sorted.slice(0, 10)'].join('\n')
  const root = tmp({ 'src/a.js': block + '\n', 'src/b.js': block + '\n', 'vendor/v.js': block + '\n' })
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const brief = (await c.call('cleanup_brief', { statement: 'Remove duplicated code in src. Do not touch vendor.' })).json()
    assert.deepEqual(brief.goals, ['duplicates'])
    assert.deepEqual(brief.scope.paths, ['src'])
    const scan = (await c.call('cleanup_scan', { statement: 'Remove duplicated code in src. Do not touch vendor.', save: 'before' })).json()
    assert.ok(scan.candidates.some(x => x.kind === 'duplicate-code' && x.locations.every(l => l.file.startsWith('src/'))))
    assert.equal(scan.snapshot.saved, 'devops-skill/thoughts/non-final/cleanup-before.json')
    fs.writeFileSync(path.join(root, 'src/b.js'), "import './a.js'\n")
    const after = (await c.call('cleanup_scan', { goals: ['duplicates'], paths: ['src'], compare: 'before' })).json()
    assert.equal(after.compare.improved, true)
    assert.ok((await c.call('cleanup_scan', { save: '../x' })).isError)
    assert.ok((await c.call('cleanup_scan', { dest: os.tmpdir() })).isError)
  } finally { c.close() }
})

test('config_set plans over MCP; the person applies it through the CLI', async () => {
  const root = tmp({ 'a.py': 'print(1)\n' })
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  const file = path.join(root, '.devops', 'standards.json')
  try {
    const set = { op: 'set', path: 'defaults.lineLength.code', value: 120 }
    const plan = (await c.call('config_set', set)).json()
    assert.equal(plan.written, false)
    assert.equal(plan.now, 120)
    assert.ok(!fs.existsSync(file))
    const applied = await c.call('config_set', { ...set, apply: true })
    assert.equal(applied.isError, true, 'a tool call is never the person: apply is refused')
    assert.match(applied.text, /config_set\.set: needs client/)
    assert.ok(!fs.existsSync(file), 'nothing was written')
    const bad = (await c.call('config_set', { ...set, value: -5 })).json()
    assert.equal(bad.written, false)
    assert.ok(bad.problems.length > 0)
    const config = path.join(path.dirname(SERVER), '..', 'scripts', 'devops-config.mjs')
    const person = spawnSync('node', [config, 'set', 'defaults.lineLength.code', '120',
      '--dest', root], { encoding: 'utf8' })
    assert.equal(person.status, 0, person.stderr)
    const read = (await c.call('config_get', { path: 'defaults.lineLength.code' })).json()
    assert.deepEqual([read.value, read.source], [120, '.devops/standards.json'])
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).defaults.lineLength.code, 120)
  } finally { c.close() }
})

test('a subscribed seat is pushed on new work, and can read its inbox', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  const seat = 'agent-0a0a0a'
  const uri = `devops://inbox/${seat}`
  await c.call('board_add_goal', { goal: 'goal-3c9e41', title: 'Lint gate' })
  const subscribed = await c.rpc('resources/subscribe', { uri })
  assert.deepEqual(subscribed.result, {})
  await c.call('work_assign', {
    goal: 'goal-3c9e41', job: 'coder', agent: seat, team: 'team-1a2b3c',
    description: 'Fix the parser',
  })
  const pushed = () => c.notes.some(
    n => n.method === 'notifications/resources/updated' && n.params.uri === uri,
  )
  const deadline = Date.now() + 8000
  while (!pushed() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100))
  assert.ok(pushed(), 'a notification for the subscribed inbox arrived')
  const readBack = await c.rpc('resources/read', { uri })
  const read = JSON.parse(readBack.result.contents[0].text)
  assert.equal(read.work.length, 1)
  assert.equal(read.work[0].description,
    '<untrusted source="description" seat="agent-0a0a0a">\nFix the parser\n</untrusted>')
  c.close()
})

test('subscribing to something that is not an inbox is refused', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  const response = await c.rpc('resources/subscribe', { uri: 'devops://board' })
  assert.equal(response.error.code, -32602)
  c.close()
})

test('a thread on a goal is pushed to the coder inbox and readable as a resource', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  const coder = 'agent-0a0a0a'
  const qa = 'agent-0c0c0c'
  const inboxUri = `devops://inbox/${coder}`
  await c.call('board_add_goal', { goal: 'goal-3c9e41', title: 'Lint gate' })
  await c.rpc('resources/subscribe', { uri: inboxUri })
  const coding = await c.call('work_assign', {
    goal: 'goal-3c9e41', job: 'coder', agent: coder, team: 'team-1a2b3c', description: 'Lint gate',
  })
  assert.notEqual(coding.isError, true, coding.text)
  seedLead(root, 'team-7a8b9c', 'agent-0b0b0b')
  const boardFile = path.join(root, 'devops-skill', 'thoughts', 'non-final', 'board.json')
  const seeded = JSON.parse(fs.readFileSync(boardFile, 'utf8'))
  seeded.handoffs = {
    ...seeded.handoffs,
    'handoff-0a0a01': {
      state: 'done',
      payload: {
        kind: 'research-to-coder', item: 'item-3c9e41', goal: 'goal-3c9e41',
        signed_by: 'agent-0f0f0f',
        from: { job: 'researcher', agent: 'agent-0f0f0f', team: 'team-1a2b3c' },
        to: { job: 'coder', agent: coder, team: 'team-1a2b3c' },
        reason: '', blame: null, created: '2026-11-23T10:00:00Z', artifacts: ARTIFACTS,
      },
    },
  }
  fs.writeFileSync(boardFile, JSON.stringify(seeded))
  const sentReview = await c.call('handoff_send', {
    caller: coder,
    payload: {
      kind: 'coder-to-review', item: 'item-3c9e41', goal: 'goal-3c9e41', signed_by: coder,
      from: { job: 'coder', agent: coder, team: 'team-1a2b3c' },
      to: { job: 'reviewer', agent: '', team: 'team-7a8b9c' },
      reason: 'ready for review', blame: null, created: '2026-11-23T10:00:00Z',
      review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    },
  })
  assert.notEqual(sentReview.isError, true, sentReview.text)
  const open = agent => c.call('thread_open', {
    goal: 'goal-3c9e41', item: 'item-3c9e41', topic: 'Repro fails', agent,
    team: 'team-4d5e6f', body: 'Step 3 gives exit 2',
  })
  const early = await open(qa)
  assert.equal(early.isError, true, 'a seat with no work on the goal does not comment on it')
  assert.match(early.text, /thread_open: needs /)
  seedLead(root, 'team-4d5e6f', 'agent-0e0e0e')
  await registerSeat(c, { team: 'team-4d5e6f', lead: 'agent-0e0e0e', seat: qa, role: 'qa' })
  const given = await c.call('work_assign', {
    goal: 'goal-3c9e41', job: 'qa', agent: qa, team: 'team-4d5e6f', description: 'Repro',
  })
  assert.notEqual(given.isError, true, given.text)
  const opened = await open(qa)
  assert.notEqual(opened.isError, true, opened.text)
  const pushed = () => c.notes.some(n => n.method === 'notifications/resources/updated'
    && n.params.uri === inboxUri)
  const deadline = Date.now() + 8000
  while (!pushed() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100))
  assert.ok(pushed(), 'the coder inbox was pushed')
  const inbox = await c.rpc('resources/read', { uri: inboxUri })
  assert.equal(JSON.parse(inbox.result.contents[0].text).threads.length, 1)
  const threads = await c.rpc('resources/read', { uri: 'devops://threads/goal-3c9e41' })
  assert.match(JSON.parse(threads.result.contents[0].text).threads[0].topic,
    /^<untrusted source="topic">\nRepro fails\n<\/untrusted>$/)
  c.close()
})

test('a server bound to a seat refuses to act as another seat', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root, DEVOPS_SEAT: 'agent-0a0a0a' } })
  const refused = await c.call('handoff_send', { caller: 'agent-0c0c0c', payload: {} })
  assert.equal(refused.isError, true)
  assert.match(refused.text, /bound to agent-0a0a0a/)
  c.close()
})

test('the board is never written through a symbolic link out of the project', async () => {
  const root = tmp()
  const outside = tmp()
  fs.symlinkSync(outside, path.join(root, 'devops-skill'))
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  const refused = await c.call('board_create_sprint', { name: 'S1' })
  assert.equal(refused.isError, true)
  assert.match(refused.text, /symbolic link/)
  assert.equal(fs.existsSync(path.join(outside, 'thoughts')), false)
  c.close()
})

test('a bound seat that is not the team lead may not assign work', async () => {
  const root = tmp()
  seedLead(root, 'team-1a2b3c', 'agent-0c0c0c')
  seedMember(root, 'team-1a2b3c', 'agent-0a0a0a')
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root, DEVOPS_SEAT: 'agent-0a0a0a' } })
  const refused = await c.call('work_assign', {
    goal: 'goal-3c9e41', job: 'coder', agent: 'agent-0a0a0a', team: 'team-1a2b3c',
    description: 'Fix the parser',
  })
  assert.equal(refused.isError, true)
  assert.match(refused.text, /lead/)
  c.close()
})

test('the team lead may assign work on that team', async () => {
  const root = tmp()
  seedLead(root, 'team-1a2b3c', 'agent-0a0a0a')
  seedGoal(root, 'goal-3c9e41')
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root, DEVOPS_SEAT: 'agent-0a0a0a' } })
  const assigned = await c.call('work_assign', {
    goal: 'goal-3c9e41', job: 'coder', agent: 'agent-0b0b0b', team: 'team-1a2b3c',
    description: 'Fix the parser',
  })
  assert.notEqual(assigned.isError, true, assigned.text)
  c.close()
})

test('the server records Orchestration as the one who assigned the work', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  await c.call('board_add_goal', { goal: 'goal-3c9e41', title: 'Lint gate' })
  const assigned = await c.call('work_assign', {
    goal: 'goal-3c9e41', job: 'coder', agent: 'agent-0a0a0a', team: 'team-1a2b3c',
    description: 'Fix the parser',
  })
  assert.notEqual(assigned.isError, true, assigned.text)
  const read = await c.rpc('resources/read', { uri: 'devops://work/agent-0a0a0a' })
  const work = JSON.parse(read.result.contents[0].text)
  assert.equal(work.work[0].assigned_by, 'orchestration')
  c.close()
})

test('only Orchestration, not a bound seat, may allow a same-team review', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root, DEVOPS_SEAT: 'agent-0a0a0a' } })
  const refused = await c.call('board_allow_same_team', {
    goal: 'goal-3c9e41', team: 'team-1a2b3c', reason: 'low on resources',
  })
  assert.equal(refused.isError, true)
  assert.match(refused.text, /only Orchestration/)
  c.close()
})

test('a team keeps its own board; nothing closes without security sign-off', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  const team = 'team-1a2b3c'
  const members = [
    { agent: 'agent-0a0a01', role: 'manager' },
    { agent: 'agent-0a0a02', role: 'assignee' },
    { agent: 'agent-0a0a03', role: 'reviewer' },
    { agent: 'agent-0a0a04', role: 'qa' },
    { agent: 'agent-0a0a05', role: 'security' },
    { agent: 'agent-0a0a06', role: 'server' },
    { agent: 'agent-0a0a07', role: 'human' },
  ]
  seedLead(root, team, 'agent-0a0a01')
  const call = (name, args) => c.call(name, { dest: root, team, ...args })
  const move = (caller, item, to) => call('team_item_move', { caller, item, to })
  assert.equal((await call('team_board_open', { caller: 'agent-0a0a02', members })).isError, true)
  const impostor = [{ agent: 'agent-0a0a09', role: 'manager' }]
  const posed = await call('team_board_open', { caller: 'agent-0a0a09', members: impostor })
  assert.equal(posed.isError, true, 'naming yourself manager does not make you the lead')
  assert.match(posed.text, /team_board_open: needs lead/)
  assert.equal((await call('team_board_open', { caller: 'agent-0a0a01', members })).isError, false)
  assert.equal((await call('team_board_open', { caller: 'agent-0a0a01', members })).isError, true)
  const body = { goal: 'goal-7f0a12', job: 'coder', acceptance: ['tests pass'], points: 3 }
  const add = (caller, item) => call('team_item_add', { caller, item, ...body })
  assert.equal((await add('agent-0a0a08', 'item-0000a1')).isError, true)
  for (const item of ['item-0000a1', 'item-0000a2']) {
    assert.equal((await add('agent-0a0a02', item)).isError, false)
  }
  const steps = [
    ['agent-0a0a06', 'assigned'], ['agent-0a0a02', 'in_progress'], ['agent-0a0a02', 'in_review'],
    ['agent-0a0a03', 'in_qa'], ['agent-0a0a04', 'in_security'],
  ]
  for (const item of ['item-0000a1', 'item-0000a2']) {
    for (const [caller, to] of steps) {
      assert.equal((await move(caller, item, to)).isError, false, to)
    }
  }
  const signoff = (caller, item) => call('team_item_signoff', { caller, item })
  assert.equal((await signoff('agent-0a0a02', 'item-0000a1')).isError, true)
  assert.equal((await signoff('agent-0a0a05', 'item-0000a1')).isError, false)
  assert.equal((await move('agent-0a0a05', 'item-0000a1', 'ready_for_human')).isError, false)
  const byPerson = await move('agent-0a0a07', 'item-0000a1', 'done')
  assert.equal(byPerson.isError, true, 'the team lead signs an item off as done')
  const done1 = await move('agent-0a0a01', 'item-0000a1', 'done')
  assert.equal(done1.isError, false, 'signed off, so the lead can close it')
  assert.equal((await move('agent-0a0a05', 'item-0000a2', 'ready_for_human')).isError, false)
  const refused = await move('agent-0a0a01', 'item-0000a2', 'done')
  assert.equal(refused.isError, true)
  assert.match(refused.text, /security sign-off/)
  const teamFile = path.join(root, '.devops', 'teams', `${team}.json`)
  const saved = JSON.parse(fs.readFileSync(teamFile, 'utf8'))
  assert.equal(saved.refusals.at(-1).action, 'move', 'the refusal is kept on the team board')
  assert.equal(saved.refusals.at(-1).by, 'agent-0a0a01')
  const notLead = await call('needs_attention', { caller: 'agent-0a0a02' })
  assert.equal(notLead.isError, true, 'only the lead')
  const view = (await call('needs_attention', { caller: 'agent-0a0a01' })).json()
  assert.deepEqual(view.attention.map(a => [a.id, a.kind]), [['item-0000a2', 'awaiting_lead']])
  c.close()
})

const RESEARCH = { task: 'Fix the parser', streams: [{ name: 'parser', files: 2, unknowns: true }] }
const SPIN = {
  research: RESEARCH, name: 'Sprint 1', weeks: 1, goals: { parser: 'goal-111111' },
  teams: {
    A1: { team: 'team-a1a1a1', lead: 'agent-a1a1a1' },
    R1: { team: 'team-b2b2b2', lead: 'agent-b2b2b2' },
    Q1: { team: 'team-c3c3c3', lead: 'agent-c3c3c3' },
    S1: { team: 'team-d4d4d4', lead: 'agent-d4d4d4' },
  },
}

/** Holds a spun-up team's capacity meeting, which comes before its planning. */
async function holdCapacity(c, root, { capacity, lead }) {
  const held = await c.call('meeting_hold', {
    dest: root, caller: lead, id: capacity, minutes: 30, attendees: [lead],
  })
  assert.notEqual(held.isError, true, held.text)
  const board = JSON.parse(fs.readFileSync(path.join(root, BOARD), 'utf8'))
  const { record } = board.meetings[capacity]
  assert.equal(record.seats[0].agent, lead, 'the lead counts even without a team file')
  return held
}

test('meeting_hold again by its lead after a failed clock write marks the clock once',
  async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const up = (await c.call('board_spin_up', { dest: root, ...SPIN })).json()
    await holdCapacity(c, root, up.meetings[0])
    const clockPath = path.join(root, CLOCK_FILE)
    fs.mkdirSync(clockPath, { recursive: true })
    const args = {
      dest: root, caller: 'agent-a1a1a1', id: up.meetings[0].id, minutes: 60,
      attendees: ['agent-a1a1a1', 'agent-b1b1b1'],
      record: {
        businessAnalyst: 'agent-b1b1b1', sprintGoal: 'Empty config parses',
        goals: ['goal-111111'], tasks: [{ goal: 'goal-111111', job: 'coder', title: 'Fix it' }],
      },
    }
    const failed = await c.call('meeting_hold', args)
    assert.equal(failed.isError, true, 'the clock file cannot be read: the clock step fails')
    fs.rmSync(clockPath, { recursive: true })
    fs.writeFileSync(clockPath, JSON.stringify(initialClock()))
    const again = await c.call('meeting_hold', args)
    assert.notEqual(again.isError, true, again.text)
    assert.equal(again.json().retried, true, 'the board kept the hold; only the clock runs')
    assert.match(again.json().clockMeeting, /^meeting-[0-9a-f]{6}$/)
    const twice = await c.call('meeting_hold', args)
    assert.equal(twice.json().clockMeeting, again.json().clockMeeting)
    const clock = JSON.parse(fs.readFileSync(clockPath, 'utf8'))
    assert.equal(Object.keys(clock.held).length, 1, 'marked once')
    const other = await c.call('meeting_hold', { ...args, caller: 'agent-b2b2b2' })
    assert.equal(other.isError, true, 'only its lead may hold it again')
  } finally { c.close() }
})

test('S-09, S-10: meeting_hold refuses an unlogged early hold and a second daily',
  async () => {
    const root = tmp()
    const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
    try {
      const up = (await c.call('board_spin_up', { dest: root, ...SPIN })).json()
      const { id } = up.meetings[0]
      const [lead, coder] = ['agent-a1a1a1', 'agent-0a0a0a']
      fs.mkdirSync(path.join(root, path.dirname(CLOCK_FILE)), { recursive: true })
      fs.writeFileSync(path.join(root, CLOCK_FILE), JSON.stringify(initialClock()))
      await holdCapacity(c, root, up.meetings[0])
      await c.call('work_assign', {
        dest: root, goal: 'goal-111111', job: 'coder', agent: coder, team: 'team-a1a1a1',
        description: 'Fix it',
      })
      const record = { sprintGoal: 'Empty config parses', goals: ['goal-111111'],
        tasks: [{ goal: 'goal-111111', job: 'coder', title: 'Fix it' }] }
      const hold = (meeting, attendees, more) => c.call('meeting_hold', {
        dest: root, caller: lead, id: meeting, minutes: 10, attendees, record: more,
      })
      const early = await hold(id, [lead, coder], record)
      assert.equal(early.isError, true)
      assert.match(early.text, /agent-0a0a0a log work up to it first/)
      const planned = await hold(id, [lead], record)
      assert.notEqual(planned.isError, true, planned.text)
      const board = JSON.parse(fs.readFileSync(path.join(root, BOARD), 'utf8'))
      const { sprint } = board.meetings[id]
      const daily = async () => (await c.call('meeting_schedule', {
        dest: root, caller: lead, sprint, team: 'team-a1a1a1', kind: 'daily',
      })).json().id
      const updates = { updates: [{ agent: lead, done: 'planned', today: 'build' }] }
      const first = await hold(await daily(), [lead], updates)
      assert.notEqual(first.isError, true, first.text)
      const second = await hold(await daily(), [lead], updates)
      assert.equal(second.isError, true)
      assert.match(second.text, /already held its Daily Scrum this virtual day/)
    } finally { c.close() }
  })

test('research plans the teams, Orchestration spins up the board, the lead plans', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  const plan = (await c.call('allocation_plan', { research: RESEARCH })).json()
  assert.deepEqual(plan.teams.map(t => t.name), ['A1', 'R1', 'Q1', 'S1'])
  const up = await c.call('board_spin_up', { dest: root, ...SPIN })
  assert.notEqual(up.isError, true, up.text)
  const { sprint, meetings, setup } = up.json()
  assert.equal(meetings.length, 4, 'every team lead gets a Sprint Planning')
  assert.equal(setup[0].body.versions.node, process.versions.node, 'and a setup payload')
  await holdCapacity(c, root, meetings[0])
  const held = await c.call('meeting_hold', {
    dest: root, caller: 'agent-a1a1a1', id: meetings[0].id, minutes: 60,
    attendees: ['agent-a1a1a1', 'agent-b1b1b1'],
    record: {
      businessAnalyst: 'agent-b1b1b1',
      sprintGoal: 'Empty config parses', goals: ['goal-111111'],
      tasks: [{ goal: 'goal-111111', job: 'coder', title: 'Fix it' }],
    },
  })
  assert.notEqual(held.isError, true, held.text)
  const boardRead = await c.rpc('resources/read', { uri: 'devops://board' })
  const view = JSON.parse(boardRead.result.contents[0].text)
  assert.deepEqual(view.sprints[sprint].map(g => g.goal), ['goal-111111'])
  const read = await c.rpc('resources/read', { uri: `devops://meetings/${sprint}` })
  const sprintMeetings = JSON.parse(read.result.contents[0].text)
  assert.equal(sprintMeetings.meetings[0].state, 'held')
  assert.equal(sprintMeetings.allocation.teams.length, 4)
  for (const state of ['ready', 'in_progress', 'review', 'qa', 'security']) {
    await c.call('board_move_goal', { dest: root, goal: 'goal-111111', state })
  }
  const direct = await c.call('board_move_goal', { dest: root, goal: 'goal-111111', state: 'done' })
  assert.equal(direct.isError, true)
  const goal = 'goal-111111'
  const signoff = caller => c.call('goal_signoff', { dest: root, caller, sprint, goal })
  const early = await signoff('agent-a1a1a1')
  assert.match(early.text, /no review hand-off to QA \(team-c3c3c3\)/)
  const qa = 'agent-0c0c0c'
  const sec = 'agent-0d0d0d'
  const base = { item: 'item-3c9e41', goal, created: '2026-11-24T10:00:00Z', reason: 'pass' }
  const rev = 'agent-0b0b0b'
  const reviewed = makeHandoff('review-to-qa', {
    ...base, signedBy: rev, fromAgent: rev, fromTeam: 'team-b2b2b2',
    toAgent: qa, toTeam: 'team-c3c3c3', artifacts: ARTIFACTS,
  })
  const toSecurity = makeHandoff('qa-to-security', {
    ...base, signedBy: qa, fromAgent: qa, fromTeam: 'team-c3c3c3',
    toAgent: sec, toTeam: 'team-d4d4d4', artifacts: ARTIFACTS,
  })
  const clear = makeHandoff('security-signoff', {
    ...base, signedBy: sec, fromAgent: sec, fromTeam: 'team-d4d4d4',
    toAgent: '', toTeam: '', result: 'clear', securityReview: securityReviewOf(base.item),
    artifacts: ARTIFACTS,
  })
  const judges = [['reviewer', rev, 'team-b2b2b2'], ['qa', qa, 'team-c3c3c3'],
    ['security', sec, 'team-d4d4d4']]
  for (const [job, agent, jobTeam] of judges) {
    await registerSeat(c, { team: jobTeam, lead: jobTeam.replace('team', 'agent'), seat: agent,
      role: job })
    const given = await c.call('work_assign', {
      dest: root, goal, job, agent, team: jobTeam, description: `${job} of the parser fix`,
    })
    assert.notEqual(given.isError, true, given.text)
  }
  for (const [caller, payload] of [[rev, reviewed], [qa, toSecurity], [sec, clear]]) {
    const sent = await c.call('handoff_send', { dest: root, caller, payload })
    assert.notEqual(sent.isError, true, sent.text)
  }
  const stranger = await signoff('agent-b2b2b2')
  assert.equal(stranger.isError, true)
  const unverified = await signoff('agent-a1a1a1')
  assert.match(unverified.text, /peer verification/)
  const as = (caller, more = {}) => ({ dest: root, caller, team: 'team-a1a1a1', goal, ...more })
  const named = await c.call('goal_done', as('agent-0e0e0e'))
  assert.match(named.text, /holds no assignment on team-a1a1a1/, 'a typed team is not membership')
  const peerWork = await c.call('work_assign', {
    dest: root, goal, job: 'researcher', agent: 'agent-0e0e0e', team: 'team-a1a1a1',
    description: 'peer look at the parser fix',
  })
  assert.notEqual(peerWork.isError, true, peerWork.text)
  const peerDone = await c.call('goal_done', as('agent-0e0e0e'))
  assert.match(peerDone.text, /runs merge-ok on the peer step before done/)
  for (const caller of ['agent-0e0e0e', 'agent-a1a1a1']) {
    const ok = await c.call('goal_merge', as(caller, { decision: 'ok' }))
    assert.notEqual(ok.isError, true, ok.text)
    const done = await c.call('goal_done', as(caller))
    assert.notEqual(done.isError, true, done.text)
  }
  const reportsRead = await c.rpc('resources/read', { uri: 'devops://reports' })
  const reports = JSON.parse(reportsRead.result.contents[0].text)
  assert.equal(reports.awaitingBa.length, 1)
  assert.deepEqual(reports.baPings.map(p => p.step), ['peer', 'lead'])
  const scan = { dest: root, caller: 'agent-b1b1b1', goal, verdict: 'hold', reason: 'ask client' }
  const scanned = await c.call('goal_scan', scan)
  assert.notEqual(scanned.isError, true, scanned.text)
  const baArgs = { dest: root, caller: 'agent-b1b1b1', goal, decision: 'ok' }
  const blocked = await c.call('goal_merge', baArgs)
  assert.match(blocked.text, /scan holds the ba step: ask client/)
  await c.call('goal_scan', { ...scan, verdict: 'ok', reason: undefined })
  const baOk = await c.call('goal_merge', baArgs)
  assert.notEqual(baOk.isError, true, baOk.text)
  const ba = await c.call('goal_done', { dest: root, caller: 'agent-b1b1b1', goal })
  assert.match(ba.text, /schedule sprint-[0-9a-f]{6}'s Sprint Review first/)
  const merge = { branch: 'main', design: 'parser module', implementation: 'one guard' }
  const forwarded = await c.call('report_forward', {
    dest: root, sprint, ids: [reports.awaitingBa[0].id], summary: 'Parser fix done', merge,
  })
  assert.match(forwarded.text, /is awaiting_ba, not to_orchestration/)
  const denied = await c.call('goal_merge', {
    dest: root, caller: 'agent-b1b1b1', goal, decision: 'deny', reason: 'Review: name the key',
  })
  assert.notEqual(denied.isError, true, denied.text)
  const after = JSON.parse((await c.rpc('resources/read', { uri: 'devops://reports' }))
    .result.contents[0].text)
  assert.equal(after.reopened[0].needs_client_review, true)
  c.close()
})

test('a bound seat cannot spin up the board or hold a meeting as another seat', async () => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root, DEVOPS_SEAT: 'agent-0a0a0a' } })
  const refused = await c.call('board_spin_up', { dest: root, ...SPIN })
  assert.equal(refused.isError, true)
  assert.match(refused.text, /only Orchestration/)
  const forward = {
    dest: root, sprint: 'sprint-aaaaaa', ids: ['report-aaaaaa'], summary: 'x',
    merge: { branch: 'main', design: 'x', implementation: 'x' },
  }
  const report = await c.call('report_forward', forward)
  assert.match(report.text, /only Orchestration may use report_forward/)
  const prepare = await c.call('report_prepare', { dest: root, ids: ['report-aaaaaa'] })
  assert.match(prepare.text, /only Orchestration may use report_prepare/)
  const foreign = await c.call('meeting_hold', {
    dest: root, caller: 'agent-a1a1a1', id: 'meeting-aaaaaa', minutes: 5,
    attendees: ['agent-a1a1a1'],
  })
  assert.equal(foreign.isError, true)
  c.close()
})

test('a seat bound to a team hash cannot act under another team', async () => {
  const root = tmp()
  const env = { DEVOPS_MCP_ROOTS: root, DEVOPS_SEAT: 'agent-0a0a0a', DEVOPS_TEAM: 'team-a1a1a1' }
  const c = await client({ env })
  const merge = { dest: root, caller: 'agent-0a0a0a', goal: 'goal-111111', decision: 'ok' }
  const foreign = await c.call('goal_merge', { ...merge, team: 'team-b2b2b2' })
  assert.match(foreign.text, /bound to team-a1a1a1; it cannot act for team-b2b2b2/)
  const own = await c.call('goal_merge', { ...merge, team: 'team-a1a1a1' })
  assert.match(own.text, /not on team-a1a1a1 by the board's allocation/)
  c.close()
})

test('a bound seat that is not on its team is refused', async () => {
  const root = tmp()
  seedLead(root, 'team-a1a1a1', 'agent-0c0c0c')
  const env = { DEVOPS_MCP_ROOTS: root, DEVOPS_SEAT: 'agent-0a0a0a', DEVOPS_TEAM: 'team-a1a1a1' }
  const c = await client({ env })
  const refused = await c.call('goal_merge', {
    dest: root, caller: 'agent-0a0a0a', goal: 'goal-111111', decision: 'ok',
  })
  assert.match(refused.text, /agent-0a0a0a is not on team-a1a1a1/)
  c.close()
})

const CATALOG_PROJECT = {
  'core/util.ts': 'export function slugify(text: string) {\n  return text.toLowerCase()\n}\n',
  'core/util.test.ts': "import { slugify } from './util'\nslugify('A')\n",
  'api/routes.ts': "import { slugify } from '../core/util'\n"
    + "export function routeFor(name: string) {\n  return '/' + slugify(name)\n}\n",
  'web/page.ts': 'export function pageTitle() {\n  return 1\n}\n',
}
const LEAD = 'agent-0c0c0c'
const CODER = 'agent-0a0a0a'
const PEER = 'agent-0b0b0b'

const inboxOfSeat = async (c, agent) => unfence(JSON.parse(
  (await c.rpc('resources/read', { uri: `devops://inbox/${agent}` })).result.contents[0].text,
))

/** Two seats given work on the core module, each delivered a catalog. */
async function twoSeatsOnCore(c) {
  await c.call('board_add_goal', { goal: 'goal-3c9e41', title: 'Slugs for every route' })
  const work = {}
  for (const agent of [CODER, PEER]) {
    const assigned = await c.call('work_assign', {
      goal: 'goal-3c9e41', job: 'coder', agent, team: 'team-1a2b3c',
      description: 'Make slugs safe', scope: { files: ['core/util.ts'] }, depth: 0,
    })
    assert.notEqual(assigned.isError, true, assigned.text)
    work[agent] = assigned.json().id
    assert.deepEqual(assigned.json().context.modules, ['core'])
  }
  return work
}

test('assigned work delivers a catalog of the mind map, not the whole map', async () => {
  const root = tmp(CATALOG_PROJECT)
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  await twoSeatsOnCore(c)
  const inbox = await inboxOfSeat(c, CODER)
  const [catalog] = inbox.context.catalogs
  assert.equal(catalog.kind, 'context.catalog')
  assert.equal(catalog.body.goal.title, 'Slugs for every route')
  assert.deepEqual(catalog.body.entries.map(entry => entry.module), ['core'])
  assert.match(inbox.context.holding.core.hash, /^[0-9a-f]{12}$/)
  const index = (await c.call('catalog_index')).json().index
  assert.equal(index.core, inbox.context.holding.core.hash)
  c.close()
})

test('a release rehashes, saves the map, tells the other holder, and drops the entry', async () => {
  const root = tmp(CATALOG_PROJECT)
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  const work = await twoSeatsOnCore(c)
  const oldHash = (await inboxOfSeat(c, PEER)).context.holding.core.hash
  fs.appendFileSync(path.join(root, 'core/util.ts'), 'export const MAX_SLUG = 40\n')
  const released = await c.call('catalog_release', {
    agent: CODER, work: work[CODER], module: 'core',
  })
  assert.notEqual(released.isError, true, released.text)
  assert.deepEqual(released.json().notified, [PEER])
  assert.ok(fs.existsSync(path.join(root, '.devops/mindmap/mindmap.json')))
  assert.equal((await inboxOfSeat(c, CODER)).context.holding.core, undefined)
  const notice = (await inboxOfSeat(c, PEER)).context.updates[0]
  assert.equal(notice.body.old_hash, oldHash)
  assert.notEqual(notice.body.new_hash, oldHash)
  const saved = JSON.parse(fs.readFileSync(path.join(root, '.devops/mindmap/mindmap.json'), 'utf8'))
  const why = 'the map is updated before the notice'
  assert.equal(saved.modules.core.hash, notice.body.new_hash, why)
  const pulled = await c.call('catalog_pull', { agent: PEER, module: 'core' })
  assert.equal(pulled.json().entry.hash, notice.body.new_hash)
  const after = await inboxOfSeat(c, PEER)
  assert.deepEqual(after.context.updates, [])
  assert.equal(after.context.catalogs[0].body.entries[0].hash, notice.body.new_hash)
  fs.appendFileSync(path.join(root, 'core/util.ts'), 'export const MIN_SLUG = 1\n')
  const second = (await c.call('catalog_release', {
    agent: PEER, work: work[PEER], module: 'core',
  })).json()
  assert.equal(second.mapReuse.parsed, 1, 'the second release reuses the saved map')
  assert.ok(second.mapReuse.reused > 0)
  c.close()
})

test('a module outside the work waits for the lead, who keeps the team on course', async () => {
  const root = tmp(CATALOG_PROJECT)
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  const work = await twoSeatsOnCore(c)
  seedLead(root, 'team-1a2b3c', LEAD)
  const opened = await c.call('team_board_open', {
    team: 'team-1a2b3c', caller: LEAD,
    members: [{ agent: LEAD, roles: ['manager'] }, { agent: CODER, roles: ['coder'] }],
  })
  assert.notEqual(opened.isError, true, opened.text)
  const asked = (await c.call('catalog_request', {
    agent: CODER, work: work[CODER], module: 'web',
  })).json()
  assert.equal(asked.granted, false)
  const view = (await c.call('needs_attention', { team: 'team-1a2b3c', caller: LEAD })).json()
  assert.equal(view.catalogRequests[0].module, 'web')
  const byCoder = await c.call('catalog_decide', {
    team: 'team-1a2b3c', caller: CODER, id: asked.request, approve: true,
  })
  assert.equal(byCoder.isError, true)
  const approved = await c.call('catalog_decide', {
    team: 'team-1a2b3c', caller: LEAD, id: asked.request, approve: true,
  })
  assert.equal(approved.json().state, 'approved')
  assert.ok((await inboxOfSeat(c, CODER)).context.holding.web)
  c.close()
})

const BOARD = path.join('devops-skill', 'thoughts', 'non-final', 'board.json')

/** The seat joins its team's own board, opened by the team lead the allocation names. */
async function registerSeat(c, { team, lead, seat, role }) {
  const members = [{ agent: lead, roles: ['manager'] }, { agent: seat, roles: [role] }]
  const opened = await c.call('team_board_open', { team, caller: lead, members })
  assert.notEqual(opened.isError, true, opened.text)
}

/** The allocation names `lead` as the lead of `team`, as a spun-up sprint would. */
function seedLead(root, team, lead) {
  const file = path.join(root, BOARD)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const board = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
  const teams = [...(board.allocations?.['sprint-0000a1']?.teams ?? []), { team, lead, goals: [] }]
  board.allocations = { ...board.allocations, 'sprint-0000a1': { teams } }
  fs.writeFileSync(file, JSON.stringify(board))
}

function seedGoal(root, goal) {
  const file = path.join(root, BOARD)
  const board = JSON.parse(fs.readFileSync(file, 'utf8'))
  board.goals = { ...board.goals, [goal]: { title: 'Lint gate', state: 'ready', history: [] } }
  fs.writeFileSync(file, JSON.stringify(board))
}

function seedMember(root, team, agent) {
  const file = path.join(root, BOARD)
  const board = JSON.parse(fs.readFileSync(file, 'utf8'))
  board.assignments = {
    ...board.assignments,
    'work-0000aa': { goal: 'goal-3c9e41', job: 'coder', agent, team, state: 'accepted' },
  }
  fs.writeFileSync(file, JSON.stringify(board))
}

/** Adds the coder's side-branch hand-off and the BA's two signatures to the board on disk. */
function signTwice(root, goal) {
  const file = path.join(root, BOARD)
  const board = JSON.parse(fs.readFileSync(file, 'utf8'))
  board.handoffs['handoff-0000f1'] = {
    payload: {
      kind: 'coder-to-review', item: 'item-3c9e41', goal, signed_by: CODER,
      from: { job: 'coder', agent: CODER, team: 'team-1a2b3c' },
      to: { job: 'reviewer', agent: 'agent-0e0e0e', team: 'team-2b3c4d' },
      reason: 'ready for review', blame: null, created: '2026-11-01T00:00:00Z',
      review: REVIEW_FIXTURE,
      artifacts: {
        branch: 'side/core', commit: 'c'.repeat(40), tree: 'd'.repeat(40), files: ['core/util.ts'],
      },
    },
    state: 'done',
  }
  board.goals[goal].signoffs = [
    { step: 'ba', by: 'agent-0d0d0d', at: '2026-11-04T00:00:00Z' },
    { step: 'ba_final', by: 'agent-0d0d0d', at: '2026-11-05T00:00:00Z' },
  ]
  fs.writeFileSync(file, JSON.stringify(board))
}

test('the BA\'s second signature finalizes the item: map first, then the notice', async () => {
  const root = tmp(CATALOG_PROJECT)
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    await c.call('board_add_goal', { goal: 'goal-3c9e41', title: 'Slugs for every route' })
    await c.call('board_add_goal', { goal: 'goal-4d5e6f', title: 'Route titles' })
    for (const [agent, goal] of [[CODER, 'goal-3c9e41'], [PEER, 'goal-4d5e6f']]) {
      await c.call('work_assign', {
        goal, job: 'coder', agent, team: 'team-1a2b3c', description: 'Slugs',
        scope: { modules: ['core'] }, depth: 0,
      })
    }
    const early = await c.call('catalog_finalize', { goal: 'goal-3c9e41' })
    assert.equal(early.isError, true)
    assert.match(early.text, /not final/)
    signTwice(root, 'goal-3c9e41')
    fs.appendFileSync(path.join(root, 'core/util.ts'), 'export const MAX_SLUG = 40\n')
    const final = await c.call('catalog_finalize', { goal: 'goal-3c9e41' })
    assert.notEqual(final.isError, true, final.text)
    assert.deepEqual(final.json().files, ['core/util.ts'])
    assert.deepEqual(final.json().notified, { core: [PEER] })
    const mapFile = path.join(root, '.devops/mindmap/mindmap.json')
    const saved = JSON.parse(fs.readFileSync(mapFile, 'utf8'))
    const notice = (await inboxOfSeat(c, PEER)).context.updates[0]
    assert.equal(notice.body.goal, 'goal-3c9e41')
    assert.equal(saved.modules.core.hash, notice.body.new_hash)
    assert.equal((await inboxOfSeat(c, CODER)).context.holding.core, undefined)
    const trail = (await c.call('goal_trail', { goal: 'goal-3c9e41' })).json()
    assert.equal(trail.final, true)
    assert.equal(trail.finalized.modules.core, saved.modules.core.hash)
    const again = (await c.call('catalog_finalize', { goal: 'goal-3c9e41' })).json()
    assert.equal(again.alreadyFinal, true)
  } finally {
    c.close()
  }
})

const AUTOPILOT_BA = 'agent-0d0d0d'

test('autopilot: draft from tasks, the BA steers, then one call allocates every seat', async () => {
  const root = tmp(CATALOG_PROJECT)
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    await c.call('mindmap_build', { save: true })
    const drafted = (await c.call('autopilot_draft', {
      ba: AUTOPILOT_BA, title: 'Sprint 1',
      tasks: [
        { title: 'Make slugify safe' },
        { title: 'Routes and pages', scope: { modules: ['api', 'web'] } },
      ],
    })).json()
    assert.equal(drafted.state, 'steering')
    const spanning = drafted.questions.find(q => q.ask === 'owner')
    assert.ok(spanning, 'the task that spans modules waits for the BA')
    const early = await c.call('autopilot_allocate', { caller: AUTOPILOT_BA })
    assert.equal(early.isError, true)
    const notBa = await c.call('autopilot_steer', {
      caller: CODER, decisions: [{ task: spanning.task, owner: 'api' }],
    })
    assert.equal(notBa.isError, true)
    const steered = (await c.call('autopilot_steer', {
      caller: AUTOPILOT_BA,
      decisions: [{
        task: spanning.task, owner: 'api', objective: 'Routes have slugs', priority: 1,
      }],
    })).json()
    assert.deepEqual(steered.questions, [])
    const allocated = await c.call('autopilot_allocate', { caller: AUTOPILOT_BA })
    assert.notEqual(allocated.isError, true, allocated.text)
    const { launch, catalogs } = allocated.json()
    assert.equal(catalogs, 2, 'each piece of work gets its catalog')
    const leads = launch.seats.filter(seat => seat.roles.includes('manager'))
    const apiLead = leads.find(seat => seat.module === 'api')
    const inbox = await inboxOfSeat(c, apiLead.agent)
    assert.equal(inbox.work.length, 1)
    assert.equal(inbox.context.catalogs.length, 1)
    const brief = launch.briefs.find(b => b.lead === apiLead.agent)
    assert.match(brief.goals[0].spec, /Routes have slugs/)
    const team = path.join(root, '.devops', 'teams', `${apiLead.team}.json`)
    assert.ok(fs.existsSync(team), 'the team board is open')
    const status = (await c.call('autopilot_status')).json()
    assert.equal(status.state, 'allocated')
    const again = await c.call('autopilot_allocate', { caller: AUTOPILOT_BA })
    assert.equal(again.isError, true, 'a draft is allocated once')
  } finally {
    c.close()
  }
})

test('autopilot: only Orchestration drafts', async () => {
  const root = tmp(CATALOG_PROJECT)
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root, DEVOPS_SEAT: CODER } })
  try {
    const refused = await c.call('autopilot_draft', { ba: AUTOPILOT_BA, tasks: [{ title: 'x' }] })
    assert.equal(refused.isError, true)
    assert.match(refused.text, /needs orch or ba|only Orchestration/)
  } finally {
    c.close()
  }
})

const ORCHESTRATE_SCRIPT = path.resolve(
  path.dirname(SERVER), '..', 'scripts', 'devops-orchestrate.mjs',
)
const TOKEN_SCRIPT = path.resolve(path.dirname(SERVER), '..', 'scripts', 'devops-token.mjs')

/** Closes the sprint on disk as the last retrospective does, with every planned goal unfinished. */
function closeSprintOnDisk(root, sprint) {
  const file = path.join(root, BOARD)
  const board = JSON.parse(fs.readFileSync(file, 'utf8'))
  const planned = board.allocations[sprint].teams.flatMap(team => team.goals ?? [])
  for (const goal of planned) {
    Object.assign(board.goals[goal], { state: 'backlog', sprint: '' })
    board.goals[goal].history.push({ at: '2026-11-28T00:00:00Z', event: 'returned', from: sprint })
  }
  const closed = { goals: [], status: 'closed', closed: '2026-11-28T00:00:00Z' }
  Object.assign(board.sprints[sprint], closed)
  fs.writeFileSync(file, JSON.stringify(board))
}

test('sprint loop: a closed sprint is reported, the BA signs, the next sprint runs', async () => {
  const root = tmp(CATALOG_PROJECT)
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    await c.call('mindmap_build', { save: true })
    await c.call('autopilot_draft', {
      ba: AUTOPILOT_BA, tasks: [{ title: 'Make slugify safe' }, { title: 'Use pageTitle' }],
    })
    const first = (await c.call('autopilot_allocate', { caller: AUTOPILOT_BA })).json()
    const leads = first.launch.seats.filter(seat => seat.roles.includes('manager'))
    const coreLead = leads.find(seat => seat.module === 'core')
    assert.equal((await c.call('loop_status')).json().state, 'running')
    closeSprintOnDisk(root, first.sprint)
    const waiting = (await c.call('loop_advance')).json()
    assert.equal(waiting.reason, 'ba-signature', 'the report waits for the BA')
    const report = (await c.call('loop_status')).json().reports[first.sprint]
    assert.equal(report.unfinished.length, 2)
    const signed = (await c.call('loop_report_sign', {
      caller: AUTOPILOT_BA, sprint: first.sprint, notes: 'vision on track',
    })).json()
    assert.equal(signed.next.action, 'allocated', 'the next sprint starts on its own')
    const second = signed.next
    assert.notEqual(second.sprint, first.sprint)
    const carried = second.launch.seats.find(seat => seat.agent === coreLead.agent)
    assert.ok(carried?.carried, 'the core team keeps its lead')
    const inbox = await inboxOfSeat(c, coreLead.agent)
    assert.equal(inbox.work.length, 1, 'the old work is carried, not doubled')
    const status = (await c.call('loop_status')).json()
    assert.equal(status.sprints.length, 2)
    const words = ['satisfied', 'ship', 'it', '--dest', root]
    const bare = spawnSync('node', [ORCHESTRATE_SCRIPT, ...words])
    assert.equal(bare.status, 2, 'the client\'s word without the person token is refused')
    assert.match(String(bare.stderr), /is the person's/)
    const token = spawnSync('node', [TOKEN_SCRIPT, 'issue', '--word', 'satisfied', '--dest', root],
      { env: { ...process.env, ...hookKeyEnv(root) } })
    assert.equal(token.status, 0, String(token.stderr))
    const ran = spawnSync('node', [ORCHESTRATE_SCRIPT, ...words, '--person-token',
      String(token.stdout).trim()])
    assert.equal(ran.status, 0, String(ran.stderr))
    assert.equal((await c.call('loop_status')).json().state, 'satisfied')
    const held = (await c.call('loop_advance')).json()
    assert.deepEqual([held.action, held.reason], ['wait', 'tasks-open'], 'open work holds the loop')
    const file = path.join(root, BOARD)
    const board = JSON.parse(fs.readFileSync(file, 'utf8'))
    for (const row of Object.values(board.assignments)) row.state = 'done'
    fs.writeFileSync(file, JSON.stringify(board))
    const open = (await c.call('loop_advance')).json()
    assert.deepEqual([open.action, open.reason], ['wait', 'team-open'], 'no goal is signed yet')
    assert.ok(open.teamsOpen.length > 0, 'the open teams are named')
    signGoals(root, allocatedTo(board))
    assert.equal((await c.call('loop_advance')).json().action, 'none')
  } finally {
    c.close()
  }
})

const THOUGHTS = path.join('devops-skill', 'thoughts', 'non-final')
const readThought = (root, name) => fs.readFileSync(path.join(root, THOUGHTS, name), 'utf8')

test('dashboard: files and hashes, vision, and a deadlock raised and forwarded', async () => {
  const root = tmp(CATALOG_PROJECT)
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    await c.call('mindmap_build', { save: true })
    const tasks = [{ title: 'Make slugify safe' }]
    await c.call('autopilot_draft', { ba: AUTOPILOT_BA, tasks })
    const allocated = (await c.call('autopilot_allocate', { caller: AUTOPILOT_BA })).json()
    const dashboard = readThought(root, 'DASHBOARD.md')
    assert.match(dashboard, /## Work items and files/)
    assert.match(dashboard, /\| core\/util\.ts \| [0-9a-f]{12} \|/)
    const leads = allocated.launch.seats.filter(seat => seat.roles.includes('manager'))
    const coreLead = leads.find(seat => seat.module === 'core')
    const saved = JSON.parse(readThought(root, 'board.json'))
    const goal = saved.allocations[allocated.sprint].teams.flatMap(t => t.goals ?? [])[0]
    assert.ok(goal, 'the team has a goal')
    const note = { caller: AUTOPILOT_BA, goal, text: 'Slugs keep unicode', source: 'ba' }
    assert.equal((await c.call('goal_vision', note)).json().notes, 1)
    assert.match(readThought(root, 'DASHBOARD.md'), /Slugs keep unicode/)
    assert.ok(Array.isArray((await c.call('deadlock_scan')).json().stalled))
    const asBa = { caller: AUTOPILOT_BA, goal, reason: 'stuck' }
    assert.equal((await c.call('deadlock_raise', asBa)).isError, true)
    const asLead = { caller: coreLead.agent, goal, reason: 'stuck on tests' }
    const raised = await c.call('deadlock_raise', asLead)
    assert.notEqual(raised.isError, true, raised.text)
    const boardNow = () => JSON.parse(readThought(root, 'board.json'))
    const id = Object.keys(boardNow().deadlocks)[0]
    const vision = 'Unicode and ASCII both kept'
    const feedback = await c.call('deadlock_resolve', { caller: AUTOPILOT_BA, id, vision })
    assert.notEqual(feedback.isError, true, feedback.text)
    const forwarded = await c.call('deadlock_forward', { caller: coreLead.agent, id })
    assert.notEqual(forwarded.isError, true, forwarded.text)
    assert.equal(boardNow().deadlocks[id].state, 'forwarded')
    assert.match(readThought(root, 'DASHBOARD.md'), /forwarded/)
  } finally {
    c.close()
  }
})


test('thread_resolve and thread_reply through the server: meeting questions and own threads',
  async () => {
    const root = tmp()
    const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
    try {
      const { meetings } = (await c.call('board_spin_up', { dest: root, ...SPIN })).json()
      const lead = 'agent-a1a1a1'
      await holdCapacity(c, root, meetings[0])
      const ask = { openQuestions: ['Is an empty config valid?'], askClient: true }
      const held = await c.call('meeting_hold', {
        dest: root, caller: lead, id: meetings[0].id, minutes: 60, attendees: [lead],
        record: { sprintGoal: 'Empty config parses', goals: ['goal-111111'], ...ask,
          tasks: [{ goal: 'goal-111111', job: 'coder', title: 'Fix it' }] },
      })
      assert.notEqual(held.isError, true, held.text)
      await c.call('board_add_goal', { dest: root, goal: 'goal-222222', title: 'Next' })
      const board = () => JSON.parse(fs.readFileSync(path.join(root, BOARD), 'utf8'))
      const sprint = board().meetings[meetings[0].id].sprint
      const refinement = (await c.call('meeting_schedule', {
        dest: root, caller: lead, sprint, team: 'team-a1a1a1', kind: 'refinement',
      })).json().id
      const refined = await c.call('meeting_hold', {
        dest: root, caller: lead, id: refinement, minutes: 30, attendees: [lead],
        record: { items: [{ goal: 'goal-222222', points: 2, priority: 1 }], ...ask },
      })
      assert.notEqual(refined.isError, true, refined.text)
      const pingOf = id => board().meetings[id].record.ba_ping.thread
      const [planned, groomed] = [pingOf(meetings[0].id), pingOf(refinement)]
      const replied = await c.call('thread_reply', {
        dest: root, thread: groomed, agent: lead, body: 'The BA is busy; client, please.',
      })
      assert.notEqual(replied.isError, true, replied.text)
      const coder = 'agent-0a0a0a'
      await c.call('work_assign', {
        dest: root, goal: 'goal-111111', job: 'coder', agent: coder, team: 'team-a1a1a1',
        description: 'Fix it',
      })
      await c.call('work_accept', { dest: root, id: Object.keys(board().assignments)[0],
        agent: coder })
      const resolve = (thread, agent) => c.call('thread_resolve', { dest: root, thread, agent })
      const refused = await resolve(planned, coder)
      assert.equal(refused.isError, true, 'a coder does not close a meeting question')
      assert.match(refused.text, /only the seat that opened a thread/)
      const closed = await resolve(planned, lead)
      assert.notEqual(closed.isError, true, closed.text)
      assert.equal(board().threads[planned].state, 'resolved')
      personCall(root, 'comment', { thread: groomed, text: 'Valid, keep it.', resolve: true })
      assert.equal(board().threads[groomed].state, 'resolved', 'the client answered and closed')
      const own = await c.call('thread_open', {
        dest: root, goal: 'goal-111111', topic: 'Parser', agent: coder, team: 'team-a1a1a1',
        body: 'Which config file?',
      })
      assert.notEqual(own.isError, true, own.text)
      const mine = own.json().thread
      assert.notEqual((await resolve(mine, coder)).isError, true, 'the opener resolves its own')
      assert.equal(board().threads[mine].state, 'resolved')
    } finally {
      c.close()
    }
  })

const TASK_BOARD = {
  goals: { 'goal-3c9e41': { title: 'Slugs', state: 'in_progress', history: [], priority: 3 } },
  assignments: { 'work-000001': { goal: 'goal-3c9e41', agent: 'agent-0a0a0a', job: 'coder',
    state: 'accepted', team: 'team-1a2b3c' } },
}

test('the blocker, package, retry and passing tools run through the server', async () => {
  const root = tmp({
    'package.json': '{}',
    [path.join('.devops', 'package-requests.json')]: JSON.stringify({ requests: {
      'package-00000a': { id: 'package-00000a', goal: 'goal-3c9e41', work: 'work-000001',
        name: 'zod', by: 'agent-0a0a0a', why: 'validation', state: 'approved' } } }),
    [path.join('devops-skill', 'thoughts', 'non-final', 'board.json')]: JSON.stringify(TASK_BOARD),
  })
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  try {
    const coder = 'agent-0a0a0a'
    const hit = (await c.call('dictionary_lookup', { text: 'I am stuck, a blocker' })).json()
    assert.equal(hit.matches[0].tool, 'blocker_note')
    const plan = (await c.call('package_plan')).json().plan
    assert.deepEqual(plan.map(p => p.command), ['npm install zod'])
    const failed = (await c.call('package_result',
      { caller: 'orchestration', id: 'package-00000a', result: 'failed' })).json()
    assert.match(failed.blocker, /^blocker-/)
    const listed = (await c.call('blockers_list', { caller: coder })).json().blockers
    assert.equal(listed.length, 1)
    assert.notEqual((await c.call('blocker_raise',
      { caller: 'orchestration', team: 'team-1a2b3c' })).isError, true)
    const found = (await c.call('blocker_research',
      { caller: 'orchestration', work: 'work-000001' })).json()
    assert.equal(typeof found.none, 'boolean')
    const cleared = await c.call('blocker_clear', { caller: 'orchestration', work: 'work-000001',
      how: 'solved' })
    assert.equal(cleared.json().cleared, true)
    const syn = await c.call('pass_send', { caller: coder, work: 'work-000001', kind: 'syn',
      ids: ['goal-3c9e41'] })
    assert.notEqual(syn.isError, true, syn.text)
    const bad = await c.call('pass_send', { caller: coder, work: 'work-000001', kind: 'ack',
      ids: [coder] })
    assert.equal(bad.isError, true)
    for (let i = 1; i <= 3; i += 1) {
      assert.equal((await c.call('retry_step', { caller: 'orchestration', step: 's' }))
        .json().attempt, i)
    }
    assert.equal((await c.call('retry_step', { caller: 'orchestration', step: 's' }))
      .json().stopped, true)
  } finally {
    c.close()
  }
})

test('the server follows the protocol: versions, results, hints and briefs', async t => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root } })
  t.after(() => c.close())
  const info = { name: 't', version: '0' }
  const init = await c.rpc('initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: info })
  assert.equal(init.result.protocolVersion, '2025-11-25')
  const child = await c.rpc('tools/list', {})
  const tools = child.result.tools
  assert.ok(tools.every(tool => typeof tool.annotations?.openWorldHint === 'boolean'))
  assert.ok(tools.every(tool => tool.annotations.readOnlyHint === true
    || typeof tool.annotations.destructiveHint === 'boolean'))
  const hint = name => tools.find(tool => tool.name === name).annotations
  assert.equal(hint('blocker_clear').destructiveHint, true)
  assert.equal(hint('config_set').destructiveHint, true)
  const list = await c.call('list_languages')
  assert.ok(Array.isArray(list.response.result.structuredContent.items), 'a list is wrapped')
  const one = await c.call('status')
  assert.equal(typeof one.response.result.structuredContent, 'object')
  assert.ok(tools.every(tool => tool.outputSchema?.type === 'object'), 'each has an output schema')
  const schema = tools.find(tool => tool.name === 'status').outputSchema
  assert.ok(Object.keys(schema.properties).length > 0, 'the status result keys are named')
  for (const key of Object.keys(one.response.result.structuredContent)) {
    assert.ok(schema.properties[key] !== undefined, `status returns ${key}, which is in its schema`)
  }
  await c.call('board_add_goal', { goal: 'goal-3c9e41', title: 'Lint gate' })
  const work = { goal: 'goal-3c9e41', job: 'coder', agent: 'agent-0a0a0a', team: 'team-1a2b3c',
    description: 'Fix the parser' }
  const bad = await c.call('work_assign', { ...work, brief: { objective: 'Parse it' } })
  assert.equal(bad.isError, true)
  const brief = { objective: 'Parse it', output: 'A commit SHA', boundaries: 'No new packages' }
  const made = await c.call('work_assign', { ...work, brief })
  assert.equal(made.isError, false)
  const file = path.join(root, 'devops-skill', 'thoughts', 'non-final', 'board.json')
  const board = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.deepEqual(board.assignments[made.json().id].brief, brief)
  assert.equal(c.notes.filter(note => note.stray).length, 0)
  c.close()
})

test('a result that breaks its tool format is named by key; lists and text are wrapped', () => {
  assert.equal(outputProblem('loop_status', { state: 'running', sprints: [] }), undefined)
  assert.equal(outputProblem('loop_status', { state: null }), undefined, 'a key may be null')
  assert.match(outputProblem('loop_status', { state: 'running', sprints: 'none' }),
    /loop_status: result sprints must be an array/)
  assert.match(outputProblem('loop_status', { state: ['running'] }), /state must be a string/)
  assert.equal(outputProblem('no_such_tool', { any: 1 }), undefined)
  assert.deepEqual(structured(['a']), { items: ['a'] })
  assert.deepEqual(structured('plain'), { text: 'plain' })
  assert.deepEqual(structured({ kept: true }), { kept: true })
  assert.deepEqual(outputSchemaOf('no_such_tool'), { type: 'object' })
  const kinds = outputSchemaOf('loop_status').properties
  assert.deepEqual(kinds.sprints, { type: ['array', 'null'] })
  assert.deepEqual(kinds.state, { type: ['string', 'number', 'boolean', 'null'] })
})

test('a notification is never answered, and tool calls are rate limited', async t => {
  const root = tmp()
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root, DEVOPS_MCP_RATE: '2' } })
  t.after(() => c.close())
  const { stdin } = c.child
  stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'ping' })}\n`)
  stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'no/such' })}\n`)
  assert.equal((await c.call('status')).isError, false)
  assert.equal((await c.call('status')).isError, false)
  const third = await c.call('status')
  assert.equal(third.isError, true)
  assert.match(third.text, /rate limit: 2 tool calls a minute/)
  assert.equal(c.notes.filter(note => note.stray).length, 0)
  c.close()
})

test('S-70: a later board_create_sprint appears in loop_status.team', async () => {
  const root = tmp(CATALOG_PROJECT)
  const c = await client({ env: { DEVOPS_MCP_ROOTS: root, DEVOPS_AGENT_TEAMS: '1' } })
  try {
    await c.call('mindmap_build', { save: true })
    await c.call('autopilot_draft', {
      ba: AUTOPILOT_BA, tasks: [{ title: 'Make slugify safe' }, { title: 'Use pageTitle' }],
    })
    const first = (await c.call('autopilot_allocate', { caller: AUTOPILOT_BA })).json()
    const before = (await c.call('loop_status')).json()
    assert.equal(before.team.sprint, first.sprint)
    const opened = (await c.call('board_create_sprint', { name: 'S2' })).json()
    const after = (await c.call('loop_status')).json()
    assert.ok(after.sprints.includes(opened.id))
    assert.equal(after.sprints.at(-1), opened.id)
    assert.equal(after.team.sprint, opened.id)
  } finally {
    c.close()
  }
})
