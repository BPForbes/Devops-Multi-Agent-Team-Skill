import assert from 'node:assert/strict'
import test from 'node:test'

import {
  HANDOFF_KINDS, NO_HOST_COMMAND, makeHandoff, validateHandoff,
} from './devops-handoff.mjs'
import { REVIEW_FIXTURE, securityReviewOf } from './devops-review-fixture.mjs'
import { MAX_HOST_NAME, hostOfClient, hostReviewCommand } from './devops-roles.mjs'

const QA = 'agent-0c0c0c'
const CODER = 'agent-0a0a0a'
const REVIEWER = 'agent-0b0b0b'
const RESEARCHER = 'agent-0f0f0f'
const T_CODER = 'team-1a2b3c'
const T_QA = 'team-4d5e6f'
const BASE = {
  item: 'item-3c9e41',
  goal: 'goal-7f0a12',
  created: '2026-11-20T10:00:00Z',
}
const ARTIFACTS = Object.freeze({
  branch: 'side/parser', commit: 'a'.repeat(40), tree: 'b'.repeat(40), files: ['src/parse.js'],
})

function triage(overrides = {}) {
  return makeHandoff('triage', {
    ...BASE,
    signedBy: QA,
    fromAgent: QA,
    fromTeam: T_QA,
    toAgent: '',
    toTeam: T_CODER,
    reason: 'The lint gate still fails on the new branch: lint passes',
    criterion: 'lint passes',
    blame: { agent: CODER, team: T_CODER },
    ...overrides,
  })
}

test('every kind has a sender and a receiver job', () => {
  assert.deepEqual(Object.keys(HANDOFF_KINDS), [
    'triage', 'review-send-back', 'security-send-back', 'research-send-back',
    'research-to-coder', 'coder-to-review', 'review-to-qa', 'qa-to-security', 'security-signoff',
    'ba-signoff', 'ba-send-back', 'human-signoff', 'human-send-back', 'seat-lend',
  ])
})

test('a triage resend is signed by QA, names the goal and team, and is valid', () => {
  const payload = triage()
  assert.equal(payload.from.job, 'qa')
  assert.equal(payload.signed_by, QA)
  assert.equal(payload.to.agent, '')
  assert.deepEqual(validateHandoff(payload), { ok: true, errors: [] })
})

test('a triage needs a one-line reason', () => {
  const result = validateHandoff(triage({ reason: '   ' }))
  assert.equal(result.ok, false)
  assert.match(result.errors.join(' '), /reason is required/)
})

test('the coder is empty until one is chosen, then must be an agent hash', () => {
  assert.equal(validateHandoff(triage({ toAgent: CODER })).ok, true)
  const bad = validateHandoff(triage({ toAgent: 'coder' }))
  assert.match(bad.errors.join(' '), /to.agent/)
})

test('a judging handoff must go to another team', () => {
  const same = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    ...BASE, signedBy: CODER, fromAgent: CODER, fromTeam: T_CODER,
    toAgent: REVIEWER, toTeam: T_CODER,
  })
  assert.match(validateHandoff(same).errors.join(' '), /must differ/)
  const other = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    ...BASE, signedBy: CODER, fromAgent: CODER, fromTeam: T_CODER,
    toAgent: REVIEWER, toTeam: T_QA, reason: 'ready for review',
  })
  assert.equal(validateHandoff(other).ok, true)
})

test('research to coder stays in the same pod and needs no reason', () => {
  const payload = makeHandoff('research-to-coder', {
    artifacts: ARTIFACTS,
    ...BASE, signedBy: RESEARCHER, fromAgent: RESEARCHER, fromTeam: T_CODER,
    toAgent: CODER, toTeam: T_CODER,
  })
  assert.equal(validateHandoff(payload).ok, true)
})

test('the signer must be the sending seat, and the goal must be a goal hash', () => {
  const payload = triage({ signedBy: CODER })
  assert.match(validateHandoff(payload).errors.join(' '), /signed_by/)
  assert.match(validateHandoff(triage({ goal: 'goal-XYZ' })).errors.join(' '), /goal must be/)
})

test('a security sign-off records clear or blocked', () => {
  const base = {
    ...BASE, signedBy: 'agent-0d0d0d', fromAgent: 'agent-0d0d0d', fromTeam: 'team-7a8b9c',
    toAgent: '', toTeam: '',
  }
  const clear = makeHandoff('security-signoff', {
    ...base, result: 'clear', securityReview: securityReviewOf(BASE.item), artifacts: ARTIFACTS,
  })
  assert.equal(validateHandoff(clear).ok, true)
  assert.equal(clear.to.job, 'ba')
  const maybe = makeHandoff('security-signoff', { ...base, result: 'maybe', artifacts: ARTIFACTS })
  assert.match(validateHandoff(maybe).errors.join(' '), /clear or blocked/)
})

/** A security sign-off for the item in BASE, with or without its review record. */
function signoffOf(result, securityReview) {
  return makeHandoff('security-signoff', {
    ...BASE, signedBy: 'agent-0d0d0d', fromAgent: 'agent-0d0d0d', fromTeam: 'team-7a8b9c',
    toAgent: '', toTeam: '', result, securityReview, artifacts: ARTIFACTS,
  })
}

test('a security sign-off needs its review record, clear or blocked', () => {
  const item = BASE.item
  assert.match(validateHandoff(signoffOf('clear')).errors.join(' '), /security_review/)
  assert.equal(validateHandoff(signoffOf('clear', securityReviewOf(item))).ok, true)
  assert.match(validateHandoff(signoffOf('blocked')).errors.join(' '), /security_review/)
  assert.equal(validateHandoff(signoffOf('blocked', securityReviewOf(item))).ok, true)
  const other = securityReviewOf('item-000000')
  assert.match(validateHandoff(signoffOf('clear', other)).errors.join(' '), /reviewed item hash/)
  const undated = { ...securityReviewOf(item), date: 'yesterday' }
  assert.match(validateHandoff(signoffOf('clear', undated)).errors.join(' '), /UTC timestamp/)
  const none = { ...securityReviewOf(item), method: 'no host command' }
  const manual = validateHandoff(signoffOf('clear', none)).ok
  assert.equal(manual, true, 'a manual review names its method')
})

test('the host security-review command: Claude, Cursor, Grok, and none on Codex yet', () => {
  assert.equal(hostReviewCommand('claude'), '/security-review')
  assert.equal(hostReviewCommand('cursor'), '/review-security')
  assert.equal(hostReviewCommand('grok'), '/review-security')
  assert.equal(hostReviewCommand('codex'), '')
})

/** The errors of a clear sign-off whose review used `method`, on a host with `reviewCommand`. */
function methodCheck(method, reviewCommand) {
  const record = { ...securityReviewOf(BASE.item), method }
  return validateHandoff(signoffOf('clear', record), { reviewCommand }).errors.join(' ')
}

test('on claude the review method is /security-review; a host without one says so', () => {
  const claude = hostReviewCommand('claude')
  assert.equal(methodCheck('/security-review', claude), '')
  assert.match(methodCheck('manual read-through', claude), /exactly \/security-review/)
  const cursor = hostReviewCommand('cursor')
  assert.equal(methodCheck('/review-security', cursor), '')
  assert.match(methodCheck(NO_HOST_COMMAND, cursor), /exactly \/review-security/)
  const grok = hostReviewCommand('grok')
  assert.equal(methodCheck('/review-security', grok), '')
  const codex = hostReviewCommand('codex')
  assert.equal(methodCheck(NO_HOST_COMMAND, codex), '')
  assert.match(methodCheck('/security-review', codex), /exactly no host command/)
})

test('with no host at all (an unbound server) the method is free text', () => {
  assert.equal(methodCheck('manual read-through', undefined), '')
  assert.match(methodCheck(' ', undefined), /names the host command/)
})

test('the host is the MCP client name, else the seat setup, as named or as given', () => {
  assert.equal(hostOfClient('claude-code', 'cursor'), 'claude')
  assert.equal(hostOfClient('cursor-vscode'), 'cursor')
  assert.equal(hostOfClient('grok-build'), 'grok')
  assert.equal(hostOfClient('codex-mcp-client'), 'codex')
  assert.equal(hostOfClient('test', ' Cursor '), 'cursor')
  assert.equal(hostOfClient('test', ''), 'test')
  assert.equal(hostOfClient(' Windsurf ', undefined), 'windsurf')
  assert.equal(hostReviewCommand(hostOfClient('windsurf')), '')
  assert.equal(hostOfClient('', ' '), undefined)
  assert.equal(hostOfClient('Wind Surf <b>!</b>'), 'wind-surf-b-b')
  assert.equal(hostOfClient('x'.repeat(500)), 'x'.repeat(MAX_HOST_NAME))
  assert.equal(hostOfClient(`${'a'.repeat(39)}--b`), 'a'.repeat(39))
  assert.equal(hostOfClient('<>', 'zed'), 'zed')
  assert.equal(hostOfClient('test', 'claude-code'), 'claude')
  assert.equal(hostOfClient(undefined, ' Claude-Code '), 'claude')
  assert.equal(hostOfClient('test', 'zed'), 'test')
  assert.equal(hostOfClient(undefined, 'zed'), 'zed')
  assert.equal(hostReviewCommand(hostOfClient(undefined, 'claude-code')), '/security-review')
  assert.equal(hostOfClient(undefined, undefined), undefined)
})

test('an unknown kind is refused', () => {
  assert.throws(() => makeHandoff('pizza', BASE), /unknown handoff kind/)
  assert.equal(validateHandoff({ kind: 'pizza' }).ok, false)
})

test('inherited object keys are not kinds', () => {
  for (const kind of ['constructor', 'toString', '__proto__']) {
    assert.throws(() => makeHandoff(kind, BASE), /unknown handoff kind/)
    assert.deepEqual(validateHandoff({ kind }), {
      ok: false, errors: ['kind is not a handoff kind'],
    })
  }
})

test('a send-back must carry a blame tag, and no other kind may', () => {
  const noBlame = triage({ blame: null })
  assert.match(validateHandoff(noBlame).errors.join(' '), /needs a blame tag/)
  const notSendBack = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    ...BASE, signedBy: CODER, fromAgent: CODER, fromTeam: T_CODER,
    toAgent: REVIEWER, toTeam: T_QA, reason: 'ready for review',
    blame: { agent: CODER, team: T_CODER },
  })
  assert.match(validateHandoff(notSendBack).errors.join(' '), /only a send-back/)
})

test('a blame tag names an agent hash and a team hash', () => {
  const bad = triage({ blame: { agent: 'coder', team: T_CODER } })
  assert.match(validateHandoff(bad).errors.join(' '), /blame/)
})

test('a reviewer send-back goes to the coder and names the author', () => {
  const payload = makeHandoff('review-send-back', {
    ...BASE, signedBy: REVIEWER, fromAgent: REVIEWER, fromTeam: T_QA,
    toAgent: '', toTeam: T_CODER, reason: 'Off-by-one in the parser',
    blame: { agent: CODER, team: T_CODER }, created: '2026-11-23T10:00:00Z',
  })
  assert.equal(payload.to.job, 'coder')
  assert.equal(validateHandoff(payload).ok, true)
})

test('a judging hand-off names the receiving team, and created is a UTC timestamp', () => {
  const unnamed = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    ...BASE, signedBy: CODER, fromAgent: CODER, fromTeam: T_CODER,
    toAgent: '', toTeam: '',
  })
  assert.match(validateHandoff(unnamed).errors.join(' '), /must name the receiving team/)
  const local = makeHandoff('coder-to-review', {
    review: REVIEW_FIXTURE, artifacts: ARTIFACTS,
    ...BASE, signedBy: CODER, fromAgent: CODER, fromTeam: T_CODER,
    toAgent: '', toTeam: T_QA, reason: 'ready for review',
  })
  assert.equal(validateHandoff(local).ok, true)
  const noStamp = { ...local, created: 'yesterday' }
  assert.match(validateHandoff(noStamp).errors.join(' '), /UTC timestamp/)
  assert.match(validateHandoff({ ...local, created: undefined }).errors.join(' '), /UTC timestamp/)
})

test('a pass without artifacts is refused; a send-back needs reason and blame', () => {
  const pass = makeHandoff('research-to-coder', {
    ...BASE, signedBy: RESEARCHER, fromAgent: RESEARCHER, fromTeam: T_CODER,
    toAgent: CODER, toTeam: T_CODER,
  })
  assert.match(validateHandoff(pass).errors.join(' '), /artifacts/)
  assert.match(validateHandoff(triage({ reason: '   ' })).errors.join(' '), /reason is required/)
  assert.match(validateHandoff(triage({ blame: null })).errors.join(' '), /blame tag/)
  assert.match(validateHandoff(triage({ criterion: '' })).errors.join(' '), /failed criterion/)
})

test('BA and human kinds keep the send-back rules, and security signs off to the BA', () => {
  const BA = 'agent-0e0e0e'
  const pass = makeHandoff('ba-signoff', {
    artifacts: ARTIFACTS, ...BASE, signedBy: BA, fromAgent: BA, fromTeam: T_CODER,
    toAgent: '', toTeam: '',
  })
  assert.equal(validateHandoff(pass).ok, true)
  const back = makeHandoff('ba-send-back', {
    ...BASE, signedBy: BA, fromAgent: BA, fromTeam: T_QA, toAgent: '', toTeam: T_CODER,
    reason: 'Demo missed the empty-config path', blame: { agent: CODER, team: T_CODER },
  })
  assert.equal(validateHandoff(back).ok, true)
  const human = makeHandoff('human-send-back', {
    ...BASE, signedBy: 'client', fromAgent: 'client', fromTeam: T_CODER,
    toAgent: '', toTeam: T_CODER, reason: 'Ask for a warning, not a crash',
    blame: { agent: CODER, team: T_CODER },
  })
  assert.equal(validateHandoff(human).ok, true)
  assert.equal(HANDOFF_KINDS['security-signoff'].to, 'ba')
})

test('a seat lend names two teams and the seat; only Orchestration signs it', () => {
  const lend = { seat: QA, role: 'qa', job: 'qa', work: 'work-0000f1' }
  const fields = { ...BASE, signedBy: 'orchestration', fromAgent: 'orchestration',
    fromTeam: T_QA, toAgent: CODER, toTeam: T_CODER, reason: 'T is finished', lend }
  const payload = makeHandoff('seat-lend', fields)
  assert.deepEqual(validateHandoff(payload), { ok: true, errors: [] })
  const errorsOf = edit => validateHandoff({ ...payload, ...edit }).errors.join(' ')
  assert.match(errorsOf({ lend: { seat: QA } }), /carries lend/)
  assert.match(errorsOf({ to: { ...payload.to, team: T_QA } }), /must differ/)
  assert.match(errorsOf({ signed_by: QA, from: { ...payload.from, agent: QA } }), /signed_by/)
  const other = validateHandoff({ ...triage(), lend })
  assert.match(other.errors.join(' '), /only a seat-lend carries lend/)
})
