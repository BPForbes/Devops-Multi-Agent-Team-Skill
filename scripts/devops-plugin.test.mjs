import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { PLUGIN_ID, setPluginEnabled, showSettings } from './devops-claude-settings.mjs'
import { connectClients, initProject, install, status } from './devops-setup.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SETUP = path.join(PACKAGE, 'scripts/devops-setup.mjs')
const KIT = 'devops-skill/kit'
const LOCAL = '.claude/settings.local.json'
const SERVER = 'devops-multi-agent-team'
const COPIED = ['skills', 'agents', 'commands']
const USER_SETTINGS = path.join(tempDir('dmat-claude-'), 'settings.json')
const EXECUTABLE = 0o755

/** Keeps the plugin settings of this machine's user out of the tests. */
process.env.CLAUDE_CONFIG_DIR = path.dirname(USER_SETTINGS)

function put(dir, rel, value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), text)
}

function project(files = {}) {
  const dir = tempDir('dmat-plugin-', { real: true })
  for (const [rel, text] of Object.entries(files)) put(dir, rel, text)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  return dir
}

const has = (dir, rel) => fs.existsSync(path.join(dir, rel))
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8')
const json = (dir, rel) => JSON.parse(read(dir, rel))
const kitPluginId = dir => `${SERVER}@${json(dir, `${KIT}/.claude-plugin/marketplace.json`).name}`
const filesBelow = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name))

test('a default install copies no skills, agents or commands for Claude Code and Cursor', () => {
  const dir = project()
  const { installed, connected } = initProject({ dest: dir, target: 'both' })
  for (const host of ['.claude', '.cursor']) {
    for (const folder of COPIED) assert.equal(has(dir, `${host}/${folder}`), false, folder)
  }
  for (const rel of ['.claude/rules/comments.md', LOCAL, '.cursor/rules/comments.mdc',
    '.cursor/hooks.json', '.cursor/hooks/pre-push', '.cursor/mcp.json']) {
    assert.ok(has(dir, rel), rel)
  }
  assert.equal(has(dir, '.mcp.json'), false, 'the plugin brings the server')
  assert.match(connected.skipped.join(), /plugin provides the MCP server/)
  const [command] = installed.commands
  const steps = [`cd ${dir}`, `claude plugin marketplace add ${dir}/${KIT} --scope local`,
    `claude plugin install ${kitPluginId(dir)} --scope local`]
  assert.equal(command, steps.join(' && '))
  assert.ok(installed.warnings.some(w => /also runs its hooks.*\/devops gates off/.test(w)))
  const left = execFileSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' })
  assert.equal(left, '')
})

test('the kit is a plugin for both hosts, with script paths that hold in the project', () => {
  const dir = project()
  install({ dest: dir, target: 'both' })
  const kit = path.join(dir, KIT)
  const cursor = json(kit, '.cursor-plugin/plugin.json')
  for (const folder of COPIED) assert.ok(has(kit, cursor[folder]), folder)
  assert.deepEqual([cursor.rules, cursor.hooks.hooks], [[], {}], 'not the Claude Code files')
  assert.equal(cursor.mcpServers, undefined, '.cursor/mcp.json starts the server')
  for (const rel of ['.claude-plugin/plugin.json', 'hooks/hooks.json', 'hooks/register.ts',
    'types/index.d.ts']) assert.ok(has(kit, rel), rel)
  assert.equal(has(kit, 'hooks/register.test.ts'), false)
  assert.equal(has(kit, '.mcp.json'), false)
  const prompts = COPIED.flatMap(folder => filesBelow(path.join(kit, folder)))
  assert.ok(prompts.length > COPIED.length)
  for (const file of prompts) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /[`\s]scripts\/devops-/, file)
  }
})

test('each project gets its own marketplace name, so projects do not share a kit', () => {
  const [one, two] = [project(), project()]
  for (const dir of [one, two]) install({ dest: dir, target: 'claude' })
  assert.notEqual(kitPluginId(one), kitPluginId(two))
  const again = install({ dest: one, target: 'claude' })
  assert.equal(again.kit.changed, 0, 'a second run changes nothing in the kit')
})

test('the workspaceOpen hook prints the plugin folder, whatever it reads', () => {
  const dir = project()
  install({ dest: dir, target: 'cursor' })
  const [{ command }] = json(dir, '.cursor/hooks.json').hooks.workspaceOpen
  for (const input of [JSON.stringify({ workspace_roots: [dir] }), 'not json', '']) {
    const ran = spawnSync('sh', ['-c', command], { cwd: dir, input, encoding: 'utf8' })
    assert.equal(ran.status, 0, ran.stderr)
    assert.deepEqual(JSON.parse(ran.stdout), { pluginPaths: [path.join(dir, KIT)] })
  }
  const [own] = json(PACKAGE, '.cursor/hooks.json').hooks.workspaceOpen
  const ran = spawnSync('sh', ['-c', own.command], { cwd: PACKAGE, encoding: 'utf8' })
  assert.deepEqual(JSON.parse(ran.stdout), { pluginPaths: [fs.realpathSync(PACKAGE)] })
  fs.rmSync(path.join(dir, KIT, '.cursor-plugin'), { recursive: true })
  const none = spawnSync('sh', ['-c', command], { cwd: dir, encoding: 'utf8' })
  assert.equal(none.stdout.trim(), '{}', 'no manifest, nothing to load')
})

test('the push hook fails closed in both install forms', () => {
  for (const copy of [false, true]) {
    const dir = project()
    install({ dest: dir, target: 'cursor', copy, kit: false })
    const { hooks } = json(dir, '.cursor/hooks.json')
    assert.equal(hooks.beforeShellExecution[0].failClosed, true)
    assert.equal(hooks.workspaceOpen === undefined, copy, 'copies are not loaded twice')
  }
})

test('--copy renames the commands that would replace a Claude Code built-in', () => {
  const dir = project()
  const { installed } = initProject({ dest: dir, target: 'both', copy: true })
  for (const name of ['config', 'goal', 'code-review']) {
    assert.equal(has(dir, `.claude/commands/${name}.md`), false, name)
    const command = read(dir, `.claude/commands/devops-${name}.md`)
    assert.ok(command.includes(`\nname: devops-${name}\n`), name)
    assert.ok(has(dir, `.cursor/commands/${name}.md`), name)
  }
  const reviewer = read(dir, '.claude/agents/devops-reviewer.md')
  assert.match(reviewer, /`\/devops-goal` · `\/devops-code-review`/)
  assert.match(read(dir, '.cursor/agents/devops-reviewer.md'), /`\/goal` · `\/code-review`/)
  assert.ok(has(dir, '.mcp.json'))
  assert.deepEqual(installed.commands, [])
})

test('a default install over full copies removes nothing and names what may go', () => {
  const dir = project()
  install({ dest: dir, target: 'both', copy: true })
  const edited = '.claude/agents/devops-coder.md'
  fs.appendFileSync(path.join(dir, edited), 'mine\n')
  put(dir, '.cursor/skills/devops-cleanup/mine.md', 'mine\n')
  const before = filesBelow(dir).length
  const report = install({ dest: dir, target: 'both' })
  assert.equal(filesBelow(dir).length, before)
  assert.ok(json(dir, '.cursor/hooks.json').hooks.workspaceOpen, 'our own hook file is updated')
  assert.ok(report.warnings.some(w => w.startsWith('.claude: 1 file(s)') && w.includes(edited)))
  const removals = report.warnings.map(w => /(rm -r -- .*)$/.exec(w)?.[1]).filter(Boolean)
  assert.equal(removals.length, 2)
  for (const command of removals) execFileSync('sh', ['-c', command], { cwd: dir })
  const left = ['.claude', '.cursor'].flatMap(host => COPIED.map(f => path.join(dir, host, f)))
    .filter(folder => fs.existsSync(folder)).flatMap(filesBelow).map(f => path.relative(dir, f))
  assert.deepEqual(left.sort(), [edited, '.cursor/skills/devops-cleanup/mine.md'])
})

test('a Cursor hooks file of the project\'s own is kept, with the entry to add', () => {
  const own = '{"version":1,"hooks":{}}\n'
  const dir = project({ '.cursor/hooks.json': own })
  const report = install({ dest: dir, target: 'cursor', kit: false })
  assert.equal(read(dir, '.cursor/hooks.json'), own)
  const entry = /is your own.*"workspaceOpen": \[.*devops-plugin-dir/
  assert.ok(report.warnings.some(w => entry.test(w)))
})

test('a plugin that is already on is not added again, and its server is not doubled', t => {
  t.after(() => fs.rmSync(USER_SETTINGS, { force: true }))
  fs.writeFileSync(USER_SETTINGS, JSON.stringify({ enabledPlugins: { [PLUGIN_ID]: true } }))
  const dir = project({ '.mcp.json': { mcpServers: { [SERVER]: { command: 'node' } } } })
  const { installed, connected } = initProject({ dest: dir, target: 'claude' })
  assert.deepEqual(installed.commands, [])
  assert.ok(connected.warnings.some(w => /would run two/.test(w)))
  assert.equal(status(dir).installs.claude, 'plugin')
  const copied = install({ dest: dir, target: 'claude', copy: true, kit: false })
  assert.ok(copied.warnings.some(w => /loads twice/.test(w)))
  put(dir, LOCAL, { enabledPlugins: { [PLUGIN_ID]: false } })
  assert.equal(status(dir).installs.claude, 'copy', 'local settings win over user settings')
})

test('status tells a plugin install, one still to turn on, copies and none apart', () => {
  const dir = project()
  assert.deepEqual(status(dir).installs, { claude: 'none', cursor: 'none' })
  install({ dest: dir, target: 'both' })
  assert.deepEqual(status(dir).installs, { claude: 'plugin-off', cursor: 'plugin' })
  assert.deepEqual([status(dir).claude, status(dir).cursor], [false, true])
  put(dir, LOCAL, { enabledPlugins: { [`${SERVER}@${SERVER}-00000000`]: true } })
  assert.equal(status(dir).claude, false, 'another project\'s kit does not count')
  put(dir, LOCAL, { enabledPlugins: { [kitPluginId(dir)]: true } })
  assert.equal(status(dir).claude, true)
  const copied = project()
  install({ dest: copied, target: 'both', copy: true })
  assert.deepEqual(status(copied).installs, { claude: 'copy', cursor: 'copy' })
})

test('connect leaves Claude Code to the plugin unless it is named', () => {
  const dir = project()
  install({ dest: dir, target: 'claude' })
  connectClients({ dest: dir })
  assert.equal(has(dir, '.mcp.json'), false)
  connectClients({ dest: dir, clients: 'claude' })
  assert.ok(has(dir, '.mcp.json'))
})

test('turning the plugin off changes the settings file that turned it on', () => {
  const dir = project()
  install({ dest: dir, target: 'claude' })
  const id = kitPluginId(dir)
  put(dir, LOCAL, { enabledPlugins: { [id]: true } })
  const off = setPluginEnabled(dir, { enabled: false, apply: true })
  assert.equal(path.normalize(off.file), path.normalize(LOCAL))
  assert.deepEqual(json(dir, LOCAL).enabledPlugins, { [id]: false })
  assert.equal(has(dir, '.claude/settings.json'), false)
  assert.equal(showSettings(dir).enabled, false)
  assert.equal(status(dir).claude, false)
})

/** Runs `devops-setup setup` with a stand-in host CLI that logs its arguments and folder. */
function runSetup(dir, words, { exit = 0, installed = true } = {}) {
  const bin = tempDir('dmat-bin-')
  const log = path.join(bin, 'log')
  if (installed) {
    const script = `#!/bin/sh\n[ "$1" = --version ] && exit 0\necho "$PWD $*" >> ${log}\n`
      + `[ ${exit} = 0 ] || echo refused >&2\nexit ${exit}\n`
    fs.writeFileSync(path.join(bin, 'claude'), script, { mode: EXECUTABLE })
  }
  const git = path.dirname(execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }))
  const ran = spawnSync(process.execPath, [SETUP, 'setup', ...words, '--dest', dir], {
    encoding: 'utf8', env: { ...process.env, PATH: [bin, git].join(path.delimiter) },
  })
  return { ...ran, log: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] }
}

test('setup claude runs the two plugin commands in the project', () => {
  const dir = project()
  const ran = runSetup(dir, ['claude'])
  assert.equal(ran.status, 0, ran.stderr)
  assert.deepEqual(ran.log, [
    `${dir} plugin marketplace add ${dir}/${KIT} --scope local`,
    `${dir} plugin install ${kitPluginId(dir)} --scope local`,
  ])
  assert.match(ran.stdout, /Claude Code plugin on for this project/)
  assert.match(ran.stdout, /also runs its hooks/)
  assert.doesNotMatch(ran.stdout, /Run yourself/)
})

test('setup prints the plugin commands when they fail or change a tracked file', () => {
  const failed = runSetup(project(), ['claude'], { exit: 1 })
  assert.match(failed.stdout, /is not on yet: "claude plugin marketplace add .*refused/)
  assert.match(failed.stdout, /Run yourself to turn the Claude Code plugin on: cd /)
  const missing = runSetup(project(), ['claude'], { installed: false })
  assert.match(missing.stdout, /claude command is not on PATH/)
  const tracked = project({ [LOCAL]: '{}\n' })
  execFileSync('git', ['add', '-f', LOCAL], { cwd: tracked })
  const kept = runSetup(tracked, ['claude'])
  assert.deepEqual(kept.log, [])
  assert.match(kept.stdout, /git tracks \.claude/)
})

test('setup runs no claude command for a dry run, for copies or for Cursor', () => {
  const dry = project()
  const planned = runSetup(dry, ['claude', '--dry-run'])
  assert.deepEqual(planned.log, [])
  assert.doesNotMatch(planned.stdout, /\.cursor/, 'only the chosen host')
  assert.equal(has(dry, '.claude'), false)
  assert.deepEqual(runSetup(project(), ['claude', '--copy']).log, [])
  const cursor = project()
  assert.deepEqual(runSetup(cursor, ['cursor']).log, [])
  assert.equal(has(cursor, '.claude'), false)
  assert.match(runSetup(cursor, ['emacs']).stderr, /setup takes one of/)
})
