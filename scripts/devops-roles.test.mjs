import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { emptyBoard, normalizeBoard } from './devops-board.mjs'
import { VERBS, authorize, rolesFor } from './devops-permissions.mjs'
import { denyChain, holdsRole, signChain } from './devops-signatures.mjs'
import {
  AGENTS_DIR, discoverRoles, frontmatterField, isRole, standardRoles,
} from './devops-roles.mjs'

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(SCRIPTS, '..')
const docText = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const SCOUT = 'scout'
const AGENT = 'agent-aaaaaa'
const TEAM = 'team-aaaaaa'
const GOAL = 'goal-111111'
const AT = '2026-11-29T00:00:00Z'
const TREE = 'a'.repeat(40)
const ALLOW = () => true

/** A board where the seat holds an accepted scout row on the goal. */
function scoutBoard() {
  const board = normalizeBoard(emptyBoard())
  board.goals[GOAL] = { state: 'in_progress', history: [] }
  board.assignments['work-aaaaaa'] = {
    goal: GOAL, job: SCOUT, agent: AGENT, team: TEAM, state: 'accepted',
  }
  board.seatRoles[AGENT] = { primary: SCOUT, current: SCOUT, history: [] }
  return board
}

/** Writes a temporary agents directory holding the given `[file, text]` pairs. */
function agentsDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roles-agents-'))
  for (const [name, text] of files) fs.writeFileSync(path.join(dir, name), text)
  return dir
}

const agentText = name => `---\nis_background: true\nname: ${name}\ndescription: x\n---\n`

test('a fixed role has no authority to hold, sign or judge', () => {
  const board = scoutBoard()
  assert.equal(holdsRole(board, AGENT, SCOUT, { mayJudge: ALLOW }), false)
  assert.throws(() => signChain(board, {
    sprint: 'sprint-000001', role: SCOUT, by: AGENT, tree: TREE, at: AT, mayJudge: ALLOW,
  }), /signature roles/)
  assert.throws(() => denyChain(board, {
    sprint: 'sprint-000001', role: SCOUT, by: AGENT, reason: 'no', tree: TREE, at: AT,
    mayJudge: ALLOW,
  }), /signature roles/)
})

test('a discovered role gets no permission row and no role in rolesFor', () => {
  assert.equal(isRole('qa'), true)
  assert.equal(isRole(SCOUT), false)
  const board = scoutBoard()
  const roles = rolesFor(board, { kind: 'seat', seat: AGENT }, { goal: GOAL, mayJudge: ALLOW })
  assert.equal(roles.has(SCOUT), false)
  assert.equal(Object.values(VERBS).some(entry => entry.who.includes(SCOUT)), false)
  assert.equal(authorize('budget', AGENT, board, { goal: GOAL, team: TEAM }).ok, false)
})

test('a new agent file is discovered as a non-standard role', () => {
  const dir = agentsDir([['devops-scout.md', agentText('devops-scout')]])
  const { roles } = discoverRoles(dir)
  fs.rmSync(dir, { recursive: true })
  assert.deepEqual(roles.map(r => [r.role, r.standard]), [[SCOUT, false]])
  assert.equal(standardRoles().includes(SCOUT), false)
})

/** The role each file must declare, written out apart from the discovery mapping. */
const EXPECTED_ROLE = {
  'devops-business-analyst.md': 'business-analyst', 'devops-ci-engineer.md': 'ci',
  'devops-cleaner.md': 'cleaner', 'devops-coder.md': 'coder',
  'devops-communicator.md': 'communicator', 'devops-integrator.md': 'integrator',
  'devops-quality-engineer.md': 'qa', 'devops-researcher.md': 'researcher',
  'devops-reviewer.md': 'reviewer', 'devops-security-engineer.md': 'security',
  'devops-ticket-lead.md': 'ticket-lead', 'devops-verifier.md': 'verifier',
}

test('every agent file declares the role the mapping gives it', () => {
  const files = fs.readdirSync(AGENTS_DIR).filter(name => name.endsWith('.md')).sort()
  assert.deepEqual(files, Object.keys(EXPECTED_ROLE).sort())
  for (const name of files) {
    const text = fs.readFileSync(path.join(AGENTS_DIR, name), 'utf8')
    assert.equal(frontmatterField(text, 'role'), EXPECTED_ROLE[name], name)
  }
})

test('the agent roles are the standard roles plus any discovered ones', () => {
  const declared = Object.values(EXPECTED_ROLE).sort()
  const found = discoverRoles().roles
  const extra = found.filter(entry => !entry.standard).map(entry => entry.role)
  assert.deepEqual(declared, [...standardRoles(), ...extra].sort())
  assert.deepEqual(extra, [])
})

test('a new agent file is refused for signing even though it is discovered', () => {
  const dir = agentsDir([['devops-scout.md', agentText('devops-scout')]])
  const { roles } = discoverRoles(dir)
  fs.rmSync(dir, { recursive: true })
  const [scout] = roles
  assert.equal(scout.standard, false)
  assert.throws(() => signChain(scoutBoard(), {
    sprint: 'sprint-000001', role: scout.role, by: AGENT, tree: TREE, at: AT, mayJudge: ALLOW,
  }), /signature roles/)
})

test('a discovered role can be assigned work but holds and signs nothing', () => {
  const pkg = fs.mkdtempSync(path.join(os.tmpdir(), 'roles-pkg-'))
  fs.cpSync(SCRIPTS, path.join(pkg, 'scripts'), {
    recursive: true, filter: src => !src.endsWith('.test.mjs'),
  })
  fs.cpSync(AGENTS_DIR, path.join(pkg, 'agents'), { recursive: true })
  fs.writeFileSync(path.join(pkg, 'agents', 'devops-scout.md'), agentText('devops-scout'))
  fs.writeFileSync(path.join(pkg, 'probe.mjs'), PROBE)
  const out = JSON.parse(execFileSync(process.execPath, [path.join(pkg, 'probe.mjs')], {
    cwd: pkg, encoding: 'utf8',
  }))
  fs.rmSync(pkg, { recursive: true, force: true })
  assert.equal(out.jobs, true)
  assert.equal(out.assigned, true)
  assert.equal(out.holds, false)
  assert.equal(out.signed, false)
  assert.match(out.signError, /signature roles/)
})

const PROBE = `
import { assignWork, emptyBoard, normalizeBoard } from './scripts/devops-board.mjs'
import { JOBS } from './scripts/devops-ids.mjs'
import { holdsRole, signChain } from './scripts/devops-signatures.mjs'
const GOAL = 'goal-111111'
const AGENT = 'agent-aaaaaa'
const TEAM = 'team-aaaaaa'
const ALLOW = () => true
const out = { jobs: JOBS.includes('scout') }
let board = normalizeBoard(emptyBoard())
board.goals[GOAL] = { state: 'in_progress', history: [] }
try {
  board = assignWork(board, {
    goal: GOAL, job: 'scout', agent: AGENT, team: TEAM, description: 'scan',
    by: 'orchestration', at: '${AT}',
  })
  out.assigned = true
} catch (err) {
  out.assigned = false
  out.assignError = err.message
}
out.holds = holdsRole(board, AGENT, 'scout', { mayJudge: ALLOW })
try {
  signChain(board, {
    sprint: 'sprint-000001', role: 'scout', by: AGENT, tree: '${TREE}', at: '${AT}',
    mayJudge: ALLOW,
  })
  out.signed = true
} catch (err) {
  out.signed = false
  out.signError = err.message
}
console.log(JSON.stringify(out))
`

/** The text from the `start` marker up to the `end` marker that follows it. */
function between(text, start, end) {
  const from = text.indexOf(start)
  const to = text.indexOf(end, from + 1)
  assert.ok(from !== -1 && to !== -1, `missing section: ${start}`)
  return text.slice(from, to)
}

test('the flow and the roles table name every standard role', () => {
  const flow = between(
    docText('skills/devops-multi-agent-team/SKILL.md'), '| Pod | Roles', 'Trigger one pod',
  )
  const table = between(
    docText('skills/devops-multi-agent-team/references/client-and-agile.md'),
    '## Roles (Agile mapping)', '## Stress and strain',
  )
  for (const role of standardRoles()) {
    assert.ok(flow.includes(`\`${role}\``), `flow does not name ${role}`)
    assert.ok(table.includes(`\`${role}\``), `roles table does not name ${role}`)
  }
})

const FEEDBACK_RE = /\*\*Feedback to:\*\* sends to (.*); receives from (.*)\.$/m
const BACKTICKED = /`([a-z-]+)`/g

/** The role ids named in a route phrase, in the order written. */
const idsIn = phrase => [...phrase.matchAll(BACKTICKED)].map(match => match[1])

/** Each role's `sends` and `receives` routes, read from its Feedback-to line. */
function routesOf() {
  return new Map(Object.entries(EXPECTED_ROLE).map(([name, role]) => {
    const match = FEEDBACK_RE.exec(docText(path.join('agents', name)))
    assert.ok(match, `${name} has no Feedback to line`)
    return [role, { sends: idsIn(match[1]), receives: idsIn(match[2]) }]
  }))
}

test('feedback routes name standard roles and agree in both directions', () => {
  const routes = routesOf()
  for (const [role, { sends, receives }] of routes) {
    for (const target of sends) {
      assert.ok(standardRoles().includes(target), `${role} sends to ${target}`)
      assert.ok(routes.get(target).receives.includes(role), `${target} does not receive ${role}`)
    }
    for (const source of receives) {
      assert.ok(routes.get(source).sends.includes(role), `${source} does not send to ${role}`)
    }
  }
})

test('an agent file whose role field differs from its name is skipped', () => {
  const text = agentText('devops-scout').replace(/^name: .*$/m, m => `${m}\nrole: domain-expert`)
  const dir = agentsDir([['devops-scout.md', text]])
  const found = discoverRoles(dir)
  fs.rmSync(dir, { recursive: true })
  assert.deepEqual(found.roles, [])
  assert.match(found.skipped[0].reason, /does not match the name's role/)
})
