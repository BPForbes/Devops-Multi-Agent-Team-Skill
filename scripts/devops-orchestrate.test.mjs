import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { tempDir } from './devops-test-tmp.mjs'
import { buildMindMap } from './devops-mindmap.mjs'
import { runWord, wordInput } from './devops-orchestrate.mjs'
import { startLoop } from './devops-loop.mjs'

const GOAL = 'goal-3c9e41'
const AT = '2026-11-27T10:00:00Z'
const THOUGHTS = path.join('devops-skill', 'thoughts', 'non-final')

function projectWith(files = {}) {
  const dir = tempDir('dmat-orch-', { real: true })
  for (const [rel, value] of Object.entries(files)) {
    fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), JSON.stringify(value))
  }
  return dir
}

const board = () => ({
  goals: { [GOAL]: { title: 'Slugs', state: 'in_progress', history: [] } },
  meetings: {}, assignments: {}, sprints: {}, allocations: {},
})
const PERSON = { person: true }
const readJsonFile = (dir, rel) => JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8'))

test('a client vision word notes the client\'s words and rewrites the dashboard', () => {
  const dir = projectWith({ [path.join(THOUGHTS, 'board.json')]: board() })
  runWord(dir, 'vision', { goal: GOAL, text: 'Slugs keep unicode' }, PERSON)
  const saved = readJsonFile(dir, path.join(THOUGHTS, 'board.json'))
  assert.equal(saved.goals[GOAL].vision[0].source, 'client')
  assert.ok(fs.existsSync(path.join(dir, THOUGHTS, 'DASHBOARD.md')))
})

test('the loop\'s sign-off words: satisfied ends it, continue keeps it going', () => {
  const dir = projectWith({ '.devops/loop.json': startLoop({ ba: 'agent-0b0b0b', at: AT }) })
  runWord(dir, 'continue', { note: 'keep going' }, PERSON)
  assert.equal(readJsonFile(dir, '.devops/loop.json').state, 'running')
  runWord(dir, 'satisfied', { note: 'ship it' }, PERSON)
  assert.equal(readJsonFile(dir, '.devops/loop.json').state, 'satisfied')
})

test('loop-advance waits with tools-missing while a profile language has no tool', () => {
  const tool = 'dmat-no-such-tool'
  const local = { languages: [{ id: 'nolang', toolchain: {
    verify: `${tool} --version`, install: [`install ${tool}`],
  } }] }
  const dir = projectWith({
    [path.join(THOUGHTS, 'board.json')]: board(),
    '.devops/loop.json': {
      ...startLoop({ ba: 'agent-0b0b0b', at: AT }), sprints: ['sprint-000001'],
    },
    '.devops/languages.local.json': local,
  })
  const profile = '| Language | Layer(s) |\n|---|---|\n| No lang (`nolang`) | core |\n'
  fs.writeFileSync(path.join(dir, '.devops/project.md'), profile)
  const step = runWord(dir, 'loop-advance', { caller: 'orchestration' })
  assert.deepEqual([step.action, step.reason, step.busy], ['wait', 'tools-missing', []])
  assert.deepEqual(step.tools, [{
    id: 'nolang', reason: `${tool} not found on PATH`, install: [`install ${tool}`],
  }])
  fs.rmSync(path.join(dir, '.devops/project.md'))
  assert.notEqual(runWord(dir, 'loop-advance', { caller: 'orchestration' }).reason, 'tools-missing')
})

test('the answer word reaches an idea and a client message the BA asked about', () => {
  const idea = { id: 'idea-00000a', goal: GOAL, text: 'Use a trie', state: 'with_client',
    history: [] }
  const message = { id: 'msg-00000b', text: 'Keep accents?', goal: null, ba: 'agent-0b0b0b',
    state: 'with_client', checked: ['docs', 'leads'], history: [] }
  const start = {
    ...board(), ideas: { [idea.id]: idea }, clientMessages: { [message.id]: message },
  }
  const dir = projectWith({ [path.join(THOUGHTS, 'board.json')]: start })
  runWord(dir, 'answer', { id: idea.id, text: 'yes, do it' }, PERSON)
  runWord(dir, 'answer', { id: message.id, text: 'Keep them' }, PERSON)
  const saved = readJsonFile(dir, path.join(THOUGHTS, 'board.json'))
  assert.equal(saved.ideas[idea.id].state, 'approved')
  assert.equal(saved.goals[GOAL].vision.at(-1).source, 'client')
  assert.equal(saved.clientMessages[message.id].answer.text, 'Keep them')
  assert.throws(() => runWord(dir, 'answer', { id: idea.id, text: 'yes' }, { caller: 'x' }),
    /client|person|unbound/)
})

test('messages shows the setting, and sets batches with a size', () => {
  const dir = projectWith()
  const show = () => runWord(dir, 'messages', { action: 'show' })
  assert.deepEqual(show(), { batching: 'default', batchSize: 20 })
  runWord(dir, 'messages', { action: 'batches', size: 5 }, PERSON)
  assert.deepEqual(show(), { batching: 'batches', batchSize: 5 })
  assert.throws(() => runWord(dir, 'messages', { action: 'batches', size: 0 }, PERSON),
    /batchSize/)
})

test('the typed words map onto each word\'s input', () => {
  const vision = wordInput('vision', ['goal-3c9e41', 'keep', 'it'])
  assert.deepEqual(vision, { goal: 'goal-3c9e41', text: 'keep it' })
  assert.deepEqual(wordInput('continue', ['ok', '--more', '3']), { note: 'ok', more: 3 })
  assert.deepEqual(wordInput('resolve', ['deadlock-000001', '--question', 'Keep', 'API?']),
    { id: 'deadlock-000001', question: 'Keep API?' })
  assert.deepEqual(wordInput('messages', ['batches', '7']), { action: 'batches', size: 7 })
})

test('an unknown word is refused', () => {
  const dir = projectWith()
  assert.throws(() => runWord(dir, 'nosuch', {}), /unknown \/devops word/)
})

test('the draft word reads the saved mind map\'s status: unsaved or stale is refused', () => {
  const dir = projectWith()
  fs.mkdirSync(path.join(dir, 'core'))
  fs.writeFileSync(path.join(dir, 'core', 'util.ts'), 'export function slugify() {}\n')
  const draft = () => runWord(dir, 'draft', {
    caller: 'orchestration', ba: 'agent-0b0b0b', tasks: [{ title: 'slugify safely' }],
    replace: true,
  })
  assert.throws(draft, /mind map is stale or unsaved/)
  buildMindMap(dir, { save: true })
  assert.equal(draft().state, 'steering')
  fs.appendFileSync(path.join(dir, 'core', 'util.ts'), 'export const MAX = 1\n')
  assert.throws(draft, /mind map is stale/)
})

test('sprint-waive is the client\'s word: a seat and Orchestration are refused', () => {
  const loop = { ...startLoop({ ba: 'agent-0b0b0b', at: AT }), sprints: ['sprint-000001'] }
  const dir = projectWith({ '.devops/loop.json': loop })
  const waive = { team: 'team-0000a1', sprint: 'sprint-000001', gate: 'meetings', reason: 'demo' }
  assert.throws(() => runWord(dir, 'sprint-waive', { ...waive, caller: 'orchestration' }),
    /sprint-waive: needs client/)
  assert.throws(() => runWord(dir, 'sprint-waive', { ...waive, caller: 'agent-0c0c0c' }),
    /sprint-waive: needs client/)
  assert.deepEqual(readJsonFile(dir, '.devops/loop.json').waivers, {})
  const out = runWord(dir, 'sprint-waive', waive, PERSON)
  assert.deepEqual(out.waived.gates, ['meetings'])
  const row = readJsonFile(dir, '.devops/loop.json').waivers['sprint-000001']['team-0000a1']
  assert.equal(row.who, 'client')
  assert.equal(row.reason, 'demo')
  assert.deepEqual(wordInput('sprint-waive', ['team-0000a1', 'next', 'seats', 'on', 'leave']),
    { team: 'team-0000a1', sprint: 'next', gate: 'seats', reason: 'on leave' })
})

test('sprint-waive needs a running loop', () => {
  const dir = projectWith()
  const waive = { team: 'team-0000a1', sprint: 'next', gate: 'mindmap', reason: 'demo' }
  assert.throws(() => runWord(dir, 'sprint-waive', waive, PERSON), /no sprint loop yet/)
})
