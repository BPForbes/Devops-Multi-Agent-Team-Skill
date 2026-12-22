#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SHOWN_CHARS, mcpClient } from './mcp-stdio-client.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROTOCOL = '2025-06-18'
const SERVER = 'devops-multi-agent-team'
const KIT = 'devops-skill/kit'
const CLI_TIMEOUT_MS = 120000
const DEFAULT_CODE_COLUMNS = 100
const EXPECTED_TOOLS = [
  'detect_project', 'install_devops_team', 'status', 'lint_check', 'lint_commands',
  'config_get', 'config_set', 'comment_audit',
]
const USAGE = [
  'usage: mcp-smoke [--with-claude] [--keep]',
  '  Packs this repository as npm would publish it, installs the package, sets up fresh git',
  '  projects through each install path, and talks to every MCP server over stdio.',
  '  --with-claude also checks the plugin path with the plugin CLI (no API key needed).',
].join('\n')

const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`)
}

const QUIET = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
const run = (command, args, options = {}) => execFileSync(command, args, { ...QUIET, ...options })

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-smoke-')))
/** The settings of this machine's user must not decide what an install writes. */
const CLAUDE_CONFIG_DIR = path.join(scratch, 'claude-config')
process.env.CLAUDE_CONFIG_DIR = CLAUDE_CONFIG_DIR

function gitProject(name) {
  const dir = path.join(scratch, name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'app.py'), 'print("hello")\n')
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n')
  run('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  run('git', ['add', '-A'], { cwd: dir })
  const who = ['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com']
  run('git', [...who, 'commit', '-q', '-m', 'init'], { cwd: dir })
  return dir
}

const STATUS_ARGS = ['status', '--porcelain', '--untracked-files=all']
const gitStatus = dir => run('git', STATUS_ARGS, { cwd: dir })
const gitClean = dir => gitStatus(dir).trim() === ''

/** The package as npm would publish it, installed into its own prefix, as a person downloads it. */
function installPackage() {
  const packed = path.join(scratch, 'pack')
  fs.mkdirSync(packed)
  const listed = run('npm', ['pack', '--silent', '--pack-destination', packed], { cwd: REPO })
  const name = listed.trim().split('\n').pop()
  const prefix = path.join(scratch, 'prefix')
  run('npm', ['install', '--silent', '--global', '--prefix', prefix, path.join(packed, name)])
  const bin = path.join(prefix, 'bin')
  record('npm pack and install', fs.existsSync(path.join(bin, 'devops-setup')), name)
  return bin
}

async function expectTools(label, client) {
  const listed = (await client.rpc('tools/list', {})).result?.tools?.map(t => t.name) ?? []
  const missing = EXPECTED_TOOLS.filter(name => !listed.includes(name))
  const detail = missing.length > 0 ? `missing ${missing.join(', ')}` : `${listed.length} tools`
  record(`${label}: tools/list`, missing.length === 0, detail)
}

async function projectServerChecks(client, dir) {
  await expectTools('project server', client)
  const status = await client.call('status')
  record('project server: status', status.kit && status.gitignoreOk && status.profile)
  const lineLength = await client.call('config_get', { path: 'defaults.lineLength.code' })
  const isDefault = lineLength.value === DEFAULT_CODE_COLUMNS
  record('project server: config_get', isDefault, `${lineLength.value}`)
  fs.appendFileSync(path.join(dir, 'app.py'), 'x = 7 * width\n')
  run('git', ['add', 'app.py'], { cwd: dir })
  const lint = await client.call('lint_check', { staged: true })
  const magic = lint.findings.some(f => f.rule === 'magic-number')
  record('project server: lint_check denies a magic number', lint.verdict === 'DENY' && magic)
}

const COPIES = ['.claude', '.cursor'].flatMap(host => ['skills', 'agents', 'commands']
  .map(folder => `${host}/${folder}`))
const present = (dir, rels) => rels.filter(rel => fs.existsSync(path.join(dir, rel)))
const readJson = (dir, rel) => JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'))

/** The server as one client's config file in the project starts it. */
async function configuredServer(dir, rel) {
  const { args } = readJson(dir, rel).mcpServers[SERVER]
  const root = /\$\{(?:CLAUDE_PROJECT_DIR:-\.|workspaceFolder)\}/
  const inProject = args.map(a => a.replace(root, dir))
  const env = { CLAUDE_CONFIG_DIR, CLAUDE_PROJECT_DIR: dir, DEVOPS_MCP_ROOTS: dir }
  return mcpClient('node', inProject, env)
}

/** Path 1: `devops-setup init` from the installed package, then the project's own copy of the server. */
async function projectInstall(bin) {
  const dir = gitProject('project-install')
  const report = JSON.parse(run(path.join(bin, 'devops-setup'), ['init', '--dest', dir, '--json']))
  record('init: tools copied into the project', (report.installed.kit?.files ?? 0) > 0)
  record('init: git status stays clean', gitClean(dir))
  const copies = present(dir, [...COPIES, '.mcp.json'])
  record('init: no copies, no second server', copies.length === 0, copies.join(', '))
  const [{ command }] = readJson(dir, '.cursor/hooks.json').hooks.workspaceOpen
  const answer = JSON.parse(run('sh', ['-c', command], { cwd: dir }))
  record('init: the Cursor hook names the kit', answer.pluginPaths?.[0] === path.join(dir, KIT))
  const client = await configuredServer(dir, '.cursor/mcp.json')
  try {
    await projectServerChecks(client, dir)
  } finally {
    client.close()
  }
}

/** Path 1b: the same with --copy, which writes the full folders and .mcp.json. */
async function copyInstall(bin) {
  const dir = gitProject('copy-install')
  run(path.join(bin, 'devops-setup'), ['init', '--copy', '--dest', dir, '--json'])
  record('init --copy: full folders', present(dir, COPIES).length === COPIES.length)
  record('init --copy: git status stays clean', gitClean(dir))
  const client = await configuredServer(dir, '.mcp.json')
  try {
    await expectTools('copy server', client)
    const { installs } = await client.call('detect_project')
    record('init --copy: detect_project', installs.claude === 'copy' && installs.cursor === 'copy')
  } finally {
    client.close()
  }
}

/** Path 2: setup through chat with the installed package's server, as an assistant calls it. */
async function chatInstall(bin) {
  const dir = gitProject('chat-install')
  const server = path.join(bin, 'devops-multi-agent-team-mcp')
  const client = await mcpClient(server, [], { CLAUDE_CONFIG_DIR, DEVOPS_MCP_ROOTS: dir })
  try {
    const instructions = client.init.result?.instructions ?? ''
    record('package server: initialize', instructions.includes('SETUP SCRIPT'))
    await expectTools('package server', client)
    const detected = await client.call('detect_project')
    record('chat: detect_project', detected.detectedLanguages.includes('python'))
    const plan = await client.call('install_devops_team', { target: 'claude' })
    record('chat: plan writes nothing', plan.dryRun && !fs.existsSync(path.join(dir, '.devops')))
    const done = await client.call('install_devops_team', { target: 'claude', apply: true })
    const status = await client.call('status')
    record('chat: install applied', status.kit && status.profile && status.gitignoreOk)
    const { installs } = await client.call('detect_project')
    const waits = status.claude === false && installs.claude === 'plugin-off'
    record('chat: the plugin commands are reported, not run',
      waits && done.commands.some(c => c.includes('claude plugin install')))
    record('chat: git status stays clean', gitClean(dir))
  } finally {
    client.close()
  }
}

/** Path 3: the plugin supplies skill and server; the project gets .devops/ and the teams flag. */
function pluginInstall(bin) {
  const dir = gitProject('plugin-install')
  run(path.join(bin, 'devops-setup'), ['init', '--plugin', '--dest', dir, '--json'])
  const wrote = present(dir, ['.claude/agents', '.claude/skills', '.cursor', KIT])
  record('plugin mode: only .devops/ and thought folders', wrote.length === 0, wrote.join(', '))
  const local = path.join(dir, '.claude', 'settings.local.json')
  const env = fs.existsSync(local) ? JSON.parse(fs.readFileSync(local, 'utf8')).env : {}
  record('plugin mode: agent teams on', env?.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS === '1')
  record('plugin mode: git status stays clean', gitClean(dir))
  return dir
}

const cli = (args, options = {}) => spawnSync('claude', args, { encoding: 'utf8', ...options })

/**
 * A throwaway home whose only record is that `dir` is trusted. A CLI that
 * starts no server in a folder nobody has trusted (a CI runner's, say) then
 * starts the plugin's, which is what the check is for.
 */
function trustedHome(dir) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'devops-smoke-home-'))
  const projects = { [fs.realpathSync(dir)]: { hasTrustDialogAccepted: true } }
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ projects }))
  return home
}

/** Setup with the real CLI: the kit is loaded once, for this project only. */
function setupChecks(bin) {
  const dir = gitProject('setup-claude')
  const env = { ...process.env, HOME: trustedHome(dir) }
  delete env.CLAUDE_CONFIG_DIR
  const options = { cwd: dir, env, timeout: CLI_TIMEOUT_MS }
  const setup = run(path.join(bin, 'devops-setup'), ['setup', 'claude', '--dest', dir], options)
  record('setup claude: plugin turned on', setup.includes('Claude Code plugin on for this project'))
  const listed = cli(['plugin', 'list'], options).stdout
  record('setup claude: read from the project kit', listed.includes(path.join(dir, KIT)))
  const servers = cli(['mcp', 'list'], options).stdout.split('\n').filter(l => l.includes(SERVER))
  const connects = servers.length === 1 && /Connected/.test(servers[0])
  record('setup claude: one server connects', connects, servers.join(' | '))
  record('setup claude: git status stays clean', gitClean(dir))
}

/** The plugin as the CLI loads it: manifest checks, the mod's tests, and the server it starts. */
function pluginChecks(bin, dir) {
  if (cli(['--version']).status !== 0) {
    return record('plugin CLI', false, 'not installed (npm i -g @anthropic-ai/claude-code)')
  }
  record('plugin validate', cli(['plugin', 'validate', REPO]).status === 0)
  const tests = cli(['plugin', 'test', REPO])
  record('plugin test (the mod)', tests.status === 0, (tests.stdout.match(/\d+ fail/) ?? [''])[0])
  const env = { ...process.env, HOME: trustedHome(dir) }
  delete env.CLAUDE_CONFIG_DIR
  const listed = cli(['--plugin-dir', REPO, 'mcp', 'list'], {
    cwd: dir, env, timeout: CLI_TIMEOUT_MS,
  })
  const line = `${listed.stdout}`.split('\n').find(l => l.includes(SERVER)) ?? ''
  record('plugin MCP server connects', /Connected/.test(line), line.trim().slice(0, SHOWN_CHARS))
  setupChecks(bin)
}

async function main(argv) {
  if (argv.includes('--help')) return console.log(USAGE)
  const bin = installPackage()
  await projectInstall(bin)
  await copyInstall(bin)
  await chatInstall(bin)
  const pluginProject = pluginInstall(bin)
  if (argv.includes('--with-claude')) pluginChecks(bin, pluginProject)
  const failed = results.filter(r => !r.ok)
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed`)
  if (!argv.includes('--keep')) fs.rmSync(scratch, { recursive: true, force: true })
  process.exitCode = failed.length > 0 ? 1 : 0
}

main(process.argv.slice(2)).catch(error => {
  console.error(`mcp-smoke: ${error.message}`)
  process.exitCode = 2
})
