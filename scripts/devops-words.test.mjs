import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { tempDir } from './devops-test-tmp.mjs'
import { BOARD_FILE } from './devops-board.mjs'
import { clientDecision, MAX_REPLANS } from './devops-loop.mjs'
import { hasWord, runWord, WORD_NAMES, wordOf } from './devops-orchestrate.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** The quoted names in one of the hook's word sets. */
function hookWords(name) {
  const text = fs.readFileSync(path.join(root, 'hooks', 'register.ts'), 'utf8')
  const match = text.match(new RegExp(`const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\)`))
  assert.ok(match, `${name} is in hooks/register.ts`)
  return [...match[1].matchAll(/'([a-z-]+)'/g)].map(m => m[1])
}

test('every word the hook routes to the orchestrator runs something there', () => {
  const routed = [...hookWords('ORCHESTRATION_WORDS'), ...hookWords('PERSON_WORDS')]
  const missing = routed.filter(word => !hasWord(word))
  assert.deepEqual(missing, [], 'the hook routes words the script does not know')
})

test('the short words resolve to their loop and deadlock words', () => {
  assert.equal(wordOf('advance'), 'loop-advance')
  assert.equal(wordOf('scan'), 'deadlock-scan')
  assert.equal(wordOf('publish-sign'), 'publish-sign')
  const dest = tempDir('words-')
  assert.deepEqual(runWord(dest, 'scan', {}), { reworkLimit: 3, stalled: [] })
})

/** Words only the MCP server runs; the hook has no typed form for them. */
const MCP_ONLY = [
  'status', 'loop-status', 'goal-vision', 'rework-escalate',
  'blocker-note', 'blocker-clear', 'blocker-raise', 'blockers', 'blocker-research',
  'blocker-try', 'blocker-pair', 'blocker-pass',
  'blocker-consult', 'blocker-advice',
  'blocker-concern', 'blocker-park', 'retry',
  'pass-send', 'pass-retry', 'package-plan', 'advice-sign', 'advice-check',
  'package-request', 'package-scan', 'package-approve', 'package-result', 'packages',
]

/** The WORDS keys the hook can reach: its sets, with short words mapped to their keys. */
function hookReach() {
  const sets = ['ORCHESTRATION_WORDS', 'PERSON_WORDS', 'HUMAN_ONLY_WORDS', 'CHAIN_WORDS']
  return new Set(sets.flatMap(hookWords).map(wordOf))
}

test('every word of the orchestrator is reachable from a hook set or is MCP-only', () => {
  const reach = hookReach()
  const lost = WORD_NAMES.filter(word => !reach.has(word) && !MCP_ONLY.includes(word))
  assert.deepEqual(lost, [], 'these words are in no hook set: classify them in hooks/register.ts')
})

test('each MCP-only word is run by a tool in the MCP server', () => {
  const server = fs.readFileSync(path.join(root, 'mcp', 'server.mjs'), 'utf8')
  const unused = MCP_ONLY.filter(word => !server.includes(`runWord(projectDir(args), '${word}'`))
  assert.deepEqual(unused, [], 'the MCP-only list names a word no tool runs')
  assert.deepEqual(MCP_ONLY.filter(word => !hasWord(word)), [], 'a listed word does not exist')
})

test('a failed install notes a blocker; clearing it before the daily leaves nothing to raise',
  () => {
  const dest = tempDir('words-')
  const orch = { caller: 'orchestration' }
  const file = path.join(dest, '.devops', 'package-requests.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ requests: { 'package-00000a': {
    id: 'package-00000a', goal: 'goal-3c9e41', work: 'work-000001', name: 'zod',
    by: 'agent-0a0a0a', why: 'validation', state: 'approved',
  } } }))
  assert.deepEqual(runWord(dest, 'packages', {}).toInstall, ['package-00000a'])
  const failed = runWord(dest, 'package-result', { ...orch, id: 'package-00000a',
    result: 'failed' })
  assert.equal(failed.state, 'failed')
  assert.match(failed.blocker, /^blocker-/)
  assert.match(failed.advice, /similar solution/)
  assert.deepEqual(runWord(dest, 'blockers', { caller: 'agent-0a0a0a' }).blockers.length, 1)
  assert.deepEqual(runWord(dest, 'blocker-clear', { ...orch, work: 'work-000001' }),
    { cleared: true })
  assert.deepEqual(runWord(dest, 'blocker-raise', { ...orch, team: 'team-1a2b3c' }).raised, [])
  assert.deepEqual(runWord(dest, 'blockers', { caller: 'agent-0a0a0a' }).blockers, [])
})

test('a failed install on a goal alone is still raised at its team daily', () => {
  const dest = tempDir('words-')
  const orch = { caller: 'orchestration' }
  const file = path.join(dest, '.devops', 'package-requests.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ requests: { 'package-00000b': {
    id: 'package-00000b', goal: 'goal-3c9e41', name: 'zod', by: 'agent-0a0a0a',
    why: 'validation', state: 'approved',
  } } }))
  fs.mkdirSync(path.dirname(path.join(dest, BOARD_FILE)), { recursive: true })
  fs.writeFileSync(path.join(dest, BOARD_FILE), JSON.stringify({
    goals: { 'goal-3c9e41': { title: 'Slugs', state: 'in_progress', history: [] } },
    allocations: { 'sprint-000001': { teams: [{ team: 'team-1a2b3c', goals: ['goal-3c9e41'] }] } },
  }))
  runWord(dest, 'package-result', { ...orch, id: 'package-00000b', result: 'failed' })
  const raised = runWord(dest, 'blocker-raise', { ...orch, team: 'team-1a2b3c' }).raised
  assert.deepEqual(raised.map(b => b.item), ['goal-3c9e41'])
})

test('only the person sets the limits or overrides a refused package', () => {
  const dest = tempDir('words-')
  assert.throws(() => runWord(dest, 'limits', { caller: 'orchestration', sprints: 20 }),
    /needs client/)
  assert.throws(() => runWord(dest, 'package-override', { caller: 'orchestration',
    id: 'package-00000a' }),
    /needs client/)
  assert.throws(() => runWord(dest, 'limits', { sprints: 20 }, { person: true }),
    /no sprint loop yet/)
})

test('the outcome word reads the log for a word that ran', () => {
  const dest = tempDir('words-')
  const since = new Date(Date.now() - 1000).toISOString()
  runWord(dest, 'scan', {})
  assert.equal(runWord(dest, 'outcome', { word: 'scan', since }).outcome, 'applied')
  assert.equal(runWord(dest, 'outcome', { word: 'satisfied', since }).outcome, 'unknown')
})

test('research finds a documented answer, and its solutions are tried one at a time', () => {
  const dest = tempDir('words-')
  const orch = { caller: 'orchestration' }
  const put = (rel, value) => {
    fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true })
    fs.writeFileSync(path.join(dest, rel), JSON.stringify(value))
  }
  put(BOARD_FILE, { goals: {}, documents: { 'doc-000001': {
    id: 'doc-000001', kind: 'decision', title: 'Keys', body: 'the vault holds every key',
    state: 'passed',
  } } })
  put('.devops/blockers.json', { blockers: { 'blocker-000001': {
    id: 'blocker-000001', item: 'work-000001', by: 'agent-0a0a0a', state: 'raised',
    reason: 'the vault key is missing', noted: '2026-12-15T10:00:00Z',
  } } })
  const found = runWord(dest, 'blocker-research', { ...orch, work: 'work-000001' })
  assert.equal(found.none, false)
  assert.equal(found.solutions[0].source, 'documents')
  const first = runWord(dest, 'blocker-try', { ...orch, work: 'work-000001' })
  assert.equal(first.trying.id, 's1')
  assert.throws(() => runWord(dest, 'blocker-try', { ...orch, work: 'work-000001' }),
    /no solution to try now/)
  const ended = runWord(dest, 'blocker-try', { ...orch, work: 'work-000001', solution: 's1',
    result: 'failed' })
  assert.equal(ended.next, null)
  assert.throws(() => runWord(dest, 'blocker-research', { ...orch, work: 'work-000009' }),
    /no open blocker/)
})

test('a paired seat consults the advisor once; Orchestration stores the options unsigned', () => {
  const dest = tempDir('words-')
  const orch = { caller: 'orchestration' }
  const coder = 'agent-0a0a0a'
  const put = (rel, value) => {
    fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true })
    fs.writeFileSync(path.join(dest, rel), JSON.stringify(value))
  }
  put(BOARD_FILE, { goals: { 'goal-3c9e41': { title: 'Slugs', state: 'in_progress', history: [] } },
    assignments: { 'work-000001': { goal: 'goal-3c9e41', agent: coder, job: 'coder',
      state: 'accepted', team: 'team-1a2b3c' } } })
  put('.devops/blockers.json', { blockers: { 'blocker-000001': {
    id: 'blocker-000001', item: 'work-000001', by: coder, state: 'raised', reason: 'stuck',
    pair: [coder, 'agent-0b0b0b'],
    research: { solutions: [{ id: 's1', source: 'documents', text: 'x', result: 'failed' }] },
  } } })
  const asked = runWord(dest, 'blocker-consult', { caller: coder, work: 'work-000001' })
  assert.equal(asked.model, 'opus')
  assert.deepEqual(asked.brief.tried, [{ solution: 's1', source: 'documents', result: 'failed' }])
  assert.throws(() => runWord(dest, 'blocker-consult', { caller: coder, work: 'work-000001' }),
    /already consulted once/)
  const stored = runWord(dest, 'blocker-advice', { ...orch, work: 'work-000001',
    options: [{ text: 'ask the vault owner' }] })
  assert.equal(stored.state, 'unsigned')
})

test('the BA parks a client blocker; no loop pause is set, and the client answers it', () => {
  const dest = tempDir('words-')
  const ba = 'agent-0d0d0d'
  const put = (rel, value) => {
    fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true })
    fs.writeFileSync(path.join(dest, rel), JSON.stringify(value))
  }
  const loop = { state: 'running', ba, limit: null, reworkLimit: 3, sprints: ['sprint-000001'],
    reports: {}, carry: {}, scopes: {}, deferred: [], pause: null, waivers: {} }
  put('.devops/loop.json', loop)
  put(BOARD_FILE, { goals: {} })
  put('.devops/blockers.json', { blockers: { 'blocker-000001': {
    id: 'blocker-000001', item: 'work-000001', by: 'agent-0a0a0a', state: 'raised', reason: 'scope',
  } } })
  const work = 'work-000001'
  assert.throws(() => runWord(dest, 'blocker-park', { caller: ba, work, question: 'ok?' }),
    /marked as the client's/)
  runWord(dest, 'blocker-concern', { caller: ba, work })
  const parked = runWord(dest, 'blocker-park', { caller: ba, work, question: 'ship scope A?' })
  assert.equal(parked.state, 'parked')
  assert.throws(() => runWord(dest, 'blocker-answer', { caller: ba, work, answer: 'yes' }),
    /needs client/)
  const after = JSON.parse(fs.readFileSync(path.join(dest, '.devops', 'loop.json'), 'utf8'))
  assert.equal(after.pause, null)
  const answered = runWord(dest, 'blocker-answer', { work, answer: 'yes, scope A' },
    { person: true })
  assert.equal(answered.state, 'raised')
})

test('a step retried past the limit stops the loop with a report; done clears it', () => {
  const dest = tempDir('words-')
  const orch = { caller: 'orchestration' }
  const loop = { state: 'running', ba: 'agent-0d0d0d', limit: null, reworkLimit: 3,
    sprints: ['sprint-000001'], reports: {}, carry: {}, scopes: {}, deferred: [], pause: null,
    waivers: {} }
  fs.mkdirSync(path.join(dest, '.devops'), { recursive: true })
  fs.writeFileSync(path.join(dest, '.devops', 'loop.json'), JSON.stringify(loop))
  const step = 'lint-gate'
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    assert.equal(runWord(dest, 'retry', { ...orch, step }).attempt, attempt)
  }
  const stopped = runWord(dest, 'retry', { ...orch, step })
  assert.equal(stopped.stopped, true)
  assert.match(stopped.report.note, /tried 3 times/)
  const after = JSON.parse(fs.readFileSync(path.join(dest, '.devops', 'loop.json'), 'utf8'))
  assert.equal(after.pause.reason, 'retry-limit')
  const lifted = clientDecision(after, { decision: 'continue', at: new Date().toISOString() })
  assert.equal(lifted.pause, null, 'the client lifts a retry-limit pause')
  assert.equal(runWord(dest, 'retry', { ...orch, step, done: true }).cleared, true)
  assert.equal(runWord(dest, 'retry', { ...orch, step }).attempt, 1)
})

test('seats on an item pass SYN and ACK; a missing ACK is retried within the limit', () => {
  const dest = tempDir('words-')
  const [a, b] = ['agent-0a0a0a', 'agent-0b0b0b']
  fs.mkdirSync(path.join(dest, '.devops'), { recursive: true })
  const row = agent => ({ goal: 'goal-3c9e41', agent, job: 'coder', state: 'accepted',
    team: 'team-1a2b3c' })
  fs.mkdirSync(path.dirname(path.join(dest, BOARD_FILE)), { recursive: true })
  fs.writeFileSync(path.join(dest, BOARD_FILE), JSON.stringify({
    goals: { 'goal-3c9e41': { title: 'Slugs', state: 'in_progress', history: [] } },
    assignments: { 'work-000001': row(a), 'work-000002': row(b) },
  }))
  const work = 'work-000001'
  runWord(dest, 'pass-send', { caller: a, work, kind: 'syn', ids: ['goal-3c9e41'] })
  assert.throws(() => runWord(dest, 'pass-send', { caller: a, work, kind: 'ack', ids: [a] }),
    /next pass is ack|does not answer/)
  assert.equal(runWord(dest, 'pass-retry', { caller: 'orchestration', work }).retry, 1)
  runWord(dest, 'pass-send', { caller: b, work: 'work-000002', kind: 'ack', ranges: [[1, 3]] })
  assert.throws(() => runWord(dest, 'pass-retry', { caller: 'orchestration', work }),
    /only a SYN/)
})

test('the install plan lists the approved package as a command and installs nothing', () => {
  const dest = tempDir('words-')
  fs.writeFileSync(path.join(dest, 'package.json'), '{}')
  fs.mkdirSync(path.join(dest, '.devops'), { recursive: true })
  fs.writeFileSync(path.join(dest, '.devops', 'package-requests.json'), JSON.stringify({
    requests: { 'package-00000a': { id: 'package-00000a', goal: 'goal-3c9e41', name: 'zod',
      by: 'agent-0a0a0a', why: 'validation', state: 'approved' } } }))
  const out = runWord(dest, 'package-plan', {})
  assert.deepEqual(out.plan.map(p => p.command), ['npm install zod'])
  assert.equal(fs.existsSync(path.join(dest, 'node_modules')), false)
})

test('the lead signs advice, the BA checks it, and the goal records the check', () => {
  const dest = tempDir('words-')
  const [lead, ba, coder] = ['agent-0e0e0e', 'agent-0d0d0d', 'agent-0a0a0a']
  const put = (rel, value) => {
    fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true })
    fs.writeFileSync(path.join(dest, rel), JSON.stringify(value))
  }
  put('.devops/loop.json', { state: 'running', ba, limit: null, reworkLimit: 3, sprints: [],
    reports: {}, carry: {}, scopes: {}, deferred: [], pause: null, waivers: {} })
  put(BOARD_FILE, {
    goals: { 'goal-3c9e41': { title: 'Slugs', state: 'in_progress', history: [] } },
    assignments: { 'work-000001': { goal: 'goal-3c9e41', agent: coder, job: 'coder',
      state: 'accepted', team: 'team-1a2b3c' } },
    allocations: { 'sprint-000001': { teams: [{ team: 'team-1a2b3c', goals: ['goal-3c9e41'],
      lead }] } },
    teams: { 'team-1a2b3c': { lead } },
  })
  put('.devops/blockers.json', { blockers: { 'blocker-000001': {
    id: 'blocker-000001', item: 'work-000001', by: coder, state: 'raised', reason: 'stuck',
    advice: { state: 'unsigned', options: [{ id: 'Y1', text: 'ask ops' }] },
  } } })
  const work = 'work-000001'
  assert.throws(() => runWord(dest, 'advice-check', { caller: ba, work, option: 'Y1', fits: true,
    note: 'fits' }), /is unsigned/)
  const signed = runWord(dest, 'advice-sign', { caller: lead, work, decision: 'sign' })
  assert.equal(signed.decision, 'sign')
  const checked = runWord(dest, 'advice-check', { caller: ba, work, option: 'Y1', fits: true,
    note: 'keeps the objective' })
  assert.equal(checked.usable, true)
  const board = JSON.parse(fs.readFileSync(path.join(dest, BOARD_FILE), 'utf8'))
  assert.match(board.goals['goal-3c9e41'].vision.at(-1).text, /Advice Y1 accepted/)
})

test('the advance raises a noted blocker the same day when a seat is free', async () => {
  const { raiseSameDay } = await import('./devops-orchestrate.mjs')
  const dest = tempDir('words-')
  const put = (rel, value) => {
    fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true })
    fs.writeFileSync(path.join(dest, rel), JSON.stringify(value))
  }
  put(BOARD_FILE, { goals: { 'goal-3c9e41': { title: 'Slugs', state: 'in_progress', history: [],
    priority: 3 } }, seatRoles: { 'agent-0b0b0b': 'coder' } })
  put('.devops/blockers.json', { blockers: { 'blocker-000001': {
    id: 'blocker-000001', item: 'goal-3c9e41', by: 'agent-0a0a0a', state: 'noted', reason: 'stuck',
  } } })
  assert.deepEqual(raiseSameDay(dest), ['raised blocker-000001 the same day'])
  assert.deepEqual(raiseSameDay(dest), [])
})

test('an unknown outcome is decided from the state: rerun when nothing was written', () => {
  const dest = tempDir('words-')
  runWord(dest, 'clock-advance', { caller: 'orchestration', ticks: 1 })
  const later = new Date(Date.now() + 60000).toISOString()
  const quiet = runWord(dest, 'outcome', { word: 'satisfied', since: later })
  assert.deepEqual([quiet.outcome, quiet.decision, quiet.state.changed], ['unknown', 'rerun', []])
  assert.equal(typeof quiet.state.clock.tick, 'number')
  assert.equal(quiet.state.tree, null, 'not a git checkout')
  const before = new Date(Date.now() - 60000).toISOString()
  const moved = runWord(dest, 'outcome', { word: 'satisfied', since: before })
  assert.equal(moved.decision, 'hold', 'the clock was written, so the state is read first')
  assert.ok(moved.state.changed.includes('clock'))
  const ran = runWord(dest, 'outcome', { word: 'clock-advance', since: before })
  assert.deepEqual([ran.outcome, ran.decision], ['applied', 'done'])
})

test('a seat going in circles is replanned twice, then the loop pauses; continue clears it', () => {
  const dest = tempDir('words-')
  const caller = 'agent-0a0a0a'
  const file = path.join(dest, '.devops', 'loop.json')
  const loop = { state: 'running', ba: 'agent-0d0d0d', limit: null, reworkLimit: 3,
    sprints: ['sprint-000001'], reports: {}, carry: {}, scopes: {}, deferred: [], pause: null,
    waivers: {} }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(loop))
  const circle = () => {
    for (let i = 0; i < 3; i += 1) {
      assert.throws(() => runWord(dest, 'blocker-note', { caller, work: 'work-000001' }))
    }
    return runWord(dest, 'loop-advance', { caller: 'orchestration' })
  }
  for (let round = 1; round <= MAX_REPLANS; round += 1) {
    const out = circle()
    assert.deepEqual([out.action, out.replans, out.stuck.caller], ['replan', round, caller])
  }
  const out = circle()
  assert.deepEqual([out.action, out.reason], ['paused', 'repeating'])
  const paused = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(paused.pause.detail.caller, caller)
  const resumed = clientDecision(paused, { decision: 'continue', at: new Date().toISOString() })
  assert.deepEqual([resumed.pause, resumed.replans], [null, 0])
  fs.writeFileSync(file, JSON.stringify(resumed))
  assert.notEqual(runWord(dest, 'loop-advance', { caller: 'orchestration' }).action, 'replan')
})

test('package-request approves a required listed tool on request and scans any other', () => {
  const dest = tempDir('words-')
  const ask = name => runWord(dest, 'package-request', { caller: 'agent-0a0a0a',
    goal: 'goal-3c9e41', name, why: 'needed for the work' })
  const tool = ask('shellcheck')
  assert.equal(tool.state, 'approved')
  assert.match(tool.next, /package_plan/)
  assert.equal(ask('ajv').state, 'requested', 'a default-tier row ships with the package')
  assert.equal(ask('zod').state, 'requested')
  const plan = runWord(dest, 'package-plan', {}).plan
  assert.deepEqual(plan.map(p => [p.name, p.command]),
    [['shellcheck', 'sudo apt-get install -y shellcheck']])
})
