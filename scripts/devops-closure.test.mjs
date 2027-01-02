import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { tempDir, withEnv } from './devops-test-tmp.mjs'
import {
  acceptWork, assignWork, completeWork, emptyBoard, leadReviewDecision, sendHandoff,
} from './devops-board.mjs'
import {
  CLOSURE_LEVELS, closeFor, closeGoal, closureOf, closureView, docsMatcher, policyCheck, setClosure,
} from './devops-closure.mjs'
import { makeHandoff } from './devops-handoff.mjs'
import { REVIEW_FIXTURE, securityReviewOf } from './devops-review-fixture.mjs'
import { recordPush } from './devops-scrum.mjs'
import {
  publicationOf, pushScopeOf, setPushScope, treeOf,
} from './devops-publication.mjs'

const GOAL = 'goal-aaaaaa'
const SPRINT = 'sprint-111111'
const HASH = 'a'.repeat(40)
const TREE = 'c'.repeat(40)
const CODE = ['docs/a.md', 'scripts/parse.test.mjs']
const [BUILD, QA, SEC] = ['team-b1b1b1', 'team-b2b2b2', 'team-b3b3b3']
const [LEAD, REVIEWER, QA_SEAT, SEC_SEAT] = ['b1', 'b2', 'b3', 'b4'].map(n => `agent-0000${n}`)
const CHECK = { type: 'check', ref: 'handoff-000002' }

function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
    { encoding: 'utf8' }).trim()
}

function repo() {
  const dir = tempDir('closure-')
  git(dir, 'init', '-q')
  return dir
}

const SENDER_JOB = {
  'review-to-qa': 'reviewer', 'qa-to-security': 'qa', 'security-signoff': 'security',
}
const handoff = (kind, agent, team, to, more = {}) => ({
  state: 'done',
  payload: {
    kind, goal: GOAL, from: { job: SENDER_JOB[kind], agent, team }, to: { team: to }, ...more,
  },
})

/** The board with every check hand-off and the push record naming `tree`. */
function retree(next, tree) {
  for (const row of Object.values(next.handoffs)) row.payload.tree = tree
  next.reports['report-000001'].pushed_tree = tree
  next.goals[GOAL].concerns.fixed.tree = tree
  return next
}

/** A goal at the BA's final signature with review, QA and a clear Security sign-off. */
function board(more = {}, { security = true } = {}) {
  const next = emptyBoard()
  next.sprints[SPRINT] = { status: 'active', goals: [GOAL] }
  const judge = job => ({ team: job === 'qa' ? QA : SEC, goals: [], [`${job}_goals`]: [GOAL] })
  next.allocations[SPRINT] = {
    teams: [{ team: BUILD, lead: LEAD, goals: [GOAL] }, judge('qa'), judge('security')],
  }
  const row = (agent, job, team, state) => ({ agent, goal: GOAL, job, team, state })
  next.assignments['work-000001'] = row(REVIEWER, 'reviewer', 'team-b9b9b9', 'done')
  next.assignments['work-000002'] = row(QA_SEAT, 'qa', QA, 'accepted')
  next.assignments['work-000003'] = row(SEC_SEAT, 'security', SEC, 'done')
  const treed = { tree: TREE }
  next.handoffs['handoff-000001'] = handoff('review-to-qa', REVIEWER, 'team-b9b9b9', QA, treed)
  next.handoffs['handoff-000002'] = handoff('qa-to-security', QA_SEAT, QA, SEC, { tree: TREE })
  if (security) {
    const clear = { result: 'clear', tree: TREE }
    next.handoffs['handoff-000003'] = handoff('security-signoff', SEC_SEAT, SEC, '', clear)
  }
  next.reports['report-000001'] = {
    goal: GOAL, state: 'approved', pushed_tree: TREE, pushed_at: '2026-01-01T00:00:00Z',
  }
  next.goals[GOAL] = {
    kind: 'bug', sprint: SPRINT, history: [],
    concerns: { fixed: { branch: 'side/x', commit: HASH, tree: TREE } },
    signoffs: [{ step: 'lead' }, { step: 'ba' }, { step: 'ba_final' }], ...more,
  }
  return next
}

const close = (b, level, extra = {}) => closeGoal(b, {
  goal: GOAL, level, evidence: [CHECK], paths: CODE, current: TREE, at: 1, ...extra,
})

test('a goal the client closes is archived; a policy close is not', () => {
  const signoffs = ['lead', 'ba', 'ba_final', 'client'].map(step => ({ step }))
  const signed = board({ signoffs })
  const archived = closeGoal(signed, { goal: GOAL, level: 'all', at: 1 })
  assert.equal(archived.goals[GOAL].closed.by, 'client')
  assert.equal(archived.goals[GOAL].archived, true)
  assert.equal(signed.goals[GOAL].archived, undefined, 'the input board is not changed')
  const policy = close(board(), 'bugs-evidenced')
  assert.equal(policy.goals[GOAL].closed.by, 'policy')
  assert.equal(policy.goals[GOAL].archived, undefined)
})

test('the level is stored in git config; missing or unknown reads as all', () => {
  const dest = repo()
  assert.equal(closureOf(dest), 'all')
  assert.equal(setClosure(dest, 'bugs-evidenced'), 'bugs-evidenced')
  assert.equal(closureOf(dest), 'bugs-evidenced')
  git(dest, 'config', 'devops.closure', 'everything')
  assert.equal(closureOf(dest), 'all')
  assert.throws(() => setClosure(dest, 'everything'), /closure level is all or/)
  assert.deepEqual(Object.keys(closureView(dest).levels), CLOSURE_LEVELS)
})

test('the push scope keeps working through the shared setting helper', () => {
  const dest = repo()
  assert.equal(pushScopeOf(dest), 'publication')
  setPushScope(dest, 'all')
  assert.equal(pushScopeOf(dest), 'all')
  assert.throws(() => setPushScope(dest, 'x'), /push scope is publication or all/)
  git(dest, 'config', 'devops.pushScope', 'nonsense')
  assert.equal(pushScopeOf(dest), 'publication')
})

test('at level all only the client sign-off closes a goal', () => {
  assert.throws(() => close(board(), 'all'), /needs the person/)
  const signed = board({ signoffs: [{ step: 'ba_final' }, { step: 'client' }] })
  const closed = close(signed, 'all').goals[GOAL].closed
  assert.deepEqual([closed.by, closed.level, closed.at], ['client', 'all', 1])
  assert.throws(() => close(board(), 'bogus'), /needs the person/)
})

test('a bug with a fixed-in commit and a resolved check record closes by policy', () => {
  const closed = close(board(), 'bugs-evidenced').goals[GOAL].closed
  assert.deepEqual([closed.by, closed.level], ['policy', 'bugs-evidenced'])
  assert.deepEqual(closed.evidence.map(e => e.type), ['fixed-in', 'check'])
  assert.equal(closed.evidence[1].kind, 'qa-to-security')
})

test('a check entry is read from the board record, not from what it says', () => {
  const claim = (extra, b = board()) => () => close(b, 'bugs-evidenced', { evidence: [extra] })
  assert.throws(claim({ type: 'check', ref: 'x', result: 'pass' }), /no check record/)
  assert.throws(claim({ type: 'check', ref: 'handoff-000001' }), /no check record/)
  const other = board()
  other.handoffs['handoff-000002'].payload.goal = 'goal-bbbbbb'
  assert.throws(claim(CHECK, other), /no check record/)
  const blocked = board()
  blocked.handoffs['handoff-000003'].payload.result = 'blocked'
  const named = { type: 'check', ref: 'handoff-000003' }
  assert.throws(claim(named, blocked), /no check record|Security/)
  assert.throws(claim({ type: 'repro', note: 'crashes' }), /no check record/)
  assert.throws(() => close(board({ concerns: {} }), 'bugs-evidenced'), /no fixed-in/)
})

test('stale evidence waits for the person: the fix branch moved or cannot be read', () => {
  for (const level of CLOSURE_LEVELS.slice(1)) {
    const moved = { current: 'd'.repeat(40) }
    assert.throws(() => close(board(), level, moved), /evidence is stale/, level)
    assert.throws(() => close(board(), level, { current: undefined }), /may be stale/, level)
  }
})

test('levels cover only their kinds', () => {
  const feature = board({ kind: 'feature' })
  assert.throws(() => close(feature, 'bugs-evidenced'), /does not cover/)
  assert.throws(() => close(feature, 'basic-evidenced'), /does not cover/)
  const docs = close(feature, 'basic-evidenced', { paths: ['docs/a.md'] })
  assert.equal(docs.goals[GOAL].closed.by, 'policy')
  assert.equal(close(feature, 'all-but-risky').goals[GOAL].closed.by, 'policy')
})

test('bad paths are refused and sensitive paths never close', () => {
  const sensitive = [
    'hooks/guard.ts', 'mcp/server.mjs', 'scripts/devops-orchestrate.mjs',
    'scripts/devops-board.mjs', 'package.json', '.github/workflows/x.yml', 'Hooks/guard.ts',
    'scripts/devops-closure.mjs', '.devops/standards.json', 'rules/a.md',
  ]
  const bad = [
    './hooks/guard.ts', 'docs/../hooks/guard.ts', '/etc/passwd', '../x', 'a//b', '', 'a\\b',
  ]
  for (const level of CLOSURE_LEVELS.slice(1)) {
    for (const path of sensitive) {
      const refused = () => close(board(), level, { paths: [path] })
      assert.throws(refused, /sensitive path|outside what/, path)
    }
    for (const path of bad) {
      const paths = ['docs/a.md', path]
      assert.throws(() => close(board(), level, { paths }), /not a normal/, path)
    }
    assert.throws(() => close(board(), level, { paths: [] }), /paths are not known/)
    assert.throws(() => close(board(), level, { paths: undefined }), /paths are not known/)
    const extra = [/^docs\/secret/]
    const secret = { paths: ['docs/secret/a.md'], sensitive: extra }
    assert.throws(() => close(board(), level, secret), /sensitive/)
  }
})

test('overrides, risks and open bugs refuse; so does a chain short of the BA final', () => {
  for (const level of CLOSURE_LEVELS.slice(1)) {
    const waiver = { step: 'ba', override: { reason: 'x' } }
    const overridden = board({ signoffs: [waiver, { step: 'ba_final' }] })
    assert.throws(() => close(overridden, level), /override or a recorded risk/)
    assert.throws(() => close(board({ risks: ['r'] }), level), /recorded risks/)
    assert.throws(() => close(board({ bug_issues: [7] }), level), /open bugs/)
    const early = board({ signoffs: [{ step: 'lead' }, { step: 'ba' }] })
    assert.throws(() => close(early, level), /final signature/)
  }
})

test('without the security sign-off nothing closes by policy, at any level', () => {
  for (const level of CLOSURE_LEVELS.slice(1)) {
    const none = board({ kind: 'feature' }, { security: false })
    assert.throws(() => close(none, level), /Security sign-off/, level)
    const blocked = board()
    blocked.handoffs['handoff-000003'].payload.result = 'blocked'
    assert.throws(() => close(blocked, level), /Security sign-off/, level)
    const noAllocation = board()
    noAllocation.allocations = {}
    assert.throws(() => close(noAllocation, level), /needs the person/, level)
  }
})

test('a policy close leaves the report, the signatures and the push grant alone', () => {
  const before = board()
  before.reports['report-111111'] = { goal: GOAL, state: 'to_person' }
  before.goals[GOAL].pushed = undefined
  const after = close(before, 'bugs-evidenced')
  const { closed, ...rest } = after.goals[GOAL]
  assert.deepEqual(rest, before.goals[GOAL])
  assert.deepEqual(after.reports, before.reports)
  assert.deepEqual(after.signatures, before.signatures)
  assert.deepEqual(
    [closed.report, closed.report_state, closed.awaits_push_ok],
    ['report-111111', 'to_person', true],
  )
  assert.throws(() => close(after, 'bugs-evidenced'), /already closed/)
  const all = policyCheck(before, { goal: GOAL, level: 'all', paths: CODE })
  assert.notEqual(all.reasons.length, 0)
})

test('only tests, docs/ and the root README and CHANGELOG may close by policy', () => {
  const outside = [
    'languages.json', 'Dockerfile', 'Makefile', '.gitmodules', 'skills/a/SKILL.md',
    'scripts/devops-board.mjs', 'src/parse.js', 'notes.md', 'docs-extra/a.md',
  ]
  const floorTests = [
    'scripts/devops-permissions.test.mjs', 'hooks/guard.test.ts', 'mcp/server.test.mjs',
  ]
  const allowed = ['docs/a.md', 'scripts/devops-board.test.mjs', 'README.md', 'CHANGELOG.md']
  for (const level of CLOSURE_LEVELS.slice(1)) {
    for (const path of [...outside, ...floorTests]) {
      assert.throws(() => close(board(), level, { paths: [path] }), /outside|sensitive/, path)
    }
    assert.equal(close(board(), level, { paths: allowed }).goals[GOAL].closed.by, 'policy')
  }
})

test('the fix must be the tree the person\'s push covered', () => {
  for (const level of CLOSURE_LEVELS.slice(1)) {
    const unpushed = board()
    delete unpushed.reports['report-000001']
    assert.throws(() => close(unpushed, level), /not pushed/, level)
    const other = board()
    other.reports['report-000001'].pushed_tree = 'e'.repeat(40)
    assert.throws(() => close(other, level), /not the tree the person/, level)
  }
})

test('a check made on another tree does not count after the fix moved', () => {
  const moved = board()
  moved.goals[GOAL].concerns.fixed.tree = 'f'.repeat(40)
  moved.reports['report-000001'].pushed_tree = 'f'.repeat(40)
  const stale = () => close(moved, 'bugs-evidenced', { current: 'f'.repeat(40) })
  assert.throws(stale, /no check record/)
  const untied = board()
  delete untied.handoffs['handoff-000002'].payload.tree
  assert.throws(() => close(untied, 'bugs-evidenced'), /no check record/)
  assert.equal(close(retree(board(), 'f'.repeat(40)), 'bugs-evidenced', { current: 'f'.repeat(40) })
    .goals[GOAL].closed.by, 'policy')
})

/** A repo with a base commit on `trunk` and a `side/x` branch carrying the given changes. */
function fixRepo(changes) {
  const dest = repo()
  git(dest, 'checkout', '-q', '-b', 'trunk')
  mkdirSync(join(dest, 'docs'))
  mkdirSync(join(dest, 'hooks'))
  writeFileSync(join(dest, 'docs/a.md'), 'one')
  writeFileSync(join(dest, 'hooks/x.ts'), 'one')
  git(dest, 'add', '.')
  git(dest, 'commit', '-q', '-m', 'base')
  const base = git(dest, 'rev-parse', 'HEAD')
  git(dest, 'update-ref', 'refs/remotes/origin/main', base)
  git(dest, 'checkout', '-q', '-b', 'side/x')
  changes(dest)
  git(dest, 'add', '-A')
  git(dest, 'commit', '-q', '-m', 'fix')
  const fixed = { branch: 'side/x', commit: git(dest, 'rev-parse', 'HEAD'), tree: treeOf(dest) }
  return { dest, base, fixed }
}

/** The goal board for a repo from fixRepo; `found` is the base commit unless `bare`. */
function goalFor({ base, fixed }, { bare = false } = {}) {
  const found = bare ? {} : { found: { branch: 'trunk', commit: base } }
  return retree(board({ concerns: { ...found, fixed } }), fixed.tree)
}

const INPUT = { goal: GOAL, evidence: [CHECK], at: 1 }

test('closeFor reads the level from git config and the paths from git', () => {
  const made = fixRepo(dest => writeFileSync(join(dest, 'docs/a.md'), 'two'))
  const mine = goalFor(made)
  assert.throws(() => closeFor(made.dest, mine, INPUT), /needs the person/)
  setClosure(made.dest, 'bugs-evidenced')
  assert.equal(closeFor(made.dest, mine, INPUT).goals[GOAL].closed.by, 'policy')
  const narrowed = closeFor(made.dest, mine, { ...INPUT, paths: ['docs/a.md'] })
  assert.equal(narrowed.goals[GOAL].closed.by, 'policy')
  assert.throws(() => closeFor(made.dest, mine, { ...INPUT, paths: ['hooks/guard.ts'] }),
    /not in the goal/)
  const bare = goalFor(made, { bare: true })
  git(made.dest, 'update-ref', '-d', 'refs/remotes/origin/main')
  assert.throws(() => closeFor(made.dest, bare, INPUT), /cannot compare origin\/main/)
})

test('a supplied narrow list never hides a sensitive file git reports', () => {
  const made = fixRepo(dest => {
    writeFileSync(join(dest, 'docs/a.md'), 'two')
    writeFileSync(join(dest, 'hooks/x.ts'), 'two')
  })
  setClosure(made.dest, 'all-but-risky')
  assert.throws(() => closeFor(made.dest, goalFor(made), { ...INPUT, paths: ['docs/a.md'] }),
    /sensitive path: hooks\/x.ts/)
})

test('git-derived paths: spaces, quotes, unicode, a rename out of hooks, a mode change', () => {
  const quoted = fixRepo(dest => writeFileSync(join(dest, 'docs/a "b" é.md'), 'x'))
  setClosure(quoted.dest, 'all-but-risky')
  const done = closeFor(quoted.dest, goalFor(quoted), { ...INPUT, paths: ['docs/a "b" é.md'] })
  assert.equal(done.goals[GOAL].closed.by, 'policy')
  const renamed = fixRepo(dest => git(dest, 'mv', 'hooks/x.ts', 'docs/y.md'))
  setClosure(renamed.dest, 'all-but-risky')
  const out = () => closeFor(renamed.dest, goalFor(renamed), INPUT)
  assert.throws(out, /sensitive path: hooks\/x.ts/)
  const mode = fixRepo(dest => execFileSync('chmod', ['+x', join(dest, 'hooks/x.ts')]))
  setClosure(mode.dest, 'all-but-risky')
  assert.throws(() => closeFor(mode.dest, goalFor(mode), INPUT), /sensitive path: hooks\/x.ts/)
})

test('an empty diff and a goal without a fixed tree are refused', () => {
  const same = fixRepo(dest => writeFileSync(join(dest, 'docs/a.md'), 'two'))
  setClosure(same.dest, 'all-but-risky')
  git(same.dest, 'update-ref', 'refs/remotes/origin/main', same.fixed.commit)
  const noChange = goalFor({ base: same.fixed.commit, fixed: same.fixed })
  assert.throws(() => closeFor(same.dest, noChange, INPUT), /paths are not known/)
  const noTree = board({ concerns: { fixed: { branch: 'side/x', commit: HASH } } })
  assert.throws(() => closeFor(same.dest, noTree, INPUT), /paths are not known/)
})

test('a symlink under docs/ is a docs path (pinned: its target is not followed)', () => {
  const linked = fixRepo(dest => execFileSync('ln', ['-s', '../hooks/x.ts', join(dest, 'docs/l')]))
  setClosure(linked.dest, 'all-but-risky')
  assert.equal(closeFor(linked.dest, goalFor(linked), INPUT).goals[GOAL].closed.by, 'policy')
})

test('the base is the publication branch fork when set, and refuses naming main otherwise', () => {
  const made = fixRepo(dest => writeFileSync(join(dest, 'docs/a.md'), 'two'))
  setClosure(made.dest, 'all-but-risky')
  const bare = goalFor(made, { bare: true })
  git(made.dest, 'update-ref', '-d', 'refs/remotes/origin/main')
  assert.throws(() => closeFor(made.dest, bare, INPUT), /cannot compare origin\/main/)
  git(made.dest, 'config', 'devops.publication', 'trunk')
  assert.equal(closeFor(made.dest, bare, INPUT).goals[GOAL].closed.by, 'policy')
})

test('the fix branch moving, or a detached fix, waits for the person', () => {
  const made = fixRepo(dest => writeFileSync(join(dest, 'docs/a.md'), 'two'))
  setClosure(made.dest, 'all-but-risky')
  const mine = goalFor(made)
  writeFileSync(join(made.dest, 'docs/a.md'), 'three')
  git(made.dest, 'commit', '-q', '-am', 'later')
  assert.throws(() => closeFor(made.dest, mine, INPUT), /evidence is stale/)
  const detached = goalFor(made)
  delete detached.goals[GOAL].concerns.fixed.branch
  assert.throws(() => closeFor(made.dest, detached, INPUT), /cannot be read/)
})

test('only the repository config counts, not global config or a second value', () => {
  const dest = repo()
  const file = join(tempDir('gitcfg-'), 'config')
  const lines = ['[devops]', '\tclosure = all-but-risky', '\tpushScope = all']
  lines.push('\tpublication = evil')
  writeFileSync(file, `${lines.join('\n')}\n`)
  withEnv({ GIT_CONFIG_GLOBAL: file }, () => {
    assert.equal(closureOf(dest), 'all')
    assert.equal(pushScopeOf(dest), 'publication')
    assert.equal(publicationOf(dest), undefined)
    setClosure(dest, 'bugs-evidenced')
    git(dest, 'config', '--add', 'devops.closure', 'all-but-risky')
    assert.equal(closureOf(dest), 'all')
  })
})

test('a hostile profile pattern makes every path sensitive and returns at once', () => {
  const made = fixRepo(dest => writeFileSync(join(dest, 'docs/a.md'), 'two'))
  setClosure(made.dest, 'all-but-risky')
  mkdirSync(join(made.dest, '.devops'))
  const profile = line => writeFileSync(join(made.dest, '.devops/project.md'), `${line}\n`)
  const hostile = [
    'Sensitive paths: `(a+)+$`', 'Sensitive paths: `^(a|aa)+$`', 'Sensitive paths: `(`',
    'Sensitive paths: `((a+))+$`', 'Sensitive paths: `a*a*a*a*a*a*a*a*b`',
    'Sensitive paths: `^docs/.*.*.*.*Z$`', 'Sensitive paths: `^docs/.*.*.*Z$`',
    `Sensitive paths: \`^docs/${'(a?)?'.repeat(25)}$\``,
    `Sensitive paths: \`^${'a?'.repeat(25)}${'a'.repeat(25)}$\``,
    `Sensitive paths: \`${'a'.repeat(201)}\``, `Sensitive paths: \`x\` ${'y'.repeat(2000)}`,
  ]
  for (const line of hostile) {
    profile(line)
    const started = Date.now()
    assert.throws(() => closeFor(made.dest, goalFor(made), INPUT), /sensitive path/, line)
    assert.ok(Date.now() - started < 2000, 'returns promptly')
  }
  profile('Sensitive paths: `^docs/.*/.*Z$`')
  const slow = Date.now()
  assert.equal(closeFor(made.dest, goalFor(made), INPUT).goals[GOAL].closed.by, 'policy')
  assert.ok(Date.now() - slow < 2000, 'an accepted pattern stays quick')
  profile('Sensitive paths: `^docs/b`')
  assert.equal(closeFor(made.dest, goalFor(made), INPUT).goals[GOAL].closed.by, 'policy')
  profile('Sensitive paths: `^docs/`')
  assert.throws(() => closeFor(made.dest, goalFor(made), INPUT), /sensitive path: docs\/a.md/)
})

test('a path longer than the limit is sensitive', () => {
  const long = `docs/${'a'.repeat(600)}.md`
  assert.throws(() => close(board(), 'all-but-risky', { paths: [long] }), /sensitive path/)
})

test('a forged hand-off chain does not close: the sender must hold the job on this goal', () => {
  const forge = (change, why) => {
    const forged = board()
    change(forged)
    for (const level of CLOSURE_LEVELS.slice(1)) {
      assert.throws(() => close(forged, level), /needs the person/, `${why} at ${level}`)
    }
  }
  forge(b => { b.assignments = {} }, 'no work rows')
  forge(b => { b.assignments['work-000002'].state = 'assigned' }, 'QA row not accepted')
  forge(b => { b.assignments['work-000002'].team = 'team-eeeeee' }, 'QA team is not its own')
  forge(b => { b.assignments['work-000003'].job = 'qa' }, 'security row is another job')
  forge(b => { b.assignments['work-000002'].goal = 'goal-bbbbbb' }, 'QA row is on another goal')
  forge(b => { b.goals[GOAL].author_agents = [QA_SEAT] }, 'the QA seat authored the goal')
  forge(b => { b.handoffs['handoff-000003'].payload.from.agent = 'agent-0000ee' }, 'unknown sender')
  forge(b => { delete b.handoffs['handoff-000001'].payload.tree }, 'review not on the fixed tree')
  const other = b => { b.handoffs['handoff-000003'].payload.tree = 'e'.repeat(40) }
  forge(other, 'security on another tree')
})

test('end to end: real work rows and hand-offs close a bug at bugs-evidenced, not at all', () => {
  const [coder, reviewer, qa, sec, lead] = ['d1', 'd2', 'd3', 'd4', 'd5']
    .map(n => `agent-0000${n}`)
  const [build, rev, qat, sect] = ['team-d1d1d1', 'team-d2d2d2', 'team-d3d3d3', 'team-d4d4d4']
  const tree = 'd'.repeat(40)
  let b = emptyBoard()
  b.sprints[SPRINT] = { status: 'active', goals: [GOAL], name: 's', opened: 't', weeks: 1 }
  const team = (name, id, lead, more) => ({ name, team: id, lead, goals: [], judges: [], ...more })
  b.allocations[SPRINT] = { task: 't', teams: [
    team('B', build, lead, { goals: [GOAL] }), team('R', rev, reviewer, { review_goals: [GOAL] }),
    team('Q', qat, qa, { qa_goals: [GOAL] }), team('S', sect, sec, { security_goals: [GOAL] }),
  ] }
  b.goals[GOAL] = {
    kind: 'bug', sprint: SPRINT, state: 'done', history: [], title: 'x',
    signoffs: [{ step: 'lead' }, { step: 'ba' }, { step: 'ba_final' }],
  }
  const work = (job, agent, teamId) => {
    const row = { goal: GOAL, job, agent, team: teamId, description: job, by: 'orchestration' }
    const given = assignWork(b, { ...row, at: 't' })
    b = acceptWork(given.board, { id: given.id, agent, at: 't' })
    b = completeWork(b, { id: given.id, agent, at: 't' })
  }
  work('coder', coder, build)
  work('reviewer', reviewer, rev)
  work('qa', qa, qat)
  work('security', sec, sect)
  const send = (kind, [job, agent, from], [toJob, to], more = {}) => {
    const made = makeHandoff(kind, {
      item: 'item-aaaaaa', goal: GOAL, signedBy: agent, fromAgent: agent, fromTeam: from,
      toTeam: to, created: '2026-11-29T10:00:00Z', tree, reason: 'pass', ...more,
      ...(kind === 'coder-to-review' ? { review: REVIEW_FIXTURE } : {}),
      ...(kind === 'security-signoff' ? { securityReview: securityReviewOf('item-aaaaaa') } : {}),
      artifacts: {
        branch: 'side/x', commit: 'a'.repeat(40), tree, files: ['docs/a.md'],
      },
    })
    const sent = sendHandoff(b, { payload: made, caller: agent, at: 't' })
    b = sent.board
    return sent.id
  }
  send('research-to-coder', ['researcher', coder, build], ['coder', build])
  const review = send('coder-to-review', ['coder', coder, build], ['reviewer', rev])
  b = leadReviewDecision(b, { id: review, by: lead, decision: 'approve', at: 't' })
  send('review-to-qa', ['reviewer', reviewer, rev], ['qa', qat])
  send('qa-to-security', ['qa', qa, qat], ['security', sect])
  send('security-signoff', ['security', sec, sect], ['ba', ''], { result: 'clear' })
  b.reports['report-aaaaaa'] = { goal: GOAL, state: 'approved' }
  const pushed = { ids: ['report-aaaaaa'], by: 'agent-0000ff', tree, branch: 'side/x' }
  pushed.commit = HASH
  b = recordPush(b, { ...pushed, at: 't' })
  const check = Object.entries(b.handoffs).find(([, h]) => h.payload.kind === 'qa-to-security')[0]
  const closing = level => closeGoal(b, {
    goal: GOAL, level, evidence: [{ type: 'check', ref: check }],
    paths: ['docs/a.md'], current: tree, at: 1,
  })
  assert.equal(closing('bugs-evidenced').goals[GOAL].closed.by, 'policy')
  assert.throws(() => closing('all'), /needs the person/)
})

test('a schema under docs/schemas needs the person', () => {
  const made = fixRepo(dest => {
    mkdirSync(join(dest, 'docs/schemas'), { recursive: true })
    writeFileSync(join(dest, 'docs/schemas/envelopes.schema.json'), '{}')
  })
  setClosure(made.dest, 'all-but-risky')
  assert.throws(() => closeFor(made.dest, goalFor(made), INPUT), /sensitive path: docs\/schemas/)
})

test('an empty server diff does not take paths from the found commit alone', () => {
  const made = fixRepo(dest => writeFileSync(join(dest, 'hooks/x.ts'), 'two'))
  writeFileSync(join(made.dest, 'docs/a.md'), 'two')
  git(made.dest, 'add', '-A')
  git(made.dest, 'commit', '-q', '-m', 'docs')
  const tip = git(made.dest, 'rev-parse', 'HEAD')
  const fixed = { ...made.fixed, commit: tip, tree: treeOf(made.dest) }
  git(made.dest, 'branch', '-q', '-f', 'trunk', fixed.commit)
  git(made.dest, 'config', 'devops.publication', 'trunk')
  git(made.dest, 'update-ref', '-d', 'refs/remotes/origin/main')
  const found = { branch: 'side/x', commit: git(made.dest, 'rev-parse', 'HEAD~1') }
  const late = retree(board({ concerns: { found, fixed } }), fixed.tree)
  setClosure(made.dest, 'all-but-risky')
  assert.throws(() => closeFor(made.dest, late, INPUT), /paths are not known/)
})

test('a stored found commit cannot hide a sensitive path the server base shows', () => {
  const made = fixRepo(dest => writeFileSync(join(dest, 'hooks/x.ts'), 'two'))
  const hidden = join(made.dest, 'docs/a.md')
  writeFileSync(hidden, 'two')
  git(made.dest, 'add', '-A')
  git(made.dest, 'commit', '-q', '-m', 'docs')
  const tip = git(made.dest, 'rev-parse', 'HEAD')
  const fixed = { ...made.fixed, commit: tip, tree: treeOf(made.dest) }
  const found = { branch: 'side/x', commit: git(made.dest, 'rev-parse', 'HEAD~1') }
  const mine = retree(board({ concerns: { found, fixed } }), fixed.tree)
  setClosure(made.dest, 'all-but-risky')
  assert.throws(() => closeFor(made.dest, mine, INPUT), /sensitive path: hooks\/x.ts/)
  git(made.dest, 'update-ref', '-d', 'refs/remotes/origin/main')
  assert.throws(() => closeFor(made.dest, mine, INPUT), /cannot compare origin\/main/)
})

test('after the push the recorded base still shows a sensitive path a late claim hides', () => {
  const made = fixRepo(dest => writeFileSync(join(dest, 'hooks/x.ts'), 'two'))
  writeFileSync(join(made.dest, 'docs/a.md'), 'two')
  git(made.dest, 'add', '-A')
  git(made.dest, 'commit', '-q', '-m', 'docs')
  const tip = git(made.dest, 'rev-parse', 'HEAD')
  const fixed = { ...made.fixed, commit: tip, tree: treeOf(made.dest) }
  git(made.dest, 'branch', '-q', 'trunk', '-f', fixed.commit)
  git(made.dest, 'config', 'devops.publication', 'trunk')
  git(made.dest, 'update-ref', '-d', 'refs/remotes/origin/main')
  const found = { branch: 'side/x', commit: fixed.commit }
  const late = retree(board({ concerns: { found, fixed } }), fixed.tree)
  setClosure(made.dest, 'all-but-risky')
  assert.throws(() => closeFor(made.dest, late, INPUT), /paths are not known/)
  late.goals[GOAL].base_commit = made.base
  assert.throws(() => closeFor(made.dest, late, INPUT), /sensitive path: hooks\/x.ts/)
})

test('the first accept records the base commit and a later accept cannot move it', () => {
  const first = 'a'.repeat(40)
  let b = board()
  const made = assignWork(b, {
    goal: GOAL, job: 'coder', agent: LEAD, team: BUILD, description: 'x', by: LEAD, at: 1,
  })
  b = acceptWork(made.board, { id: made.id, agent: LEAD, at: 2, base: first })
  assert.equal(b.goals[GOAL].base_commit, first)
  const again = assignWork(b, {
    goal: GOAL, job: 'coder', agent: LEAD, team: BUILD, description: 'y', by: LEAD, at: 3,
  })
  b = acceptWork(again.board, { id: again.id, agent: LEAD, at: 4, base: 'b'.repeat(40) })
  assert.equal(b.goals[GOAL].base_commit, first)
})

test('a push of a tree other than the one the push-ok covered is refused', () => {
  const b = board()
  b.reports['report-000001'].state = 'approved'
  b.reports['report-000001'].approved_tree = TREE
  const push = tree => recordPush(b, { ids: ['report-000001'], by: LEAD, tree, at: 't' })
  assert.throws(() => push('e'.repeat(40)), /not the tree the push-ok covered/)
  assert.ok(push(TREE))
})

test('a profile that is a symlink, a directory or oversize makes every path sensitive', () => {
  const made = fixRepo(dest => writeFileSync(join(dest, 'docs/a.md'), 'two'))
  setClosure(made.dest, 'all-but-risky')
  const file = join(made.dest, '.devops/project.md')
  mkdirSync(join(made.dest, '.devops'))
  const refused = () => closeFor(made.dest, goalFor(made), INPUT)
  writeFileSync(join(made.dest, 'real.md'), 'Sensitive paths: `^never`\n')
  symlinkSync(join(made.dest, 'real.md'), file)
  assert.throws(refused, /sensitive path/, 'a symlink')
  rmSync(file)
  mkdirSync(file)
  assert.throws(refused, /sensitive path/, 'a directory')
  rmSync(file, { recursive: true })
  writeFileSync(file, `Sensitive paths: \`^never\`\n${'x'.repeat(70000)}`)
  assert.throws(refused, /sensitive path/, 'over the size cap')
  writeFileSync(file, 'Sensitive paths: `^never`\n')
  assert.equal(refused().goals[GOAL].closed.by, 'policy')
})

test('a pinned documentation folder replaces docs/ in the policy', () => {
  const pinned = docsMatcher('doc/')
  const close = paths => closeGoal(board(), {
    goal: GOAL, level: 'basic-evidenced', evidence: [CHECK], paths, current: TREE, at: 1,
    docs: pinned,
  })
  assert.equal(close(['doc/a.md', 'doc/guide/b.md', 'README.md']).goals[GOAL].closed.by, 'policy')
  assert.throws(() => close(['docs/a.md']), /outside/)
  assert.equal(docsMatcher()('docs/a.md'), true)
  assert.equal(docsMatcher()('doc/a.md'), false)
})
