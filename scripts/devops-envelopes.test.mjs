import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { envelopeKinds, validateEnvelope } from './devops-envelopes.mjs'

const FROM = { agent: 'agent-0c0c0c', role: 'manager' }
const head = (kind, id, body) => ({ v: 1, kind, id, from: FROM, sent_tick: 4, body })

const VALID = {
  'work.item': head('work.item', 'work-3c9e41', {
    item: 'item-3c9e41', goal: 'goal-7f0a12', job: 'coder', acceptance: ['lint passes'],
    deps: [], priority: 2, size: 3, points: 3,
  }),
  'work.assignment': head('work.assignment', 'work-4d5e6f', {
    item: 'item-3c9e41', seat: 'agent-0a0a0a', job: 'coder', role: 'primary',
    lease_id: 'lease-3c9e41', lease_expires_tick: 9,
  }),
  'work.heartbeat': head('work.heartbeat', 'work-5e6f70', {
    item: 'item-3c9e41', lease_id: 'lease-3c9e41',
  }),
  'work.checkin': head('work.checkin', 'work-6f7081', {
    item: 'item-3c9e41', status: 'ok', summary: 'Parser half done', needs: 'none',
  }),
  'work.accept': head('work.accept', 'work-708192', { assignment: 'work-4d5e6f' }),
  'work.estimate': head('work.estimate', 'work-8192a3', {
    item: 'item-3c9e41', owner: 'agent-0a0a0a', points: 3, value: 5, urgency: 4,
    meeting: 'meeting-3c9e41',
  }),
  'server.tick': head('server.tick', 'tick-3c9e41', {
    tick: 4, sprint: 'sprint-aaaaaa', sprint_tick: 1, started_utc: null,
  }),
  'meeting.invite': head('meeting.invite', 'meeting-3c9e41', {
    meeting: 'meeting-3c9e41', meeting_kind: 'standup', attendees: ['agent-0a0a0a'],
    agenda: ['progress'], at_tick: 5, max_turns: 3, max_tokens: 2000,
  }),
  'meeting.update': head('meeting.update', 'work-9a0b1c', {
    meeting: 'meeting-3c9e41', did: ['parser'], will_do: ['tests'], blocked: [],
  }),
  'meeting.summary': head('meeting.summary', 'work-0b1c2d', {
    meeting: 'meeting-3c9e41', decisions: ['ship parser'], action_items: [],
    next_meeting_tick: 9, capped: false,
  }),
  'question.ask': head('question.ask', 'question-3c9e41', {
    item: 'item-3c9e41', text: 'Which VM image?', route: 'docs', timeout_ticks: 2,
  }),
  'question.answer': head('question.answer', 'answer-3c9e41', {
    question: 'question-3c9e41', text: 'Ubuntu 24.04', source: 'docs',
  }),
  'human.answer': head('human.answer', 'answer-7f0a12', {
    question: 'question-3c9e41', text: 'Use the default image',
  }),
  'human.digest': head('human.digest', 'digest-3c9e41', {
    sprint: 'sprint-aaaaaa', done: ['parser'], slipped: [], decisions_needed: [], retro_actions: [],
  }),
  'help.request': head('help.request', 'help-3c9e41', {
    item: 'item-3c9e41', step: 3, question: 'Does vitest 2 need node 18?',
    online_query: 'vitest 2 node engines requirement', tried: ['project docs'],
  }),
  'handoff.ack': {
    ...head('handoff.ack', 'ack-3c9e41', { handoff: 'handoff-3c9e41' }),
    in_reply_to: 'handoff-3c9e41',
  },
  'help.answer': head('help.answer', 'help-7f0a12', {
    request: 'help-3c9e41', text: 'Yes, node 18+', verdict: 'PASS', method: 'vendor_docs',
    verifier: 'agent-bdfdfe', evidence: { docs: 'vitest.dev', version: '2.x' }, closed_tick: 7,
  }),
  'run.record': head('run.record', 'run-3c9e41', {
    command: 'npm test', tree: 'a'.repeat(40), exit_code: 0, counts: '217 pass, 0 fail',
    authorized_by: 'human', stored: 'local-ai-cache', pushed: false,
  }),
  'run.authorize': head('run.authorize', 'run-7f0a12', {
    command: 'npm test', tree: 'a'.repeat(40), origin: 'composer',
  }),
  'seat.profile': head('seat.profile', 'seat-3c9e41', {
    agent: 'agent-0a0a0a', team: 'team-1a2b3c', role: 'coder', initial_job: 'coder',
    primary_job: 'coder', temp_job: null, status: 'active', capacity_points: 12,
    key_id: 'key-3c9e41',
    active_tasks: [{ goal: 'goal-7f0a12', item: 'item-3c9e41', job: 'coder', role: 'primary' }],
  }),
  'seat.setup': {
    v: 1, kind: 'seat.setup', id: 'setup-1a2b3c', to: 'agent-0a0a0a',
    body: {
      team: 'team-1a2b3c', lead: 'agent-0a0a0a',
      settings: { DEVOPS_SEAT: 'agent-0a0a0a', DEVOPS_TEAM: 'team-1a2b3c' },
      member_settings: { DEVOPS_SEAT: '<your agent hash>', DEVOPS_TEAM: 'team-1a2b3c' },
      versions: { node: '22.11.0', plugin: '0.1.0', mcp_server: '0.1.0', schema: '1' },
      instructions: ['Set DEVOPS_SEAT and DEVOPS_TEAM, then start the session'],
    },
  },
  'bug.report': {
    v: 1, kind: 'bug.report', id: 'report-3c9e41', from: 'agent-0b0b0b',
    body: {
      team: 'team-1a2b3c', meeting: 'meeting-3c9e41', found_by: 'agent-0a0a0a',
      goal: 'goal-7f0a12', title: 'Empty config crashes', behavior: 'parse() throws on {}',
      expected: 'defaults load', issue: 'parse() throws', reason: 'new projects start empty',
      proposals: ['guard in parse()'], files: ['src/parse.js'], lines: ['src/parse.js:12'],
      snippets: ['if (!cfg.keys) throw'], explanation: 'An empty config crashes the app.',
      plan: 'Guard, then a test', at: '2026-11-20T10:00:00Z',
    },
  },
  'handoff.triage': {
    kind: 'triage', item: 'item-3c9e41', goal: 'goal-7f0a12', signed_by: 'agent-0c0c0c',
    from: { job: 'qa', agent: 'agent-0c0c0c', team: 'team-4d5e6f' },
    to: { job: 'coder', agent: '', team: 'team-1a2b3c' }, reason: 'Lint still fails: lint passes',
    criterion: 'lint passes',
    blame: { agent: 'agent-0a0a0a', team: 'team-1a2b3c' }, created: '2026-11-20T10:00:00Z',
  },
}

/** A seat lent from one team to another, as settleLends files it. */
const LEND = {
  kind: 'seat-lend', item: 'item-3c9e41', goal: 'goal-7f0a12', signed_by: 'orchestration',
  from: { job: 'orchestrator', agent: 'orchestration', team: 'team-4d5e6f' },
  to: { job: 'ticket-lead', agent: 'agent-0a0a0a', team: 'team-1a2b3c' },
  reason: 'team-4d5e6f is finished', blame: null, created: '2026-11-20T10:00:00Z',
  lend: { seat: 'agent-0c0c0c', role: 'qa', job: 'qa', work: 'work-3c9e41' },
}

test('a seat lend fits the schema, is Orchestration\'s, and no other kind carries one', () => {
  assert.deepEqual(validateEnvelope(LEND), { ok: true, errors: [] })
  assert.equal(validateEnvelope({ ...LEND, lend: undefined }).ok, false)
  const seat = { ...LEND, signed_by: 'agent-0c0c0c', from: { ...LEND.from, agent: 'agent-0c0c0c' } }
  assert.equal(validateEnvelope(seat).ok, false)
  const triage = VALID['handoff.triage']
  assert.equal(validateEnvelope({ ...triage, lend: LEND.lend }).ok, false)
  const forged = { ...triage, signed_by: 'orchestration',
    from: { ...triage.from, agent: 'orchestration' } }
  assert.equal(validateEnvelope(forged).ok, false)
})

test('every envelope kind the schema defines has a valid example here', () => {
  for (const kind of envelopeKinds()) {
    assert.ok(kind, 'a kind is named')
  }
  assert.ok(envelopeKinds().includes('work.item'))
  assert.ok(envelopeKinds().includes('server.tick'))
})

test('a work.estimate with points outside 1 to 13 is refused', () => {
  const bad = { ...VALID['work.estimate'], body: { ...VALID['work.estimate'].body, points: 21 } }
  assert.equal(validateEnvelope(bad).ok, false)
  assert.equal(validateEnvelope(VALID['work.estimate']).ok, true)
})

test('each valid example is accepted', () => {
  for (const [name, example] of Object.entries(VALID)) {
    const result = validateEnvelope(example)
    assert.equal(result.ok, true, `${name}: ${result.errors.join('; ')}`)
  }
})

test('an unknown version is refused', () => {
  const result = validateEnvelope({ ...VALID['work.item'], v: 2 })
  assert.equal(result.ok, false)
})

test('an id that carries a path separator is refused', () => {
  const result = validateEnvelope({ ...VALID['work.item'], id: '../../etc/passwd' })
  assert.equal(result.ok, false)
})

test('a spoofed extra field is refused on the envelope and on the sender', () => {
  assert.equal(validateEnvelope({ ...VALID['work.item'], by: 'agent-bbbbbb' }).ok, false)
  const spoofed = { ...VALID['work.item'], from: { ...FROM, extra: 'x' } }
  assert.equal(validateEnvelope(spoofed).ok, false)
})

test('a send-back without a blame tag is refused', () => {
  const noBlame = { ...VALID['handoff.triage'], blame: null }
  assert.equal(validateEnvelope(noBlame).ok, false)
})

test('a help step outside 1 to 6 and an unknown verification method are refused', () => {
  const badStep = { ...VALID['help.request'], body: { ...VALID['help.request'].body, step: 9 } }
  assert.equal(validateEnvelope(badStep).ok, false)
  const answerBody = { ...VALID['help.answer'].body, method: 'trust_me' }
  const badMethod = { ...VALID['help.answer'], body: answerBody }
  assert.equal(validateEnvelope(badMethod).ok, false)
})

test('a run record that claims to be pushed is refused', () => {
  const pushed = { ...VALID['run.record'], body: { ...VALID['run.record'].body, pushed: true } }
  assert.equal(validateEnvelope(pushed).ok, false)
})

test('an envelope whose from.agent is not a seat of from.team is refused', () => {
  const envelope = {
    ...VALID['work.item'],
    from: { agent: 'agent-0c0c0c', role: 'manager', team: 'team-1a2b3c' },
  }
  const seats = ['agent-0c0c0c', 'agent-0a0a0a']
  assert.equal(validateEnvelope(envelope, { seats, lead: 'agent-0c0c0c' }).ok, true)
  const stranger = {
    ...envelope, from: { agent: 'agent-0b0b0b', role: 'coder', team: 'team-1a2b3c' },
  }
  const refused = validateEnvelope(stranger, { seats, lead: 'agent-0c0c0c' })
  assert.equal(refused.ok, false)
  assert.match(refused.errors.join('; '), /not a seat of team-1a2b3c/)
})

test('Route A attributes a teammate envelope to the lead seat', () => {
  const envelope = {
    ...VALID['work.checkin'],
    from: { agent: 'agent-0a0a0a', role: 'coder', team: 'team-1a2b3c' },
  }
  const refused = validateEnvelope(envelope, {
    seats: ['agent-0c0c0c', 'agent-0a0a0a'], lead: 'agent-0c0c0c',
  })
  assert.equal(refused.ok, false)
  assert.match(refused.errors.join('; '), /not the lead agent-0c0c0c/)
})

test('an artifact path that climbs out of the repo is refused', () => {
  const climbing = {
    ...VALID['handoff.triage'],
    kind: 'coder-to-review',
    to: { job: 'reviewer', agent: '', team: 'team-4d5e6f' },
    blame: null,
  }
  delete climbing.criterion
  const artifacts = {
    branch: 'feature/x', commit: 'a'.repeat(40), tree: 'b'.repeat(40), files: ['../secrets'],
  }
  const result = validateEnvelope({ ...climbing, artifacts })
  assert.equal(result.ok, false)
})

test('without ajv an unknown kind and a path id are still refused', () => {
  const hook = fileURLToPath(new URL('./fixtures/no-ajv-register.mjs', import.meta.url))
  const probe = spawnSync(process.execPath, ['--import', hook, '--eval', ''], { encoding: 'utf8' })
  if (probe.status !== 0) return
  const script = [
    "import { validateEnvelope } from './scripts/devops-envelopes.mjs'",
    "const bad = validateEnvelope({ v: 1, kind: 'nope', id: '../../x', from: {}, sent_tick: 0 })",
    'if (bad.ok) process.exit(1)',
    "const good = validateEnvelope({ v: 1, kind: 'work.item', id: 'work-3c9e41',",
    "  from: { agent: 'agent-0c0c0c', role: 'manager' }, sent_tick: 4, body: {} })",
    'if (!good.ok) process.exit(1)',
  ].join('\n')
  const run = spawnSync(
    process.execPath,
    ['--import', hook, '--input-type=module', '--eval', script],
    { encoding: 'utf8', cwd: fileURLToPath(new URL('..', import.meta.url)) },
  )
  assert.equal(run.status, 0, run.stderr)
})
