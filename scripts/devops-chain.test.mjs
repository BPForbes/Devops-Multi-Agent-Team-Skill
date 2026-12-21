import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { tempDir } from './devops-test-tmp.mjs'
import { BOARD_FILE, emptyBoard } from './devops-board.mjs'
import { decide, main } from './devops-chain.mjs'

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devops-chain.mjs')
/** Env for a temp repo: clear seat binds and inherited Git location selectors. */
function cleanEnv(extra = {}) {
  const env = { ...process.env, DEVOPS_SEAT: '', DEVOPS_TEAM: '', ...extra }
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) {
    delete env[key]
  }
  return env
}
const run = (args, env = {}) => execFileSync('node', [CLI, ...args], {
  encoding: 'utf8', env: cleanEnv(env),
}).trim()
/** One command line run in process as the verified person; returns what it printed. */
function runPerson(args) {
  const lines = []
  const log = console.log
  const saved = { seat: process.env.DEVOPS_SEAT, team: process.env.DEVOPS_TEAM }
  delete process.env.DEVOPS_SEAT
  delete process.env.DEVOPS_TEAM
  console.log = (...parts) => lines.push(parts.join(' '))
  try {
    main(args, { person: true })
  } finally {
    console.log = log
    for (const [key, name] of [['seat', 'DEVOPS_SEAT'], ['team', 'DEVOPS_TEAM']]) {
      if (saved[key] === undefined) delete process.env[name]
      else process.env[name] = saved[key]
    }
  }
  return lines.join('\n')
}
const ORCH = { DEVOPS_SEAT: 'orchestration' }
const AT = '2026-11-25T10:00:00Z'
const GOAL = 'goal-111111'
const OTHER = 'goal-222222'

/** Research through a clear Security sign-off, the pipeline the human step waits for. */
function seedPipeline(board, goal, n) {
  const done = (kind, extra = {}) => ({
    state: 'done', payload: { kind, goal, ...extra },
  })
  const base = n * 4
  const id = k => `handoff-${(base + k).toString(16).padStart(6, '0')}`
  board.handoffs[id(1)] = done('research-to-coder')
  board.handoffs[id(2)] = done('review-to-qa')
  board.handoffs[id(3)] = done('qa-to-security')
  board.handoffs[id(4)] = done('security-signoff', { result: 'clear' })
}

/** A board whose goals wait for the client, the BA having signed twice. */
function waiting(goals = [GOAL]) {
  const board = emptyBoard()
  goals.forEach((goal, i) => {
    board.goals[goal] = {
      state: 'done', sprint: 'sprint-aaaaaa', history: [],
      signoffs: ['peer', 'lead', 'ba', 'ba_final'].map(step => ({ step })),
      sprint_review: { held_at: AT, meeting: 'meeting-aaaaaa' },
    }
    board.reports[`report-aaaaa${i}`] = {
      goal, sprint: 'sprint-aaaaaa', team: 'team-a1a1a1', state: 'to_person',
    }
    seedPipeline(board, goal, i)
  })
  return board
}

test('without a board the CLI changes nothing; an unknown command prints the usage', () => {
  const root = tempDir('chain-')
  assert.equal(run(['approve', 'report-aaaaa0', '--dest', root]), 'There is no board yet.')
  assert.equal(fs.existsSync(path.join(root, 'devops-skill')), false)
  const usage = e => e.status === 2 && /merge-ok\|merge-deny\|done/.test(e.stdout)
  assert.throws(() => run(['maybe']), usage)
})

test('a seat cannot record a risk override; the client can, on a goal or a dependency', () => {
  const seat = { seat: 'agent-0a0a0a', team: 'team-a1a1a1' }
  const reason = 'Ship the demo'
  assert.throws(() => decide(waiting(), {
    command: 'done', goal: GOAL, who: seat, risk: reason, at: AT,
  }), /only the client records a risk override/)
  assert.throws(() => decide(waiting(), {
    command: 'approve', person: true, ids: ['report-aaaaa0'], who: 'agent-0a0a0a',
    risk: reason, at: AT,
  }), /a seat's words never grant a push/)
  const board = waiting([GOAL, OTHER])
  board.goals[GOAL].depends_on = [OTHER]
  const over = decide(board, {
    command: 'approve', person: true, ids: ['report-aaaaa0'], risk: reason, at: AT,
  })
  assert.equal(over.board.reports['report-aaaaa0'].state, 'approved')
  assert.notEqual(over.board.goals[OTHER].signoffs.at(-1)?.step, 'client')
  assert.equal(over.board.reports['report-aaaaa0'].risks[0].skipped[0].check, 'dependency')
  assert.match(over.text, /Risk recorded/)
  const root = tempDir('chain-')
  boardAt(root, waiting())
  assert.throws(() => run(
    ['approve', '--risk', 'ship', '--goal', GOAL, '--dest', root],
    { DEVOPS_SEAT: 'agent-0a0a0a' },
  ), e => /only the client records a risk override/.test(e.stderr))
  const bare = () => run(['approve', '--risk', '--dest', root])
  assert.throws(bare, e => /needs a reason/.test(e.stderr))
})

test('the client approves named reports, dependencies first, and records who pushed', () => {
  const board = waiting([GOAL, OTHER])
  board.goals[GOAL].depends_on = [OTHER]
  const approve = ids => decide(board, { command: 'approve', person: true, ids, at: AT })
  assert.throws(() => approve(['report-aaaaa0']), /waits on goal-222222/)
  const both = approve(['report-aaaaa0', 'report-aaaaa1'])
  assert.equal(both.board.reports['report-aaaaa0'].state, 'approved')
  const pushed = decide(both.board, {
    command: 'pushed', ids: ['report-aaaaa0'], tree: 'a'.repeat(40), who: 'orchestration', at: AT,
  })
  assert.equal(pushed.board.reports['report-aaaaa0'].pushed_by, 'orchestration')
  assert.match(pushed.text, /Push recorded on report-aaaaa0 by orchestration/)
  assert.throws(() => decide(both.board, {
    command: 'pushed', ids: ['report-aaaaa0'], tree: 'a'.repeat(40), who: 'agent-0a0a0a', at: AT,
  }), /needs orch or client/)
  assert.throws(() => decide(both.board, {
    command: 'pushed', ids: ['report-aaaaa0'], tree: 'a'.repeat(40), at: AT,
  }), /unbound/)
})

test('the client denies named reports, or every waiting one, with a reason', () => {
  const deny = (ids, reason) => decide(waiting([GOAL, OTHER]), {
    command: 'deny', person: true, ids, reason, at: AT,
  })
  assert.throws(() => deny([], undefined), /merge-deny says why/)
  const one = deny(['report-aaaaa1'], 'Warn instead').board
  assert.deepEqual([one.reports['report-aaaaa0'].state, one.reports['report-aaaaa1'].state],
    ['to_person', 'denied'])
  const all = deny([], 'Not now').board
  assert.equal(all.reports['report-aaaaa0'].decision_reason, 'Not now')
})

test('a seat word needs a bound seat, and runs only that seat\'s own step', () => {
  const seat = (command, who) => decide(waiting(), { command, goal: GOAL, who, at: AT })
  assert.throws(() => seat('merge-ok', {}), /unbound caller/)
  assert.throws(() => seat('merge-ok', { seat: 'agent-0a0a0a' }), /only the client signs/)
  const root = tempDir('chain-')
  const file = path.join(root, BOARD_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(waiting()))
  assert.throws(() => run(['done', GOAL, '--dest', root]), /unbound caller/)
})

test('a seat word under a DEVOPS_TEAM that is not a team hash is refused', () => {
  const root = tempDir('chain-')
  const file = path.join(root, BOARD_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(waiting()))
  const env = { DEVOPS_SEAT: 'agent-0a0a0a', DEVOPS_TEAM: '../../etc/x' }
  assert.throws(() => run(['merge-ok', GOAL, '--dest', root], env), /not a team hash/)
})

/** A board file under `root` holding `board`. */
function boardAt(root, board) {
  const file = path.join(root, BOARD_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(board))
}

test('a push the person proved is recorded as the client\'s, never with no pusher', () => {
  const root = tempDir('chain-')
  const board = waiting()
  board.reports['report-aaaaa0'].state = 'approved'
  boardAt(root, board)
  const text = runPerson(['pushed', 'report-aaaaa0', '--tree', 'c'.repeat(40), '--dest', root])
  assert.match(text, /Push recorded on report-aaaaa0 by client/)
  const saved = JSON.parse(fs.readFileSync(path.join(root, BOARD_FILE), 'utf8'))
  assert.equal(saved.reports['report-aaaaa0'].pushed_by, 'client')
  assert.throws(() => decide(board, { command: 'pushed', ids: ['report-aaaaa0'], at: AT }),
    /unbound/)
})

test('waiting lists the merge reports a bare push-ok must name', () => {
  const root = tempDir('chain-')
  boardAt(root, waiting([GOAL, OTHER]))
  assert.equal(run(['waiting', '--dest', root]), 'waiting: report-aaaaa0 report-aaaaa1')
  boardAt(root, emptyBoard())
  assert.equal(run(['waiting', '--dest', root]), 'No merge report waits for you.')
})

test('merged needs the pushed tree on the base, then deletes the side branches', () => {
  const root = tempDir('chain-')
  const git = args => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', env: cleanEnv(),
  }).trim()
  git(['init', '-q', '-b', 'main'])
  git(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x'])
  const side = 'local/item-a1a1a1-agent-c0c0c0-1'
  git(['branch', side])
  const board = waiting()
  Object.assign(board.reports['report-aaaaa0'], {
    state: 'approved', pushed_at: AT, pushed_tree: 'b'.repeat(40), merge: { side: [side, '/x'] },
  })
  boardAt(root, board)
  const merged = () => run(['merged', '--base', 'main', 'report-aaaaa0', '--dest', root], ORCH)
  assert.throws(merged, e => /the real PR is not merged/.test(e.stderr))
  board.reports['report-aaaaa0'].pushed_tree = git(['rev-parse', 'HEAD^{tree}'])
  boardAt(root, board)
  assert.equal(merged(), [
    'Merge recorded on report-aaaaa0', `deleted ${side}`,
    'left /x: not a local/ or side/ ref, a side worktree, or the publication branch',
  ].join('\n'))
  assert.equal(git(['branch', '--list', side]), '')
})

test('a side/ branch leaves local and origin once merged; publication stays', () => {
  const base = tempDir('chain-origin-')
  const origin = path.join(base, 'origin.git')
  const root = path.join(base, 'work')
  const git = (dir, args) => execFileSync('git', args, {
    cwd: dir, encoding: 'utf8', env: cleanEnv(),
  }).trim()
  git(base, ['init', '-q', '--bare', '-b', 'main', origin])
  git(base, ['init', '-q', '-b', 'main', root])
  git(root, ['remote', 'add', 'origin', origin])
  git(root, [
    '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x',
  ])
  git(root, ['config', 'devops.publication', 'feat/indepen-side-push'])
  git(root, ['branch', 'feat/indepen-side-push'])
  git(root, ['branch', 'side/dev-login'])
  git(root, ['push', '-q', 'origin', 'main', 'side/dev-login', 'feat/indepen-side-push'])
  const board = waiting()
  Object.assign(board.reports['report-aaaaa0'], {
    state: 'approved', pushed_at: AT, pushed_tree: git(root, ['rev-parse', 'HEAD^{tree}']),
    merge: { side: ['side/dev-login', 'feat/indepen-side-push'] },
  })
  boardAt(root, board)
  const out = run(['merged', '--base', 'main', 'report-aaaaa0', '--dest', root], ORCH)
  assert.match(out, /deleted side\/dev-login \(and on origin\)/)
  assert.match(out, /left feat\/indepen-side-push/)
  assert.equal(git(root, ['branch', '--list', 'side/dev-login']), '')
  assert.equal(git(origin, ['branch', '--list', 'side/dev-login']), '')
  assert.match(
    git(origin, ['branch', '--list', 'feat/indepen-side-push']),
    /feat\/indepen-side-push/,
  )
})

test('the client answers a bug report: fine, a proposal, or its own alternative', () => {
  const board = waiting()
  board.reports['report-b00b00'] = {
    kind: 'bug', state: 'bug_to_person',
    envelope: { body: { proposals: ['guard in parse()', 'default object'] } },
  }
  const root = tempDir('chain-')
  boardAt(root, board)
  const bug = (...args) => runPerson(['bug', 'report-b00b00', ...args, '--dest', root])
  assert.throws(() => run(['bug', 'report-b00b00', 'fine', '--dest', root]), /unbound/)
  assert.throws(() => bug('maybe'), /fine or has it fixed/)
  assert.equal(bug('fix', '--proposal', '2'), 'Bug report report-b00b00: fix, default object')
  assert.throws(() => bug('fine'), /not a bug report waiting for the client/)
  const alt = decide(board, {
    command: 'bug', person: true, ids: ['report-b00b00'], words: ['fix'],
    extra: { alternative: 'Warn' }, at: AT,
  })
  assert.equal(alt.board.reports['report-b00b00'].fix, 'Warn')
  const load = structuredClone(board)
  load.assignments['work-aaaaaa'] = { state: 'held_for_client', held: { open: 3 } }
  load.reports['report-10ad00'] = { kind: 'load', work: 'work-aaaaaa', state: 'load_to_person' }
  const decided = decide(load, {
    command: 'load', person: true, ids: ['report-10ad00'], words: ['approve'], at: AT,
  })
  assert.equal(decided.text, 'Load report report-10ad00: held work approved')
  assert.equal(decided.board.assignments['work-aaaaaa'].state, 'assigned')
  const raise = who => decide(waiting(), { command: 'raise', goal: GOAL, reason: 'x', who, at: AT })
  assert.throws(() => raise({}), /unbound caller/)
  assert.throws(() => raise({ seat: 'agent-0a0a0a' }), /not waiting for the BA's first signature/)
})

/** A work clone with an origin, a publication mark and a merge report listing `side`. */
function mergeSetup(publication, side, { origin = true } = {}) {
  const base = tempDir('chain-merge-')
  const bare = path.join(base, 'origin.git')
  const root = path.join(base, 'work')
  const git = (dir, args) => execFileSync('git', args, {
    cwd: dir, encoding: 'utf8', env: cleanEnv(),
  }).trim()
  git(base, ['init', '-q', '--bare', '-b', 'main', bare])
  git(base, ['init', '-q', '-b', 'main', root])
  if (origin) git(root, ['remote', 'add', 'origin', bare])
  const who = ['-c', 'user.email=t@t', '-c', 'user.name=t']
  git(root, [...who, 'commit', '-q', '--allow-empty', '-m', 'x'])
  git(root, ['config', 'devops.publication', publication])
  for (const name of new Set([publication, ...side])) git(root, ['branch', name])
  const board = waiting()
  Object.assign(board.reports['report-aaaaa0'], {
    state: 'approved', pushed_at: AT, pushed_tree: git(root, ['rev-parse', 'HEAD^{tree}']),
    merge: { side },
  })
  boardAt(root, board)
  return { root, git }
}

test('a local/ name that is the publication branch is never deleted', () => {
  const { root, git } = mergeSetup('local/keep', ['local/keep', 'local/gone'])
  const out = run(['merged', '--base', 'main', 'report-aaaaa0', '--dest', root], ORCH)
  assert.match(out, /left local\/keep/)
  assert.match(out, /deleted local\/gone/)
  assert.match(git(root, ['branch', '--list', 'local/keep']), /local\/keep/)
})

test('a failed origin lookup is reported, not counted as a finished cleanup', () => {
  const { root } = mergeSetup('feat/p', ['side/dev-login'], { origin: false })
  const out = run(['merged', '--base', 'main', 'report-aaaaa0', '--dest', root], ORCH)
  assert.match(out, /deleted side\/dev-login locally; origin could not be asked/)
})

test('a side branch with work the publication branch lacks is left, not force-deleted', () => {
  const { root, git } = mergeSetup('feat/p', ['side/dev-login', 'local/gone-1'])
  git(root, ['checkout', '-q', 'side/dev-login'])
  const who = ['-c', 'user.email=t@t', '-c', 'user.name=t']
  git(root, [...who, 'commit', '-q', '--allow-empty', '-m', 'y'])
  git(root, ['checkout', '-q', 'main'])
  const board = JSON.parse(fs.readFileSync(path.join(root, BOARD_FILE), 'utf8'))
  board.reports['report-aaaaa0'].merge.side.push('side/a..b')
  boardAt(root, board)
  const out = run(['merged', '--base', 'main', 'report-aaaaa0', '--dest', root], ORCH)
  assert.match(out, /left side\/dev-login: not merged into the publication branch/)
  assert.match(out, /deleted local\/gone-1/)
  assert.match(out, /left side\/a\.\.b: not a clean ref name/)
  assert.match(git(root, ['branch', '--list', 'side/dev-login']), /side\/dev-login/)
})
