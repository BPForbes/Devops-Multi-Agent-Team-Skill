// Acceptance: the person words and role words through the real command line.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  GOAL, SEAT, ORCHESTRATION, hookKeyEnv, makeProject, patchGoal,
} from './devops-acceptance-fixture.mjs'
import { STATUSES } from './devops-status.mjs'

const HERE = process.env.ACCEPTANCE_SCRIPTS ?? path.dirname(fileURLToPath(import.meta.url))
const PROOF = /token|person/i
const REPORT = 'report-aaaaaa'
const PERSON_WORDS = [
  ['satisfied'], ['continue'], ['vision', 'a vision'], ['answer', 'x'], ['messages', 'on'],
  ['publish-approve'], ['push-scope', 'all'], ['closure', 'bugs-evidenced'],
  ['publication', 'feat/accept-x'], ['sprint-waive', 'team-aaaaaa', 'next', 'seats', 'on leave'],
]
const SETTING_WORDS = [
  ['push-scope', 'all', 'devops.pushScope', 'all'],
  ['closure', 'bugs-evidenced', 'devops.closure', 'bugs-evidenced'],
]
const ROLE_WORDS = [
  ['hours', { hours: 1 }], ['budget', { amount: 3 }], ['reassign', { agents: [SEAT.coder2] }],
  ['comment', { goal: GOAL, text: 'x' }], ['duty', {}],
  ['concern', { goal: GOAL, kind: 'found', branch: 'b', commit: 'a'.repeat(40) }],
  ['close', { goal: GOAL }],
]
const WORK_WORDS = new Set(['hours', 'budget', 'reassign'])

function node(script, args, env = {}) {
  const run = spawnSync('node', [path.join(HERE, script), ...args], {
    env: { PATH: process.env.PATH, ...env }, encoding: 'utf8',
  })
  return { code: run.status, out: run.stdout, err: run.stderr }
}

function issue(dest, word) {
  const run = node('devops-token.mjs', ['issue', '--word', word, '--dest', dest],
    hookKeyEnv(dest))
  assert.equal(run.code, 0, `no token issued: ${run.err}`)
  assert.match(run.out.trim(), /^[0-9a-f]{16,}$/)
  return run.out.trim()
}
const orch = (dest, args, env) => node('devops-orchestrate.mjs', [...args, '--dest', dest], env)
const chain = (dest, args, env) => node('devops-chain.mjs', [...args, '--dest', dest], env)
const configOf = (dest, key) => spawnSync('git', ['-C', dest, 'config', '--get', key],
  { encoding: 'utf8' }).stdout.trim()

function inputFile(dest, input) {
  const file = path.join(dest, `input-${Math.random().toString(16).slice(2)}.json`)
  fs.writeFileSync(file, JSON.stringify(input))
  return file
}

function roleCall(dest, work, [word, input], { env, extra = [] }) {
  const body = WORK_WORDS.has(word) ? { ...input, work } : input
  return orch(dest, [word, '--input', inputFile(dest, body), ...extra], env)
}

function refusedForProof(run) {
  assert.notEqual(run.code, 0, `exit ${run.code}: ${run.out}`)
  assert.match(run.err, PROOF)
}

test('every person-only word is refused with no token', () => {
  const { dest } = makeProject()
  for (const args of PERSON_WORDS) refusedForProof(orch(dest, args))
})

test('every person-only word is refused with a wrong token', () => {
  const { dest } = makeProject()
  issue(dest, 'push-scope')
  for (const args of PERSON_WORDS) {
    refusedForProof(orch(dest, [...args, '--person-token', 'deadbeef'.repeat(6)]))
  }
})

test('a fresh token is accepted for a person word, and works once', () => {
  const { dest } = makeProject()
  for (const [word, value, key, expected] of SETTING_WORDS) {
    const token = issue(dest, word)
    const first = orch(dest, [word, value, '--person-token', token])
    assert.equal(first.code, 0, first.err)
    assert.equal(configOf(dest, key), expected)
    refusedForProof(orch(dest, [word, value, '--person-token', token]))
  }
})

test('a person word with a fresh token is never refused for the token', () => {
  const { dest } = makeProject()
  for (const args of PERSON_WORDS) {
    const run = orch(dest, [...args, '--person-token', issue(dest, args[0])])
    assert.doesNotMatch(run.err, /needs the token|person's/i, `${args[0]}: ${run.err}`)
  }
})

test('a token issued for one word does not work for another', () => {
  const { dest } = makeProject()
  const token = issue(dest, 'push-scope')
  refusedForProof(orch(dest, ['closure', 'bugs-evidenced', '--person-token', token]))
  assert.equal(configOf(dest, 'devops.closure'), '')
})

test('a token issued for one project does not work in another', () => {
  const first = makeProject()
  const second = makeProject()
  const token = issue(first.dest, 'push-scope')
  refusedForProof(orch(second.dest, ['push-scope', 'all', '--person-token', token]))
})

test('a bound seat typing --as for another seat is refused', () => {
  const { dest, work } = makeProject()
  const run = roleCall(dest, work.main, ROLE_WORDS[0], {
    env: { DEVOPS_SEAT: SEAT.coder }, extra: ['--as', SEAT.lead],
  })
  assert.notEqual(run.code, 0)
  assert.match(run.err, /cannot act as/)
})

test('a bound seat with a live token still gets no person word', () => {
  const { dest } = makeProject()
  for (const args of PERSON_WORDS) {
    const token = issue(dest, args[0])
    const run = orch(dest, [...args, '--person-token', token], { DEVOPS_SEAT: SEAT.lead })
    assert.notEqual(run.code, 0, args[0])
  }
  assert.equal(configOf(dest, 'devops.pushScope'), '')
  assert.equal(configOf(dest, 'devops.closure'), '')
})

test('an unbound caller with --as and no token is refused', () => {
  const { dest, work } = makeProject()
  const run = roleCall(dest, work.main, ROLE_WORDS[0], { extra: ['--as', SEAT.coder] })
  refusedForProof(run)
})

test('an unbound caller with --as and a fresh token acts as that seat', () => {
  const { dest, work } = makeProject()
  const extra = ['--as', SEAT.coder, '--person-token', issue(dest, 'hours')]
  const run = roleCall(dest, work.main, ROLE_WORDS[0], { extra })
  assert.equal(run.code, 0, run.err)
  assert.equal(JSON.parse(run.out).logged, 1)
})

test('an unbound terminal is refused for every role-checked word', () => {
  const { dest, work } = makeProject()
  for (const entry of ROLE_WORDS) {
    const run = roleCall(dest, work.main, entry, {})
    assert.notEqual(run.code, 0, entry[0])
    assert.match(run.err, /bound|caller|token|person|unbound/i, entry[0])
    assert.doesNotMatch(run.err, /unknown \/devops word/, entry[0])
  }
})

test('a typed caller in an input file does not make an unbound terminal a seat', () => {
  const { dest, work } = makeProject()
  const body = { work: work.main, hours: 1, caller: SEAT.coder, person: true }
  const run = orch(dest, ['hours', '--input', inputFile(dest, body)])
  assert.notEqual(run.code, 0)
  assert.doesNotMatch(run.err, /unknown \/devops word/)
})

test('the orchestrator bound as orchestration may run orchestration-only words', () => {
  const { dest } = makeProject()
  const env = { DEVOPS_SEAT: ORCHESTRATION }
  assert.equal(orch(dest, ['duty'], env).code, 0)
  const body = { goal: GOAL, kind: 'found', branch: 'b', commit: 'a'.repeat(40) }
  const run = orch(dest, ['concern', '--input', inputFile(dest, body)], env)
  assert.equal(run.code, 0, run.err)
})

test('orchestration bound may not run the person words', () => {
  const { dest } = makeProject()
  for (const args of PERSON_WORDS) {
    refusedForProof(orch(dest, args, { DEVOPS_SEAT: ORCHESTRATION }))
  }
})

test('a seat cannot run the orchestration-only words', () => {
  const { dest } = makeProject()
  const body = { goal: GOAL, kind: 'found', branch: 'b', commit: 'a'.repeat(40) }
  const run = orch(dest, ['concern', '--input', inputFile(dest, body)], { DEVOPS_SEAT: SEAT.lead })
  assert.notEqual(run.code, 0)
  assert.doesNotMatch(run.err, /unknown \/devops word/)
})

test('chain approve needs the token: not without, wrong or spent, only with one', () => {
  const { dest } = makeProject()
  const approve = extra => chain(dest, ['approve', REPORT, ...extra])
  refusedForProof(approve([]))
  refusedForProof(approve(['--person-token', 'deadbeef'.repeat(6)]))
  const token = issue(dest, 'approve')
  const first = approve(['--person-token', token])
  assert.match(first.err, /not waiting for the client/, 'the token passed the gate')
  refusedForProof(approve(['--person-token', token]))
})

test('chain deny, bug, load and pushed need the token too', () => {
  const { dest } = makeProject()
  for (const args of [['deny', '--reason', 'no'], ['bug', 'report-aaaaaa', 'fine'],
    ['load', 'report-aaaaaa', 'approve'], ['pushed', '--tree', 'a'.repeat(40), 'report-aaaaaa']]) {
    refusedForProof(chain(dest, args))
  }
})

test('chain: a bound seat with a live token cannot approve', () => {
  const { dest } = makeProject()
  const token = issue(dest, 'approve')
  const run = chain(dest, ['approve', REPORT, '--person-token', token], { DEVOPS_SEAT: SEAT.lead })
  assert.notEqual(run.code, 0)
  assert.doesNotMatch(run.err, /not waiting for the client/, 'the seat got past the gate')
  assert.match(run.err, /seat|bound|client|person|token/i)
})

test('chain waiting stays open to an unbound terminal', () => {
  const { dest } = makeProject()
  assert.equal(chain(dest, ['waiting']).code, 0)
})

test('chain merged is orchestration or the person with a token, never a bare terminal', () => {
  const { dest } = makeProject()
  const merged = (extra, env) => chain(dest, ['merged', '--base', 'main', ...extra], env)
  refusedForProof(merged([]))
  assert.doesNotMatch(merged([], { DEVOPS_SEAT: ORCHESTRATION }).err, PROOF)
  assert.doesNotMatch(merged(['--person-token', issue(dest, 'merged')]).err, PROOF)
  const seat = merged([], { DEVOPS_SEAT: SEAT.lead })
  assert.notEqual(seat.code, 0, 'a seat does not record a merge')
})

/** A goal patch for each status word, read back through the status word. */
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

test('the status word prints every status word plain to a seat, never fenced', () => {
  assert.deepEqual(Object.keys(STATUS_PATCH).toSorted(), [...STATUSES].toSorted())
  const { dest } = makeProject()
  for (const [word, patch] of Object.entries(STATUS_PATCH)) {
    patchGoal(dest, GOAL, patch)
    const args = ['status', '--input', inputFile(dest, { goal: GOAL })]
    const run = orch(dest, args, { DEVOPS_SEAT: SEAT.outsider })
    assert.equal(run.code, 0, run.err)
    assert.equal(JSON.parse(run.out).status, word, run.out)
  }
})
