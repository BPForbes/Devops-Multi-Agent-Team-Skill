import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { tempDir } from './devops-test-tmp.mjs'
import {
  addGoal, assignWork, emptyBoard, normalizeBoard,
} from './devops-board.mjs'
import { JOBS } from './devops-ids.mjs'
import { VERBS, authorize, rolesFor } from './devops-permissions.mjs'
import { denyChain, holdsRole, signChain } from './devops-signatures.mjs'
import { JUDGING_JOBS } from './devops-board.mjs'
import { HANDOFF_KINDS } from './devops-handoff.mjs'
import {
  AGENTS_DIR, BRIEF_ONLY_ROLES, BUILT_IN_ROLES, bodyOf, discoverRoles, frontmatterField, isRole,
  LEAD_BRIEF_ROLE, leadBriefLine, loadRegistry, registryError, registryRoles, standardRoles,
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
  const dir = tempDir('roles-agents-')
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

/** The role each seat file must declare, by file name, from the registry. */
const EXPECTED_ROLE = Object.fromEntries(
  registryRoles().map(role => [`devops-${role.stem}.md`, role.id]),
)

test('the registry is valid and lists the built-in roles in job order', () => {
  assert.equal(registryError(), undefined)
  assert.deepEqual(standardRoles(), BUILT_IN_ROLES)
})

/** A package root holding a copy of the registry and schema, changed by `edit`. */
function registryCopy(edit) {
  const root = tempDir('roles-registry-')
  fs.cpSync(path.join(ROOT, 'roles'), path.join(root, 'roles'), { recursive: true })
  const file = path.join(root, 'roles', 'roles.json')
  const registry = JSON.parse(fs.readFileSync(file, 'utf8'))
  edit(registry)
  fs.writeFileSync(file, JSON.stringify(registry))
  return root
}

test('a broken registry is refused with its reason, so the built-in list is used', () => {
  const cases = [
    [registry => { registry.roles[0].gate = 'maybe' }, /gate must be one of/],
    [registry => { registry.roles[0].feedbackTo.push('cleaner') }, /does not receive it/],
    [registry => { registry.roles[1].stem = registry.roles[0].stem }, /unique/],
    [registry => { delete registry.roles[0].gate }, /needs gate/],
  ]
  for (const [edit, reason] of cases) {
    const root = registryCopy(edit)
    const loaded = loadRegistry(root)
    fs.rmSync(root, { recursive: true })
    assert.deepEqual(loaded.roles, [])
    assert.match(loaded.error, reason)
  }
  assert.match(loadRegistry(os.tmpdir()).error, /ENOENT/)
})

test('the registry agrees with the hand-off kinds and the judging jobs', () => {
  const jobOf = id => (id === 'business-analyst' ? 'ba' : id)
  for (const role of registryRoles()) {
    const { sends, receives } = role.sprint.handoffs
    for (const kind of sends) assert.equal(HANDOFF_KINDS[kind]?.from, jobOf(role.id), kind)
    for (const kind of receives) assert.equal(HANDOFF_KINDS[kind]?.to, jobOf(role.id), kind)
    assert.equal(role.judging, JUDGING_JOBS.has(role.id), role.id)
  }
  const routed = registryRoles()
    .flatMap(role => [...role.sprint.handoffs.sends, ...role.sprint.handoffs.receives])
  for (const [kind, rule] of Object.entries(HANDOFF_KINDS)) {
    if (rule.to !== 'orchestrator' && rule.from !== 'human') {
      assert.ok(routed.includes(kind), kind)
    }
  }
})

test('every agent file declares the role the registry gives it', () => {
  const briefs = discoverRoles().briefs.map(brief => path.basename(brief.file))
  const files = fs.readdirSync(AGENTS_DIR)
    .filter(name => name.endsWith('.md') && !briefs.includes(name)).sort()
  assert.deepEqual(files, Object.keys(EXPECTED_ROLE).sort())
  for (const name of files) {
    const text = fs.readFileSync(path.join(AGENTS_DIR, name), 'utf8')
    assert.equal(frontmatterField(text, 'role'), EXPECTED_ROLE[name], name)
  }
  for (const name of briefs) {
    const text = fs.readFileSync(path.join(AGENTS_DIR, name), 'utf8')
    assert.ok(BRIEF_ONLY_ROLES.includes(frontmatterField(text, 'role')), name)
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
  const pkg = tempDir('roles-pkg-')
  fs.cpSync(SCRIPTS, path.join(pkg, 'scripts'), {
    recursive: true, filter: src => !src.endsWith('.test.mjs'),
  })
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(pkg, 'node_modules'))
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

test('each agent file carries its registry feedback routes', () => {
  for (const role of registryRoles()) {
    const match = FEEDBACK_RE.exec(docText(path.join('agents', `devops-${role.stem}.md`)))
    assert.ok(match, `${role.id} has no Feedback to line`)
    assert.deepEqual(idsIn(match[1]), role.feedbackTo, role.id)
    assert.deepEqual(idsIn(match[2]), role.feedbackFrom, role.id)
  }
})

const BRIEF = 'devops-team-lead'
const LEAD_TEXT = 'You lead the team; the manager seat holds the authority.'
const BRIEF_SOURCE = `---\nname: ${BRIEF}\nrole: team-lead\n---\n\n${LEAD_TEXT}\n`

test('a brief-only file gives its instructions and is never a job or a seat role', () => {
  const dir = agentsDir([[`${BRIEF}.md`, BRIEF_SOURCE]])
  const found = discoverRoles(dir)
  fs.rmSync(dir, { recursive: true })
  assert.deepEqual(found.roles, [], 'the brief is not a role')
  assert.deepEqual(found.briefs.map(b => b.role), ['team-lead'])
  assert.equal(JOBS.includes('team-lead'), false)
  assert.equal(isRole('team-lead'), false)
})

test('the shipped team lead brief is found in agents/ and is not a job', () => {
  const shipped = path.join(AGENTS_DIR, 'devops-team-lead.md')
  assert.deepEqual(discoverRoles().briefs, [{ role: LEAD_BRIEF_ROLE, file: shipped }])
  assert.match(bodyOf(fs.readFileSync(shipped, 'utf8')), /^You are the DevOps \*\*Team Lead\*\*/)
  assert.equal(JOBS.includes(LEAD_BRIEF_ROLE), false)
})

test('the lead brief line points at devops_brief and never pastes the brief', () => {
  const line = leadBriefLine('team-0000aa')
  assert.match(line, /^You lead team team-0000aa: .*devops_brief role team-lead/)
  assert.equal(line.includes('\n'), false, 'one line')
  assert.equal(line.includes('## Duties'), false)
})

test('no seat can be assigned the team-lead job', () => {
  const board = addGoal(emptyBoard(), {
    goal: 'goal-000011', title: 'T', at: '2026-11-30T00:00:00Z',
  })
  assert.throws(() => assignWork(board, {
    goal: 'goal-000011', job: 'team-lead', agent: 'agent-0000aa', team: 'team-0000aa',
    description: 'lead', by: 'orchestration', at: '2026-11-30T00:00:00Z', mint: () => '000001',
  }), /not a job: team-lead/)
})

test('an agent file whose role field differs from its name is skipped', () => {
  const text = agentText('devops-scout').replace(/^name: .*$/m, m => `${m}\nrole: domain-expert`)
  const dir = agentsDir([['devops-scout.md', text]])
  const found = discoverRoles(dir)
  fs.rmSync(dir, { recursive: true })
  assert.deepEqual(found.roles, [])
  assert.match(found.skipped[0].reason, /does not match the name's role/)
})
