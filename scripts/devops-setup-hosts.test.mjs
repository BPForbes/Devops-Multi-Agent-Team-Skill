import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { tempDir } from './devops-test-tmp.mjs'
import { connectClients, hostFolders, initProject, install, status } from './devops-setup.mjs'

/** Keeps the plugin settings of this machine's user out of the tests. */
process.env.CLAUDE_CONFIG_DIR = tempDir('dmat-claude-')

const SETTINGS = '.claude/settings.local.json'
const TEAMS = 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS'
const BLOCK_BYTES = 8192
const WHO = ['-c', 'user.name=t', '-c', 'user.email=t@t']

/** A temporary project holding `files`, committed when `commit` is set. */
function project(files = {}, { commit = false } = {}) {
  const dir = tempDir('dmat-hosts-')
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  if (commit) {
    // Forced: a machine-wide git ignore may name .claude/settings.local.json.
    execFileSync('git', ['add', '-A', '-f'], { cwd: dir })
    execFileSync('git', [...WHO, 'commit', '-q', '-m', 'init'], { cwd: dir })
  }
  return dir
}

const has = (dir, rel) => fs.existsSync(path.join(dir, rel))
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8')
const settingsOf = dir => JSON.parse(read(dir, SETTINGS))

test('the targets name their host folders; both keeps Claude Code and Cursor', () => {
  const dir = project({ '.codex/config.toml': '' })
  assert.deepEqual(hostFolders(dir, 'auto'), ['.codex'])
  assert.deepEqual(hostFolders(dir, 'both'), ['.cursor', '.claude'])
  assert.deepEqual(hostFolders(dir, 'all'), ['.cursor', '.claude', '.codex'])
  assert.equal(hostFolders(dir, 'emacs'), undefined)
  assert.throws(() => install({ dest: dir, target: 'emacs' }), /--target must be one of/)
})

test('claude writes the agents and turns agent teams on, keeping existing settings', () => {
  const dir = project({ [SETTINGS]: '{"permissions":{"allow":["Bash(ls)"]},"env":{"A":"b"}}' })
  install({ dest: dir, target: 'claude', copy: true, kit: false })
  assert.match(read(dir, '.claude/agents/devops-quality-engineer.md'), /^role: qa$/m)
  const settings = settingsOf(dir)
  assert.deepEqual(settings.permissions, { allow: ['Bash(ls)'] })
  assert.deepEqual(settings.env, { A: 'b', [TEAMS]: '1' })
  assert.equal(has(dir, '.claude/settings.json'), false)
  assert.equal(has(dir, '.codex'), false)
  assert.equal(status(dir).agentTeams, true)
})

test('cursor writes Cursor agents and no Claude settings', () => {
  const dir = project()
  install({ dest: dir, target: 'cursor', copy: true, kit: false })
  const coder = read(dir, '.cursor/agents/devops-coder.md')
  assert.match(coder, /^name: devops-coder\ndescription: >-\n/m)
  assert.match(coder, /^model: inherit\nis_background: true\n---\n/m)
  assert.doesNotMatch(coder, /^role:/m)
  assert.equal(has(dir, SETTINGS), false)
})

test('cursor writes hooks that call the existing gate, effort and push-gate scripts', () => {
  const dir = project()
  install({ dest: dir, target: 'cursor', copy: true, kit: false })
  const hooks = JSON.parse(read(dir, '.cursor/hooks.json'))
  assert.equal(hooks.version, 1)
  assert.match(hooks.hooks.stop[0].command, /devops-effort\.mjs hook$/)
  assert.match(hooks.hooks.subagentStop[0].command, /devops-effort\.mjs hook$/)
  assert.match(hooks.hooks.subagentStart[0].command, /devops-team-gate\.mjs TaskCreated$/)
  assert.match(hooks.hooks.beforeShellExecution[0].command, /devops-push-gate\.mjs hook$/)
  assert.match(read(dir, '.cursor/hooks/pre-push'), /devops-push-gate\.mjs pre-push/)
  assert.equal(has(dir, '.cursor/skills/devops-multi-agent-team/SKILL.md'), true)
  assert.equal(has(dir, '.cursor/commands/goal.md'), true)
  assert.equal(has(dir, '.cursor/rules/comments.mdc'), true)
})

test('a custom Cursor hook file stays visible to git', () => {
  const dir = project()
  install({ dest: dir, target: 'cursor', kit: false })
  fs.writeFileSync(path.join(dir, '.cursor/hooks.json'), '{"version":1,"hooks":{}}\n')
  install({ dest: dir, target: 'cursor', kit: false })
  const exclude = fs.readFileSync(path.join(dir, '.git/info/exclude'), 'utf8')
  assert.doesNotMatch(exclude, /\.cursor\/hooks\.json/)
  const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], {
    cwd: dir, encoding: 'utf8',
  })
  assert.match(status.stdout, /\.cursor\/hooks\.json/)
})

test('codex writes TOML agents and one team block in AGENTS.md, kept on a rerun', () => {
  const dir = project({ 'AGENTS.md': '# Project\n\nOwn notes.\n' })
  install({ dest: dir, target: 'codex', kit: false })
  const toml = read(dir, '.codex/agents/devops-cleaner.toml')
  assert.match(toml, /^name = "devops-cleaner"$/m)
  assert.match(toml, /^developer_instructions = '''$/m)
  assert.match(toml, /devops-skill\/kit\/skills\/devops-multi-agent-team\/references\//)
  install({ dest: dir, target: 'codex', kit: false })
  const agents = read(dir, 'AGENTS.md')
  assert.ok(agents.startsWith('# Project\n\nOwn notes.\n\n<!-- devops-team:begin -->'))
  assert.equal(agents.split('<!-- devops-team:begin -->').length, 2)
  const block = agents.slice(agents.indexOf('<!-- devops-team:begin -->'))
  assert.ok(Buffer.byteLength(block) <= BLOCK_BYTES, `${Buffer.byteLength(block)} bytes`)
  assert.equal(has(dir, '.claude'), false)
  assert.equal(has(dir, '.cursor'), false)
})

test('all writes every host; a plugin install adds only the teams flag to .devops/', () => {
  const dir = project()
  install({ dest: dir, target: 'all', copy: true, kit: false })
  for (const rel of ['.claude/agents/devops-coder.md', '.cursor/agents/devops-coder.md',
    '.codex/agents/devops-coder.toml', 'AGENTS.md', SETTINGS]) assert.ok(has(dir, rel), rel)
  const plugin = project()
  initProject({ dest: plugin, plugin: true })
  assert.equal(settingsOf(plugin).env[TEAMS], '1')
  assert.equal(has(plugin, '.claude/agents'), false)
})

test('a tracked settings.local.json, AGENTS.md or config.toml is never changed', () => {
  const files = {
    [SETTINGS]: '{"env":{"A":"b"}}\n',
    'AGENTS.md': '# Mine\n',
    '.codex/config.toml': 'model = "x"\n',
  }
  const dir = project(files, { commit: true })
  const report = install({ dest: dir, target: 'all', kit: false })
  const codex = connectClients({ dest: dir, clients: 'codex' })
  for (const [rel, text] of Object.entries(files)) assert.equal(read(dir, rel), text, rel)
  assert.ok(report.warnings.some(w => w.startsWith(SETTINGS)))
  assert.ok(report.warnings.some(w => w.startsWith('AGENTS.md')))
  assert.match(codex.skipped[0], /config\.toml: git tracks it/)
  assert.match(codex.commands[0], /~\/\.codex\/config\.toml:\n\[mcp_servers\.[^\n]+\]\ncommand = /)
  const changed = spawnSync('git', ['diff', '--name-only'], { cwd: dir, encoding: 'utf8' })
  assert.equal(changed.stdout, '')
})

test('codex connect appends the server once and keeps the rest of config.toml', () => {
  const dir = project({ '.codex/config.toml': 'model = "x"\n' })
  connectClients({ dest: dir, clients: 'codex', npx: true })
  const again = connectClients({ dest: dir, clients: 'codex', npx: true })
  const text = read(dir, '.codex/config.toml')
  assert.ok(text.startsWith('model = "x"\n\n[mcp_servers.devops-multi-agent-team]\n'))
  assert.match(text, /^command = "npx"$/m)
  assert.match(text, /DEVOPS_AGENT_TEAMS = "1"/)
  assert.equal(text.split('[mcp_servers.').length, 2)
  assert.equal(again.kept.length, 1)
})

test('codex connect reads the server from the TOML structure, not from comments', () => {
  const commented = project({ '.codex/config.toml': '# [mcp_servers.devops-multi-agent-team]\n' })
  const added = connectClients({ dest: commented, clients: 'codex', npx: true })
  assert.equal(added.kept.length, 0, 'a commented example is not an entry')
  const spaced = project({
    '.codex/config.toml': '[ mcp_servers . devops-multi-agent-team ]\ncommand = "x"\n',
  })
  assert.equal(connectClients({ dest: spaced, clients: 'codex', npx: true }).kept.length, 1)
  const keyed = project({
    '.codex/config.toml': '[mcp_servers]\n"devops-multi-agent-team" = { command = "x" } # mine\n',
  })
  assert.equal(connectClients({ dest: keyed, clients: 'codex', npx: true }).kept.length, 1)
})

test('a settings file that setEnv refuses is a warning, not a replaced file', () => {
  const dir = project({ [SETTINGS]: '{"env":{"N":1}}\n' })
  const report = install({ dest: dir, target: 'claude', kit: false })
  assert.ok(report.warnings.some(w => w.startsWith('agent teams not turned on')))
  assert.ok(!report.replaced.some(f => f.endsWith('settings.local.json')))
})
