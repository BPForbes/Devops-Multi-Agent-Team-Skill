import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tempDir } from './devops-test-tmp.mjs'
import { connectClients, hostFolders, initProject, install } from './devops-setup.mjs'
import { AUTOPILOT_FILE } from './devops-autopilot.mjs'
import { ghasPlan } from './devops-ghas.mjs'
import {
  SCRIPT_AREA, migrateScriptsModule, moduleMap, moduleOf, reuseSearch,
} from './devops-research.mjs'
import { readDraft, readLedger, migrateLegacyState } from './devops-orchestrate.mjs'
import { parseSemver, tagCreate, tagHistory, tagPlan } from './devops-tags.mjs'

/** Keeps the plugin settings of this machine's user out of the tests. */
process.env.CLAUDE_CONFIG_DIR = tempDir('dmat-claude-')

function project(files) {
  const dir = tempDir('dmat-mod-', { real: true })
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  return dir
}
const git = (dir, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}

test('module map finds modules, languages and imports between them', () => {
  const dir = project({
    'web/src/app.ts': "import { api } from '../../server/client'\n", 'web/package.json': '{}',
    'server/client.ts': 'export const api = 1\n', 'server/main.py': 'from .util import x\n', 'server/util.py': 'x = 1\n',
    'core/lib.c': '#include "../server/shim.h"\n', 'server/shim.h': '',
    'docs/guide.md': '# guide\n', 'node_modules/dep/index.js': '',
  })
  const map = moduleMap(dir)
  const ids = map.modules.map(m => m.id)
  assert.ok(['web', 'server', 'core', 'docs'].every(id => ids.includes(id)))
  assert.ok(!ids.includes('node_modules'))
  const edge = (from, to) => map.edges.find(e => e.from === from && e.to === to)
  assert.ok(edge('web', 'server'), 'TypeScript relative import')
  assert.ok(edge('core', 'server'), 'C include')
  assert.match(map.mermaid, /^graph TD/)
  assert.equal(moduleOf('crates/net/src/lib.rs'), 'crates/net')
})

test('every devops script has one feature area and every area has scripts', () => {
  const scriptsDir = path.dirname(fileURLToPath(import.meta.url))
  const devops = fs.readdirSync(scriptsDir).filter(f => /^devops-.*\.mjs$/.test(f))
  assert.deepEqual(devops.filter(f => !SCRIPT_AREA.has(f)), [], 'scripts with no area')
  const stale = [...SCRIPT_AREA.keys()].filter(f => !devops.includes(f))
  assert.deepEqual(stale, [], 'rows for missing scripts')
  assert.equal(new Set(SCRIPT_AREA.values()).size, 10, 'every area is used')
  assert.equal(moduleOf('scripts/devops-autopilot.mjs'), 'scripts/planning')
  assert.equal(moduleOf('scripts/check-languages.mjs'), 'scripts',
    'non-devops scripts keep the bare module')
})

test('state written under the bare scripts module moves to the area ids once', () => {
  const work = {
    agent: 'agent-a', modules: ['hooks', 'scripts'],
    files: [
      { path: 'scripts/devops-autopilot.mjs', hash: 'h1', module: 'scripts' },
      { path: 'scripts/check-languages.mjs', hash: 'h2', module: 'scripts' },
      { path: 'hooks/hooks.json', hash: 'h3', module: 'hooks' },
    ],
  }
  const holdings = {
    'agent-a': { scripts: { hash: 'x', work: 'work-1' }, hooks: { hash: 'y', work: 'work-1' } },
  }
  const draft = {
    tasks: [
      {
        id: 'task-1', owner: 'scripts',
        scope: { modules: ['scripts'], files: ['scripts/devops-board.mjs'] },
        measure: { owner: 'scripts' },
      },
      { id: 'task-2', owner: 'hooks', scope: { modules: ['hooks'] } },
    ],
    caps: { scripts: 2, hooks: 1 },
    plan: { teams: [{ name: 'A1', module: 'scripts' }] },
  }
  const old = {
    ledger: {
      works: { 'work-1': work },
      holdings,
      notices: { 'agent-a': [{ body: { module: 'scripts' } }, { body: { module: 'hooks' } }] },
    },
    loop: {
      carry: {
        scripts: { team: 'team-1', module: 'scripts' },
        hooks: { team: 'team-2', module: 'hooks' },
      },
    },
    draft,
  }
  const first = migrateScriptsModule(old)
  assert.deepEqual(first.ledger.works['work-1'].modules, ['hooks', 'scripts', 'scripts/planning'])
  const fileModules = first.ledger.works['work-1'].files.map(f => f.module)
  assert.deepEqual(fileModules, ['scripts/planning', 'scripts', 'hooks'])
  assert.deepEqual(Object.keys(first.ledger.holdings['agent-a']), ['hooks'])
  assert.deepEqual(first.ledger.notices['agent-a'], [{ body: { module: 'hooks' } }])
  assert.deepEqual(Object.keys(first.loop.carry), ['hooks'])
  assert.equal(first.draft.tasks[0].owner, null)
  assert.deepEqual(first.draft.tasks[0].scope, {
    modules: ['scripts/board-state'], files: ['scripts/devops-board.mjs'],
  })
  assert.equal('measure' in first.draft.tasks[0], false)
  assert.deepEqual(first.draft.caps, { hooks: 1 })
  assert.deepEqual(first.report.map(r => r.kind),
    ['work', 'holding', 'notice', 'carry', 'task', 'cap', 'team'])
  const second = migrateScriptsModule({
    ledger: first.ledger, loop: first.loop, draft: first.draft,
  })
  assert.deepEqual(second.report, [{ kind: 'team', team: 'A1', action: 'replan' }],
    'only the plan waits for a new draft')
})

test('legacy scripts state is migrated and persisted where saved state is loaded', () => {
  const dir = project({})
  const caps = { scripts: 2, hooks: 1 }
  const draft = { state: 'steering', caps, tasks: [], plan: { teams: [] } }
  fs.mkdirSync(path.join(dir, '.devops'), { recursive: true })
  fs.writeFileSync(path.join(dir, AUTOPILOT_FILE), JSON.stringify(draft))
  const moved = migrateLegacyState(dir, { loop: undefined, draft })
  assert.deepEqual(moved.report, [{ kind: 'cap', module: 'scripts', action: 'dropped' }])
  assert.deepEqual(readDraft(dir).caps, { hooks: 1 })
  assert.deepEqual(readLedger(dir).works, {})
  const again = migrateLegacyState(dir, { loop: undefined, draft: readDraft(dir) })
  assert.deepEqual(again.report, [])
})

test('reuse search finds definitions, docs and variants, skips secrets and redacts values', () => {
  const dir = project({
    'src/parser.ts': 'export function parseHeader(input: string) {}\n// parse header lines\nconst api_key = "abcd1234secret"\n',
    'docs/design.md': 'The header parser reads parse_header output.\n', 'src/use.ts': 'parseHeader(x)\n',
    '.env': 'parse_header=hunter2hunter2\n', 'notes.tex': '\\section{Header parsing}\n',
  })
  const result = reuseSearch(dir, ['parse header', 'api_key'])
  const first = result.results[0]
  assert.ok(first.matches.some(m => m.kind === 'definition' && m.file === 'src/parser.ts'), 'camelCase variant of the term')
  assert.ok(first.matches.some(m => m.kind === 'doc' && m.file === 'docs/design.md'))
  assert.ok(!JSON.stringify(result).includes('hunter2'), '.env is never read')
  assert.ok(!JSON.stringify(result).includes('abcd1234secret'), 'secret-looking values are redacted')
  assert.throws(() => reuseSearch(dir, ['rm -rf /;']), /not searchable/)
  assert.throws(() => reuseSearch(dir, []), /1 to 12/)
})

test('tags: history between releases, warnings, unreleased bump, plan and create', () => {
  const dir = project({ 'src/a.ts': 'a\n' })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 't')
  git(dir, 'config', 'user.email', 't@t')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'feat: first')
  git(dir, 'tag', '-a', 'v1.0.0', '-m', 'one')
  fs.appendFileSync(path.join(dir, 'src/a.ts'), 'b\n')
  git(dir, 'commit', '-qam', 'fix!: break the api')
  git(dir, 'tag', '-a', 'v1.0.1', '-m', 'two')
  fs.writeFileSync(path.join(dir, 'src/b.py'), 'x\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'feat: add b')

  const history = tagHistory(dir)
  assert.equal(history.latest, 'v1.0.1')
  const second = history.releases.find(r => r.name === 'v1.0.1')
  assert.equal(second.step, 'patch')
  assert.equal(second.breaking, 1)
  assert.match(second.warnings.join(), /breaking commit/)
  assert.equal(second.languages.typescript, 1)
  assert.equal(history.unreleased.suggestedBump, 'minor')

  const saved = tagHistory(dir, { save: true })
  assert.ok(fs.existsSync(saved.saved))
  git(dir, 'tag', '-a', 'v1.1.0', '-m', 'three')
  const later = tagHistory(dir, { save: true })
  assert.deepEqual(later.sinceLastSnapshot.newTags, ['v1.1.0'])

  const plan = tagPlan(dir, { bump: 'minor' })
  assert.equal(plan.next, 'v1.2.0')
  assert.match(plan.commands[1], /QA PASS/)
  assert.throws(() => tagPlan(dir, { version: '1.1.0' }), /already exists/)
  assert.throws(() => tagPlan(dir, { version: 'banana' }), /not a semantic version/)

  assert.equal(tagCreate(dir, { version: 'v1.2.0' }).applied, false)
  assert.equal(tagCreate(dir, { version: 'v1.2.0', apply: true }).applied, true)
  assert.ok(git(dir, 'tag', '-l', 'v1.2.0').includes('v1.2.0'))
  assert.throws(() => tagCreate(dir, { version: 'v1.2.0', apply: true }), /already exists/)
  assert.throws(() => tagCreate(dir, { version: 'v1.3.0', ref: '--upload-pack=x' }), /plain ref/)
  assert.deepEqual(parseSemver('v2.0.0-rc.1').pre, 'rc.1')
})

test('ghas plan: files for the detected languages and ecosystems, kept when present, human-only settings', () => {
  const dir = project({ 'api/Api.csproj': '<Project/>', 'api/Program.cs': '', 'web/package.json': '{}', 'web/app.ts': '', 'tool/main.py': '', '.github/workflows/ci.yml': 'name: ci\n', 'Dockerfile': 'FROM scratch\n' })
  const plan = ghasPlan(dir)
  assert.deepEqual(plan.codeqlLanguages, ['actions', 'csharp', 'javascript-typescript', 'python'])
  assert.deepEqual(plan.ecosystems.map(e => e.ecosystem).sort(), ['docker', 'github-actions', 'npm', 'nuget'])
  assert.ok(plan.requiredChecks.includes('Analyze (python)'))
  assert.ok(!fs.existsSync(path.join(dir, '.github/workflows/codeql.yml')), 'a plan writes nothing')

  const applied = ghasPlan(dir, { apply: true })
  const codeql = fs.readFileSync(path.join(dir, '.github/workflows/codeql.yml'), 'utf8')
  assert.match(codeql, /language: csharp\n\s+build-mode: none/)
  assert.match(codeql, /permissions:\n  contents: read/)
  const review = fs.readFileSync(path.join(dir, '.github/workflows/dependency-review.yml'), 'utf8')
  const used = (codeql + review).match(/uses: .*/g)
  const pinned = /^uses: ([\w/-]+)@[0-9a-f]{40} # v(\d+)\.\d+\.\d+$/
  assert.deepEqual(used.map(line => pinned.exec(line)?.slice(1, 3).join(' v')), [
    'actions/checkout v7', 'github/codeql-action/init v4', 'github/codeql-action/analyze v4',
    'actions/checkout v7', 'actions/dependency-review-action v5',
  ])
  assert.match(fs.readFileSync(path.join(dir, '.github/dependabot.yml'), 'utf8'), /package-ecosystem: "nuget"\n\s+directory: "\/api"/)
  assert.ok(fs.existsSync(path.join(dir, 'SECURITY.md')))
  const commands = fs.readFileSync(path.join(dir, '.devops/ghas/commands.md'), 'utf8')
  assert.match(commands, /vulnerability-alerts/)
  assert.match(commands, /run by a human/)
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, '.devops/ghas/ruleset.json'), 'utf8')).rules.some(r => r.type === 'required_status_checks'))
  assert.ok(applied.files.every(f => ['created', 'same'].includes(f.action)))

  fs.writeFileSync(path.join(dir, '.github/dependabot.yml'), '# mine\n')
  const again = ghasPlan(dir, { apply: true })
  assert.equal(again.files.find(f => f.path === '.github/dependabot.yml').action, 'kept')
  assert.equal(fs.readFileSync(path.join(dir, '.github/dependabot.yml'), 'utf8'), '# mine\n')
  assert.throws(() => ghasPlan(dir, { branch: 'main; rm -rf /' }), /plain branch/)
})

test('install ships the reuse and comment rules for both hosts and the docs section in the profile', () => {
  const dir = project({ 'a.py': '' })
  install({ dest: dir, target: 'both', copy: true, lang: 'python' })
  assert.match(fs.readFileSync(path.join(dir, '.cursor/rules/reuse-before-implement.mdc'), 'utf8'), /alwaysApply: true/)
  assert.ok(fs.existsSync(path.join(dir, '.claude/rules/comments.md')))
  assert.ok(fs.existsSync(path.join(dir, '.claude/agents/devops-coder.md')))
  const profile = fs.readFileSync(path.join(dir, '.devops/project.md'), 'utf8')
  assert.match(profile, /## Comments and documentation/)
  assert.match(profile, /PEP 257/)
  assert.match(profile, /Test directories/)
  assert.match(profile, /Blocking boundary rules/)
  assert.match(profile, /Preset `readable-code`/)
  assert.match(profile, /codeql database analyze/)
})

test('the comment policy says self-explanatory code gets no comment, in the rule, the standard and the profile', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
  const dir = project({ 'a.py': '' })
  install({ dest: dir, target: 'claude' })
  for (const file of ['rules/comments.md', 'skills/devops-multi-agent-team/references/comment-standards.md', 'agents/devops-coder.md', 'agents/devops-reviewer.md']) {
    assert.match(fs.readFileSync(path.join(root, file), 'utf8'), /because (you added )?code was added|self-explanatory/i, file)
  }
  const profile = fs.readFileSync(path.join(dir, '.devops/project.md'), 'utf8')
  assert.match(profile, /no comment is added just because code\s+was added/)
  assert.match(profile, /Self-explanatory code gets no comment/)
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'agents/devops-reviewer.md'), 'utf8'), /with\s+no standard doc comment/)
})

test('a rule the project already has can be skipped, the other is still installed', () => {
  const dir = project({ 'a.py': '' })
  install({ dest: dir, target: 'both', skipRules: ['reuse-before-implement'] })
  assert.ok(!fs.existsSync(path.join(dir, '.cursor/rules/reuse-before-implement.mdc')))
  assert.ok(!fs.existsSync(path.join(dir, '.claude/rules/reuse-before-implement.md')))
  assert.ok(fs.existsSync(path.join(dir, '.cursor/rules/comments.mdc')))
})

test('the process puts notes in the PR and not in code, and gives Coders, Researchers and Reviewers their part', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
  const read = rel => fs.readFileSync(path.join(root, rel), 'utf8')
  assert.match(read('skills/devops-multi-agent-team/references/comment-standards.md'), /Where each kind of information goes/)
  assert.match(read('rules/comments.md'), /Never leave a question, remark or note to a person inside a comment/)
  assert.match(read('agents/devops-coder.md'), /Default to zero new comments/)
  assert.match(read('agents/devops-researcher.md'), /comment-worthy code/)
  assert.match(read('agents/devops-reviewer.md'), /line remark/)
  assert.match(read('skills/devops-multi-agent-team/references/review-thread-template.md'), /## Line remarks/)
  assert.match(read('skills/devops-multi-agent-team/references/push-json.md'), /comment budget/)
})

test('install creates the story catalog with a project code; local unless shared', () => {
  const dir = project({ 'a.py': '' })
  const named = path.join(tempDir('dmat-mod-'), `${path.basename(dir)}-ProjectX`)
  fs.renameSync(dir, named)
  install({ dest: named, target: 'claude', copy: true })
  const catalog = JSON.parse(fs.readFileSync(path.join(named, '.devops/stories/catalog.json'), 'utf8'))
  assert.deepEqual(catalog.stories, [])
  assert.match(catalog.project.code, /^[A-Z]{2,4}$/)
  assert.ok(fs.existsSync(path.join(named, '.claude/skills/devops-multi-agent-team/references/story-template.md')))
  assert.ok(fs.existsSync(path.join(named, '.claude/commands/story.md')))
  execFileSyncGit(named, ['init', '-q'])
  const check = ['check-ignore', '-q', '.devops/stories/catalog.json']
  const ignored = dir => spawnSync('git', check, { cwd: dir }).status === 0
  assert.ok(ignored(named), 'nothing the install writes is committed by default')
  const shared = project({ 'a.py': '' })
  execFileSyncGit(shared, ['init', '-q'])
  install({ dest: shared, target: 'claude', copy: true, shareConfig: true })
  assert.ok(!ignored(shared), 'with shareConfig the catalog is committed')
})

function execFileSyncGit(dir, args) {
  assert.equal(spawnSync('git', args, { cwd: dir }).status, 0)
}

test('auto picks the host folders a project already has, and falls back to both', () => {
  const onlyCursor = project({ 'a.py': '', '.cursor/rules/x.mdc': 'x' })
  install({ dest: onlyCursor, copy: true })
  assert.ok(fs.existsSync(path.join(onlyCursor, '.cursor/skills/devops-multi-agent-team/SKILL.md')))
  assert.ok(!fs.existsSync(path.join(onlyCursor, '.claude')))
  const neither = project({ 'a.py': '' })
  install({ dest: neither })
  assert.ok(fs.existsSync(path.join(neither, '.cursor')) && fs.existsSync(path.join(neither, '.claude')))
  const both = project({ 'a.py': '', '.claude/x': '', '.cursor/y': '' })
  assert.deepEqual(hostFolders(fs.realpathSync(both), 'auto'), ['.cursor', '.claude'])
})

test('init installs and connects the MCP server, keeping other servers, and connect is idempotent', () => {
  const dir = fs.realpathSync(project({ 'a.py': '', '.cursor/mcp.json': JSON.stringify({ mcpServers: { other: { command: 'x' } } }) }))
  const first = initProject({ dest: dir })
  assert.deepEqual(first.connected.written, [path.join(dir, '.cursor/mcp.json')])
  const config = JSON.parse(fs.readFileSync(path.join(dir, '.cursor/mcp.json'), 'utf8'))
  assert.equal(config.mcpServers.other.command, 'x')
  const server = config.mcpServers['devops-multi-agent-team']
  assert.equal(server.env.DEVOPS_MCP_ROOTS, '${workspaceFolder}', 'no machine-specific path')
  assert.equal(server.env.DEVOPS_AGENT_TEAMS, '1')
  assert.equal(server.args[0], '${workspaceFolder}/devops-skill/kit/mcp/server.mjs')
  assert.ok(fs.existsSync(path.join(dir, 'devops-skill/kit/mcp/server.mjs')))
  assert.ok(!fs.existsSync(path.join(dir, '.mcp.json')), 'only the clients the project uses')

  const again = connectClients({ dest: dir, clients: 'cursor' })
  assert.deepEqual(again.written, [])
  const several = connectClients({ dest: dir, clients: 'claude,vscode', npx: true })
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '.vscode/mcp.json'), 'utf8')).servers['devops-multi-agent-team'].type, 'stdio')
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8')).mcpServers['devops-multi-agent-team'].command, 'npx')
  assert.deepEqual(several.skipped, [])
  assert.throws(() => connectClients({ dest: dir, clients: 'emacs' }), /unknown client/)

  fs.writeFileSync(path.join(dir, '.mcp.json'), '{ not json')
  assert.throws(() => connectClients({ dest: dir, clients: 'claude' }), /not valid JSON/)
  assert.equal(fs.readFileSync(path.join(dir, '.mcp.json'), 'utf8'), '{ not json', 'a broken file is left alone')
})

test('connect never writes through a symlink out of the project', () => {
  const outside = tempDir('dmat-out-')
  const dir = fs.realpathSync(project({ 'a.py': '' }))
  fs.symlinkSync(outside, path.join(dir, '.cursor'))
  assert.throws(() => connectClients({ dest: dir, clients: 'cursor' }), /symbolic link|outside the project/)
  assert.deepEqual(fs.readdirSync(outside), [])
})

test('install ships every skill, including cleanup, with its agent and command', () => {
  const dir = project({ 'a.py': '' })
  install({ dest: dir, target: 'both', copy: true })
  for (const host of ['.cursor', '.claude']) {
    assert.ok(fs.existsSync(path.join(dir, host, 'skills/devops-cleanup/SKILL.md')))
    assert.ok(fs.existsSync(path.join(dir, host, 'skills/devops-cleanup/references/cleanup-rules.md')))
    assert.ok(fs.existsSync(path.join(dir, host, 'agents/devops-cleaner.md')))
    assert.ok(fs.existsSync(path.join(dir, host, 'commands/cleanup.md')))
  }
  assert.match(fs.readFileSync(path.join(dir, '.devops/project.md'), 'utf8'), /Cleanup thresholds/)
})

test('the clean-code standard is installed as a rule, a reference and part of the Coder, Reviewer and cleaner duties', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
  const read = rel => fs.readFileSync(path.join(root, rel), 'utf8')
  const standard = read('skills/devops-multi-agent-team/references/clean-code.md')
  for (const url of ['frc3624wiki.readthedocs.io', 'blog.codacy.com/what-is-clean-code', 'freecodecamp.org/news/how-to-write-clean-code', 'axolo.co/blog/p/core-principles-of-writing-clean-code']) assert.ok(standard.includes(url), url)
  assert.match(standard, /could not fetch those pages/)
  for (const principle of ['Names reveal intent', 'Small, single-purpose functions', 'DRY, with care', 'No magic numbers', 'Simplicity over cleverness']) assert.ok(standard.includes(principle), principle)
  assert.match(read('agents/devops-coder.md'), /clean-code\.md/)
  assert.match(read('agents/devops-reviewer.md'), /clean-code\.md/)
  assert.match(read('agents/devops-cleaner.md'), /clean-code\.md/)
  const dir = project({ 'a.py': '' })
  install({ dest: dir, target: 'both', copy: true })
  assert.ok(fs.existsSync(path.join(dir, '.cursor/rules/clean-code.mdc')))
  assert.ok(fs.existsSync(path.join(dir, '.claude/rules/clean-code.md')))
  assert.ok(fs.existsSync(path.join(dir, '.claude/skills/devops-multi-agent-team/references/clean-code.md')))
  assert.match(fs.readFileSync(path.join(dir, '.devops/project.md'), 'utf8'), /function lines `30`/)
})

test('the OOP principles are documented with the video examples and wired into the rule and every role', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
  const read = rel => fs.readFileSync(path.join(root, rel), 'utf8')
  const doc = read('skills/devops-multi-agent-team/references/oop-principles.md')
  for (const part of ['Single purpose', 'Open for extension, closed for modification', 'Substitutable children', 'Square extends Rectangle', 'Penguin extends Bird', 'drawOrder', 'FlyingBird', 'contract tests', 's4.codes', 'narration was not transcribed']) assert.ok(doc.includes(part), part)
  assert.match(read('rules/clean-code.md'), /Closed for modification, open for extension/)
  assert.match(read('rules/clean-code.md'), /Liskov/)
  for (const agent of ['coder', 'reviewer', 'cleaner', 'researcher']) assert.match(read(`agents/devops-${agent}.md`), /oop-principles|extension points/, agent)
  assert.match(read('skills/devops-cleanup/references/cleanup-rules.md'), /Types and inheritance/)
  const dir = project({ 'a.py': '' })
  install({ dest: dir, target: 'claude', copy: true })
  assert.ok(fs.existsSync(path.join(dir, '.claude/skills/devops-multi-agent-team/references/oop-principles.md')))
  assert.match(fs.readFileSync(path.join(dir, '.devops/project.md'), 'utf8'), /Extension points/)
})

test('the clean-code topics page covers the series groups, states its limits and is installed', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
  const doc = fs.readFileSync(path.join(root, 'skills/devops-multi-agent-team/references/clean-code-topics.md'), 'utf8')
  for (const part of ['Wrap third-party code', 'Write try-catch first', 'The special case pattern', 'The Law of Demeter', 'Feature envy', 'Hidden classes', 'F.I.R.S.T.', 'The three laws of TDD', 'Strategic closure', 'Overengineering', 'Only the lesson titles', 's4.codes']) assert.ok(doc.includes(part), part)
  const dir = project({ 'a.py': '' })
  install({ dest: dir, target: 'claude', copy: true })
  assert.ok(fs.existsSync(path.join(dir, '.claude/skills/devops-multi-agent-team/references/clean-code-topics.md')))
})

test('Lean 4 is a language entry and an optional formal check with a review-round prompt', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
  const read = rel => fs.readFileSync(path.join(root, rel), 'utf8')
  const lean = JSON.parse(read('languages.json')).languages.find(l => l.id === 'lean')
  assert.ok(lean && lean.security.unanalysed && lean.detect.files.includes('lean-toolchain'))
  assert.ok(lean.interactsWith.some(e => e.with === 'python') && lean.interactsWith.some(e => e.with === 'java'))
  const doc = read('skills/devops-multi-agent-team/references/formal-check.md')
  for (const part of ['no Python or Java backend', 'Formal check rounds', 'Lean default', 'plain **yes**', 'Cleanup while Lean is on', '**Writes all the Lean**', 'Writes no Lean', 'Basic and advanced logic', 'The Lean gate', 'sorry', 'sandbox']) assert.ok(doc.includes(part), part)
  const writeup = read('skills/devops-multi-agent-team/references/proof-writeup-template.md')
  for (const part of ['## Claim', '## Model', '## Reasoning', '## Does not cover', 'LaTeX']) assert.ok(writeup.includes(part), part)
  assert.match(read('skills/devops-multi-agent-team/references/push-json.md'), /`formal`/)
  assert.match(read('skills/devops-multi-agent-team/references/qa-publish-policy.md'), /The Lean gate/)
  assert.match(read('agents/devops-quality-engineer.md'), /Lean gate/)
  assert.match(read('templates/project.md'), /Lean default/)
  const route = read('skills/devops-multi-agent-team/references/review-route.md')
  assert.match(route, /Lean to specify and prove/)
  assert.match(read('skills/devops-cleanup/SKILL.md'), /## Lean \(optional\)/)
  assert.match(read('templates/project.md'), /Formal check rounds/)
  const dir = project({ 'lean-toolchain': 'leanprover/lean4:v4.9.0\n', 'Foo.lean': 'def x := 1\n' })
  install({ dest: dir, target: 'claude', copy: true, lang: 'lean' })
  assert.match(fs.readFileSync(path.join(dir, '.devops/project.md'), 'utf8'), /Lean 4/)
  assert.ok(fs.existsSync(path.join(dir, '.claude/skills/devops-multi-agent-team/references/formal-check.md')))
})

test('research fixes the scope and cites online resources in the brief', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
  const doc = fs.readFileSync(path.join(root, 'skills/devops-multi-agent-team/references/research-and-reuse.md'), 'utf8')
  for (const part of ['## 0. Scope', '## Scope (', '## Online resources (', 'online resources']) assert.ok(doc.includes(part), part)
  assert.match(fs.readFileSync(path.join(root, 'agents/devops-researcher.md'), 'utf8'), /Fix the scope/)
})

test('every command still runs when npm links it as a symlink (global install, npx)', () => {
  const bin = tempDir('dmat-bin-')
  const linked = path.join(bin, 'devops-setup')
  const here = path.dirname(fileURLToPath(import.meta.url))
  fs.symlinkSync(path.join(here, 'devops-setup.mjs'), linked)
  const ran = spawnSync('node', [linked, 'list'], { encoding: 'utf8' })
  assert.equal(ran.status, 0)
  assert.match(ran.stdout, /python/)
})
