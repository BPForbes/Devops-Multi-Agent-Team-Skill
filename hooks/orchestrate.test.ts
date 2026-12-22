import { expect, test } from 'claude-code/testing'

import { findSection, indexOf, MAX_SECTION_CHARS, roleBrief, sectionsOf } from './brief'
import { card, standardsSummary } from './orchestrate'

/** The origin kinds the CLI reports for a command; only `composer` is the person. */
type OriginKind = 'composer' | 'peer' | 'bridge' | 'person'

const DOCS: Record<string, string> = {
  'skills/devops-multi-agent-team/SKILL.md':
    '# Team\n\nIntro.\n\n## Roles\n\nCoders and reviewers.\n',
  'skills/devops-multi-agent-team/references/lint-rules.md':
    '# Lint gate\n\nThe gate.\n\n## Two parts\n\nBuilt-in rules and open-source linters.\n\n'
    + '## Configuration\n\nlint.rules and lint.exclude.\n',
  'agents/devops-reviewer.md': '---\nname: devops-reviewer\n---\n\nRun lint_check first.\n',
  'agents/devops-coder.md': '---\nname: devops-coder\n---\n\nWrite code.\n',
  'agents/devops-quality-engineer.md':
    '---\nname: devops-quality-engineer\nrole: qa\n---\n\nRecord the publish gate.\n',
  'agents/devops-team-lead.md':
    '---\nname: devops-team-lead\nrole: team-lead\n---\n\nKeep the team within budget.\n',
}

test('a file is cut at its headings, and the index names every section', () => {
  const text = DOCS['skills/devops-multi-agent-team/references/lint-rules.md'] ?? ''
  const doc = { file: 'references/lint-rules.md', text }
  expect(sectionsOf(doc).map(s => s.heading)).toEqual(['(intro)', 'Two parts', 'Configuration'])
  expect(indexOf([doc])).toContain('references/lint-rules.md (1 KB): Two parts · Configuration')
})

test('a topic returns the one best section and names the next ones', () => {
  const docs = Object.entries(DOCS).map(([file, text]) => ({ file, text }))
  const answer = findSection(docs, 'lint configuration')
  const where = 'From skills/devops-multi-agent-team/references/lint-rules.md › Configuration'
  expect(answer.startsWith(where)).toBe(true)
  expect(answer).toContain('lint.rules and lint.exclude')
  expect(answer).not.toContain('Coders and reviewers')
  expect(findSection(docs, 'zzz nothing')).toContain('Nothing in the skill matches')
  const long = [{ file: 'big.md', text: `## Huge\n\n${'word '.repeat(MAX_SECTION_CHARS)}` }]
  const first = findSection(long, 'huge')
  const count = Number(/\(part 1 of (\d+)\)/.exec(first)?.[1])
  expect(count).toBeGreaterThan(1)
  expect(first).toContain(`call devops_brief with topic "huge" and part 2 for the rest`)
  const last = findSection(long, 'huge', count)
  expect(last).toContain(`(part ${count} of ${count})`)
  expect(last).not.toContain('call devops_brief')
  expect(findSection(long, 'huge', 999)).toContain(`(part ${count} of ${count})`)
})

test('a role returns that seat\'s brief, and an unknown one lists the roles', () => {
  const docs = Object.entries(DOCS).map(([file, text]) => ({ file, text }))
  expect(roleBrief(docs, 'reviewer')).toContain('Run lint_check first.')
  expect(roleBrief(docs, 'qa')).toContain('Record the publish gate.')
  expect(roleBrief(docs, 'quality-engineer')).toContain('Record the publish gate.')
  expect(roleBrief(docs, 'team-lead')).toContain('Keep the team within budget.')
  expect(roleBrief(docs, 'pilot')).toBe('No role "pilot". Roles: reviewer, coder, qa, team-lead.')
})

test('the card is short and names the tool, the gate, the profile and the standards', () => {
  const standards = standardsSummary({
    lineLength: { comment: 80, code: 100 },
    function: { maxLines: 30, maxNesting: 3, maxParams: 4 },
    magicLiterals: { allowed: [0, 1, 2] },
  })
  const state = { languages: ['rust'], hasProfile: true, gates: true, lintMode: 'warn', standards }
  const text = card(state)
  for (const part of ['devops_brief', 'Languages: rust', '.devops/project.md', 'push-ok',
    'human is the client', 'code ≤ 100 columns', 'functions ≤ 30 lines',
    'Lint on git commit: warn', '/devops off']) {
    expect(text).toContain(part)
  }
  expect(text.length).toBeLessThan(1400)
  const fresh = card({ languages: [], hasProfile: false, gates: true, lintMode: 'warn' })
  expect(fresh).toContain('/devops setup claude')
})

function wireDocs(on: any) {
  const dirOf = (file: string) => file.slice(0, file.lastIndexOf('/'))
  on('fs.list', (_: unknown, e: { path: string }) => {
    const files = Object.keys(DOCS).filter(f => e.path.endsWith(`/${dirOf(f)}`))
    const entry = (f: string) => ({
      name: f.slice(dirOf(f).length + 1), kind: 'file', size: 1, mtimeMs: 1, isLink: false,
    })
    return { value: files.map(entry) }
  })
  on('fs.read', (_: unknown, e: { path: string }) => {
    const file = Object.keys(DOCS).find(f => e.path.endsWith(`/${f}`))
    return { value: file ? DOCS[file] : '' }
  })
}

/** Map-backed plugin state, and the session root (/work) the helpers read files from. */
function wireState(on: any): Map<string, unknown> {
  const state = new Map<string, unknown>()
  on('state.get', (_: unknown, e: { key: string }) => ({
    value: { value: state.get(e.key), version: 1 },
  }))
  on('state.set', (_: unknown, e: { key: string; value: unknown }) => {
    state.set(e.key, e.value)
    return { value: { isSet: true, version: 2 } }
  })
  on('session.root', () => ({ value: '/work' }))
  return state
}

/** With `memory` the project has a .devops folder, and memory prints `text`. */
function engine(on: any, memory?: { text: string; runs: string[][] }) {
  const state = wireState(on)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'devops' } }))
  on('tool.register', () => ({ value: { tool: 'mcp__devops-multi-agent-team__devops_brief' } }))
  on('ui.status', () => ({ value: undefined }))
  on('process.run', (_: unknown, e: { argv?: string[] }) => {
    memory?.runs.push(e.argv ?? [])
    if (memory !== undefined && e.argv?.some(a => a.endsWith('devops-memory.mjs'))) {
      return { value: { exitCode: 0, stdout: JSON.stringify({ text: memory.text }), stderr: '' } }
    }
    return { value: e.argv?.includes('rev-parse')
      ? { exitCode: 0, stdout: `${'a'.repeat(40)}\n`, stderr: '' }
      : { exitCode: 0, stdout: '[]', stderr: '' } }
  })
  on('fs.exists', () => ({ value: memory !== undefined }))
  wireDocs(on)
  on('prompt.compose', () => ({ sections: [] }))
  return state
}

test('the model gets one section through devops_brief, and the card is composed', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const tool = 'mcp__devops-multi-agent-team__devops_brief'
  const brief = await $.tool.call({ tool, topic: 'two parts' })
  expect(JSON.stringify(brief.result)).toContain('open-source linters')
  const composed = await $.prompt.compose({
    model: 'claude', promptModel: 'claude', surfaces: ['terminal'], tools: [], traits: [],
    outputStyle: { name: 'default', isKeepingCodingInstructions: true },
  })
  const section = composed.sections.find(s => s.id === 'devops-multi-agent-team:context')
  expect(section?.text).toContain('devops_brief')
})

test('devops_brief with role team-lead returns the team lead brief', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const tool = 'mcp__devops-multi-agent-team__devops_brief'
  const brief = JSON.stringify((await $.tool.call({ tool, role: 'team-lead' })).result)
  expect(brief).toContain('Role brief from agents/devops-team-lead.md')
  expect(brief).toContain('Keep the team within budget.')
})

test('a seat\'s role brief carries the project\'s repeat findings, fenced', async ($, on) => {
  const runs: string[][] = []
  const text = 'Recent repeat findings in this project:\n- lint magic-number in src/api: 5x'
  engine(on, { text, runs })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const tool = 'mcp__devops-multi-agent-team__devops_brief'
  const brief = JSON.stringify((await $.tool.call({ tool, role: 'reviewer' })).result)
  expect(brief).toContain('Run lint_check first.')
  expect(brief).toContain('<untrusted source=\\"project-memory\\">')
  expect(brief).toContain('lint magic-number in src/api: 5x')
  const asked = runs.find(argv => argv.includes('brief'))
  expect(asked?.slice(-4)).toEqual(['--role', 'reviewer', '--dest', '/work'])
  const section = JSON.stringify((await $.tool.call({ tool, topic: 'two parts' })).result)
  expect(section).not.toContain('project-memory')
})

test('with nothing in memory the role brief is unchanged', async ($, on) => {
  engine(on, { text: '', runs: [] })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const tool = 'mcp__devops-multi-agent-team__devops_brief'
  const empty = JSON.stringify((await $.tool.call({ tool, role: 'reviewer' })).result)
  expect(empty).toContain('Run lint_check first.')
  expect(empty).not.toContain('project-memory')
})

test('with no .devops folder the memory script is not run', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const tool = 'mcp__devops-multi-agent-team__devops_brief'
  const brief = JSON.stringify((await $.tool.call({ tool, role: 'reviewer' })).result)
  expect(brief).not.toContain('project-memory')
})

test('/devops brief runs from any origin; push aliases need the person', async ($, on) => {
  const state = engine(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const run = (args: string, kind: OriginKind = 'composer') => $.command.run({
    command: 'devops', args, origin: { kind },
    presentation: { isFullscreen: false, columns: 100 },
  })
  const brief = await run('brief role reviewer')
  expect(brief.text).toContain('Run lint_check first.')
  const setup = await run('setup claude')
  expect(setup.text).not.toContain('only you can run it')
  const refused = await run('push-ok', 'peer')
  expect(refused.text).toContain('only the person can run it')
  expect(state.get('pushAuthorized')).toBeUndefined()
  const aliasRefused = await run('push', 'peer')
  expect(aliasRefused.text).toContain('only the person can run it')
  expect(state.get('pushAuthorized')).toBeUndefined()
  const word = await run('push')
  expect(word.text).toContain('One push is allowed')
  expect(word.text).toContain('human word is final')
  expect(state.get('pushAuthorized')).toBe('a'.repeat(40))
  state.set('pushAuthorized', false)
  const push = await run('push-ok')
  expect(push.text).toContain('One push is allowed')
  expect(state.get('pushAuthorized')).toBe('a'.repeat(40))
})

test('/devops setup cursor writes Cursor\'s files through the setup script', async ($, on) => {
  const runs: string[][] = []
  engine(on, { text: '', runs })
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const run = (args: string) => $.command.run({
    command: 'devops', args, origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  })
  await run('setup cursor --copy --dry-run --force')
  await run('setup claude --copy --dry-run')
  const [cursor, claude] = runs.filter(argv => argv.some(a => a.endsWith('devops-setup.mjs'))
    && !argv.includes('detect'))
  expect(cursor?.slice(2)).toEqual(
    ['setup', 'cursor', '--dest', '/work', '--copy', '--dry-run', '--json'])
  expect(claude?.slice(2)).toEqual(
    ['setup', 'claude', '--plugin', '--dest', '/work', '--dry-run', '--json'])
  expect((await run('setup')).text).toContain('/devops setup cursor')
})

test('/devops skill modes return orchestration cards with tools', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const run = (args: string) => $.command.run({
    command: 'devops', args, origin: { kind: 'peer' },
    presentation: { isFullscreen: false, columns: 100 },
  })
  const ask = await run('question --mode symbol total')
  expect(ask.text).toContain('## /devops question')
  expect(ask.text).toContain('mindmap_query')
  expect(ask.text).toContain('input: total')
  const clean = await run('clean --mode plan split helpers in src')
  expect(clean.text).toContain('## /devops clean')
  expect(clean.text).toContain('cleanup_brief')
  expect(clean.text).toContain('mode: plan')
  const stage = await run('stage --mode research ship auth')
  expect(stage.text).toContain('## /devops stage')
  expect(stage.text).toContain('seats: Planner, Researcher, Ticket Lead')
  const allocate = await run('allocate fix the empty config crash')
  expect(allocate.text).toContain('mode: research')
  expect(allocate.text).toContain('allocation_plan')
  const meeting = await run('scrum --mode retro')
  expect(meeting.text).toContain('## /devops meet')
  expect(meeting.text).toContain('meeting_hold')
  const help = await run('help --mode stage')
  expect(help.text).toContain('CI/CD stages')
  expect(help.text).toContain('research:')
})

test('/devops help marks gate words as the person\'s and names chat push', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const help = await $.command.run({
    command: 'devops', args: 'help --mode gates', origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  })
  expect(help.text).toContain('/devops push-ok | push | go | publish')
  expect(help.text).toContain('/devops on|off | enable|disable  (you)')
  expect(help.text).not.toContain('/devops develop on|off')
  expect(help.text).toContain('/devops gates on|off (you)')
  expect(help.text).toContain('Chat "push"')
  expect(help.text).toContain('human word is')
  expect(help.text).toContain('final (overrides missing QA/Security')
  expect(help.text).toContain('| withdraw')
})

test('only the composer origin may run a gate word', async ($, on) => {
  const state = engine(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const run = (kind: OriginKind) => $.command.run({
    command: 'devops', args: 'push-ok', origin: { kind },
    presentation: { isFullscreen: false, columns: 100 },
  })
  for (const kind of ['peer', 'bridge', 'person'] as const) {
    const refused = await run(kind)
    expect(refused.text).toContain('only the person can run it')
    expect(state.get('pushAuthorized')).toBeUndefined()
  }
  const allowed = await run('composer')
  expect(allowed.text).toContain('One push is allowed')
})

test('an agent cannot switch a check off or write config; it may read config', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const run = (args: string) => $.command.run({
    command: 'devops', args, origin: { kind: 'peer' },
    presentation: { isFullscreen: false, columns: 100 },
  })
  const refusedWords = [
    'comments off', 'monitor off', 'config set lineLength.code 120',
    'config rule long-code-line off', 'setup claude', 'setup cursor',
  ]
  for (const args of refusedWords) {
    expect((await run(args)).text).toContain('only the person can run it')
  }
  expect((await run('config show')).text).not.toContain('only the person can run it')
})
