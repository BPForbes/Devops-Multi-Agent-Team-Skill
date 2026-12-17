// S-48 step 5: a real result never holds a key its tool's format does
// not name. The live output schema stays tolerant of extra keys; only
// this test is strict.
import assert from 'node:assert/strict'
import test from 'node:test'

import { GOAL, SEAT, TEAM, makeProject } from '../scripts/devops-acceptance-fixture.mjs'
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
  try {
    for (const [name, args] of [...READS, ...WRITES]) {
      const given = NO_DEST.includes(name) ? args : { dest, ...args }
      const out = await server.call(name, given)
      if (out.isError) {
        errored.push(name)
        continue
      }
      ran.push(name)
      const written = WRITES.some(([write]) => write === name)
      const keys = written ? Object.keys(out.structured) : unnamedKeys(name, out.structured)
      if (keys.length > 0) extra.push(`${name}: ${keys}`)
    }
  } finally {
    server.close()
  }
  assert.deepEqual(extra, [])
  assert.deepEqual(errored, EXPECTED_ERRORS)
  assert.equal(ran.length, READS.length + WRITES.length - EXPECTED_ERRORS.length)
})
