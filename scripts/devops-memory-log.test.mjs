import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { tempDir } from './devops-test-tmp.mjs'
import {
  FEEDBACK_SCHEMA, addLearned, briefText, feedbackFromHandoff, feedbackProblem, flagsOf,
  forgetLearned, isRejected, listFeedback, listLearned, memoryProblems, recordFeedback,
  recordHandoff, recordOverride, rejectApproach, rejectedFor, repeatFindings,
} from './devops-memory-log.mjs'
import { memoryPath } from './devops-memory-store.mjs'

const SHA = 'a'.repeat(40)
const lint = (rule, file, extra = {}) => ({
  source: 'lint', outcome: 'declined', rule, file, who: 'agent-aaaaaa', ...extra,
})

function project(memory) {
  const dir = tempDir('memory-', { real: true })
  if (memory !== undefined) {
    fs.mkdirSync(path.join(dir, '.devops'))
    const standards = { schemaVersion: 1, memory }
    fs.writeFileSync(path.join(dir, '.devops', 'standards.json'), JSON.stringify(standards))
  }
  return dir
}

test('a feedback entry is stored with an id and a time, one line each', () => {
  const dir = project()
  const { entry } = recordFeedback(dir, lint('magic-number', 'src/api/a.js'))
  assert.match(entry.id, /^fb-[0-9a-f]{8}$/)
  assert.match(entry.when, /Z$/)
  const lines = fs.readFileSync(memoryPath(dir, 'feedback.jsonl'), 'utf8').trim().split('\n')
  assert.deepEqual(lines.map(l => JSON.parse(l).id), [entry.id])
})

test('an unknown key, a bad enum and a wrong cause class are errors, as in standards.json', () => {
  const dir = project()
  const bad = extra => () => recordFeedback(dir, { ...lint('r', 'f'), ...extra })
  assert.throws(bad({ colour: 'red' }), /unknown property: colour/)
  assert.throws(bad({ source: 'robot' }), /one of: reviewer/)
  assert.throws(bad({ outcome: 'meh' }), /one of: accepted/)
  assert.throws(bad({ cause: 'ours' }), /qa or ci entry/)
  assert.throws(() => recordFeedback(dir, { source: 'qa', outcome: 'declined' }), /needs who/)
  assert.equal(listFeedback(dir).length, 0, 'nothing invalid is stored')
  const ok = recordFeedback(dir, { source: 'qa', outcome: 'declined', who: 'x', cause: 'flaky' })
  assert.equal(ok.entry.cause, 'flaky')
})

test('an override is the human\'s and carries its reason', () => {
  assert.match(feedbackProblem({ ...base(), source: 'qa', outcome: 'override' }), /human's/)
  assert.match(feedbackProblem({ ...base(), source: 'human', outcome: 'accepted' }), /override/)
  assert.match(feedbackProblem({ ...base(), source: 'human', outcome: 'override' }), /reason/)
  const given = { ...base(), source: 'human', outcome: 'override', reason: 'x' }
  assert.equal(feedbackProblem(given), undefined)
})

function base() {
  return { id: 'fb-0a0a0a0a', when: '2026-12-01T00:00:00Z', who: 'p' }
}

test('long text is cut and control characters removed before the check', () => {
  const dir = project()
  const finding = `${'x'.repeat(900)}\u001b[31m\nnext`
  const { entry } = recordFeedback(dir, lint('r', 'f', { finding }))
  assert.equal(entry.finding.length, FEEDBACK_SCHEMA.properties.finding.maxLength)
  assert.ok(!entry.finding.includes('\u001b'))
})

test('the log rotates at its size cap and reads still span the rotated copies', () => {
  const dir = project({ maxBytes: 400 })
  for (let n = 0; n < 12; n += 1) recordFeedback(dir, lint(`rule-${n}`, 'src/a.js'))
  assert.ok(fs.existsSync(memoryPath(dir, 'feedback.1.jsonl')), 'a rotated copy exists')
  assert.ok(fs.statSync(memoryPath(dir, 'feedback.jsonl')).size < 800)
  const rules = listFeedback(dir, { limit: 100 }).map(e => e.rule)
  assert.equal(rules[0], 'rule-11', 'newest first')
  assert.ok(rules.length >= 8)
  assert.ok(!fs.existsSync(memoryPath(dir, 'feedback.3.jsonl')), 'at most two rotated copies')
})

test('repeated reported false positives raise a flag for the person, never a switch-off', () => {
  const dir = project({ falsePositiveMin: 2 })
  const first = recordFeedback(dir, lint('long-line', 'a.js', { falsePositive: true }))
  assert.equal(first.flag, undefined)
  const second = recordFeedback(dir, lint('long-line', 'b.js', { falsePositive: true }))
  assert.equal(second.flag.rule, 'long-line')
  assert.equal(second.flag.count, 2)
  assert.match(second.flag.text, /never turned off automatically/)
  assert.equal(flagsOf(dir).length, 1)
  recordFeedback(dir, lint('other', 'a.js', { falsePositive: true }))
  assert.equal(flagsOf(dir).length, 1)
})

test('repeat findings group by source, rule and area, and need two hits', () => {
  const dir = project()
  for (const file of ['src/api/a.js', 'src/api/b.js', 'src/api/c.js']) {
    recordFeedback(dir, lint('magic-number', file))
  }
  recordFeedback(dir, lint('magic-number', 'src/ui/a.js'))
  recordFeedback(dir, { source: 'reviewer', outcome: 'declined', rule: 'naming', who: 'r' })
  const found = repeatFindings(dir, { role: 'coder' })
  assert.deepEqual(found.map(r => [r.source, r.rule, r.area, r.count]),
    [['lint', 'magic-number', 'src/api', 3]])
  assert.deepEqual(repeatFindings(dir, { role: 'reviewer' }), [])
  assert.equal(repeatFindings(dir, { role: 'coder', area: 'src/ui' }).length, 0)
})

test('a brief shows the repeat findings and stays within the character cap', () => {
  const dir = project({ briefChars: 120 })
  for (let n = 0; n < 6; n += 1) {
    for (const file of [`src/m${n}/a.js`, `src/m${n}/b.js`]) {
      recordFeedback(dir, lint(`rule-${n}`, file))
    }
  }
  const text = briefText(dir, { role: 'coder' })
  assert.ok(text.length > 0 && text.length <= 120, `length ${text.length}`)
  assert.match(text, /^Recent repeat findings/)
  assert.equal(briefText(project(), { role: 'coder' }), '')
  assert.ok(briefText(dir, {}).length <= 120)
})

test('an approach the person rejected is stored by case and found again for the same case', () => {
  const dir = project()
  rejectApproach(dir, { case: '  Retry   Logic ', approach: 'add a sleep loop', who: 'person' })
  assert.equal(isRejected(dir, 'retry logic', 'add a sleep loop'), true)
  assert.equal(isRejected(dir, 'retry logic', 'use a backoff'), false)
  assert.equal(isRejected(dir, 'other case', 'add a sleep loop'), false)
  assert.equal(rejectedFor(dir, 'RETRY LOGIC').length, 1)
  const brief = briefText(dir, { role: 'coder' })
  assert.match(brief, /Rejected by the person[\s\S]*retry logic: add a sleep loop/)
})

test('an override is logged with its reason and who attested it; its approach is rejected', () => {
  const dir = project()
  const done = recordOverride(dir, {
    case: 'cache layer', reason: 'we ship without it', who: 'person', of: 'security',
    approach: 'skip the cache', attested: true,
  })
  assert.equal(done.entry.source, 'human')
  assert.equal(done.entry.outcome, 'override')
  assert.equal(done.entry.attested, true)
  assert.equal(done.entry.reason, 'we ship without it')
  assert.equal(isRejected(dir, 'cache layer', 'skip the cache'), true)
  assert.throws(() => recordOverride(dir, { who: 'p' }), /reason given/)
  const reported = recordOverride(dir, { reason: 'told me', who: 'agent-bbbbbb' })
  assert.equal(reported.entry.attested, false)
  assert.match(briefText(dir, { role: 'qa' }), /The person overrode[\s\S]*cache layer: we ship/)
})

test('learned entries carry their provenance and a removal command, and can be removed', () => {
  const dir = project()
  const row = addLearned(dir, {
    commit: SHA, seat: 'agent-aaaaaa', kind: 'module', summary: 'new module x', files: ['x/a.js'],
  })
  assert.match(row.removal, new RegExp(`forget ${row.id}`))
  assert.deepEqual(listLearned(dir).map(l => l.id), [row.id])
  const entry = extra => () => addLearned(dir, {
    commit: SHA, seat: 's', kind: 'module', summary: 'x', ...extra,
  })
  assert.throws(entry({ commit: 'abc' }), /commit/)
  assert.throws(entry({ kind: 'odd' }), /one of/)
  assert.equal(forgetLearned(dir, 'ln-00000000'), false)
  assert.equal(forgetLearned(dir, row.id), true)
  assert.deepEqual(listLearned(dir), [])
})

test('a handoff carries a verdict for the log: sent back, accepted, signed off or blocked', () => {
  const payload = (kind, extra = {}) => ({
    kind, item: 'item-aaaaaa', reason: 'why', from: { agent: 'agent-cccccc' }, ...extra,
  })
  assert.equal(feedbackFromHandoff(payload('research-to-coder')), undefined)
  const triage = feedbackFromHandoff(payload('triage', { blame: { agent: 'agent-dddddd' } }))
  assert.deepEqual([triage.source, triage.outcome, triage.cause], ['qa', 'declined', 'ours'])
  const blocked = feedbackFromHandoff(payload('security-signoff', { result: 'blocked' }))
  assert.deepEqual([blocked.source, blocked.outcome], ['security', 'declined'])
  const clear = feedbackFromHandoff(payload('security-signoff', { result: 'clear' }))
  assert.equal(clear.outcome, 'accepted')
  const dir = project()
  recordHandoff(dir, payload('review-send-back', { review: { files: ['src/api/a.js'] } }))
  recordHandoff(dir, payload('coder-to-review'))
  const [row] = listFeedback(dir)
  const seen = [row.source, row.rule, row.file]
  assert.deepEqual(seen, ['reviewer', 'review-send-back', 'src/api/a.js'])
  assert.equal(listFeedback(dir).length, 1)
})

test('validate finds a bad line a hand edit left behind', () => {
  const dir = project()
  recordFeedback(dir, lint('r', 'f'))
  fs.appendFileSync(memoryPath(dir, 'feedback.jsonl'), `${JSON.stringify({ id: 'x', extra: 1 })}\n`)
  const problems = memoryProblems(dir)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /^feedback.jsonl line 2:/)
})
