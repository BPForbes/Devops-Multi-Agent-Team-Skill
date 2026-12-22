// Acceptance: the nine MCP tools of the work-item words.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  GOAL, GOAL_B, GOAL_C, ORCHESTRATION, OTHER_TEAM, SEAT, TEAM, makeProject, patchGoal,
  readBoard,
} from '../scripts/devops-acceptance-fixture.mjs'
import { expectedOrder } from '../scripts/devops-clock-sprint-steps.mjs'
import { makeHandoff } from '../scripts/devops-handoff.mjs'
import { BOARD_FILE } from '../scripts/devops-board.mjs'
import { CLOCK_FILE, JOINT, indexOf, meetingsOf } from '../scripts/devops-clock.mjs'
import {
  ACTIVITY_TOOLS, GATE_ALLOW, GATE_REFUSE, waitsForMeeting,
} from '../scripts/devops-meeting-gate.mjs'
import { boardChange, clockTeams, judgeFor, readClock } from '../scripts/devops-orchestrate.mjs'
import { TOOL_VERB, VERBS, holdsRole } from '../scripts/devops-permissions.mjs'
import { setStrictness } from '../scripts/devops-strictness.mjs'
import { ARTIFACTS, REVIEW_FIXTURE, securityReviewOf } from '../scripts/devops-review-fixture.mjs'
import { verdictGaps } from '../scripts/devops-scrum.mjs'
import { STATUSES } from '../scripts/devops-status.mjs'

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs')
const TOOL = Object.freeze({
  comment: 'work_comment', hours: 'work_hours', budget: 'work_budget', reassign: 'work_reassign',
  status: 'goal_status', concern: 'goal_concern', closure: 'closure_show', close: 'goal_close',
  duty: 'duty_run', roles: 'roles_balance',
})
const NAMES = Object.values(TOOL)
const READ_ONLY = [TOOL.status, TOOL.closure, TOOL.roles]
const ORCHESTRATION_ONLY = [
  TOOL.concern, TOOL.close, TOOL.duty, TOOL.roles, 'board_allow_same_team',
]
const SPOOF_FIELDS = [
  'caller', 'role', 'as', 'personToken', 'token', 'seat', 'person', 'by', 'agent', 'level',
]
const KINDS = ['discussion', 'checkin', 'bug', 'repro', 'review']
const MAX_HOURS = 24
const MAX_TEXT = 10000
const MAX_NOTE = 500
const SHA = 'a'.repeat(40)
const REQUEST_MS = 8000
const ARGS_OF = {
  goal_concern: { goal: GOAL, kind: 'found', branch: 'b', commit: SHA },
  goal_close: { goal: GOAL },
  board_allow_same_team: { goal: GOAL, team: TEAM, reason: 'busy' },
  duty_run: {},
  roles_balance: {},
}
/** Placeholder arguments that satisfy a tool's schema, so a call reaches authorization. */
function validArgs(schema) {
  const sample = spec => {
    if (spec.enum) return spec.enum[0]
    if (spec.type === 'array') return Array(spec.minItems ?? 0).fill(sample(spec.items ?? {}))
    if (spec.type === 'object') return validArgs(spec)
    if (spec.type === 'integer' || spec.type === 'number') return spec.minimum ?? 1
    if (spec.type === 'boolean') return false
    return 'x'
  }
  return Object.fromEntries((schema.required ?? [])
    .map(key => [key, sample(schema.properties[key] ?? {})]))
}
/** What each tool's own body says to the placeholder arguments, once the guard let the call in. */
const EXISTING_ORCHESTRATION_ONLY = {
  board_spin_up: /needs a goal hash/,
  report_prepare: /unknown report: x/,
  report_forward: /unknown sprint: x/,
  board_allow_same_team: /goal is not on the board: x/,
  work_assign: /goal is not on the board: x/,
  autopilot_draft: /is an agent hash: x/,
  loop_advance: /no-sprint/,
  catalog_finalize: /x is not final/,
}

function reader(child, waiting) {
  let buffer = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    buffer += chunk
    for (let i = buffer.indexOf('\n'); i !== -1; i = buffer.indexOf('\n')) {
      const line = buffer.slice(0, i)
      buffer = buffer.slice(i + 1)
      try {
        const message = JSON.parse(line)
        if (message.id !== undefined && !message.method) waiting.get(message.id)?.(message)
      } catch {
        waiting.get('noise')?.(line)
      }
    }
  })
}

function rpcOf(child, waiting) {
  const send = message => child.stdin.write(`${JSON.stringify(message)}\n`)
  let id = 0
  const rpc = (method, params) => new Promise((resolve, reject) => {
    id += 1
    const mine = id
    const timer = setTimeout(() => reject(new Error(`${method} timed out`)), REQUEST_MS)
    waiting.set(mine, message => {
      clearTimeout(timer)
      resolve(message)
    })
    send({ jsonrpc: '2.0', id: mine, method, params })
  })
  return { send, rpc }
}

/** Forwards the shape recording switch to the server child. */
const recording = () => (process.env.DEVOPS_RECORD_SHAPES
  ? { DEVOPS_RECORD_SHAPES: process.env.DEVOPS_RECORD_SHAPES } : {})

function client(env, clientName = 'test') {
  const child = spawn('node', [SERVER], {
    cwd: os.tmpdir(), env: { PATH: process.env.PATH, ...recording(), ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const waiting = new Map()
  reader(child, waiting)
  const { send, rpc } = rpcOf(child, waiting)
  const call = async (name, args = {}) => {
    const response = await rpc('tools/call', { name, arguments: args })
    const text = response.result?.content?.[0]?.text ?? response.error?.message ?? ''
    return { isError: response.result?.isError === true || response.error !== undefined, text }
  }
  const info = { name: clientName, version: '0' }
  const params = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: info }
  const close = () => child.kill()
  return rpc('initialize', params).then(() => {
    send({ jsonrpc: '2.0', method: 'notifications/initialized' })
    return { rpc, call, close }
  }, error => {
    close()
    throw error
  })
}

async function listed(env) {
  const c = await client(env)
  try {
    const tools = (await c.rpc('tools/list')).result.tools
    return { c, tools }
  } catch (error) {
    c.close()
    throw error
  }
}

const toolOf = (tools, name) => {
  const found = tools.find(t => t.name === name)
  assert.ok(found, `tool ${name} is listed`)
  return found
}

async function withServer(env, body) {
  const server = await listed(env)
  try {
    await body(server)
  } finally {
    server.c.close()
  }
}

test('each word has its named tool and no other tool answers to it', async () => {
  await withServer({}, ({ tools }) => {
    for (const name of NAMES) toolOf(tools, name)
    assert.equal(new Set(tools.map(t => t.name)).size, tools.length, 'tool names are unique')
  })
})

test('every schema is closed and offers no field a caller could spoof', async () => {
  await withServer({}, ({ tools }) => {
    for (const name of NAMES) {
      const { inputSchema: schema } = toolOf(tools, name)
      assert.equal(schema.type, 'object')
      assert.equal(schema.additionalProperties, false, `${name} schema is closed`)
      for (const field of SPOOF_FIELDS) {
        assert.equal(schema.properties?.[field], undefined, `${name} has no ${field}`)
      }
    }
  })
})

test('only the two read tools are read-only, none is destructive', async () => {
  await withServer({}, ({ tools }) => {
    for (const name of NAMES) {
      const { annotations } = toolOf(tools, name)
      assert.equal(annotations.destructiveHint, false, name)
      assert.equal(annotations.readOnlyHint, READ_ONLY.includes(name), name)
    }
    assert.ok(!tools.some(t => /closure/.test(t.name) && t.annotations?.readOnlyHint === false),
      'no tool writes the closure level')
  })
})

test('the schemas carry the exact limits', async () => {
  await withServer({}, ({ tools }) => {
    const props = name => toolOf(tools, name).inputSchema.properties
    assert.equal(props(TOOL.hours).hours.maximum, MAX_HOURS)
    assert.ok(props(TOOL.hours).hours.exclusiveMinimum === 0 || props(TOOL.hours).hours.minimum > 0)
    assert.equal(props(TOOL.hours).note.maxLength, MAX_NOTE)
    assert.equal(props(TOOL.comment).text.maxLength, MAX_TEXT)
    assert.deepEqual([...props(TOOL.comment).kind.enum].sort(), [...KINDS].sort())
    assert.deepEqual([...props(TOOL.budget).unit.enum].sort(), ['hours', 'points'])
    for (const field of ['low', 'likely', 'high', 'confidence']) {
      assert.ok(props(TOOL.budget)[field], `work_budget takes ${field}`)
    }
    assert.equal(props(TOOL.budget).confidence.exclusiveMaximum, 1)
    assert.deepEqual([...props(TOOL.concern).kind.enum].sort(), ['fixed', 'found'])
    assert.ok(props(TOOL.concern).commit.pattern, 'a commit has a pattern')
  })
})

test('a typed caller is refused by the closed schema', async () => {
  const { dest, work } = makeProject()
  for (const env of [{ DEVOPS_SEAT: SEAT.coder }, {}]) {
    await withServer({ DEVOPS_MCP_ROOTS: dest, ...env }, async ({ c }) => {
      const out = await c.call(TOOL.hours, { dest, work: work.main, hours: 1, caller: SEAT.lead })
      assert.equal(out.isError, true)
      assert.match(out.text, /caller|additional|not allowed|unknown|cannot act as/i)
    })
  }
})

test('a server bound to a seat acts as that seat', async () => {
  const { dest, work } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.coder }, async ({ c }) => {
    const own = await c.call(TOOL.hours, { dest, work: work.main, hours: 1 })
    assert.equal(own.isError, false, own.text)
    assert.equal(JSON.parse(own.text).logged, 1)
  })
})

test('an unbound server acts as orchestration, which may not log hours', async () => {
  const { dest, work } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest }, async ({ c }) => {
    const out = await c.call(TOOL.hours, { dest, work: work.main, hours: 1 })
    assert.equal(out.isError, true)
    assert.match(out.text, /assign|only|may not/i)
    assert.deepEqual(JSON.stringify(readBoard(dest).assignments[work.main]).includes('"hours":1'),
      false)
  })
})

test('orchestration-only tools refuse a seat and accept orchestration', async () => {
  const input = { goal: GOAL, kind: 'found', branch: 'b', commit: SHA }
  for (const env of [{ DEVOPS_SEAT: ORCHESTRATION }, {}]) {
    const { dest } = makeProject()
    await withServer({ DEVOPS_MCP_ROOTS: dest, ...env }, async ({ c }) => {
      const done = await c.call(TOOL.concern, { dest, ...input })
      assert.equal(done.isError, false, done.text)
      assert.equal(readBoard(dest).goals[GOAL].concerns.found.commit, SHA)
      for (const name of [TOOL.duty]) {
        assert.equal((await c.call(name, { dest })).isError, false, name)
      }
    })
  }
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.lead }, async ({ c }) => {
    for (const name of ORCHESTRATION_ONLY) {
      const out = await c.call(name, { dest, ...ARGS_OF[name] })
      assert.equal(out.isError, true, name)
      assert.match(out.text, /only Orchestration|orch/i, name)
    }
    assert.equal(readBoard(dest).goals[GOAL].concerns, undefined)
  })
})

test('the orchestrator bound as orchestration is not refused by the existing tools', async () => {
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: ORCHESTRATION }, async ({ c, tools }) => {
    for (const [name, expected] of Object.entries(EXISTING_ORCHESTRATION_ONLY)) {
      const schema = tools.find(t => t.name === name).inputSchema
      const out = await c.call(name, { ...validArgs(schema), dest })
      assert.match(out.text, expected, `${name}: the tool body did not answer the call`)
      assert.doesNotMatch(out.text, /only Orchestration/, `${name} refused the orchestrator`)
      assert.doesNotMatch(out.text, /must have required|must be (string|array)|must NOT/,
        `${name}: schema validation stopped the call before authorization`)
      assert.doesNotMatch(out.text, /unknown verb|bound to|cannot act as|may not use/,
        `${name}: refused by the guard instead of reaching the tool`)
      assert.ok((TOOL_VERB[name] ?? name) in VERBS, `${name} has a permission row`)
    }
  })
})

test('no tool sets the closure level, and closure_show ignores a level argument', async () => {
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.lead }, async ({ c, tools }) => {
    assert.ok(!tools.some(t => /closure/.test(t.name) && t.name !== TOOL.closure))
    const out = await c.call(TOOL.closure, { dest, level: 'bugs-evidenced' })
    assert.equal(out.isError, true, 'a level argument is outside the closed schema')
    assert.equal(JSON.parse((await c.call(TOOL.closure, { dest })).text).level, 'all')
  })
})

test('an argument outside the schema is refused by the server', async () => {
  const { dest, work } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.coder }, async ({ c }) => {
    const extra = await c.call(TOOL.hours, { dest, work: work.main, hours: 1, role: 'lead' })
    assert.equal(extra.isError, true)
    const high = await c.call(TOOL.hours, { dest, work: work.main, hours: MAX_HOURS + 1 })
    assert.equal(high.isError, true)
    const low = await c.call(TOOL.hours, { dest, work: work.main, hours: -1 })
    assert.equal(low.isError, true)
  })
})

test('a stranger or the wrong role is refused on each role-checked tool', async () => {
  const { dest, work } = makeProject()
  const denials = [
    [TOOL.comment, 'outsider', { goal: GOAL, text: 'x' }],
    [TOOL.hours, 'lead', { work: work.main, hours: 1 }],
    [TOOL.budget, 'coder', { work: work.main, amount: 3 }],
    [TOOL.reassign, 'coder', { work: work.main, agents: [SEAT.coder2] }],
  ]
  for (const [name, who, input] of denials) {
    await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT[who] }, async ({ c }) => {
      const out = await c.call(name, { dest, ...input })
      assert.equal(out.isError, true, `${name} as ${who}`)
      assert.match(out.text, /needs|may not|only|refus/i, `${name} as ${who}: ${out.text}`)
    })
  }
})

test('goal_status answers any seat; an unknown or odd goal is refused', async () => {
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.outsider }, async ({ c }) => {
    const out = await c.call(TOOL.status, { dest, goal: GOAL })
    assert.equal(out.isError, false, out.text)
    assert.equal(JSON.parse(out.text).goal, GOAL)
    for (const goal of ['goal-ffffff', '__proto__']) {
      assert.equal((await c.call(TOOL.status, { dest, goal })).isError, true, goal)
    }
  })
})

/** A goal patch for each status word, read back through goal_status. */
const STATUS_PATCH = Object.freeze({
  'triaged': { state: 'backlog', kind: 'bug' },
  'open': { state: 'backlog', kind: 'feature' },
  'in-development': { state: 'in_progress' },
  'testing': { state: 'review' },
  'ready-to-test': { state: 'qa' },
  'qa': { state: 'security' },
  'closed-pending-on-human-check': { state: 'done' },
  'closed': { state: 'done', closed: { by: 'client' } },
})

test('goal_status returns every status word as plain text, never fenced', async () => {
  assert.deepEqual([...Object.keys(STATUS_PATCH)].sort(), [...STATUSES].sort())
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.outsider }, async ({ c }) => {
    for (const [word, patch] of Object.entries(STATUS_PATCH)) {
      patchGoal(dest, GOAL, patch)
      const out = await c.call(TOOL.status, { dest, goal: GOAL })
      assert.equal(out.isError, false, out.text)
      assert.equal(JSON.parse(out.text).status, word, out.text)
    }
  })
})

test('onlyOrchestration admits a server bound to orchestration, not another seat', async () => {
  const { dest } = makeProject()
  const draft = { dest, ba: SEAT.lead, tasks: [{ title: 'Make slugify safe' }] }
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: ORCHESTRATION }, async ({ c }) => {
    const done = await c.call('autopilot_draft', draft)
    assert.equal(done.isError, false, done.text)
    assert.equal((await c.call(TOOL.duty, { dest })).isError, false)
  })
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.lead }, async ({ c }) => {
    const refused = await c.call('autopilot_draft', draft)
    assert.equal(refused.isError, true)
    assert.match(refused.text, /needs orch or ba|only Orchestration/)
    assert.match((await c.call(TOOL.duty, { dest })).text, /only Orchestration/)
  })
})

test('a seat that is not on a goal cannot comment on it through thread_open', async () => {
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.outsider }, async ({ c }) => {
    const out = await c.call('thread_open', {
      dest, goal: GOAL, topic: 'x', agent: SEAT.outsider, team: 'team-aaaaaa', body: 'hello',
    })
    assert.equal(out.isError, true)
    assert.match(out.text, /thread_open|needs/)
  })
})

test('a circle back: thread_open to one seat adds it and costs no ticks', async () => {
  const { dest, work } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest }, async ({ c }) => {
    await c.call('clock_advance', { dest, ticks: 1 })
  })
  const before = JSON.stringify(readClock(dest).items)
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.coder }, async ({ c }) => {
    const out = await c.call('thread_open', {
      dest, goal: GOAL, topic: 'parser', agent: SEAT.coder, team: TEAM,
      body: 'Which parser do we keep?', to: SEAT.coder2,
    })
    assert.equal(out.isError, false, out.text)
    const id = JSON.parse(out.text).thread
    const board = readBoard(dest)
    assert.equal(board.threads[id].to, SEAT.coder2)
    assert.ok(board.threads[id].participants.includes(SEAT.coder2))
    const bad = await c.call('thread_open', {
      dest, goal: GOAL, topic: 'parser', agent: SEAT.coder, team: TEAM, body: 'x',
      to: 'not-a-hash',
    })
    assert.equal(bad.isError, true)
  })
  assert.equal(JSON.stringify(readClock(dest).items), before, 'the circle back spends no ticks')
  assert.equal(typeof work.main, 'string')
})

test('a circle back with needs is routed by Orchestration to a seat in that job', async () => {
  const { dest } = makeProject()
  const ask = { goal: GOAL, topic: 'parser', agent: SEAT.coder, team: TEAM, body: 'Which one?' }
  const out = await callAs(dest, SEAT.coder, 'thread_open', { ...ask, needs: 'coder' })
  assert.equal(out.isError, false, out.text)
  const row = readBoard(dest).threads[JSON.parse(out.text).thread]
  assert.notEqual(row.to, SEAT.coder, 'never the asker')
  assert.equal(readBoard(dest).seatRoles[row.to].current, 'coder')
  assert.deepEqual(row.routed, { by: 'orchestration', needs: 'coder' })
  assert.ok(row.participants.includes(row.to))
  const none = await callAs(dest, SEAT.coder, 'thread_open', { ...ask, needs: 'cleaner' })
  assert.match(none.text, /no other seat acts as cleaner/)
  const bad = await callAs(dest, SEAT.coder, 'thread_open', { ...ask, needs: 'wizard' })
  assert.match(bad.text, /not a team job/)
})

test('handoff_send carries the optional tree: a full hash is kept, else refused', async () => {
  const { dest } = makeProject()
  const review = tree => makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    item: 'item-3c9e41', goal: GOAL, signedBy: SEAT.coder, fromAgent: SEAT.coder, fromTeam: TEAM,
    toAgent: '', toTeam: 'team-b9b9b9', reason: 'ready for review',
    created: '2026-11-23T10:00:00Z', tree,
  })
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.coder }, async ({ c }) => {
    const send = tree => c.call('handoff_send', { dest, caller: SEAT.coder, payload: review(tree) })
    const bad = await send('not-a-tree')
    assert.equal(bad.isError, true)
    assert.match(bad.text, /tree must be a full git tree id/)
    const sent = await send(SHA)
    assert.equal(sent.isError, false, sent.text)
    const kept = Object.values(readBoard(dest).handoffs).map(h => h.payload.tree)
    assert.ok(kept.includes(SHA))
  })
})

test('no listed tool advertises a root anyOf, oneOf or allOf', async () => {
  await withServer({}, ({ tools }) => {
    for (const tool of tools) {
      for (const key of ['anyOf', 'oneOf', 'allOf']) {
        assert.equal(tool.inputSchema[key], undefined, `${tool.name} lists a root ${key}`)
      }
      assert.equal(tool.argumentRules, undefined, `${tool.name} does not list its rules`)
    }
  })
})

test('a server bound as orchestration may assign work to another seat', async () => {
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: ORCHESTRATION }, async ({ c }) => {
    const out = await c.call('work_assign', {
      dest, goal: GOAL, job: 'coder', agent: SEAT.idle, team: TEAM, description: 'more',
    })
    assert.equal(out.isError, false, out.text)
    const { id } = JSON.parse(out.text)
    const row = Object.values(readBoard(dest)).map(part => part?.[id]).find(Boolean)
    assert.equal(row?.agent, SEAT.idle, 'the assignment records the intended seat')
    assert.equal(row?.job, 'coder')
  })
})

test('a server bound as orchestration routes a handoff to another seat', async () => {
  const { dest } = makeProject()
  const payload = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    item: 'item-3c9e41', goal: GOAL, signedBy: SEAT.coder, fromAgent: SEAT.coder, fromTeam: TEAM,
    toAgent: '', toTeam: 'team-b9b9b9', reason: 'ready for review',
    created: '2026-11-23T10:00:00Z',
  })
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.coder }, async ({ c }) => {
    const sent = await c.call('handoff_send', { dest, caller: SEAT.coder, payload })
    assert.equal(sent.isError, false, sent.text)
  })
  const id = Object.keys(readBoard(dest).handoffs).find(key =>
    readBoard(dest).handoffs[key].payload.kind === 'coder-to-review')
  const route = { dest, id, agent: SEAT.idle, team: 'team-b9b9b9' }
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: ORCHESTRATION }, async ({ c }) => {
    const early = await c.call('handoff_route', route)
    assert.match(early.text, /waits for its team lead's decision/, early.text)
  })
  const decide = { dest, id, decision: 'approve' }
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.coder2 }, async ({ c }) => {
    const out = await c.call('handoff_lead_decide', { ...decide, caller: SEAT.coder2 })
    assert.match(out.text, /only team-000001's lead/, out.text)
  })
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.lead }, async ({ c }) => {
    const out = await c.call('handoff_lead_decide', { ...decide, caller: SEAT.lead })
    assert.equal(out.isError, false, out.text)
    assert.equal(readBoard(dest).handoffs[id].lead_ok.by, SEAT.lead)
  })
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: ORCHESTRATION }, async ({ c }) => {
    const out = await c.call('handoff_route', route)
    assert.doesNotMatch(out.text, /bound to|cannot act as/, out.text)
    const routed = readBoard(dest).handoffs[id]
    assert.equal(routed.payload.to.agent, SEAT.idle, out.text)
  })
})

/** The project's security sign-off row. */
const signedRow = dest => Object.values(readBoard(dest).handoffs)
  .find(h => h.payload.kind === 'security-signoff')

/** A project where QA handed `item` to the Security seat, ready for its sign-off. */
async function qaHandedToSecurity(item) {
  const { dest } = makeProject()
  const payload = makeHandoff('qa-to-security', {
    item, goal: GOAL, signedBy: SEAT.qa, fromAgent: SEAT.qa, fromTeam: 'team-b2b2b2',
    toAgent: SEAT.security, toTeam: 'team-b3b3b3', reason: 'qa passed',
    created: '2026-11-23T10:00:00Z', artifacts: ARTIFACTS,
  })
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.qa }, async ({ c }) => {
    const out = await c.call('handoff_send', { dest, caller: SEAT.qa, payload })
    assert.equal(out.isError, false, out.text)
  })
  return dest
}

/**
 * Security's sign-off of `item` with `method`, from client `name` with the
 * seat setup `setup` (DEVOPS_SEAT is the Security seat unless it says so).
 */
async function signOff(dest, { name, setup, item, method }) {
  const env = { DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.security, ...setup }
  Object.keys(env).filter(key => env[key] === undefined).forEach(key => delete env[key])
  const c = await client(env, name)
  try {
    const payload = makeHandoff('security-signoff', {
      item, goal: GOAL, signedBy: SEAT.security, fromAgent: SEAT.security,
      fromTeam: 'team-b3b3b3', created: '2026-11-23T10:00:00Z', result: 'clear',
      securityReview: { ...securityReviewOf(item), method }, artifacts: ARTIFACTS,
    })
    return await c.call('handoff_send', { dest, caller: SEAT.security, payload })
  } finally {
    c.close()
  }
}

test('the security method is bound to the host the MCP client names', async () => {
  const item = 'item-3c9e41'
  const claude = await qaHandedToSecurity(item)
  const onClaude = method => signOff(claude, { name: 'claude-code', item, method })
  const manual = await onClaude('manual read-through')
  assert.match(manual.text, /method on this host is exactly \/security-review/, manual.text)
  const command = await onClaude('/security-review')
  assert.equal(command.isError, false, command.text)
  assert.equal(signedRow(claude).host, 'claude')
  const typo = await qaHandedToSecurity(item)
  const onTypo = method => signOff(typo, {
    name: 'test', setup: { DEVOPS_HOST: 'claude-code' }, item, method,
  })
  assert.match((await onTypo('no host command')).text, /exactly \/security-review/)
  assert.equal((await onTypo('/security-review')).isError, false)
  const other = await qaHandedToSecurity(item)
  const onOther = method => signOff(other, { name: 'windsurf', item, method })
  assert.match((await onOther('manual')).text, /exactly no host command/)
  const named = await onOther('/security-review')
  assert.match(named.text, /method on this host is exactly no host command/, named.text)
  const none = await onOther('no host command')
  assert.equal(none.isError, false, none.text)
  assert.equal(signedRow(other).host, 'windsurf')
})

test('an unbound server does not lend its host to the seat it signs for', async () => {
  const item = 'item-3c9e41'
  const dest = await qaHandedToSecurity(item)
  const setup = { DEVOPS_SEAT: undefined }
  const out = await signOff(dest, { name: 'claude-code', setup, item, method: 'manual' })
  assert.equal(out.isError, false, out.text)
  assert.equal(signedRow(dest).host, 'unknown')
})

/** Moves the clock to `at` with every meeting before it waived, as a sprint that ran there. */
function waiveUntil(dest, at) {
  const state = readClock(dest)
  state.now = indexOf(at)
  const teams = clockTeams(readBoard(dest), at.sprint)
  for (const m of meetingsOf(state, teams)) {
    if (m.start < state.now) state.waived[m.id] = { by: 'client', reason: 'test', at: 't' }
  }
  fs.writeFileSync(path.join(dest, CLOCK_FILE), JSON.stringify(state))
}

/** Runs one tool as `seat` on the project at `dest`; `{ isError, text }`. */
async function callAs(dest, seat, name, args) {
  let out
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: seat }, async ({ c }) => {
    out = await c.call(name, { dest, ...args })
  })
  return out
}

/** Names GOAL's QA and Security teams in its sprint's allocation. */
function allocateJudges(dest) {
  boardChange(dest, board => {
    const sprint = board.goals[GOAL].sprint
    board.allocations[sprint].teams.push(
      { team: 'team-b2b2b2', lead: SEAT.qa, goals: [], qa_goals: [GOAL] },
      { team: 'team-b3b3b3', lead: SEAT.security, goals: [], security_goals: [GOAL] },
    )
    return { board }
  })
}

/** Review, QA and a clear Security sign-off of `item` on GOAL, by the judging teams. */
async function judgedThrough(dest, item) {
  allocateJudges(dest)
  const hops = [
    ['review-to-qa', SEAT.reviewer, 'team-b9b9b9', SEAT.qa, 'team-b2b2b2'],
    ['qa-to-security', SEAT.qa, 'team-b2b2b2', SEAT.security, 'team-b3b3b3'],
  ]
  for (const [kind, from, fromTeam, to, toTeam] of hops) {
    const payload = makeHandoff(kind, {
      item, goal: GOAL, signedBy: from, fromAgent: from, fromTeam, toAgent: to, toTeam,
      reason: 'pass', created: '2026-11-23T10:00:00Z', artifacts: ARTIFACTS,
    })
    const sent = await callAs(dest, from, 'handoff_send', { caller: from, payload })
    assert.equal(sent.isError, false, sent.text)
  }
  const clear = await signOff(dest, { name: 'test', item, method: 'no host command' })
  assert.equal(clear.isError, false, clear.text)
}

test('a newer undecided review request stops QA, Security and the pending status', async () => {
  const { dest } = makeProject()
  allocateJudges(dest)
  const item = 'item-3c9e41'
  const created = '2026-11-23T10:00:00Z'
  const request = () => callAs(dest, SEAT.coder, 'handoff_send', {
    caller: SEAT.coder,
    payload: makeHandoff('coder-to-review', {
      review: REVIEW_FIXTURE, artifacts: ARTIFACTS, item, goal: GOAL,
      signedBy: SEAT.coder, fromAgent: SEAT.coder,
      fromTeam: TEAM, toAgent: '', toTeam: 'team-b9b9b9', reason: 'ready for review', created,
    }),
  })
  const approve = id => callAs(dest, SEAT.lead, 'handoff_lead_decide', {
    caller: SEAT.lead, id, decision: 'approve',
  })
  const hop = (kind, from, fromTeam, to, toTeam) => callAs(dest, from, 'handoff_send', {
    caller: from,
    payload: makeHandoff(kind, {
      item, goal: GOAL, signedBy: from, fromAgent: from, fromTeam, toAgent: to, toTeam,
      reason: 'pass', created, artifacts: ARTIFACTS,
    }),
  })
  const review = () => hop('review-to-qa', SEAT.reviewer, 'team-b9b9b9', SEAT.qa, 'team-b2b2b2')
  const toSecurity = () => hop('qa-to-security', SEAT.qa, 'team-b2b2b2', SEAT.security,
    'team-b3b3b3')
  const clear = () => signOff(dest, { name: 'claude-code', item, method: '/security-review' })
  const status = async () => JSON.parse((await callAs(dest, ORCHESTRATION, 'goal_status', {
    goal: GOAL,
  })).text).status
  const idOf = out => JSON.parse(out.text).id
  const first = idOf(await request())
  assert.equal((await approve(first)).isError, false)
  assert.equal((await review()).isError, false)
  const again = idOf(await request())
  patchGoal(dest, GOAL, { state: 'security' })
  const qa = await toSecurity()
  assert.match(qa.text, new RegExp(`review request ${again} waits for its team lead's decision`))
  const sec = await clear()
  assert.match(sec.text, /security-signoff on goal-a00001 is refused: review request/)
  assert.notEqual(await status(), 'closed-pending-on-human-check')
  assert.equal((await approve(again)).isError, false)
  assert.match((await toSecurity()).text, /has no review-to-qa after it/)
  assert.equal((await review()).isError, false)
  assert.equal((await toSecurity()).isError, false)
  assert.equal((await clear()).isError, false)
  assert.equal(await status(), 'closed-pending-on-human-check')
  const third = idOf(await request())
  assert.equal(await status(), 'testing')
  const sign = async seat => {
    const args = { caller: seat, team: TEAM, goal: GOAL }
    const merged = await callAs(dest, seat, 'goal_merge', { ...args, decision: 'ok' })
    return merged.isError ? merged : callAs(dest, seat, 'goal_done', args)
  }
  assert.equal((await sign(SEAT.coder3)).isError, false, 'the peer step')
  const done = await sign(SEAT.lead)
  assert.match(done.text, new RegExp(`review request ${third} waits for its team lead`), done.text)
})

test('an author-lead is refused; Orchestration lends a seat that decides and signs', async () => {
  const { dest } = makeProject()
  const members = [{ agent: SEAT.lead, role: 'manager' },
    ...[SEAT.coder, SEAT.coder2, SEAT.coder3].map(agent => ({ agent, role: 'coder' }))]
  const opened = await callAs(dest, SEAT.lead, 'team_board_open', {
    team: TEAM, caller: SEAT.lead, members,
  })
  assert.equal(opened.isError, false, opened.text)
  patchGoal(dest, GOAL, { author_agents: [SEAT.lead, SEAT.coder3] })
  const payload = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    item: 'item-3c9e41', goal: GOAL, signedBy: SEAT.coder, fromAgent: SEAT.coder, fromTeam: TEAM,
    toAgent: '', toTeam: 'team-b9b9b9', reason: 'ready for review',
    created: '2026-11-23T10:00:00Z',
  })
  await callAs(dest, SEAT.coder, 'handoff_send', { caller: SEAT.coder, payload })
  const id = Object.keys(readBoard(dest).handoffs).find(key =>
    readBoard(dest).handoffs[key].payload.kind === 'coder-to-review')
  const decide = seat => callAs(dest, seat, 'handoff_lead_decide', {
    caller: seat, id, decision: 'approve',
  })
  const byLead = await decide(SEAT.lead)
  assert.match(byLead.text, new RegExp(`duty_run with signer ${GOAL}`), byLead.text)
  const lent = await callAs(dest, ORCHESTRATION, 'duty_run', { signer: GOAL, lend: SEAT.idle })
  assert.equal(lent.isError, false, lent.text)
  const loan = readBoard(dest).seatRoles[SEAT.idle].temporary
  assert.equal(readBoard(dest).assignments[loan.work].team, TEAM)
  const byLent = await decide(SEAT.idle)
  assert.equal(byLent.isError, false, byLent.text)
  assert.equal(readBoard(dest).handoffs[id].lead_ok.by, SEAT.idle)
  await judgedThrough(dest, 'item-3c9e41')
  patchGoal(dest, GOAL, { state: 'security', signoffs: [], author_agents: [SEAT.lead] })
  const sign = async seat => {
    const args = { caller: seat, team: TEAM, goal: GOAL }
    const merged = await callAs(dest, seat, 'goal_merge', { ...args, decision: 'ok' })
    return merged.isError ? merged : callAs(dest, seat, 'goal_done', args)
  }
  const peer = await sign(SEAT.coder3)
  assert.equal(peer.isError, false, peer.text)
  const leadStep = await sign(SEAT.lead)
  assert.match(leadStep.text, /wrote goal-a00001; another member looks at it/, leadStep.text)
  const lentStep = await sign(SEAT.idle)
  assert.equal(lentStep.isError, false, lentStep.text)
  const steps = readBoard(dest).goals[GOAL].signoffs.map(s => [s.step, s.by])
  assert.deepEqual(steps, [['peer', SEAT.coder3], ['lead', SEAT.idle]])
})

/** The free members of GOAL's building team that judge it when no other team can. */
const FALLBACK = Object.freeze({
  reviewer: 'agent-20000a', qa: 'agent-20000b', security: 'agent-20000c',
})

/** A project where the building team has free members and no team is allocated to judge. */
async function noJudgingTeam(edit = () => {}) {
  const { dest } = makeProject()
  const extra = Object.values(FALLBACK).map(agent => ({ agent, role: 'coder' }))
  const members = [{ agent: SEAT.lead, role: 'manager' },
    ...[SEAT.coder, SEAT.coder2, SEAT.coder3].map(agent => ({ agent, role: 'coder' })), ...extra]
  const opened = await callAs(dest, SEAT.lead, 'team_board_open', {
    team: TEAM, caller: SEAT.lead, members,
  })
  assert.equal(opened.isError, false, opened.text)
  boardChange(dest, board => {
    for (const [id, row] of Object.entries(board.assignments)) {
      if (JUDGE_JOBS.includes(row.job)) delete board.assignments[id]
    }
    for (const job of JUDGE_JOBS) delete board.seatRoles[SEAT[job]]
    Object.assign(board.goals[GOAL], { authors: [TEAM], author_agents: [SEAT.coder, SEAT.coder2] })
    edit(board)
    return { board }
  })
  return dest
}

const JUDGE_JOBS = ['reviewer', 'qa', 'security']
const ITEM = 'item-3c9e41'
const sendTo = (dest, kind, [from, fromTeam], [to, toTeam]) => callAs(dest, from, 'handoff_send', {
  caller: from,
  payload: makeHandoff(kind, {
    item: ITEM, goal: GOAL, signedBy: from, fromAgent: from, fromTeam, toAgent: to, toTeam,
    reason: 'no other team is available', created: '2026-11-23T10:00:00Z', artifacts: ARTIFACTS,
    ...(kind === 'coder-to-review' ? { review: REVIEW_FIXTURE } : {}),
  }),
})

/** Orchestration gives the fallback judge its row for `job`, and the seat accepts it. */
async function takesJob(dest, job) {
  const agent = FALLBACK[job]
  const given = await callAs(dest, ORCHESTRATION, 'work_assign', {
    goal: GOAL, job, agent, team: TEAM, description: `${job} of ${GOAL}`,
  })
  assert.equal(given.isError, false, given.text)
  const id = Object.entries(readBoard(dest).assignments)
    .find(([, row]) => row.agent === agent && row.job === job)[0]
  const taken = await callAs(dest, agent, 'work_accept', { id, agent })
  assert.equal(taken.isError, false, taken.text)
}

test('with no other team a same-team judge works from handoff_send to goal_done', async () => {
  const dest = await noJudgingTeam(board => { delete board.seatRoles[SEAT.idle] })
  for (const job of JUDGE_JOBS) await takesJob(dest, job)
  const own = agent => [agent, TEAM]
  const request = await sendTo(dest, 'coder-to-review', own(SEAT.coder), own(FALLBACK.reviewer))
  assert.equal(request.isError, false, request.text)
  const toQa = await sendTo(dest, 'review-to-qa', own(FALLBACK.reviewer), own(FALLBACK.qa))
  assert.equal(toQa.isError, false, toQa.text)
  const toSecurity = await sendTo(dest, 'qa-to-security', own(FALLBACK.qa), own(FALLBACK.security))
  assert.equal(toSecurity.isError, false, toSecurity.text)
  const clear = await callAs(dest, FALLBACK.security, 'handoff_send', {
    caller: FALLBACK.security,
    payload: makeHandoff('security-signoff', {
      item: ITEM, goal: GOAL, signedBy: FALLBACK.security, fromAgent: FALLBACK.security,
      fromTeam: TEAM, created: '2026-11-23T10:00:00Z', result: 'clear',
      securityReview: { ...securityReviewOf(ITEM), method: 'no host command' },
      artifacts: ARTIFACTS,
    }),
  })
  assert.equal(clear.isError, false, clear.text)
  const rows = readBoard(dest).exceptions
  assert.deepEqual(rows.map(row => [row.fallback, row.goal, row.judge, row.job]),
    JUDGE_JOBS.map(job => [true, GOAL, FALLBACK[job], job]))
  assert.ok(rows.every(row => /no team is allocated/.test(row.reason)))
  patchGoal(dest, GOAL, { state: 'security', signoffs: [] })
  assert.deepEqual(verdictGaps(readBoard(dest), readBoard(dest).goals[GOAL].sprint, GOAL), [])
  for (const seat of [SEAT.coder3, SEAT.lead]) {
    const args = { caller: seat, team: TEAM, goal: GOAL }
    const merged = await callAs(dest, seat, 'goal_merge', { ...args, decision: 'ok' })
    assert.equal(merged.isError, false, merged.text)
    const signed = await callAs(dest, seat, 'goal_done', args)
    assert.equal(signed.isError, false, signed.text)
  }
  assert.equal(readBoard(dest).goals[GOAL].state, 'done')
})

test('handoff_send decides the fallback from the board, not from a claim', async () => {
  const dest = await noJudgingTeam(board => {
    Object.values(board.assignments).find(row => row.agent === SEAT.idle).goal = GOAL_C
  })
  const ask = agent => sendTo(dest, 'coder-to-review', [SEAT.coder, TEAM], [agent, TEAM])
  const claimed = await ask(FALLBACK.reviewer)
  assert.equal(claimed.isError, true, 'the idle seat of another team is available')
  assert.match(claimed.text, /another team|different team|authored/, claimed.text)
  assert.deepEqual(readBoard(dest).exceptions, [])
  boardChange(dest, board => {
    delete board.seatRoles[SEAT.idle]
    return { board }
  })
  const author = await ask(SEAT.coder2)
  assert.equal(author.isError, true, author.text)
  assert.deepEqual(readBoard(dest).exceptions, [])
  const free = await ask(FALLBACK.reviewer)
  assert.equal(free.isError, false, free.text)
  const [row] = readBoard(dest).exceptions
  assert.deepEqual([row.fallback, row.judge, row.job, row.used_by],
    [true, FALLBACK.reviewer, 'reviewer', JSON.parse(free.text).id])
})

test('duty lends the same-team fallback, and the lent judge can act and sign', async () => {
  const dest = await noJudgingTeam(board => {
    delete board.seatRoles[SEAT.idle]
    for (const goal of [GOAL_B, GOAL_C]) board.goals[goal].state = 'done'
    board.goals[GOAL].state = 'review'
  })
  const duty = await callAs(dest, ORCHESTRATION, 'duty_run', { assign: true })
  assert.equal(duty.isError, false, duty.text)
  const [work, row] = Object.entries(readBoard(dest).assignments)
    .find(([, each]) => each.job === 'reviewer')
  const lent = row.agent
  assert.ok(Object.values(FALLBACK).includes(lent), lent)
  assert.equal(readBoard(dest).seatRoles[lent].temporary.goal, GOAL)
  const request = await sendTo(dest, 'coder-to-review', [SEAT.coder, TEAM], [lent, TEAM])
  assert.equal(request.isError, false, request.text)
  const taken = await callAs(dest, lent, 'work_accept', { id: work, agent: lent })
  assert.equal(taken.isError, false, taken.text)
  const other = Object.values(FALLBACK).find(agent => agent !== lent)
  const passed = await sendTo(dest, 'review-to-qa', [lent, TEAM], [other, TEAM])
  assert.equal(passed.isError, false, passed.text)
  const signs = (role, goals) => holdsRole(readBoard(dest), lent, role,
    { goals, mayJudge: judgeFor(dest) })
  assert.equal(signs('reviewer', [GOAL]), true)
  assert.equal(signs('reviewer', [GOAL_B]), false, 'the loan is for GOAL only')
  assert.equal(signs('qa', [GOAL]), false)
})

test('a seat lent for one goal cannot act on another; only Orchestration lends', async () => {
  const { dest } = makeProject()
  const members = [{ agent: SEAT.lead, role: 'manager' },
    ...[SEAT.coder, SEAT.coder2, SEAT.coder3].map(agent => ({ agent, role: 'coder' }))]
  await callAs(dest, SEAT.lead, 'team_board_open', { team: TEAM, caller: SEAT.lead, members })
  const byLead = await callAs(dest, SEAT.lead, 'duty_run', { signer: GOAL, lend: SEAT.idle })
  assert.match(byLead.text, /Orchestration|orchestration/, byLead.text)
  assert.equal(byLead.isError, true)
  const lent = await callAs(dest, ORCHESTRATION, 'duty_run', { signer: GOAL, lend: SEAT.idle })
  assert.equal(lent.isError, false, lent.text)
  patchGoal(dest, GOAL_B, { author_agents: [SEAT.lead], state: 'security', signoffs: [] })
  const payload = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS, item: 'item-3c9e42', goal: GOAL_B,
    signedBy: SEAT.coder3,
    fromAgent: SEAT.coder3, fromTeam: TEAM, toAgent: '', toTeam: 'team-b9b9b9',
    reason: 'ready for review', created: '2026-11-23T10:00:00Z',
  })
  await callAs(dest, SEAT.coder3, 'handoff_send', { caller: SEAT.coder3, payload })
  const id = Object.keys(readBoard(dest).handoffs).find(key =>
    readBoard(dest).handoffs[key].payload.goal === GOAL_B
    && readBoard(dest).handoffs[key].payload.kind === 'coder-to-review')
  const decide = await callAs(dest, SEAT.idle, 'handoff_lead_decide', {
    caller: SEAT.idle, id, decision: 'approve',
  })
  assert.match(decide.text, /agent-10000b is not a member of team-000001/, decide.text)
  const noTeam = { caller: SEAT.idle, goal: GOAL_B, decision: 'ok' }
  const merged = await callAs(dest, SEAT.idle, 'goal_merge', noTeam)
  assert.match(merged.text, /is not a member of team-000001/, merged.text)
})

test('an outside seat may not decide a review request for the sending team', async () => {
  const { dest } = makeProject()
  const payload = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    item: 'item-3c9e41', goal: GOAL, signedBy: SEAT.coder, fromAgent: SEAT.coder, fromTeam: TEAM,
    toAgent: '', toTeam: 'team-b9b9b9', reason: 'ready for review',
    created: '2026-11-23T10:00:00Z',
  })
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.coder }, async ({ c }) => {
    await c.call('handoff_send', { dest, caller: SEAT.coder, payload })
  })
  const id = Object.keys(readBoard(dest).handoffs).find(key =>
    readBoard(dest).handoffs[key].payload.kind === 'coder-to-review')
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.otherLead }, async ({ c }) => {
    const args = { dest, id, decision: 'approve', caller: SEAT.otherLead }
    const out = await c.call('handoff_lead_decide', args)
    assert.match(out.text, /needs lead or member/, out.text)
  })
})

test('a server bound to a seat refuses a typed agent that is another seat', async () => {
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.lead }, async ({ c }) => {
    const asked = { dest, thread: 'thread-000001', agent: SEAT.idle }
    const out = await c.call('thread_mark_read', asked)
    assert.equal(out.isError, true)
    assert.match(out.text, /cannot act as/)
  })
})

test('schedule tools: closed schemas, status and due read-only', async () => {
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.coder }, async ({ c, tools }) => {
    const names = ['schedule_status', 'schedule_due', 'schedule_skip', 'schedule_forward',
      'schedule_book', 'schedule_hold']
    for (const name of names) {
      const { inputSchema, annotations } = toolOf(tools, name)
      assert.equal(inputSchema.additionalProperties, false, `${name} schema is closed`)
      for (const field of SPOOF_FIELDS) assert.equal(inputSchema.properties?.[field], undefined)
      assert.equal(annotations.readOnlyHint, name.endsWith('status') || name.endsWith('due'))
      assert.equal(TOOL_VERB[name] in VERBS, true, `${name} maps to a verb`)
    }
    const status = await c.call('schedule_status', { dest })
    assert.equal(status.isError, false, status.text)
    assert.ok(JSON.parse(status.text).schedule.length > 0)
    const due = await c.call('schedule_due', { dest })
    assert.deepEqual(Object.keys(JSON.parse(due.text)), ['attend', 'forward'])
  })
})

test('clock tools: closed schemas, clock_status read-only, clock_advance for Orchestration',
  async () => {
  const { dest, work } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.coder }, async ({ c, tools }) => {
    for (const name of ['clock_status', 'clock_advance', 'clock_report']) {
      const { inputSchema, annotations } = toolOf(tools, name)
      assert.equal(inputSchema.additionalProperties, false, `${name} schema is closed`)
      for (const field of SPOOF_FIELDS) assert.equal(inputSchema.properties?.[field], undefined)
      assert.equal(annotations.readOnlyHint, name === 'clock_status', name)
      assert.equal(TOOL_VERB[name] in VERBS, true, `${name} maps to a verb`)
    }
    const status = await c.call('clock_status', { dest })
    assert.equal(status.isError, false, status.text)
    assert.match(JSON.parse(status.text).text, /Sprint 1, day 1 of 10, tick 1 of 32/)
    const advanced = await c.call('clock_advance', { dest, ticks: 1 })
    assert.equal(advanced.isError, true)
    assert.match(advanced.text, /needs orch/)
    const both = await c.call('clock_report', { dest, work: work.main, ticks: 1, points: 0.125 })
    assert.equal(both.isError, true, 'ticks and points together are refused')
    const skipped = await c.call('clock_report', { dest, work: work.main, ticks: 1 })
    assert.equal(skipped.isError, false, skipped.text)
    assert.match(JSON.parse(skipped.text).skipped, /no clock/, 'no clock file, nothing recorded')
  })
  await withServer({ DEVOPS_MCP_ROOTS: dest }, async ({ c }) => {
    const out = await c.call('clock_advance', { dest, ticks: 1 })
    assert.equal(out.isError, false, out.text)
    assert.equal(JSON.parse(out.text).stop.kind, 'meeting')
  })
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.lead }, async ({ c }) => {
    const out = await c.call('work_accept', { dest, id: work.main, agent: SEAT.lead })
    assert.equal(out.isError, true)
    assert.match(out.text, /work_accept waits: a meeting is due/)
    const due = await c.call('clock_report', { dest, idle: true, ticks: 1 })
    assert.equal(due.isError, true)
    assert.match(due.text, /clock_report waits: a meeting is due/)
  })
})

test('the meeting gate classifies every write tool once, and names only real tools', async () => {
  await withServer({}, ({ tools }) => {
    const names = new Set(tools.map(t => t.name))
    const refuse = new Set(GATE_REFUSE)
    for (const name of [...GATE_REFUSE, ...GATE_ALLOW]) assert.ok(names.has(name), name)
    assert.ok(GATE_ALLOW.every(name => !refuse.has(name)), 'no tool is in both lists')
    assert.equal(new Set(GATE_ALLOW).size, GATE_ALLOW.length, 'no tool is listed twice')
    const writes = tools.filter(t => t.annotations?.readOnlyHint !== true)
    const loose = writes.filter(t => !refuse.has(t.name) && !GATE_ALLOW.includes(t.name))
    assert.deepEqual(loose.map(t => t.name), [], 'unclassified write tools wait (default-deny)')
    assert.ok(waitsForMeeting({ name: 'brand_new_tool', annotations: {} }))
    assert.ok(!waitsForMeeting({ name: 'clock_status', annotations: { readOnlyHint: true } }))
    for (const name of ACTIVITY_TOOLS) assert.ok(names.has(name), `activity tool ${name}`)
  })
})

test('a comment by a bound seat marks it active on the clock; with no clock nothing is written',
  async () => {
  const { dest } = makeProject()
  const comment = { goal: GOAL, text: 'Which parser do we keep?' }
  const first = await callAs(dest, SEAT.coder, TOOL.comment, comment)
  assert.equal(first.isError, false, first.text)
  assert.equal(fs.existsSync(path.join(dest, CLOCK_FILE)), false, 'no clock file is started')
  await withServer({ DEVOPS_MCP_ROOTS: dest }, async ({ c }) => {
    await c.call('clock_advance', { dest, ticks: 1 })
  })
  assert.equal(readClock(dest).agents[SEAT.coder]?.active, undefined)
  const again = await callAs(dest, SEAT.coder, TOOL.comment, comment)
  assert.equal(again.isError, false, again.text)
  assert.equal(readClock(dest).agents[SEAT.coder].active, readClock(dest).now - 1)
})

/** A project whose clock has started. */
async function clockedProject() {
  const made = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: made.dest }, async ({ c }) => {
    await c.call('clock_advance', { dest: made.dest, ticks: 1 })
  })
  return made.dest
}

const activeOf = (dest, seat) => readClock(dest).agents[seat]?.active

test('a thread opened and a thread reply renew the lease through the server', async () => {
  const dest = await clockedProject()
  const open = { goal: GOAL, topic: 'parser', agent: SEAT.coder, team: TEAM, body: 'Which one?' }
  const opened = await callAs(dest, SEAT.coder, 'thread_open', open)
  assert.equal(opened.isError, false, opened.text)
  assert.equal(activeOf(dest, SEAT.coder), readClock(dest).now - 1, 'asking renews the lease')
  assert.equal(activeOf(dest, SEAT.coder2), undefined)
  const thread = JSON.parse(opened.text).thread
  const reply = { thread, agent: SEAT.coder2, body: 'The old one.' }
  const replied = await callAs(dest, SEAT.coder2, 'thread_reply', reply)
  assert.equal(replied.isError, false, replied.text)
  assert.equal(activeOf(dest, SEAT.coder2), readClock(dest).now - 1, 'answering renews it')
})

test('a hand-off sent by a seat renews its lease through the server', async () => {
  const dest = await clockedProject()
  const payload = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS, item: 'item-3c9e41', goal: GOAL,
    signedBy: SEAT.coder,
    fromAgent: SEAT.coder, fromTeam: TEAM, toAgent: SEAT.reviewer, toTeam: 'team-b9b9b9',
    reason: 'ready for review', created: '2026-11-23T10:00:00Z',
  })
  assert.equal(activeOf(dest, SEAT.coder), undefined)
  const sent = await callAs(dest, SEAT.coder, 'handoff_send', { caller: SEAT.coder, payload })
  assert.equal(sent.isError, false, sent.text)
  assert.equal(activeOf(dest, SEAT.coder), readClock(dest).now - 1)
})

const GATE_TEXT = /waits: a meeting is due/

test('a coder is not held by a due capacity meeting; a lead is; unbound is strict', async () => {
  const { dest, work } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest }, async ({ c }) => {
    const out = await c.call('clock_advance', { dest, ticks: 1 })
    assert.deepEqual(JSON.parse(out.text).stop.meetings.length, 2, 'both capacity meetings')
    const strict = await c.call('clock_report', { dest, idle: true, ticks: 1 })
    assert.match(strict.text, GATE_TEXT, 'an unbound server counts every due meeting')
  })
  const coder = await callAs(dest, SEAT.coder, 'clock_report', { work: work.main, ticks: 2 })
  assert.equal(coder.isError, false, coder.text)
  assert.equal(JSON.parse(coder.text).recorded, 2)
  const lead = await callAs(dest, SEAT.lead, 'clock_report', { idle: true, ticks: 1 })
  assert.match(lead.text, GATE_TEXT)
})

test('day 10: with the review due, finishing work passes the gate; logging new work waits',
  async () => {
  const { dest, work } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest }, async ({ c }) => {
    await c.call('clock_advance', { dest, ticks: 1 })
  })
  waiveUntil(dest, { sprint: 1, day: 10, tick: 2 })
  const status = JSON.parse((await callAs(dest, SEAT.coder, 'clock_status', {})).text)
  assert.deepEqual(status.due.map(m => m.kind), ['review'], 'the joint review is due')
  const done = await callAs(dest, SEAT.coder, 'work_complete', { id: work.main, agent: SEAT.coder })
  assert.equal(done.isError, false, `finishing work needs no new log: ${done.text}`)
  assert.equal(readBoard(dest).assignments[work.main].state, 'done')
  const asked = {
    work_hours: { work: work.main, hours: 1 }, clock_report: { work: work.main, ticks: 1 },
    work_accept: { id: work.main, agent: SEAT.coder },
  }
  for (const [name, args] of Object.entries(asked)) {
    const out = await callAs(dest, SEAT.coder, name, args)
    assert.match(out.text, GATE_TEXT, `${name} waits for the review`)
  }
})

const LEAD_OF = Object.freeze({ [TEAM]: SEAT.lead, [OTHER_TEAM]: SEAT.otherLead })
const DAY_TICKS = 32
const MINUTE_MS = 60000
const MAX_STEPS = 400

/** Finished work keeps the clock from waiting on any seat. */
function clearWorkingSeats(dest) {
  boardChange(dest, board => {
    for (const row of Object.values(board.assignments)) row.state = 'done'
    return { board }
  })
}

function seedHeld(dest, m, n) {
  const team = m.team === JOINT ? TEAM : m.team
  boardChange(dest, board => {
    board.meetings = { ...board.meetings, [`meeting-e2e${n}`]: {
      kind: m.kind, team, lead: LEAD_OF[team], state: 'held',
    } }
    return { board }
  })
  return { id: `meeting-e2e${n}`, lead: LEAD_OF[team] }
}

async function holdThroughMcp(dest, m, n) {
  const { id, lead } = seedHeld(dest, m, n)
  const args = { caller: lead, id, minutes: 1, attendees: [lead] }
  const out = await callAs(dest, lead, 'meeting_hold', args)
  assert.equal(out.isError, false, out.text)
  assert.equal(JSON.parse(out.text).clockMeeting, m.id)
}

const labelOf = m => `d${m.day}t${m.tick}:${m.kind}:${m.team}`

test('clock tools step a two-team sprint: meetings come due in calendar order', async () => {
  const { dest } = makeProject()
  clearWorkingSeats(dest)
  const order = []
  let held = 0
  await withServer({ DEVOPS_MCP_ROOTS: dest }, async ({ c }) => {
    await c.call('clock_advance', { dest, ticks: 1 })
    for (let step = 0; step < MAX_STEPS; step += 1) {
      const status = JSON.parse((await c.call('clock_status', { dest })).text)
      if (status.sprint > 1) break
      for (const m of status.due) {
        order.push(labelOf(m))
        await holdThroughMcp(dest, m, held)
        held += 1
      }
      if (status.due.length > 0) continue
      const out = JSON.parse((await c.call('clock_advance', { dest, ticks: DAY_TICKS })).text)
      assert.deepEqual(out.due, JSON.parse((await c.call('clock_status', { dest })).text).due)
    }
  })
  assert.deepEqual(order, expectedOrder([TEAM, OTHER_TEAM]))
  const after = JSON.parse((await callAs(dest, SEAT.coder, 'clock_status', {})).text)
  assert.equal(after.sprint, 2)
  assert.equal(after.due[0].kind, 'capacity', 'sprint 2 opens with its capacity meeting due')
})

test('meeting_brief is read-only, takes a clock or board id, and no due meeting holds it',
  async () => {
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest }, async ({ c }) => {
    await c.call('clock_advance', { dest, ticks: 1 })
  })
  const files = () => [BOARD_FILE, CLOCK_FILE].map(f => fs.readFileSync(path.join(dest, f), 'utf8'))
  const before = files()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.lead }, async ({ c, tools }) => {
    assert.equal(toolOf(tools, 'meeting_brief').annotations.readOnlyHint, true)
    const status = JSON.parse((await c.call('clock_status', { dest })).text)
    const due = status.due.find(m => m.team === TEAM)
    assert.equal(due.kind, 'capacity', 'the lead\'s own capacity meeting is due')
    const byId = await c.call('meeting_brief', { dest, id: due.id })
    assert.equal(byId.isError, false, byId.text)
    const brief = JSON.parse(byId.text)
    assert.deepEqual([brief.kind, brief.team, brief.f.source], ['capacity', TEAM, 'placeholder'])
    assert.ok(brief.record.raw_points > 0, 'the preview counts the team file seats')
    const byKind = await c.call('meeting_brief', { dest, kind: 'retro', team: TEAM })
    assert.equal(JSON.parse(byKind.text).measured.rho.source, 'placeholder')
    const unknown = await c.call('meeting_brief', { dest, id: 'meeting-000000' })
    assert.match(unknown.text, /unknown meeting/)
    const bare = await c.call('meeting_brief', { dest })
    assert.match(bare.text, /a kind and a team/)
  })
  assert.deepEqual(files(), before, 'the board and the clock are byte for byte as they were')
})

/** A project whose TEAM held capacity and planning, with three sized open items. */
function plannedProject() {
  const { dest, work } = makeProject()
  boardChange(dest, board => {
    const { sprint } = board.goals[GOAL]
    const now = '2026-01-01T00:00:00.000Z'
    const held = (kind, record) => ({
      kind, sprint, team: TEAM, lead: SEAT.lead, state: 'held', held_at: now, record,
    })
    board.meetings = {
      'meeting-a00001': held('capacity', { raw_points: 13, plan_points: 13, sigma_c: 0 }),
      'meeting-a00002': held('planning', { goals: [GOAL] }),
    }
    const size = (id, [low, likely, high]) => {
      board.assignments[id].budget = { unit: 'points', amount: likely, low, likely, high }
    }
    size(work.main, [2, 4, 9])
    size(work.second, [1, 2, 3])
    size(work.other, [3, 5, 14])
    return { board }
  })
  return { dest, work }
}

/** TEAM's lead schedules and holds a daily through the server; returns its id. */
async function holdDaily(c, dest) {
  const sprint = readBoard(dest).goals[GOAL].sprint
  const lead = SEAT.lead
  const made = await c.call('meeting_schedule', {
    dest, caller: lead, sprint, team: TEAM, kind: 'daily',
  })
  const { id } = JSON.parse(made.text)
  const updates = [{ agent: lead, done: 'nothing yet', today: 'the parser' }]
  const out = await c.call('meeting_hold', {
    dest, caller: lead, id, minutes: 5, attendees: [lead], record: { updates },
  })
  assert.equal(out.isError, false, out.text)
  return id
}

test('S-70: a held daily keeps its chance; a later fall names the widest item to re-plan',
  async () => {
  const { dest, work } = plannedProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.lead }, async ({ c }) => {
    const daily = async () => JSON.parse(
      (await c.call('meeting_brief', { dest, kind: 'daily', team: TEAM })).text)
    const first = await daily()
    assert.ok(first.chance_to_finish < 85)
    assert.deepEqual([first.previous_chance, first.replan.work], [null, work.other],
      'no last daily: under 85% names the widest')
    const id = await holdDaily(c, dest)
    assert.equal(readBoard(dest).meetings[id].record.chance_to_finish, first.chance_to_finish)
    const steady = await daily()
    assert.deepEqual([steady.previous_chance, steady.replan], [first.chance_to_finish, null])
    const wider = { dest, work: work.main, amount: 6, low: 2, likely: 6, high: 20 }
    const set = await c.call('work_budget', wider)
    assert.equal(set.isError, false, set.text)
    const fallen = await daily()
    assert.ok(fallen.chance_to_finish < steady.chance_to_finish)
    assert.deepEqual(fallen.replan, { work: work.main, goal: GOAL, te: 7.67, sigma: 3 })
    const row = fallen.open_items.find(item => item.work === work.main)
    assert.deepEqual([row.agent, row.budget, row.te, row.sigma], [SEAT.coder, 6, 7.67, 3])
  })
})

test('a refused write names what failed and leaves every file byte for byte', async () => {
  const { dest, work } = makeProject()
  const files = () => [BOARD_FILE, CLOCK_FILE].map(f => fs.readFileSync(path.join(dest, f), 'utf8'))
  await withServer({ DEVOPS_MCP_ROOTS: dest }, async ({ c }) => {
    await c.call('clock_advance', { dest, ticks: 1 })
  })
  const before = files()
  const route = { id: 'handoff-000000', agent: SEAT.coder, team: TEAM }
  const routed = await callAs(dest, ORCHESTRATION, 'handoff_route', route)
  assert.equal(routed.isError, true)
  assert.match(routed.text, /unknown handoff: handoff-000000/)
  const range = { work: work.main, amount: 3, low: 5, likely: 4, high: 9 }
  const budget = await callAs(dest, SEAT.lead, TOOL.budget, range)
  assert.equal(budget.isError, true)
  const done = await callAs(dest, SEAT.lead, 'goal_status', { goal: 'goal-000000' })
  assert.equal(done.isError, true)
  assert.match(done.text, /goal-000000/)
  assert.deepEqual(files(), before, 'the board and the clock are byte for byte as they were')
})

test('word_outcome reads the state after an unclear call and writes nothing', async () => {
  const { dest } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest }, async ({ c }) => {
    await c.call('clock_advance', { dest, ticks: 1 })
  })
  const files = () => [BOARD_FILE, CLOCK_FILE].map(f => fs.readFileSync(path.join(dest, f), 'utf8'))
  const before = files()
  const ahead = new Date(Date.now() + MINUTE_MS).toISOString()
  const ask = since => callAs(dest, SEAT.coder, 'word_outcome', { word: 'loop-advance', since })
  const quiet = await ask(ahead)
  assert.equal(quiet.isError, false, quiet.text)
  const view = JSON.parse(quiet.text)
  assert.match(view.outcome, /unknown/)
  assert.deepEqual([view.decision, view.state.changed], ['rerun', []])
  const past = new Date(Date.now() - MINUTE_MS).toISOString()
  const moved = await ask(past)
  assert.equal(JSON.parse(moved.text).decision, 'hold')
  const bare = await callAs(dest, SEAT.coder, 'word_outcome', {})
  assert.equal(bare.isError, true)
  assert.deepEqual(files(), before, 'the board and the clock are byte for byte as they were')
})

test('a story is entered, sized, checked by QA and shown to the BA through the tools',
  async () => {
  const { dest } = makeProject()
  const json = async (seat, name, args) => {
    const out = await callAs(dest, seat, name, args)
    assert.equal(out.isError, false, `${name}: ${out.text}`)
    return JSON.parse(out.text)
  }
  const epic = await json(SEAT.ba, 'board_story_enter', { title: 'Slugs', level: 'epic' })
  assert.match(epic.id, /^item-[0-9a-f]{6}$/)
  const story = await json(SEAT.lead, 'board_story_enter', {
    team: TEAM, title: 'Unicode slugs', parent: epic.id, goal: GOAL, criteria: ['Keeps unicode'],
    estimate: { low: 2, likely: 4, high: 6 },
  })
  assert.deepEqual([story.parent, story.kind, story.state], [epic.id, 'virtual', 'entered'])
  const coder = await callAs(dest, SEAT.coder, 'board_story_enter', { title: 'Mine' })
  assert.equal(coder.isError, true, 'a coder does not enter stories')
  // Unsized imported and planned stories go elsewhere: Slugs stays sized.
  const other = await json(SEAT.ba, 'board_story_enter', { title: 'Other', level: 'epic' })
  const imported = await json(SEAT.ba, 'board_story_import', {
    issues: [{ service: 'github', id: '#71', title: 'Circle back', status: 'open',
      parent: other.id }],
  })
  assert.equal(imported.entered.length, 1)
  const again = await json(SEAT.ba, 'board_story_import', {
    issues: [{ service: 'github', id: '#71', title: 'Circle back', status: 'closed' }],
  })
  assert.equal(again.changed.length, 1)
  assert.match(again.changed[0].what, /status/)
  const bare = await callAs(dest, SEAT.ba, 'board_story_plan', {})
  assert.match(bare.text, /needs an epic/)
  const planned = await json(SEAT.ba, 'board_story_plan', { parent: other.id })
  assert.ok(planned.made.length >= 1, 'the other goals get a virtual story each')
  const unknown = await callAs(dest, SEAT.lead, 'board_story_resource',
    { team: TEAM, id: story.id, hash: 'ffffffffffff', why: 'the slug rules' })
  assert.match(unknown.text, /no mind map entry or document has the hash/)
  const byCoder = await callAs(dest, SEAT.coder, 'board_story_criterion',
    { id: story.id, criterion: 1, ok: true })
  assert.match(byCoder.text, /acting as QA/)
  const view = await json(SEAT.ba, 'board_stories', { budget: 8 })
  const top = view.stories.find(row => row.id === epic.id)
  assert.equal(story.counterpart, 'before-review', 'the default strictness is the standard rule')
  assert.deepEqual([top.totals.te_points, top.totals.budget], [5.08, 8],
    'four points and the counterpart of a virtual story')
  assert.ok(top.totals.fits > 0.99)
  assert.equal(view.notices.length, 1, 'the BA sees the issue change')
  assert.deepEqual(view.awaiting_review, [])
})

test('a better idea goes lead, then BA, through the tools; the goal keeps going', async () => {
  const { dest } = makeProject()
  const json = async (seat, name, args) => {
    const out = await callAs(dest, seat, name, args)
    assert.equal(out.isError, false, `${name}: ${out.text}`)
    return JSON.parse(out.text)
  }
  const goalBefore = readBoard(dest).goals[GOAL].state
  const idea = await json(SEAT.coder, 'idea_raise', { goal: GOAL, text: 'Use a trie' })
  assert.match(idea.id, /^idea-[0-9a-f]{6}$/)
  const early = await callAs(dest, SEAT.coder, 'idea_lead_decide',
    { id: idea.id, decision: 'forward' })
  assert.equal(early.isError, true, 'a coder is not the lead')
  const skip = await callAs(dest, SEAT.ba, 'idea_ba_decide',
    { id: idea.id, decision: 'approve', basis: 'the vision' })
  assert.match(skip.text, /with_lead/)
  await json(SEAT.lead, 'idea_lead_decide', { id: idea.id, decision: 'forward' })
  const brief = await json(SEAT.ba, 'ideas_list', { id: idea.id })
  assert.ok(Array.isArray(brief.vision) && Array.isArray(brief.documents))
  await json(SEAT.ba, 'idea_ba_decide',
    { id: idea.id, decision: 'approve', basis: 'The vision asks for fast lookups' })
  const board = readBoard(dest)
  assert.equal(board.ideas[idea.id].state, 'approved')
  assert.equal(board.goals[GOAL].vision.at(-1).source, 'ba', 'the BA updated the vision')
  assert.equal(board.goals[GOAL].state, goalBefore, 'the approved objective went on')
})

test('a client message goes to the BA, who answers from the documents first', async () => {
  const { dest } = makeProject()
  const json = async (seat, name, args) => {
    const out = await callAs(dest, seat, name, args)
    assert.equal(out.isError, false, `${name}: ${out.text}`)
    return JSON.parse(out.text)
  }
  const bySeat = await callAs(dest, SEAT.coder, 'client_message', { text: 'Keep accents?' })
  assert.equal(bySeat.isError, true, 'only Orchestration forwards')
  const sent = await json(ORCHESTRATION, 'client_message', { text: 'Keep accents?', goal: GOAL })
  assert.equal(sent.ba, SEAT.ba)
  const jump = await callAs(dest, SEAT.ba, 'client_message_step',
    { id: sent.id, source: 'client', question: 'Keep accents?' })
  assert.match(jump.text, /check docs before client/)
  const done = await json(SEAT.ba, 'client_message_step',
    { id: sent.id, source: 'docs', found: true, answer: 'Yes, the sprint notes say so' })
  assert.match(done.document, /^doc-[0-9a-f]{6}$/)
  const view = await json(SEAT.ba, 'client_messages', {})
  assert.deepEqual([view.with_ba, view.with_client], [[], []])
  const report = await json(SEAT.ba, 'staffing_report', {})
  assert.equal(report.plan, null, 'no plan stored yet')
  assert.ok(Array.isArray(report.idle) && Array.isArray(report.moves))
})

test('work_budget stores a range; budget_suggest is read-only and writes nothing', async () => {
  const { dest, work } = makeProject()
  await withServer({ DEVOPS_MCP_ROOTS: dest, DEVOPS_SEAT: SEAT.lead }, async ({ c, tools }) => {
    assert.equal(toolOf(tools, 'budget_suggest').annotations.readOnlyHint, true)
    const before = JSON.stringify(readBoard(dest))
    const out = await c.call('budget_suggest', { dest, likely: 4 })
    assert.equal(out.isError, false, out.text)
    const view = JSON.parse(out.text)
    assert.deepEqual([view.amount, view.ticks, view.percent, view.cold], [5.03, 41, 85, true])
    assert.equal(JSON.stringify(readBoard(dest)), before)
    const bad = await c.call('budget_suggest', { dest, likely: 4, low: 5, high: 9 })
    assert.equal(bad.isError, true)
    const unknown = await c.call('budget_suggest', { dest, likely: 4, extra: 1 })
    assert.equal(unknown.isError, true)
    const set = await c.call(TOOL.budget, {
      dest, work: work.main, amount: view.amount, low: 3, likely: 4, high: 9, confidence: 0.85,
    })
    assert.equal(set.isError, false, set.text)
    assert.deepEqual(JSON.parse(set.text).budget.high, 9)
    const refused = await c.call(TOOL.budget, {
      dest, work: work.main, amount: 3, low: 5, likely: 4, high: 9,
    })
    assert.equal(refused.isError, true)
  })
})

test('schedule_book takes helpers of another team through the tool and lists them not required',
  async () => {
  const dest = await clockedProject()
  const goal = Object.keys(readBoard(dest).goals)[0]
  const args = { team: TEAM, kind: 'daily', day: 6, tick: 32, users: [SEAT.lead], goal }
  const bad = await callAs(dest, SEAT.lead, 'schedule_book', { ...args, helpers: ['nobody'] })
  assert.equal(bad.isError, true, 'the schema refuses a helper that is no hash')
  const own = await callAs(dest, SEAT.lead, 'schedule_book', { ...args, helpers: [SEAT.coder] })
  assert.match(own.text, /not a helper/)
  const helper = { ...args, helpers: [SEAT.otherLead] }
  const made = await callAs(dest, SEAT.lead, 'schedule_book', helper)
  assert.equal(made.isError, false, made.text)
  const shown = await callAs(dest, SEAT.lead, 'schedule_status', {})
  const row = JSON.parse(shown.text).schedule.find(r => r.id === JSON.parse(made.text).booked)
  assert.deepEqual([row.users, row.required], [[SEAT.lead], [SEAT.lead]])
})

test('S-39, S-36: the tools hold work on a held story and record the BA check', async () => {
  const { dest } = makeProject()
  setStrictness(dest, { dimension: 'stories', level: '80' })
  const run = (seat, name, args) => callAs(dest, seat, name, args)
  const epic = await run(SEAT.ba, 'board_story_enter', { title: 'E', level: 'epic' })
  const entered = await run(SEAT.ba, 'board_story_enter',
    { title: 'Strict', goal: GOAL, criteria: ['one'], parent: JSON.parse(epic.text).id })
  assert.equal(entered.isError, false, entered.text)
  const { id } = JSON.parse(entered.text)
  const given = await run(ORCHESTRATION, 'work_assign',
    { goal: GOAL, job: 'coder', agent: SEAT.idle, team: TEAM, description: 'more' })
  assert.equal(given.isError, false, given.text)
  const accept = { id: JSON.parse(given.text).id, agent: SEAT.idle }
  const refused = await run(SEAT.idle, 'work_accept', accept)
  assert.match(refused.text, /is held until board_story_issue/)
  const check = { id, criterion: 1, ok: true, as: 'ba' }
  assert.match((await run(SEAT.coder, 'board_story_criterion', check)).text, /Business Analyst/)
  const byBa = await run(SEAT.ba, 'board_story_criterion', check)
  assert.equal(byBa.isError, false, byBa.text)
  assert.equal(readBoard(dest).stories[id].criteria[0].ba.by, SEAT.ba)
  const linked = await run(SEAT.ba, 'board_story_issue',
    { id, issue: { service: 'github', id: '#9' } })
  assert.equal(linked.isError, false, linked.text)
  const accepted = await run(SEAT.idle, 'work_accept', accept)
  assert.equal(accepted.isError, false, accepted.text)
})
