// Acceptance: found-in, fixed-in, closure levels and auto-close.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import {
  CHECK_REF, GOAL, GOAL_B, ORCHESTRATION, PERMISSION, PERSON, SEAT, call, clientDenies,
  clientSigns, closableGoal, makeProject, moveFixOn, patchGoal, personCall, planningNames,
  reachBaFinal, readBoard, refuses, seatChain,
} from './devops-acceptance-fixture.mjs'
import { DASHBOARD_FILE } from './devops-dashboard.mjs'
import { buildMindMap } from './devops-mindmap.mjs'

const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)
const CHECK = [{ type: 'check', ref: CHECK_REF }]
const REPRO = [{ type: 'repro', note: 'crashes on {}' }]
const LEVELS = ['all', 'bugs-evidenced', 'basic-evidenced', 'all-but-risky']
const BAD_BRANCHES = ['bad..name', '-x', 'a b', 'a\nb', '--upload-pack=x', '']
const BAD_COMMITS = ['', 'xyz', 'abc', 'g'.repeat(40), 'A'.repeat(40), 'a'.repeat(65)]
const ROLES = ['lead', 'coder', 'ba', 'qa', 'reviewer', 'security', 'outsider', 'otherLead']
const MANY_WRITES = 60
const CODE = ['src/parse.test.js']
const SOURCE = ['src/parse.js']
const DOCS = ['docs/a.md']
const SENSITIVE = ['hooks/guard.ts']

const concern = (dest, caller, input) => call(dest, 'concern', caller, { goal: GOAL, ...input })
const dashboard = dest => fs.readFileSync(path.join(dest, DASHBOARD_FILE), 'utf8')
const close = (dest, input = {}) => call(dest, 'close', ORCHESTRATION, { goal: GOAL, ...input })
const level = (dest, value) => personCall(dest, 'closure', { level: value })

test('orchestration records found-in and fixed-in under named keys', () => {
  const { dest } = makeProject()
  concern(dest, ORCHESTRATION, { kind: 'found', branch: 'feat/x', commit: SHA_A })
  const out = concern(dest, ORCHESTRATION, { kind: 'fixed', branch: 'fix/x', commit: SHA_B })
  assert.equal(out.concerns.found.branch, 'feat/x')
  assert.equal(out.concerns.found.commit, SHA_A)
  assert.equal(out.concerns.fixed.branch, 'fix/x')
  assert.equal(readBoard(dest).goals[GOAL].concerns.fixed.commit, SHA_B)
})

test('a second write overwrites the key and the ring log keeps the old value', () => {
  const { dest } = makeProject()
  concern(dest, ORCHESTRATION, { kind: 'fixed', branch: 'fix/one', commit: SHA_A })
  concern(dest, ORCHESTRATION, { kind: 'fixed', branch: 'fix/two', commit: SHA_B })
  const { fixed, log } = readBoard(dest).goals[GOAL].concerns
  assert.equal(fixed.branch, 'fix/two')
  assert.match(JSON.stringify(log), /fix\/one/)
  assert.match(JSON.stringify(log), new RegExp(SHA_A))
})

test('the ring log is bounded and keeps the newest overwrites', () => {
  const { dest } = makeProject()
  for (let n = 0; n < MANY_WRITES; n += 1) {
    const commit = n.toString(16).padStart(40, '0')
    concern(dest, ORCHESTRATION, { kind: 'found', branch: `b${n}`, commit })
  }
  const { found, log } = readBoard(dest).goals[GOAL].concerns
  assert.ok(log.length < MANY_WRITES, 'the log does not grow without bound')
  assert.equal(found.branch, `b${MANY_WRITES - 1}`)
  assert.match(JSON.stringify(log.at(-1)), new RegExp(`b${MANY_WRITES - 1}`))
})

test('the optional tree is kept when valid and refused when not a hash', () => {
  const { dest } = makeProject()
  const base = { kind: 'found', branch: 'b', commit: SHA_A }
  assert.equal(concern(dest, ORCHESTRATION, { ...base, tree: SHA_B }).concerns.found.tree, SHA_B)
  assert.equal(concern(dest, ORCHESTRATION, base).concerns.found.tree, undefined)
  refuses(() => concern(dest, ORCHESTRATION, { ...base, tree: 'not-a-hash' }))
})

test('nobody but orchestration writes found-in or fixed-in', () => {
  const { dest } = makeProject()
  const input = { kind: 'fixed', branch: 'b', commit: SHA_A }
  for (const who of ROLES) refuses(() => concern(dest, SEAT[who], input), PERMISSION)
  refuses(() => concern(dest, PERSON, input), PERMISSION)
  assert.equal(readBoard(dest).goals[GOAL].concerns, undefined)
})

test('bad branches, commits, kinds and goals are refused', () => {
  const { dest } = makeProject()
  for (const branch of BAD_BRANCHES) {
    refuses(() => concern(dest, ORCHESTRATION, { kind: 'found', branch, commit: SHA_A }))
  }
  for (const commit of BAD_COMMITS) {
    refuses(() => concern(dest, ORCHESTRATION, { kind: 'found', branch: 'b', commit }))
  }
  refuses(() => concern(dest, ORCHESTRATION, { kind: 'both', branch: 'b', commit: SHA_A }))
  refuses(() => call(dest, 'concern', ORCHESTRATION,
    { goal: 'goal-ffffff', kind: 'found', branch: 'b', commit: SHA_A }))
})

test('the closure level defaults to all and the ladder is shown to anyone', () => {
  const { dest } = makeProject()
  for (const who of [PERSON, SEAT.coder, ORCHESTRATION]) {
    const out = call(dest, 'closure', who, {})
    assert.equal(out.level, 'all')
    for (const name of LEVELS) assert.ok(Object.keys(out.levels).includes(name), name)
  }
})

test('only the person with the token sets the level', () => {
  const { dest } = makeProject()
  for (const who of [...ROLES.map(role => SEAT[role]), ORCHESTRATION]) {
    refuses(() => call(dest, 'closure', who, { level: 'bugs-evidenced' }), PERMISSION)
  }
  refuses(() => call(dest, 'closure', PERSON, { level: 'bugs-evidenced' }), /token|person/)
  const forged = { level: 'bugs-evidenced', personToken: 'x' }
  refuses(() => call(dest, 'closure', PERSON, forged), PERMISSION)
  assert.equal(call(dest, 'closure', ORCHESTRATION, {}).level, 'all')
  assert.equal(level(dest, 'bugs-evidenced').level, 'bugs-evidenced')
  assert.equal(call(dest, 'closure', ORCHESTRATION, {}).level, 'bugs-evidenced')
})

test('an unknown level is refused when set', () => {
  const { dest } = makeProject()
  refuses(() => level(dest, 'everything'))
  assert.equal(call(dest, 'closure', PERSON, {}).level, 'all')
})

test('a garbage or empty stored level reads as all and closes nothing by policy', () => {
  const { dest } = makeProject()
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  for (const stored of ['everything', '', 'BUGS-EVIDENCED']) {
    execFileSync('git', ['-C', dest, 'config', 'devops.closure', stored])
    assert.equal(call(dest, 'closure', PERSON, {}).level, 'all', `stored "${stored}"`)
    refuses(() => close(dest, { evidence: CHECK }), /person/)
  }
  assert.equal(readBoard(dest).goals[GOAL].closed, undefined)
})

test('at level all only the client signature closes a goal', () => {
  const { dest } = makeProject()
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  refuses(() => close(dest, { evidence: CHECK }), /person/)
  clientSigns(dest, GOAL)
  const out = close(dest)
  assert.deepEqual([out.closed, out.by, out.level], [true, 'client', 'all'])
})

test('bugs-evidenced closes a bug with a fix and a passing check, recorded by policy', () => {
  const { dest } = makeProject()
  level(dest, 'bugs-evidenced')
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  const out = close(dest, { evidence: CHECK })
  assert.deepEqual([out.closed, out.by, out.level], [true, 'policy', 'bugs-evidenced'])
  assert.deepEqual(out.evidence.map(e => e.type), ['fixed-in', 'check'])
  const board = readBoard(dest)
  assert.equal(board.goals[GOAL].closed.by, 'policy')
  assert.deepEqual(board.publications, {}, 'a policy close is no chain signature')
  assert.deepEqual(board.signatures, {})
})

test('a reproduction note alone is not enough for a bug, but is extra beside a check', () => {
  const { dest } = makeProject()
  level(dest, 'bugs-evidenced')
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  refuses(() => close(dest, { evidence: REPRO }), /check/)
  assert.equal(close(dest, { evidence: [...CHECK, ...REPRO] }).by, 'policy')
})

test('a bug without a recorded fix or a real check record waits for the person', () => {
  const { dest } = makeProject()
  level(dest, 'bugs-evidenced')
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  const fake = ref => [{ type: 'check', ref, result: 'pass' }]
  refuses(() => close(dest, { evidence: fake('ledger:12') }), /check/)
  refuses(() => close(dest, { evidence: fake('handoff-000001') }), /check/)
  for (const empty of [undefined, [], [{ type: 'repro', note: '  ' }], [{}], [null], 'passed']) {
    refuses(() => close(dest, { evidence: empty }), /check|evidence/)
  }
  patchGoal(dest, GOAL, { concerns: {} })
  refuses(() => close(dest, { evidence: CHECK }), /fixed-in|paths/)
  assert.equal(readBoard(dest).goals[GOAL].closed, undefined)
})

test('a policy close needs a clear Security sign-off at every relaxed level', () => {
  for (const name of LEVELS.slice(1)) {
    const { dest } = makeProject()
    level(dest, name)
    closableGoal(dest, GOAL, { kind: 'bug', files: CODE, security: false })
    refuses(() => close(dest, { evidence: CHECK }), /security/i)
  }
})

test('a fix whose tree is no longer the goal tree is stale and waits for the person', () => {
  const { dest } = makeProject()
  level(dest, 'bugs-evidenced')
  const { fixed } = closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  moveFixOn(dest, fixed.branch)
  refuses(() => close(dest, { evidence: CHECK }), /tree|stale/i)
  assert.equal(readBoard(dest).goals[GOAL].closed, undefined)
})

test('a feature is not covered by bugs-evidenced, a docs-only change is by basic-evidenced', () => {
  const { dest } = makeProject()
  level(dest, 'bugs-evidenced')
  closableGoal(dest, GOAL, { kind: 'feature', files: DOCS })
  refuses(() => close(dest, { evidence: CHECK }), /does not cover/)
  level(dest, 'basic-evidenced')
  assert.equal(close(dest, { evidence: CHECK }).by, 'policy')
})

test('basic-evidenced does not cover a code feature, all-but-risky does', () => {
  const { dest } = makeProject()
  level(dest, 'basic-evidenced')
  closableGoal(dest, GOAL, { kind: 'feature', files: CODE })
  refuses(() => close(dest, { evidence: CHECK }), /does not cover/)
  level(dest, 'all-but-risky')
  assert.equal(close(dest, { evidence: CHECK }).by, 'policy')
})

test('source code outside tests and docs is never closed by policy, whatever the level', () => {
  for (const name of LEVELS.slice(1)) {
    const { dest } = makeProject()
    level(dest, name)
    closableGoal(dest, GOAL, { kind: 'bug', files: SOURCE })
    refuses(() => close(dest, { evidence: CHECK }), /outside what a policy close covers/)
    assert.equal(readBoard(dest).goals[GOAL].closed, undefined)
  }
})

test('a hand-off from a seat that holds no judging row on the goal does not count', () => {
  const { dest } = makeProject()
  level(dest, 'bugs-evidenced')
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  patchGoal(dest, GOAL, { author_agents: [SEAT.qa] })
  refuses(() => close(dest, { evidence: CHECK }), /not from a seat holding that job/)
})

test('a sensitive path is never closed by policy, whatever the level', () => {
  for (const name of LEVELS.slice(1)) {
    const { dest } = makeProject()
    level(dest, name)
    closableGoal(dest, GOAL, { kind: 'bug', files: SENSITIVE })
    refuses(() => close(dest, { evidence: CHECK }), /sensitive/)
  }
})

test('the changed paths come from git: a caller-supplied list is ignored', () => {
  const { dest } = makeProject()
  level(dest, 'all-but-risky')
  closableGoal(dest, GOAL, { kind: 'bug', files: SENSITIVE })
  refuses(() => close(dest, { evidence: CHECK, paths: DOCS }), /sensitive|not in the goal/)
})

test('an empty change list refuses the policy close', () => {
  const { dest } = makeProject()
  level(dest, 'bugs-evidenced')
  const { found } = closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  concern(dest, ORCHESTRATION, { kind: 'fixed', branch: 'main', ...found })
  refuses(() => close(dest, { evidence: CHECK }), /paths|change/)
})

test('a goal short of the BA final signature is not closed by policy', () => {
  const { dest } = makeProject()
  level(dest, 'bugs-evidenced')
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  patchGoal(dest, GOAL, { signoffs: [{ step: 'lead' }, { step: 'ba' }] })
  refuses(() => close(dest, { evidence: CHECK }), /final signature/)
})

test('auto-close grants no push: a merge report stays unapproved', () => {
  const { dest } = makeProject()
  level(dest, 'bugs-evidenced')
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  const before = JSON.stringify(readBoard(dest).reports)
  close(dest, { evidence: CHECK })
  const after = readBoard(dest)
  assert.equal(JSON.stringify(after.reports), before, 'no report changed')
  assert.deepEqual(Object.values(after.reports).filter(r => r.state === 'approved'), [])
})

test('only orchestration proposes a close', () => {
  const { dest } = makeProject()
  closableGoal(dest, GOAL, { kind: 'feature', files: CODE })
  clientSigns(dest, GOAL)
  for (const seat of Object.values(SEAT)) {
    refuses(() => call(dest, 'close', seat, { goal: GOAL }), PERMISSION)
  }
  refuses(() => call(dest, 'close', PERSON, { goal: GOAL }), PERMISSION)
  assert.equal(readBoard(dest).goals[GOAL].closed, undefined)
})

test('a goal closed twice is refused the second time and keeps its first record', () => {
  const { dest } = makeProject()
  closableGoal(dest, GOAL, { kind: 'feature', files: CODE })
  clientSigns(dest, GOAL)
  close(dest)
  const first = readBoard(dest).goals[GOAL].closed
  refuses(() => close(dest), /already closed/)
  assert.deepEqual(readBoard(dest).goals[GOAL].closed, first)
})

test('the level in force at the close is recorded, and a later change is not retroactive', () => {
  const { dest } = makeProject()
  level(dest, 'bugs-evidenced')
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  close(dest, { evidence: CHECK })
  level(dest, 'all')
  assert.equal(readBoard(dest).goals[GOAL].closed.level, 'bugs-evidenced')
  assert.equal(readBoard(dest).goals[GOAL].closed.by, 'policy')
})

test('a policy close, client deny and BA reopen: worked again, then closable', () => {
  const { dest } = makeProject()
  planningNames(dest, SEAT.ba)
  level(dest, 'bugs-evidenced')
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  close(dest, { evidence: CHECK })
  const policy = readBoard(dest).goals[GOAL].closed
  assert.equal(policy.by, 'policy')
  clientDenies(dest, GOAL, 'Warn on an empty config')
  seatChain(dest, SEAT.ba, ['merge-deny', GOAL, '--reason', 'Rework: warn on empty'])
  const goal = readBoard(dest).goals[GOAL]
  assert.equal(goal.closed, undefined, 'the reopen drops the policy close')
  assert.deepEqual(goal.history.at(-1).policy_close, policy)
  assert.equal(call(dest, 'status', SEAT.lead, { goal: GOAL }).status, 'in-development')
  assert.match(dashboard(dest), new RegExp(`\\| ${GOAL} \\|.*in-development`))
  // The policy judges the rework again; it is not refused as already closed.
  refuses(() => close(dest, { evidence: CHECK }), /needs the person: the Done chain/)
})

test('the status word offers the BA the done goals held by the person for Sprint Review', () => {
  const { dest } = makeProject()
  closableGoal(dest, GOAL, { kind: 'feature', files: CODE })
  reachBaFinal(dest, GOAL_B)
  const sprint = readBoard(dest).goals[GOAL].sprint
  const before = JSON.stringify(readBoard(dest))
  const out = call(dest, 'status', SEAT.ba, { sprint })
  assert.deepEqual(out.candidates, [GOAL], 'only the goal whose report is with the person')
  assert.equal(JSON.stringify(readBoard(dest)), before, 'reading candidates changes nothing')
  assert.equal(call(dest, 'status', SEAT.lead, { sprint }).candidates, undefined)
  assert.equal(call(dest, 'status', ORCHESTRATION, { sprint }).candidates, undefined)
})

test('the mind map holds no goal nodes, so a closed goal never shows there', () => {
  const { dest } = makeProject()
  closableGoal(dest, GOAL, { kind: 'feature', files: CODE })
  clientSigns(dest, GOAL)
  const text = JSON.stringify(buildMindMap(dest).map)
  for (const goal of Object.keys(readBoard(dest).goals)) assert.ok(!text.includes(goal), goal)
})

test('the BA cannot close a goal; the client signature archives it, close records it', () => {
  const { dest } = makeProject()
  closableGoal(dest, GOAL, { kind: 'bug', files: CODE })
  refuses(() => call(dest, 'close', SEAT.ba, { goal: GOAL }), PERMISSION)
  assert.equal(readBoard(dest).goals[GOAL].archived, undefined, 'a refused close archives nothing')
  assert.match(dashboard(dest), new RegExp(`\\| ${GOAL} \\|`))
  clientSigns(dest, GOAL)
  assert.equal(readBoard(dest).goals[GOAL].archived, true, 'the push-ok archives at once')
  assert.doesNotMatch(dashboard(dest), new RegExp(`\\| ${GOAL} \\|`),
    'the approve word rewrites the dashboard')
  refuses(() => call(dest, 'close', SEAT.ba, { goal: GOAL }), PERMISSION)
  assert.equal(readBoard(dest).goals[GOAL].closed, undefined, 'a refused close records nothing')
  const out = close(dest)
  assert.equal(out.by, 'client')
  assert.equal(readBoard(dest).goals[GOAL].archived, true)
})
