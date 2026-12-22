// Seat tokens for leads and the Business Analyst, the pointers leads open, and
// the signed log of board changes, driven through the server and the scripts.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { issueTokens, verifyToken } from './devops-authority.mjs'
import { BOARD_FILE, assignWork, emptyBoard } from './devops-board.mjs'
import { CHANGES_FILE } from './devops-changes.mjs'
import { KEY_FILE, readJwt, signJwt } from './devops-jwt.mjs'
import { authorize } from './devops-permissions.mjs'
import { mcpClient } from './mcp-stdio-client.mjs'
import { put, readJson, tempDir } from './devops-test-tmp.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const SERVER = path.join(here, '..', 'mcp', 'server.mjs')
const CLI = path.join(here, 'devops-orchestrate.mjs')

const GOAL = 'goal-111111'
const HOME = 'team-a1a1a1'
const HELPERS = 'team-b2b2b2'
const LEAD = 'agent-aaaaaa'
const OTHER_LEAD = 'agent-dddddd'
const CODER = 'agent-bbbbbb'
const HELPER = 'agent-cccccc'
const KEY = 'test-key'

const seeded = () => ({
  ...emptyBoard(),
  sprints: { 'sprint-000001': { name: 'one', status: 'active', goals: [GOAL] } },
  goals: { [GOAL]: { sprint: 'sprint-000001', stage: 'sprint_backlog', authors: [] } },
  allocations: { 'sprint-000001': { teams: [
    { team: HOME, lead: LEAD, seats: [] }, { team: HELPERS, lead: OTHER_LEAD, seats: [] },
  ] } },
})

const work = over => (
  { goal: GOAL, job: 'coder', agent: CODER, team: HOME, description: 'build', ...over })

/** A project with a two-team board and a server on it; `call` returns the parsed result. */
async function project(t) {
  const dir = tempDir('dmat-seats-', { real: true })
  execFileSync('git', ['init', '-q', dir])
  put(dir, BOARD_FILE, seeded())
  const client = await mcpClient(process.execPath, [SERVER], { DEVOPS_MCP_ROOTS: dir })
  t.after(() => client.close())
  const call = async (name, args = {}) => {
    const reply = await client.rpc('tools/call', { name, arguments: { dest: dir, ...args } })
    const { isError, content } = reply.result
    return isError ? { error: content[0].text } : JSON.parse(content[0].text)
  }
  return { dir, call }
}

/** Turns tokens on and returns each seat's token. */
async function issued(call) {
  const made = await call('seat_token_issue')
  const tokens = made.issued.map(row => [row.seat, row.seat_token])
  return Object.fromEntries(tokens)
}

/** Edits the board file the way a hand edit would. */
function edit(dir, change) {
  const board = readJson(dir, BOARD_FILE)
  change(board)
  put(dir, BOARD_FILE, board)
}

test('without tokens a typed lead ID still works, as before', async t => {
  const { call } = await project(t)
  assert.match((await call('work_assign', work())).id, /^work-/)
  assert.equal((await call('seat_token_status')).on, false)
})

test('a lead acts with its token; its typed ID alone no longer counts', async t => {
  const { call } = await project(t)
  const tokens = await issued(call)
  assert.deepEqual(Object.keys(tokens), [LEAD, OTHER_LEAD])
  const teammate = { loop_agent: 'loop-1' }
  assert.match((await call('seat_token_issue', teammate)).error, /unbound caller/)
  assert.match((await call('work_assign', work(teammate))).error, /unbound caller/)
  const typed = await call('work_assign', work({ ...teammate, as_seat: LEAD }))
  assert.match(typed.error, /holds the lead place: pass its seat token/)
  assert.match((await call('work_assign', work({ seat_token: tokens[LEAD] }))).id, /^work-/)
  const wrong = await call('work_assign', work({ seat_token: tokens[OTHER_LEAD] }))
  assert.match(wrong.error, /needs lead or orch/)
  const forged = await call('work_assign', work({ seat_token: `${tokens[LEAD]}x` }))
  assert.match(forged.error, /does not verify/)
})

test('a call cannot name a seat other than the one it is', async t => {
  const { call } = await project(t)
  const tokens = await issued(call)
  const given = await call('work_assign', work({ seat_token: tokens[LEAD] }))
  const teammate = { loop_agent: 'loop-1', as_seat: HELPER }
  const posing = await call('work_accept', { ...teammate, id: given.id, agent: CODER })
  assert.match(posing.error, /this call is agent-cccccc; it cannot act as agent-bbbbbb/)
  const lead = { seat_token: tokens[LEAD] }
  const spoken = await call('team_board_open',
    { ...lead, team: HOME, caller: OTHER_LEAD, members: [] })
  assert.match(spoken.error, /cannot act as agent-dddddd/)
  const mine = { loop_agent: 'loop-2', as_seat: CODER, id: given.id, agent: CODER }
  assert.equal((await call('work_accept', mine)).error, undefined)
})

test('a tool that reads caller gets the seat the token proves', async t => {
  const { call } = await project(t)
  const tokens = await issued(call)
  const members = [{ agent: LEAD, roles: ['manager'] }]
  const team = { team: HOME, members, seat_token: tokens[LEAD] }
  assert.equal((await call('team_board_open', team)).error, undefined)
})

test('a new issue, a new sprint and a firing each end a token', async t => {
  const { dir, call } = await project(t)
  const first = await issued(call)
  const second = await call('seat_token_issue', { seat: LEAD })
  assert.equal(second.issued.length, 1)
  const stale = await call('work_assign', work({ seat_token: first[LEAD] }))
  assert.match(stale.error, /replaced by a newer one/)
  edit(dir, board => { board.sprints['sprint-000002'] = { status: 'active', goals: [] } })
  const old = await call('work_assign', work({ seat_token: second.issued[0].seat_token }))
  assert.match(old.error, /from an earlier sprint/)
  assert.deepEqual(Object.keys(await issued(call)), [LEAD, OTHER_LEAD])
  edit(dir, board => { board.fired = { [LEAD]: { replacement: 'agent-eeeeee' } } })
  const holders = (await call('seat_token_status')).holders.map(row => [row.seat, row.live])
  assert.deepEqual(holders, [['agent-eeeeee', false], [OTHER_LEAD, true]])
})

test('a lead shares a budget with a finished team through a pointer', async t => {
  const { dir, call } = await project(t)
  const busy = await call('work_assign', work({ agent: HELPER, team: HELPERS }))
  const tokens = await issued(call)
  const lead = { seat_token: tokens[LEAD] }
  const source = await call('work_assign', work(lead))
  await call('work_budget', { ...lead, work: source.id, amount: 10 })
  const share = { work: source.id, team: HELPERS, seats: [HELPER], share: 4 }
  assert.match((await call('pointer_open', { ...share, ...lead })).error, /finishes its own/)
  edit(dir, board => { board.assignments[busy.id].state = 'done' })
  const other = await call('pointer_open', { ...share, seat_token: tokens[OTHER_LEAD] })
  assert.match(other.error, /only the team-a1a1a1 lead/)
  const unshared = await call('work_assign', work({ ...lead, agent: HELPER }))
  assert.match(unshared.error, /opens a help pointer/)
  const { id } = await call('pointer_open', { ...share, ...lead })
  const helped = await call('work_assign', work({ ...lead, agent: HELPER }))
  const budget = amount => call('work_budget', { ...lead, work: helped.id, amount })
  assert.match((await budget(5)).error, /has 4 points left of its share/)
  assert.equal((await budget(4)).budget.amount, 4)
  const [pointer] = (await call('seat_token_status')).pointers
  assert.deepEqual([pointer.id, pointer.lead, pointer.live], [id, LEAD, true])
  await call('pointer_close', { ...lead, id })
  assert.equal((await call('seat_token_status')).pointers[0].live, false)
})

test('a judging seat needs a live review pointer unless it has proven itself', () => {
  const board = { ...seeded(), authority: { on: true, tokens: {}, pointers: {} } }
  const given = assignWork(board,
    work({ job: 'reviewer', agent: HELPER, team: HELPERS, by: 'orchestration' }))
  const [pointer] = Object.values(given.board.authority.pointers)
  assert.deepEqual([pointer.kind, pointer.seat, pointer.goal, pointer.step],
    ['review', HELPER, GOAL, 'reviewer'])
  const can = on => authorize('comment', HELPER, on, { goal: GOAL }).ok
  given.board.assignments[given.id].state = 'accepted'
  given.board.seatRoles[HELPER].current = 'reviewer'
  assert.equal(can(given.board), true)
  const later = structuredClone(given.board)
  later.sprints['sprint-000002'] = { status: 'active', goals: [] }
  later.assignments[given.id].state = 'done'
  assert.equal(can(later), false)
})

test('the signed log notices a board edited by hand', async t => {
  const { dir, call } = await project(t)
  const tokens = await issued(call)
  await call('work_assign', work({ seat_token: tokens[LEAD] }))
  assert.deepEqual((await call('seat_token_status')).changes, { ok: true, records: 2 })
  const log = fs.readFileSync(path.join(dir, CHANGES_FILE), 'utf8').trim().split('\n')
  const written = log.map(line => JSON.parse(line)).map(row => [row.by, row.how, row.what])
  assert.deepEqual(written,
    [['orchestration', 'typed', 'token-issue'], [LEAD, 'token', 'work_assign']])
  edit(dir, board => { board.goals[GOAL].stage = 'done' })
  const { changes } = await call('seat_token_status')
  assert.equal(changes.ok, false)
  assert.match(changes.problem, /changed outside a recorded call/)
  const kept = readJson(dir, BOARD_FILE).authority
  assert.equal(JSON.stringify(kept).includes('eyJ'), false, 'no token is stored')
  assert.match(readJson(dir, KEY_FILE).key, /^[\w-]{40,}$/)
})

test('the command line takes the token in place of --as', async t => {
  const { dir, call } = await project(t)
  const tokens = await issued(call)
  const made = await call('work_assign', work({ seat_token: tokens[LEAD] }))
  const run = (...args) => execFileSync(process.execPath,
    [CLI, 'budget', '--dest', dir, ...args, made.id, '3'], { encoding: 'utf8', stdio: 'pipe' })
  assert.match(run('--seat-token', tokens[LEAD]), /"amount":3/)
  assert.throws(() => run('--seat-token', 'not.a.token'), /seat token|not readable/)
})

test('only HS256 tokens signed here and still in date are read', () => {
  const now = Date.now()
  const claims = { sub: LEAD, exp: Math.floor(now / 1000) + 60 }
  const good = signJwt(claims, KEY)
  assert.equal(readJwt(good, KEY).sub, LEAD)
  const [, body, mac] = good.split('.')
  const none = Buffer.from('{"alg":"none"}').toString('base64url')
  assert.throws(() => readJwt(`${none}.${body}.${mac}`, KEY), /must be HS256/)
  assert.throws(() => readJwt(good, 'other-key'), /does not verify/)
  assert.throws(() => readJwt(good, KEY, { now: now + 120000 }), /expired/)
  const made = issueTokens(seeded(), { key: KEY, now })
  assert.equal(verifyToken(made.board, made.issued[0].seat_token, { key: KEY, now }), LEAD)
})

test('a hand edit stays reported after later recorded changes', async t => {
  const { dir, call } = await project(t)
  const tokens = await issued(call)
  edit(dir, board => { board.goals[GOAL].stage = 'done' })
  await call('work_assign', work({ seat_token: tokens[LEAD] }))
  const { changes } = await call('seat_token_status')
  assert.equal(changes.ok, false)
  assert.match(changes.problem, /changed outside a recorded call before record 2/)
})

test('an expired token counts as lapsed, so issuing replaces it', () => {
  const now = Date.now()
  const made = issueTokens(seeded(), { key: KEY, now })
  const later = now + 36 * 24 * 60 * 60 * 1000
  const again = issueTokens(made.board, { key: KEY, now: later })
  assert.deepEqual(again.issued.map(row => row.seat), [LEAD, OTHER_LEAD])
  assert.equal(issueTokens(made.board, { key: KEY, now }).issued.length, 0)
})
