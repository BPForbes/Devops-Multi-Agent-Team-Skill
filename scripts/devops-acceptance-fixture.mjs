import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { put, tempDir, withEnv } from './devops-test-tmp.mjs'
import {
  acceptWork, addGoal, allocatedSprintOf, assignWork, createSprint, moveGoal,
} from './devops-board.mjs'
import { main as chainMain } from './devops-chain.mjs'
import { readLog } from './devops-log.mjs'
import { LOOP_FILE, recordAllocation, startLoop } from './devops-loop.mjs'
import { buildMindMap } from './devops-mindmap.mjs'
import { boardChange, readBoard, runWord } from './devops-orchestrate.mjs'
import { HOOK_KEY_ENV, registerHookKey } from './devops-token.mjs'
import { ARTIFACTS } from './devops-review-fixture.mjs'
import { REWORK_LIMIT } from './devops-vision.mjs'

export { readBoard, readLog }


export const SEAT = Object.freeze({
  lead: 'agent-100001', coder: 'agent-100002', coder2: 'agent-100003',
  coder3: 'agent-100004', ba: 'agent-100005', qa: 'agent-100006',
  reviewer: 'agent-100007', security: 'agent-100008', outsider: 'agent-100009',
  otherLead: 'agent-10000a', idle: 'agent-10000b',
})
export const TEAM = 'team-000001'
export const OTHER_TEAM = 'team-000002'
export const GOAL = 'goal-a00001'
export const GOAL_B = 'goal-a00002'
export const GOAL_C = 'goal-a00003'
export const ORCHESTRATION = 'orchestration'
export const PERSON = undefined
const AT = '2026-01-01T00:00:00.000Z'
const UNKNOWN_WORD = /unknown \/devops word/
const HEX_WIDTH = 6
const HANDOFF_SPAN = 10
const HANDOFF_COUNT = 3
const RADIX = 16

const FIRST_ID = 0x500000

const counter = () => {
  let n = FIRST_ID
  return () => (n += 1).toString(RADIX).padStart(HEX_WIDTH, '0')
}

function seatRole(board, agent, role) {
  board.seatRoles[agent] = { primary: role, current: role, history: [] }
}

function seedAllocation(board, sprint) {
  board.allocations[sprint] = {
    teams: [
      { team: TEAM, lead: SEAT.lead, goals: [GOAL, GOAL_B], judged_goals: [] },
      { team: OTHER_TEAM, lead: SEAT.otherLead, goals: [], judged_goals: [] },
    ],
  }
}

function seedWork(board, mint) {
  const work = {}
  const give = (name, agent, goal) => {
    const made = assignWork(board, {
      goal, job: 'coder', agent, team: TEAM, description: `work ${name}`,
      by: ORCHESTRATION, at: AT, mint,
    })
    work[name] = made.id
    board = acceptWork(made.board, { id: made.id, agent, at: AT })
  }
  give('main', SEAT.coder, GOAL)
  give('second', SEAT.coder2, GOAL)
  give('other', SEAT.coder3, GOAL_B)
  return { board, work }
}

/** The idle seat has finished one researcher piece for another team, so it has a team. */
function seatIdle(board, mint) {
  const made = assignWork(board, {
    goal: GOAL_B, job: 'researcher', agent: SEAT.idle, team: OTHER_TEAM,
    description: 'earlier research', by: ORCHESTRATION, at: AT, mint,
  })
  Object.assign(board.assignments, made.board.assignments)
  board.assignments[made.id].state = 'done'
  seatRole(board, SEAT.idle, 'researcher')
}

const JUDGE_TEAM = Object.freeze({
  qa: 'team-b2b2b2', reviewer: 'team-b9b9b9', security: 'team-b3b3b3',
})

/** A judge holds its role on a goal only through a work row on it. */
function seatJudges(board, mint) {
  for (const job of Object.keys(JUDGE_TEAM)) {
    const made = assignWork(board, {
      goal: GOAL, job, agent: SEAT[job], team: JUDGE_TEAM[job], description: `${job} of goal`,
      by: ORCHESTRATION, at: AT, mint,
    })
    Object.assign(board.assignments, made.board.assignments)
    board.assignments[made.id].state = 'accepted'
    seatRole(board, SEAT[job], job)
  }
}

function seedBoard(board, mint) {
  const sprint = createSprint(board, { name: 'acceptance', at: AT, mint })
  let next = addGoal(sprint.board, { goal: GOAL, title: 'first', sprint: sprint.id, at: AT })
  next = addGoal(next, { goal: GOAL_B, title: 'second', sprint: sprint.id, at: AT })
  next = addGoal(next, { goal: GOAL_C, title: 'unallocated', at: AT })
  seedAllocation(next, sprint.id)
  const seeded = seedWork(next, mint)
  seatJudges(seeded.board, mint)
  seatIdle(seeded.board, mint)
  seedResearch(seeded.board)
  return seeded
}

/** Research is the first stage of every item: seed it so later hops can run. */
function seedResearch(board) {
  const row = (goal, item) => ({
    state: 'done',
    payload: {
      kind: 'research-to-coder', goal, item, signed_by: SEAT.coder2,
      from: { job: 'researcher', agent: SEAT.coder2, team: TEAM },
      to: { job: 'coder', agent: SEAT.coder, team: TEAM },
      reason: '', blame: null, created: AT, artifacts: ARTIFACTS,
    },
  })
  board.handoffs['handoff-0a0a01'] = row(GOAL, 'item-3c9e41')
  board.handoffs['handoff-0a0a02'] = row(GOAL_B, 'item-3c9e42')
}

/** A fresh project folder; returns { dest, work } with work ids by name (main, second, other). */
export function makeProject() {
  const dest = tempDir('acceptance-', { real: true })
  const git = args => execFileSync('git', ['-C', dest, ...args], { encoding: 'utf8' })
  git(['init', '-q', '-b', 'main'])
  git(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x'])
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD'])
  fs.mkdirSync(path.join(dest, '.devops'), { recursive: true })
  fs.writeFileSync(path.join(dest, '.devops', 'loop.json'),
    JSON.stringify({ state: 'running', sprints: [], ba: SEAT.ba, client: null }))
  const mint = counter()
  const out = {}
  boardChange(dest, board => {
    const seeded = seedBoard(board, mint)
    out.work = seeded.work
    return { board: seeded.board }
  })
  buildMindMap(dest, { save: true })
  return { dest, work: out.work }
}

/** Runs a word as `caller` (undefined is the unbound person at a terminal). */
export const call = (dest, word, caller, input = {}) => runWord(dest, word, { ...input, caller })

const HERE = process.env.ACCEPTANCE_SCRIPTS ?? path.dirname(fileURLToPath(import.meta.url))
const scriptOf = name => path.join(HERE, name)

export const TEST_HOOK_KEY = 'k'.repeat(48)

/** Registers the test hook key for `dest` (once) and returns the env that carries it. */
export function hookKeyEnv(dest) {
  try {
    registerHookKey(dest, TEST_HOOK_KEY, { pid: process.pid })
  } catch (error) {
    if (!/already registered/.test(error.message)) throw error
  }
  return { [HOOK_KEY_ENV]: TEST_HOOK_KEY }
}

/** Runs a word as the person, the way the hook does: the real command line with a fresh person token. */
export function personCall(dest, word, input = {}) {
  const hook = hookKeyEnv(dest)
  const issueArgs = [scriptOf('devops-token.mjs'), 'issue', '--word', word, '--dest', dest]
  const env = { ...process.env, ...hook }
  const issued = spawnSync('node', issueArgs, { encoding: 'utf8', env })
  assert.equal(issued.status, 0, `no person token: ${issued.stderr}`)
  const file = path.join(dest, `person-${Math.random().toString(16).slice(2)}.json`)
  fs.writeFileSync(file, JSON.stringify(input))
  const ran = spawnSync('node', [scriptOf('devops-orchestrate.mjs'), word, '--input', file,
    '--dest', dest, '--person-token', issued.stdout.trim()],
  { encoding: 'utf8', env: { PATH: process.env.PATH } })
  if (ran.status !== 0) throw new Error(ran.stderr.trim())
  return JSON.parse(ran.stdout)
}

const CRASH = /Cannot read|is not a function|is not iterable|TypeError/
const DENIAL_WORDS = [
  'only', 'may not', 'cannot', 'not allowed', 'needs', 'not on', 'not the', 'refus', 'bound',
  'token', 'person', 'must', 'is not', 'unknown', 'already', 'over budget', 'stalled', 'not a ',
  'hash', 'number', 'counted', 'says why', 'closure level', 'one of', 'does not', 'at most',
  'above zero', 'listed twice',
]
const DENIAL = new RegExp(DENIAL_WORDS.join('|'), 'i')
/** A refusal about who may act, for the tests that check a role boundary. */
const ROLE_NAMES = 'orch|lead|client|assignee|ba|qa|reviewer|security|party|sender|seat'
export const PERMISSION = new RegExp(`needs (?:${ROLE_NAMES})|may not use|only Orchestration`
  + "|the person's|bound to|cannot act as", 'i')

/** Asserts the call is refused for a reason of its own. */
export function refuses(run, reason = DENIAL) {
  let failure
  try {
    run()
  } catch (error) {
    failure = error
  }
  assert.ok(failure, 'the call was refused')
  assert.doesNotMatch(failure.message, UNKNOWN_WORD, 'refused because the word is missing')
  assert.ok(!(failure instanceof TypeError), `crashed: ${failure.message}`)
  assert.doesNotMatch(failure.message, CRASH, `crashed: ${failure.message}`)
  assert.match(failure.message, reason)
}

/** Edits one goal on the stored board (for states the public words reach only late). */
export function patchGoal(dest, goal, patch) {
  boardChange(dest, board => {
    Object.assign(board.goals[goal], patch)
    return { board }
  })
}

const SIGNOFFS = ['lead', 'ba', 'ba_final']
const FIX_BRANCH = 'side/fix'

/** The goal as the Done chain leaves it at the BA's final signature (devops-closure reads it). */
export function reachBaFinal(dest, goal, kind = 'feature') {
  const signoffs = SIGNOFFS.map(step => ({ step }))
  patchGoal(dest, goal, {
    state: 'done', kind, signoffs,
    sprint_review: { held_at: AT, meeting: 'meeting-a0a0a0' },
  })
}

/** The client's push-ok on the goal's merge report, through `devops-chain approve`. */
export function clientSigns(dest, goal) {
  const id = reportOf(goal)
  if (readBoard(dest).reports[id] === undefined) pushed(dest, goal)
  chainMain(['approve', id, '--dest', dest], { person: true })
}

const git = (dest, args) => execFileSync('git', ['-C', dest, '-c', 'user.email=t@t',
  '-c', 'user.name=t', ...args], { encoding: 'utf8' }).trim()

/** A side branch with one commit that touches `files`; returns the place for `concern`. */
export function sideFix(dest, files) {
  const branch = `${FIX_BRANCH}-${Math.random().toString(16).slice(2, 8)}`
  git(dest, ['checkout', '-q', '-b', branch])
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(dest, file)), { recursive: true })
    fs.writeFileSync(path.join(dest, file), `${Math.random()}`)
  }
  git(dest, ['add', ...files])
  git(dest, ['commit', '-q', '-m', 'fix'])
  const place = { branch, commit: git(dest, ['rev-parse', 'HEAD']),
    tree: git(dest, ['rev-parse', 'HEAD^{tree}']) }
  git(dest, ['checkout', '-q', 'main'])
  return place
}

export const CHECK_REF = 'handoff-000002'
const QA_TEAM = 'team-b2b2b2'
const SECURITY_TEAM = 'team-b3b3b3'
const REVIEW_TEAM = 'team-b9b9b9'

const JOB_OF = {
  'review-to-qa': 'reviewer', 'qa-to-security': 'qa', 'security-signoff': 'security',
}

const handoff = (goal, kind, agent, team, to, more = {}) => ({
  state: 'done',
  payload: { kind, goal, from: { job: JOB_OF[kind], agent, team }, to: { team: to }, ...more },
})

/** The hand-off ids of one goal's review, QA and Security records (GOAL keeps 1 to 3). */
export function handoffIds(goal) {
  const base = goal === GOAL ? 0 : HANDOFF_SPAN
  return [1, 2, HANDOFF_COUNT].map(n => `handoff-${String(base + n).padStart(HEX_WIDTH, '0')}`)
}

function addJudgeTeam(teams, team, job, goal) {
  const row = teams.find(t => t.team === team)
  if (row === undefined) teams.push({ team, lead: SEAT[job], goals: [], [`${job}_goals`]: [goal] })
  else row[`${job}_goals`] = [...(row[`${job}_goals`] ?? []), goal]
}

/** The accepted work row each judge holds on the goal: a hand-off is only a claim without it. */
function judgeRow(goal, job, agent, team) {
  return { goal, job, agent, team, description: `${job} of ${goal}`, state: 'accepted' }
}

/** The judging teams, their work rows and the hand-offs a policy close reads: review, QA. */
function judged(dest, goal, { security, tree }) {
  const [review, qa, clear] = handoffIds(goal)
  boardChange(dest, board => {
    const sprint = board.goals[goal].sprint || allocatedSprintOf(board, goal)
    const { teams } = board.allocations[sprint]
    addJudgeTeam(teams, QA_TEAM, 'qa', goal)
    addJudgeTeam(teams, SECURITY_TEAM, 'security', goal)
    const on = { tree }
    const rows = [judgeRow(goal, 'reviewer', SEAT.reviewer, REVIEW_TEAM),
      judgeRow(goal, 'qa', SEAT.qa, QA_TEAM),
      judgeRow(goal, 'security', SEAT.security, SECURITY_TEAM)]
    rows.forEach((row, n) => { board.assignments[`work-judge-${goal}-${n}`] = row })
    board.handoffs[review] = handoff(goal, 'review-to-qa', SEAT.reviewer, REVIEW_TEAM, QA_TEAM, on)
    board.handoffs[qa] = handoff(goal, 'qa-to-security', SEAT.qa, QA_TEAM, SECURITY_TEAM, on)
    if (security) {
      board.handoffs[clear] = handoff(
        goal, 'security-signoff', SEAT.security, SECURITY_TEAM, '', { result: 'clear', ...on })
    }
    return { board }
  })
}

/** The client's denial of the goal's merge report, through `devops-chain deny`. */
export function clientDenies(dest, goal, reason) {
  chainMain(['deny', reportOf(goal), '--reason', reason, '--dest', dest], { person: true })
}

/** A seat's own Done-chain word (`devops-chain merge-deny` and so on) as DEVOPS_SEAT. */
export function seatChain(dest, seat, args) {
  return withEnv({ DEVOPS_SEAT: seat }, () => chainMain([...args, '--dest', dest]))
}

/** Writes the file of a running loop whose one sprint is `sprint`, the board's by default. */
export function seedLoop(dest, sprint = Object.keys(readBoard(dest).sprints)[0]) {
  put(dest, LOOP_FILE, recordAllocation(startLoop({ ba: SEAT.ba, at: AT }),
    { sprint, carry: {}, scopes: {}, deferred: [] }))
  return sprint
}

/** Writes the team file of `team`, listing `seats` as coders; returns its path in `dest`. */
export function writeTeamFile(dest, team, seats) {
  const file = `.devops/teams/${team}.json`
  put(dest, file, { team, members: seats.map(agent => ({ agent, roles: ['coder'] })) })
  return file
}

/** A held Sprint Planning of TEAM that names `ba` as its Business Analyst. */
export function planningNames(dest, ba) {
  boardChange(dest, board => {
    const sprint = board.goals[GOAL].sprint
    board.meetings['meeting-a0a0a0'] = {
      team: TEAM, sprint, kind: 'planning', state: 'held', held_at: AT,
      record: { businessAnalyst: ba },
    }
    return { board }
  })
}

/** The id of the merge report the fixture files for `goal`. */
const reportOf = goal => `report-${goal.slice(-6)}`

/** The merge report the person's push-ok covered: the hook records the pushed tree on it. */
function pushed(dest, goal, tree) {
  boardChange(dest, board => {
    board.reports[reportOf(goal)] = {
      goal, state: 'to_person', pushed_tree: tree, pushed_at: AT,
    }
    return { board }
  })
}

/** A goal ready to close: the BA's final signature, review, QA and Security hand-offs. */
export function closableGoal(dest, goal, { kind, files, security = true }) {
  reachBaFinal(dest, goal, kind)
  const found = { branch: 'main', commit: git(dest, ['rev-parse', 'HEAD']),
    tree: git(dest, ['rev-parse', 'HEAD^{tree}']) }
  const fixed = sideFix(dest, files)
  judged(dest, goal, { security, tree: fixed.tree })
  pushed(dest, goal, fixed.tree)
  call(dest, 'concern', ORCHESTRATION, { goal, kind: 'found', ...found })
  call(dest, 'concern', ORCHESTRATION, { goal, kind: 'fixed', ...fixed })
  return { found, fixed, check: handoffIds(goal)[1] }
}

/**
 * The goal's research hand-off, the first stage, when the board has none for
 * it.
 */
function researched(dest, goal) {
  const kind = 'research-to-coder'
  const has = Object.values(readBoard(dest).handoffs)
    .some(({ payload }) => payload.goal === goal && payload.kind === kind)
  if (has) return
  const row = { state: 'done', payload: { kind, goal, from: {}, to: {} } }
  boardChange(dest, board => {
    board.handoffs[`handoff-${goal.slice(-HEX_WIDTH)}`] = row
    return { board }
  })
}

/**
 * Takes each goal through every gate to the client's real `chain.signature`
 * on it.
 */
export function signGoals(dest, goals) {
  for (const goal of goals) {
    researched(dest, goal)
    reachBaFinal(dest, goal)
    judged(dest, goal, { security: true, tree: ARTIFACTS.tree })
    clientSigns(dest, goal)
  }
}

/** Every goal the board's allocations give a team to build. */
export const allocatedTo = board => [...new Set(Object.values(board.allocations)
  .flatMap(allocation => allocation.teams).flatMap(team => team.goals ?? []))]

/** Moves the side branch on by a commit that changes its tree. */
export function moveFixOn(dest, fixBranch) {
  git(dest, ['checkout', '-q', fixBranch])
  fs.writeFileSync(path.join(dest, 'later.txt'), `${Math.random()}`)
  git(dest, ['add', 'later.txt'])
  git(dest, ['commit', '-q', '-m', 'later'])
  git(dest, ['checkout', '-q', 'main'])
}

/** Moves a goal along the board's own states with the board's moveGoal. */
export function moveGoalTo(dest, goal, states) {
  boardChange(dest, board => {
    let next = board
    for (const state of states) next = moveGoal(next, { goal, state, at: AT })
    return { board: next }
  })
}

/** Puts a merge report for the goal in `state` (the shape the Done chain files). */
export function setReport(dest, goal, state) {
  boardChange(dest, board => {
    board.reports['report-aaaaaa'] = { goal, state }
    return { board }
  })
}

/** Adds `count` send-backs (the rework limit by default) to a goal's history: it is stalled. */
export function stall(dest, goal, count = REWORK_LIMIT) {
  const entries = Array.from({ length: count }, () => ({ at: AT, event: 'returned' }))
  boardChange(dest, board => {
    board.goals[goal].history.push(...entries)
    return { board }
  })
}

/** The seeded project's board and the sprint TEAM is allocated to. */
export function seededBoard() {
  const board = readBoard(makeProject().dest)
  const sprint = Object.keys(board.allocations)[0]
  return { board, sprint }
}

export const LEAD_AND_CODER = [
  { agent: SEAT.lead, role: 'lead' }, { agent: SEAT.coder, role: 'coder' },
]

/**
 * One budgeted work row per range on TEAM, under a capacity record of `k`
 * points. `id` names a row from its index; rows have an owner if one is passed.
 */
export function withOpenWork(board, { sprint, k, ranges, id = i => `w${i}`, agent }) {
  const goal = board.allocations[sprint].teams.find(t => t.team === TEAM).goals[0]
  board.meetings = { m1: { kind: 'capacity', state: 'held', sprint, team: TEAM,
    record: { raw_points: k, plan_points: k, sigma_c: 0 } } }
  const owned = agent === undefined ? {} : { agent }
  board.assignments = Object.fromEntries(ranges.map((budget, i) => [id(i),
    { goal, team: TEAM, ...owned, state: 'accepted', budget: { unit: 'points', ...budget } }]))
}
