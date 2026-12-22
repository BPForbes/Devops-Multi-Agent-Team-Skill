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
  'blocker-note', 'blocker-clear', 'blocker-raise', 'blockers',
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
