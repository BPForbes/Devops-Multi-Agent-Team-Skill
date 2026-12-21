// S-65 route A, end to end: a teammate's server is started with exactly the env
// its team plan gives, and the team's member seats act through it.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { makeHandoff } from '../scripts/devops-handoff.mjs'
import {
  ARTIFACTS, REVIEW_FIXTURE, securityReviewOf,
} from '../scripts/devops-review-fixture.mjs'
import { tempDir } from '../scripts/devops-test-tmp.mjs'
import { mcpClient } from '../scripts/mcp-stdio-client.mjs'

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs')
const BA = 'agent-0d0d0d'
const ITEM = 'item-aa0001'
const POINTS = Object.freeze({ likely: 2, low: 1, high: 3 })
const BOARD = 'devops-skill/thoughts/non-final/board.json'
const SOURCES = Object.freeze({
  'core/util.ts': 'export function slugify(t: string) {\n  return t.toLowerCase()\n}\n',
  'web/page.ts': 'export function pageTitle() {\n  return 1\n}\n',
})

const readBoard = root => JSON.parse(fs.readFileSync(path.join(root, BOARD), 'utf8'))

/** One server for one call: `{ refused, text, data }`. */
async function run(env, method, params) {
  const c = await mcpClient('node', [SERVER], env)
  try {
    const { result, error } = await c.rpc(method, params)
    const text = result?.content?.[0]?.text ?? error?.message ?? ''
    const refused = result?.isError === true || error !== undefined
    return { refused, text, data: result?.structuredContent }
  } finally {
    await c.close()
  }
}

const tool = (env, name, args = {}) => run(env, 'tools/call', { name, arguments: args })

async function ok(env, name, args) {
  const out = await tool(env, name, args)
  assert.equal(out.refused, false, `${name}: ${out.text}`)
  return out.data
}

async function refusedAs(env, name, args, pattern) {
  const out = await tool(env, name, args)
  assert.equal(out.refused, true, `${name} was let through: ${out.text}`)
  assert.match(out.text, pattern)
}

/** A real allocation of two goals, and the team plan the loop then gives. */
async function planned() {
  const root = tempDir('dmat-route-a-', { real: true })
  for (const [rel, text] of Object.entries(SOURCES)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), text)
  }
  const orch = { DEVOPS_MCP_ROOTS: root, DEVOPS_AGENT_TEAMS: '1' }
  await ok(orch, 'mindmap_build', { save: true })
  const tasks = [{ title: 'slugify a' }, { title: 'Use pageTitle' }]
  await ok(orch, 'autopilot_draft', { ba: BA, title: 'Sprint 1', tasks })
  await ok(orch, 'autopilot_allocate', { caller: BA })
  const { teammates } = JSON.parse((await tool(orch, 'loop_status')).text).team
  const allocation = Object.values(readBoard(root).allocations)[0].teams
  const teams = teammates.map(mate => {
    const row = allocation.find(each => each.team === mate.team)
    const env = { DEVOPS_MCP_ROOTS: root, ...mate.env }
    const member = role => mate.seats
      .find(each => each.role === role && each.agent !== mate.seat)?.agent
    return { ...row, env, member, lead: mate.seat }
  })
  const having = role => teams.filter(team => team.member(role) !== undefined)
  const [build, judge] = having('reviewer')
  return { root, teams, build, judge, qa: having('qa')[0], security: having('security')[0] }
}

/**
 * `job` on `goal` for the team's member, who accepts it through the lead's
 * server. The lead assigns work on its own goal; Orchestration on another's.
 */
async function takeWork(team, job, goal) {
  const agent = team.member(job)
  const by = team.goals.includes(goal) ? team.env : { DEVOPS_MCP_ROOTS: team.env.DEVOPS_MCP_ROOTS }
  const args = { goal, job, team: team.team, agent, description: `${job} work` }
  const { id } = await ok(by, 'work_assign', args)
  await ok(team.env, 'work_accept', { id, agent })
  return agent
}

const send = async (env, kind, fields) => {
  const payload = makeHandoff(kind, {
    item: ITEM, created: '2026-11-23T10:00:00Z', artifacts: ARTIFACTS, reason: 'next step',
    ...fields, signedBy: fields.fromAgent,
  })
  return (await ok(env, 'handoff_send', { caller: fields.fromAgent, payload })).id
}

const between = (from, fromAgent, to, toAgent) => ({
  fromAgent, fromTeam: from.team, toAgent, toTeam: to.team,
})

/** Research to the lead coder, then the review request to the other team. */
async function authorHops({ build, judge }, goal) {
  const researcher = await takeWork(build, 'researcher', goal)
  await send(build.env, 'research-to-coder', {
    goal, ...between(build, researcher, build, build.lead),
  })
  const reviewer = judge.member('reviewer')
  const request = await send(build.env, 'coder-to-review', {
    goal, ...between(build, build.lead, judge, reviewer), review: REVIEW_FIXTURE,
  })
  // The author of a goal never approves its own review request.
  const decider = await takeWork(build, 'reviewer', judge.goals[0])
  await ok(build.env, 'handoff_lead_decide', {
    caller: decider, id: request, decision: 'approve',
  })
  await ok(judge.env, 'handoff_ack', { id: request, agent: reviewer, estimate: POINTS })
  await ok(judge.env, 'handoff_close', { id: request, agent: reviewer })
}

/** `from`'s member in `job` judges and passes the item on; the addressee acks. */
async function judgeHop([from, job], [to, role], kind, goal) {
  const agent = await takeWork(from, job, goal)
  const next = to.member(role)
  const id = await send(from.env, kind, { goal, ...between(from, agent, to, next) })
  await ok(to.env, 'handoff_ack', { id, agent: next, estimate: POINTS })
}

async function securitySignsOff({ root, security }, goal) {
  const agent = await takeWork(security, 'security', goal)
  const securityReview = { ...securityReviewOf(ITEM), method: 'no host command' }
  const id = await send(security.env, 'security-signoff', {
    goal, fromAgent: agent, fromTeam: security.team, result: 'clear', securityReview,
  })
  // The client host of the lead's server is the member's too.
  assert.notEqual(readBoard(root).handoffs[id].host, 'unknown')
  const boardFile = path.join(root, '.devops', 'teams', `${security.team}.json`)
  const file = JSON.parse(fs.readFileSync(boardFile, 'utf8'))
  if (!file.items.some(item => item.id === ITEM)) {
    await ok(security.env, 'team_item_add', {
      team: security.team, caller: agent, item: ITEM, goal, job: 'security',
      acceptance: ['reviewed'], points: 1,
    })
  }
  const held = JSON.parse(fs.readFileSync(boardFile, 'utf8'))
  // A judge team's board has no seat that can move an item to security review.
  held.items.find(item => item.id === ITEM).state = 'in_security'
  fs.writeFileSync(boardFile, JSON.stringify(held))
  await ok(security.env, 'team_item_signoff', {
    team: security.team, caller: agent, item: ITEM,
  })
}

test('route A: members accept, hand off and sign off through the lead binding', async () => {
  const plan = await planned()
  const { build, judge, qa, security } = plan
  const goal = build.goals[0]
  await authorHops(plan, goal)
  await judgeHop([judge, 'reviewer'], [qa, 'qa'], 'review-to-qa', goal)
  await judgeHop([qa, 'qa'], [security, 'security'], 'qa-to-security', goal)
  await securitySignsOff(plan, goal)
})

test('route A: the lead binding reaches its own team\'s seats and no other', async () => {
  const { root, build, judge } = await planned()
  const member = build.member('researcher')
  const outsider = judge.member('reviewer')
  const goal = build.goals[0]
  const accept = agent => ({ id: 'work-000000', agent })
  for (const who of [outsider, judge.lead, 'client', 'orchestration', 'agent-ffffff']) {
    await refusedAs(build.env, 'work_accept', accept(who), /cannot act as/)
    await refusedAs(build.env, 'team_item_signoff',
      { team: build.team, caller: who, item: ITEM }, /cannot act as/)
  }
  await refusedAs(build.env, 'team_item_signoff',
    { team: judge.team, caller: member, item: ITEM }, /cannot act for/)
  const forged = makeHandoff('research-to-coder', {
    item: ITEM, goal, signedBy: member, fromAgent: member, fromTeam: judge.team,
    toTeam: judge.team, created: '2026-11-23T10:00:00Z', artifacts: ARTIFACTS, reason: 'x',
  })
  await refusedAs(build.env, 'handoff_send', { caller: member, payload: forged },
    /cannot act for/)
  // A server that is not the lead's, or has no team, stays strict.
  const strict = [
    { ...build.env, DEVOPS_SEAT: member },
    { ...build.env, DEVOPS_TEAM: judge.team },
    { DEVOPS_MCP_ROOTS: root, DEVOPS_SEAT: build.lead },
  ]
  for (const env of strict) {
    const other = env.DEVOPS_SEAT === build.lead ? outsider : build.lead
    await refusedAs(env, 'work_accept', accept(other), /cannot act as/)
  }
  const inbox = seat => run(build.env, 'resources/read', { uri: `devops://inbox/${seat}` })
  assert.equal((await inbox(member)).refused, false)
  assert.match((await inbox(outsider)).text, /belongs to/)
})
