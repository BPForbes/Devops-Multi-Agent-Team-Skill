// Seat tokens, the seat codes and pointers under them, and the signed log of
// board changes, driven through the server and the scripts.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { issueTokens, verifyToken } from './devops-authority.mjs'
import { BOARD_FILE, assignWork, emptyBoard, workFiles } from './devops-board.mjs'
import { CHANGES_FILE } from './devops-changes.mjs'
import { KEY_FILE, readJwt, signJwt } from './devops-jwt.mjs'
import { runWord } from './devops-orchestrate.mjs'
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
const ORCH = 'orchestration'
const DAY_MS = 24 * 60 * 60 * 1000

const seeded = () => ({
  ...emptyBoard(),
  sprints: { 'sprint-000001': { name: 'one', status: 'active', goals: [GOAL] } },
  goals: { [GOAL]: { sprint: 'sprint-000001', stage: 'sprint_backlog', authors: [] } },
  allocations: { 'sprint-000001': { teams: [
    { team: HOME, lead: LEAD, seats: [] }, { team: HELPERS, lead: OTHER_LEAD, seats: [] },
  ] } },
})

const work = over => ({ goal: GOAL, job: 'coder', agent: CODER, team: HOME,
  description: 'build', scope: { files: ['src'] }, ...over })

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
  const made = await call('work_assign', work({ scope: undefined }))
  assert.match(made.id, /^work-/)
  assert.equal(made.seat_pointer, undefined)
  assert.equal((await call('seat_token_status')).on, false)
})

test('a change needs proof once tokens are on', async t => {
  const { call } = await project(t)
  const tokens = await issued(call)
  assert.deepEqual(Object.keys(tokens), [ORCH, LEAD, OTHER_LEAD])
  assert.match((await call('seat_token_issue')).error, /unbound caller/)
  assert.match((await call('work_assign', work())).error, /unbound caller/)
  const typed = await call('work_accept', { id: 'work-000000', agent: CODER })
  assert.match(typed.error, /pass your seat_token or your seat_pointer/)
  assert.match((await call('work_assign', work({ seat_token: tokens[LEAD] }))).id, /^work-/)
  assert.match((await call('work_assign', work({ seat_token: tokens[ORCH] }))).id, /^work-/)
  const wrong = await call('work_assign', work({ seat_token: tokens[OTHER_LEAD] }))
  assert.match(wrong.error, /needs lead or orch/)
  const forged = await call('work_assign', work({ seat_token: `${tokens[LEAD]}x` }))
  assert.match(forged.error, /does not verify/)
})

test('a seat proves itself with the code its work came with', async t => {
  const { dir, call } = await project(t)
  const tokens = await issued(call)
  const given = await call('work_assign', work({ seat_token: tokens[LEAD] }))
  assert.match(given.seat_pointer, /^sp-[\w-]{24}$/)
  assert.equal(JSON.stringify(readJson(dir, BOARD_FILE)).includes(given.seat_pointer), false)
  const code = { seat_pointer: given.seat_pointer }
  const posing = await call('work_accept', { ...code, id: given.id, agent: HELPER })
  assert.match(posing.error, /this call is agent-bbbbbb; it cannot act as agent-cccccc/)
  const taken = await call('work_accept', { ...code, id: given.id, agent: CODER })
  assert.equal(taken.error, undefined)
  const made = await call('work_assign', work(code))
  assert.match(made.error, /needs lead or orch/)
  const guessed = { seat_pointer: 'sp-AAAAAAAAAAAAAAAAAAAAAAAA' }
  const guess = await call('work_accept', { ...guessed, id: given.id, agent: CODER })
  assert.match(guess.error, /has ended or was never given/)
})

test('a seat code ends with the sprint, the lead place or the seat', async t => {
  const { dir, call } = await project(t)
  const tokens = await issued(call)
  const lead = { seat_token: tokens[LEAD] }
  const { id, seat_pointer: code } = await call('work_assign', work(lead))
  const hours = () => call('work_hours', { seat_pointer: code, work: id, points: 1 })
  const theirs = { seat: CODER, seat_token: tokens[OTHER_LEAD] }
  assert.match((await call('seat_pointer_issue', theirs)).error, /only the team-a1a1a1 lead/)
  const own = await call('seat_pointer_issue', { ...lead, seat: LEAD })
  assert.match(own.error, /holds a place: it uses its seat token/)
  const named = await call('seat_pointer_issue', { ...lead, seat: CODER })
  assert.match(named.seat_pointer, /^sp-/)
  await call('work_accept', { seat_pointer: code, id, agent: CODER })
  assert.equal((await hours()).error, undefined)
  edit(dir, board => { board.allocations['sprint-000001'].teams[0].lead = 'agent-eeeeee' })
  assert.match((await hours()).error, /has ended/)
  edit(dir, board => { board.allocations['sprint-000001'].teams[0].lead = LEAD })
  edit(dir, board => { board.sprints['sprint-000002'] = { status: 'active', goals: [] } })
  assert.match((await hours()).error, /has ended/)
})

test('coding work names its files once tokens are on', async t => {
  const { dir, call } = await project(t)
  const tokens = await issued(call)
  const lead = { seat_token: tokens[LEAD] }
  const open = await call('work_assign', work({ ...lead, scope: undefined }))
  assert.match(open.error, /name the files or folders/)
  const scope = { files: ['./src/auth/', 'docs\\a.md'] }
  const { id } = await call('work_assign', work({ ...lead, scope }))
  assert.deepEqual(readJson(dir, BOARD_FILE).assignments[id].files, ['src/auth', 'docs/a.md'])
  assert.throws(() => workFiles(['../other']), /inside the repository/)
  assert.throws(() => workFiles(['/etc']), /inside the repository/)
  assert.throws(() => workFiles(['.']), /inside the repository/)
})

test('a call cannot name a seat other than the one it proves', async t => {
  const { call } = await project(t)
  const tokens = await issued(call)
  const spoken = await call('team_board_open',
    { seat_token: tokens[LEAD], team: HOME, caller: OTHER_LEAD, members: [] })
  assert.match(spoken.error, /cannot act as agent-dddddd/)
  const posed = await call('team_board_open',
    { seat_token: tokens[ORCH], team: HOME, caller: LEAD, members: [] })
  assert.match(posed.error, /holds the lead place: pass its seat token/)
  const members = [{ agent: LEAD, roles: ['manager'] }]
  const team = { team: HOME, members, seat_token: tokens[LEAD] }
  assert.equal((await call('team_board_open', team)).error, undefined)
})

test('a new issue, a new sprint and a firing each end a token', async t => {
  const { dir, call } = await project(t)
  const first = await issued(call)
  const orch = { seat_token: first[ORCH] }
  const second = await call('seat_token_issue', { ...orch, seat: LEAD })
  assert.equal(second.issued.length, 1)
  const stale = await call('work_assign', work({ seat_token: first[LEAD] }))
  assert.match(stale.error, /replaced by a newer one/)
  edit(dir, board => { board.sprints['sprint-000002'] = { status: 'active', goals: [] } })
  const old = await call('work_assign', work({ seat_token: second.issued[0].seat_token }))
  assert.match(old.error, /from an earlier sprint/)
  const next = await call('seat_token_issue', orch)
  assert.deepEqual(next.issued.map(row => row.seat), [LEAD, OTHER_LEAD])
  edit(dir, board => { board.fired = { [LEAD]: { replacement: 'agent-eeeeee' } } })
  const view = await call('seat_token_status')
  const holders = view.holders.map(row => [row.seat, row.live])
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
  const rows = (await call('seat_token_status')).pointers
  assert.equal(rows.some(row => row.proof !== undefined), false)
  const pointer = rows.find(row => row.kind === 'help')
  assert.deepEqual([pointer.id, pointer.lead, pointer.live], [id, LEAD, true])
  await call('pointer_close', { ...lead, id })
  const closed = (await call('seat_token_status')).pointers.find(row => row.id === id)
  assert.equal(closed.live, false)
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

const changesOf = async call => (await call('seat_token_status')).changes

test('the signed log records who changed the board and how they were known', async t => {
  const { dir, call } = await project(t)
  const tokens = await issued(call)
  const given = await call('work_assign', work({ seat_token: tokens[LEAD] }))
  await call('work_accept', { seat_pointer: given.seat_pointer, id: given.id, agent: CODER })
  assert.deepEqual(await changesOf(call), { ok: true, records: 3 })
  const log = fs.readFileSync(path.join(dir, CHANGES_FILE), 'utf8').trim().split('\n')
  const written = log.map(line => JSON.parse(line)).map(row => [row.by, row.how, row.what])
  assert.deepEqual(written, [['orchestration', 'typed', 'token-issue'],
    [LEAD, 'token', 'work_assign'], [CODER, 'pointer', 'work_accept']])
  const kept = JSON.stringify(readJson(dir, BOARD_FILE).authority)
  assert.equal(kept.includes('eyJ'), false, 'no token is stored')
  assert.match(readJson(dir, KEY_FILE).key, /^[\w-]{40,}$/)
})

test('a hand edit stays reported until the person accepts it', async t => {
  const { dir, call } = await project(t)
  const tokens = await issued(call)
  edit(dir, board => { board.goals[GOAL].stage = 'done' })
  assert.match((await changesOf(call)).problem, /changed outside a recorded call/)
  await call('work_assign', work({ seat_token: tokens[LEAD] }))
  assert.match((await changesOf(call)).problem, /outside a recorded call before record 2/)
  const asOrch = () => runWord(dir, 'token-accept', { caller: ORCH })
  assert.throws(asOrch, /client/)
  runWord(dir, 'token-accept', { caller: 'client' }, { person: true })
  assert.equal((await changesOf(call)).ok, true)
  edit(dir, board => { board.goals[GOAL].stage = 'sprint_backlog' })
  assert.equal((await changesOf(call)).ok, false)
})

test('the command line takes a token as its proof', async t => {
  const { dir, call } = await project(t)
  const tokens = await issued(call)
  const made = await call('work_assign', work({ seat_token: tokens[LEAD] }))
  const run = (...args) => execFileSync(process.execPath,
    [CLI, 'budget', '--dest', dir, ...args, made.id, '3'], { encoding: 'utf8', stdio: 'pipe' })
  assert.throws(() => run(), /unbound caller/)
  assert.match(run('--seat-token', tokens[LEAD]), /"amount":3/)
  assert.match(run('--seat-token', tokens[ORCH]), /"amount":3/)
  assert.throws(() => run('--seat-token', 'not.a.token'), /seat token|not readable/)
})

test('only EdDSA tokens that the kept public key checks are read', () => {
  const now = Date.now()
  const claims = { sub: LEAD, exp: Math.floor(now / 1000) + 60 }
  const good = signJwt(claims)
  assert.equal(readJwt(good.token, good.key).sub, LEAD)
  const [, body, mac] = good.token.split('.')
  const none = Buffer.from('{"alg":"none"}').toString('base64url')
  assert.throws(() => readJwt(`${none}.${body}.${mac}`, good.key), /must be EdDSA/)
  assert.throws(() => readJwt(good.token, signJwt(claims).key), /does not verify/)
  assert.throws(() => readJwt(good.token, good.key, { now: now + 120000 }), /expired/)
})

test('an expired token counts as lapsed, so issuing replaces it', () => {
  const now = Date.now()
  const made = issueTokens(seeded(), { now })
  assert.equal(verifyToken(made.board, made.issued[1].seat_token, { now }), LEAD)
  const again = issueTokens(made.board, { now: now + 36 * DAY_MS })
  assert.deepEqual(again.issued.map(row => row.seat), [ORCH, LEAD, OTHER_LEAD])
  assert.equal(issueTokens(made.board, { now }).issued.length, 0)
})
