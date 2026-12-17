// S-48 step 5: a real result never holds a key its tool's format does
// not name. The live output schema stays tolerant of extra keys; only
// this test is strict.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  GOAL, ORCHESTRATION, SEAT, TEAM, makeProject,
} from '../scripts/devops-acceptance-fixture.mjs'
import { openServer } from './mcp-test-client.mjs'
import { unnamedKeys } from './output-shapes.mjs'
// Loading the server registers the formats its tools declare.
import './server.mjs'

const NEW_GOAL = 'goal-a0ffff'

const CALLER = SEAT.lead
const MEETING_KINDS = ['capacity', 'planning', 'daily', 'refinement', 'review', 'retro']

/** Tools that read, with the arguments a fixture project accepts. */
const READS = [
  ['strictness_show', {}], ['status', {}], ['goal_status', { goal: GOAL }], ['clock_status', {}],
  ['packages_list', { caller: CALLER }], ['config_get', {}], ['config_get', { path: 'lint' }],
  ['check_toolchain', { ids: ['javascript'] }], ['ideas_list', {}],
  ['blockers_list', { caller: CALLER }], ['schedule_status', {}], ['loop_status', {}],
  ['needs_attention', { team: TEAM, caller: CALLER }],
  ['dictionary_lookup', { text: 'circle back' }], ['list_services', {}],
  ['get_service', { id: 'docker' }], ['roles_balance', {}], ['mindmap_status', {}],
  ...MEETING_KINDS.map(kind => ['meeting_brief', { kind, team: TEAM }]),
  ['detect_project', {}], ['get_profile', {}], ['module_map', {}], ['mindmap_overview', {}],
  ['mindmap_tree', {}], ['tag_plan', {}], ['comment_audit', {}], ['lint_check', {}],
  ['lint_commands', {}], ['formal_check', {}], ['catalog_index', {}], ['autopilot_status', {}],
  ['deadlock_scan', {}], ['package_plan', {}], ['schedule_due', {}], ['closure_show', {}],
  ['boundaries_check', {}], ['packages_report', {}], ['memory_feedback_list', {}],
  ['memory_learned_list', {}], ['board_stories', {}], ['client_messages', {}],
  ['staffing_report', {}], ['goal_trail', { goal: GOAL }], ['list_languages', {}],
  ['get_language', { id: 'javascript' }],
]

/** These two take no project folder. */
const NO_DEST = ['list_services', 'get_service', 'list_languages', 'get_language']

/** The only call allowed to error: the fixture has no board for the team it asks about. */
const EXPECTED_ERRORS = ['needs_attention']

/** Tools that write and name no result key. */
const WRITES = [
  ['board_add_goal', { goal: NEW_GOAL, title: 'first' }],
  ['board_move_goal', { goal: NEW_GOAL, state: 'ready' }],
]

test('unnamedKeys reports only the keys a format does not name', () => {
  assert.deepEqual(unnamedKeys('strictness_show', { zzz: 1 }), ['zzz'])
  assert.deepEqual(unnamedKeys('no_such_tool', { zzz: 1 }), [])
  assert.deepEqual(unnamedKeys('strictness_show', 'text'), [])
})

test('every tool called here names every key it returns; one error is expected', async () => {
  const { dest } = makeProject()
  const server = await openServer(dest)
  const extra = []
  const ran = []
  const errored = []
  const warned = []
  try {
    for (const [name, args] of [...READS, ...WRITES]) {
      const given = NO_DEST.includes(name) ? args : { dest, ...args }
      const out = await server.call(name, given)
      if (out.isError) {
        errored.push(name)
        continue
      }
      ran.push(name)
      if (out.structured.formatWarning !== undefined) warned.push(name)
      const written = WRITES.some(([write]) => write === name)
      const keys = written ? Object.keys(out.structured) : unnamedKeys(name, out.structured)
      if (keys.length > 0) extra.push(`${name}: ${keys}`)
    }
  } finally {
    server.close()
  }
  assert.deepEqual(extra, [])
  assert.deepEqual(warned, [], 'a live result breaks its declared kinds')
  assert.deepEqual(errored, EXPECTED_ERRORS)
  assert.equal(ran.length, READS.length + WRITES.length - EXPECTED_ERRORS.length)
})

/** A project with git history and a tag, a saved mind map, and a file changed since the map. */
async function changedProject() {
  const { dest } = makeProject()
  const git = (...args) => execFileSync('git', args, { cwd: dest, stdio: 'ignore' })
  fs.mkdirSync(path.join(dest, 'src'), { recursive: true })
  const write = (name, text) => fs.writeFileSync(path.join(dest, 'src', name), text)
  write('a.py', '"""Doc."""\nimport os\n\ndef f():\n    return os.getcwd()\n')
  write('b.py', 'from a import f\n\ndef g():\n    return f()\n')
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 't')
  git('config', 'user.email', 't@t')
  git('add', '.')
  git('commit', '-q', '-m', 'feat: first')
  git('tag', '-a', 'v1.0.0', '-m', 'one')
  return dest
}

/** Reads whose keys depend on the project state: a tag, a changed map, each query mode. */
const STATE_READS = [
  ['tag_history', {}], ['tag_history', { save: true }], ['version_check', {}],
  ['mindmap_overview', {}], ['mindmap_tree', { node: 'src/a.py' }],
  ['mindmap_tree', { node: 'src' }],
  ['mindmap_query', { symbol: 'f' }], ['mindmap_query', { search: 'print' }],
  ['mindmap_query', { file: 'src/a.py' }], ['mindmap_query', { module: 'src' }],
  ['mindmap_query', { library: 'os' }], ['mindmap_query', { library: 'fs' }],
]

test('reads in a tagged project with a changed map name every key and break no kind', async () => {
  const dest = await changedProject()
  const server = await openServer(dest)
  const problems = []
  try {
    await server.call('mindmap_build', { dest, save: true })
    fs.writeFileSync(path.join(dest, 'new.py'), 'x = 1\n')
    for (const [name, args] of STATE_READS) {
      const out = await server.call(name, { dest, ...args })
      const keys = out.isError ? [out.text] : unnamedKeys(name, out.structured)
      const warning = out.structured?.formatWarning
      const where = `${name} ${JSON.stringify(args)}`
      if (keys.length > 0 || warning) problems.push(`${where}: ${keys} ${warning ?? ''}`)
    }
    const overview = await server.call('mindmap_overview', { dest })
    assert.equal(typeof overview.structured.next, 'string', 'the changed-files state was reached')
  } finally {
    server.close()
  }
  assert.deepEqual(problems, [])
})

test('three no-result tools return an empty object live', async () => {
  const { dest } = makeProject()
  const lead = await openServer(dest, SEAT.lead)
  const orchestration = await openServer(dest, ORCHESTRATION)
  try {
    const opened = await lead.call('thread_open', {
      dest, goal: GOAL, topic: 'a question', agent: SEAT.lead, team: TEAM, body: 'hello',
    })
    const thread = opened.structured.thread
    const calls = [
      [lead, 'thread_mark_read', { thread, agent: SEAT.lead }],
      [lead, 'thread_resolve', { thread, agent: SEAT.lead }],
      [orchestration, 'board_allow_same_team', { goal: GOAL, team: TEAM, reason: 'small team' }],
    ]
    for (const [server, name, args] of calls) {
      const out = await server.call(name, { dest, ...args })
      assert.equal(out.isError, false, out.text)
      assert.deepEqual(out.structured, {}, name)
    }
  } finally {
    lead.close()
    orchestration.close()
  }
})
