// Pure rules: the server reads the map and persists the draft and the board.
import { RISKS, planAllocation, setupPayload, spinUp } from './devops-allocation.mjs'
import {
  WHOLE_PROJECT, handOverStanding, handOverWhole, standingCarry,
} from './devops-project.mjs'
import { OPEN_WORK_LIMIT, assignWork, carryOpenWork, mintId } from './devops-board.mjs'
import { resolveScope } from './devops-catalog.mjs'
import { validateEnvelope } from './devops-envelopes.mjs'
import { isAgentId } from './devops-ids.mjs'
import { goalsOfRole } from './devops-duty.mjs'
import { lendMove } from './devops-lend.mjs'
import { liveLends } from './devops-loans.mjs'
import { progressOf } from './devops-progress.mjs'
import {
  agentNameOf, leadBriefLine, registryError, roleEntry, standardRoles,
} from './devops-roles.mjs'
import {
  NEXT_SPRINT, describeGaps, isWaived, seatGaps, waiverHint,
} from './devops-gates.mjs'
import { clientFields } from './devops-scrum.mjs'
import { need } from './devops-store.mjs'
import { isLead, openBoard } from './devops-teams.mjs'

/** The draft file, relative to the project folder. */
export const AUTOPILOT_FILE = '.devops/autopilot.json'

/** At most this many coders on one module's team (the department-pods ceiling). */
const MAX_CODERS = 3
/** The most teammates one team plan starts: the client's ceiling (16.33). */
export const MAX_TEAMMATES = 5
/** The plugin's name: the prefix of each teammate type it ships. */
const PLUGIN = 'devops-multi-agent-team'
const MIN_WORD = 3
const DEFAULT_WEEKS = 2

/** Words in a task or its paths that point at a risk area. */
const RISK_WORDS = Object.freeze({
  auth: ['auth', 'login', 'logout', 'session', 'token', 'oauth', 'password'],
  security: ['security', 'crypt', 'secret', 'sanitize', 'permission', 'acl', 'xss', 'csrf'],
  gate: ['gate'],
  payments: ['payment', 'billing', 'invoice', 'checkout', 'stripe'],
  'data-migration': ['migration', 'migrate', 'schema'],
  'public-api': ['endpoint', 'public api', 'rest api', 'graphql'],
  infra: ['docker', 'terraform', 'kubernetes', 'deploy', 'pipeline', 'workflow'],
  concurrency: ['concurrency', 'mutex', 'thread', 'race', 'deadlock', 'lock'],
})

/** The job each seat of a planned team works as, besides the lead's manager role. */
export const AGENT_TYPE = Object.freeze(
  Object.fromEntries(standardRoles().map(role => [role, agentNameOf(role)])),
)

const uniq = list => [...new Set(list)].sort()
const words = text => uniq(String(text ?? '').toLowerCase().match(/[a-z_][a-z0-9_]+/g) ?? [])
  .filter(word => word.length >= MIN_WORD)
const baseName = rel => rel.split('/').pop().replace(/\.[^.]+$/, '').toLowerCase()

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A nested module (`scripts/planning`) is named only by its full id, so a bare
 * word such as `board` does not scope it; a top-level module is named by its name.
 */
const namesModule = (lower, named, id) => (id.includes('/')
  ? new RegExp(`(^|[^a-z0-9_/-])${escapeRegExp(id.toLowerCase())}($|[^a-z0-9_/-])`).test(lower)
  : named.has(id))

/**
 * What a task's wording names in the map: files by their base name, modules
 * by their name (or full id when nested), and exported symbols by their name.
 */
function scopeFromText(map, text) {
  const named = new Set(words(text))
  const lower = String(text ?? '').toLowerCase()
  const files = Object.keys(map.files).filter(rel => named.has(baseName(rel)))
  const modules = Object.keys(map.modules).filter(id => namesModule(lower, named, id))
  const symbols = uniq(Object.values(map.files).flatMap(file => file.symbols)
    .filter(symbol => symbol.exported && named.has(symbol.name.toLowerCase()))
    .map(symbol => symbol.name))
  return { modules, files, symbols }
}

/** The files a scope reaches: named files, the files of named symbols, or its modules' files. */
function scopeFiles(map, scope, modules) {
  const named = (scope.files ?? []).filter(rel => map.files[rel])
  const ofSymbols = Object.entries(map.files)
    .filter(([, file]) => file.symbols.some(symbol => (scope.symbols ?? []).includes(symbol.name)))
    .map(([rel]) => rel)
  const direct = uniq([...named, ...ofSymbols])
  return direct.length > 0 ? direct : modules.flatMap(name => map.modules[name]?.files ?? [])
}

function risksOf(text, files, given = []) {
  const haystack = `${String(text).toLowerCase()} ${files.join(' ').toLowerCase()}`
  const found = Object.entries(RISK_WORDS)
    .filter(([, list]) => list.some(word => haystack.includes(word)))
    .map(([risk]) => risk)
  return uniq([...given.filter(risk => RISKS.includes(risk)), ...found])
}

/** The module a task changes most, by its files there; the suggestion when it spans several. */
function mostTouched(map, files, modules) {
  const count = name => files.filter(rel => map.files[rel]?.module === name).length
  return [...modules].sort((a, b) => count(b) - count(a) || a.localeCompare(b))[0]
}

/**
 * The bare `scripts` scope named every devops script before the split. It now
 * stands for every script area in the map, so an older draft still reaches them.
 */
function scopeWithAreas(map, scope) {
  const areas = Object.keys(map.modules).filter(id => id.startsWith('scripts/'))
  const expand = name => (name === 'scripts' && areas.length > 0
    ? [...areas, ...(map.modules.scripts ? [name] : [])]
    : [name])
  return { ...scope, modules: (scope.modules ?? []).flatMap(expand) }
}

/**
 * Measures one task against the map: its scope (given, or matched from its
 * wording), files, modules, languages and risks. A task in one module is
 * owned by that module's team; one that spans several waits for the
 * Business Analyst to choose.
 */
export function measureTask(map, task) {
  if (Object.keys(map.modules).length === 0) return wholeProject(task)
  const text = `${task.title} ${task.description ?? ''}`
  const given = scopeWithAreas(map, task.scope ?? {})
  const asked = [given.modules, given.files, given.symbols].some(list => (list ?? []).length > 0)
  const scope = asked ? given : scopeFromText(map, text)
  const { modules, unknown } = resolveScope(map, scope)
  const files = scopeFiles(map, scope, modules)
  const languages = uniq(files.map(rel => map.files[rel]?.language).filter(Boolean))
  const owner = modules.length === 1 ? modules[0] : null
  return {
    scope: { modules, files: scope.files ?? [], symbols: scope.symbols ?? [] },
    matchedBy: asked ? 'scope' : 'wording',
    unknown,
    files: files.length,
    modules,
    languages: languages.length,
    risks: risksOf(text, files, task.risks),
    owner,
    suggestedOwner: owner ?? (modules.length > 0 ? mostTouched(map, files, modules) : null),
  }
}

/** A project with no code has one part, so its tasks need no owner chosen. */
function wholeProject(task) {
  const files = task.scope?.files ?? []
  return {
    scope: { modules: [], files, symbols: [] },
    matchedBy: 'scope',
    unknown: [],
    files: files.length,
    modules: [WHOLE_PROJECT],
    languages: 0,
    risks: risksOf(`${task.title} ${task.description ?? ''}`, files, task.risks),
    owner: WHOLE_PROJECT,
    suggestedOwner: WHOLE_PROJECT,
  }
}

/** The questions the Business Analyst answers before seats are allocated. */
export function openQuestions(draft) {
  const live = draft.tasks.filter(task => !task.deferred)
  return [
    ...live.filter(task => task.measure.modules.length === 0)
      .map(task => ({ task: task.id, ask: 'scope', why: 'the mind map names no module for it' })),
    ...live.filter(task => task.measure.modules.length > 0 && task.owner === null)
      .map(task => ({
        task: task.id, ask: 'owner', why: `it spans ${task.measure.modules.join(', ')}`,
        suggested: task.measure.suggestedOwner,
      })),
  ]
}

/** The allocation research for the plan: one stream a task, grouped by its owning module. */
function streamsOf(draft) {
  const live = draft.tasks.filter(task => !task.deferred && task.owner !== null)
  const firstOf = new Map()
  return live.map(task => {
    const first = firstOf.get(task.owner)
    if (first === undefined) firstOf.set(task.owner, task.id)
    return {
      name: task.id,
      files: task.measure.files,
      modules: task.measure.modules.length,
      languages: task.measure.languages,
      risks: task.measure.risks,
      unknowns: task.unknowns === true,
      newSurface: task.newSurface === true,
      dependsOn: first === undefined ? [] : [first],
    }
  })
}

/** The module an authoring team of the plan works on. */
const moduleOfTeam = (draft, team) => draft.tasks
  .find(task => task.id === team.authors.streams[0]).owner

/** Applies the Business Analyst's coder cap for a module: review seats follow the coders. */
function capTeam(plan, draft) {
  for (const team of plan.teams.filter(t => t.authors)) {
    const cap = draft.caps?.[moduleOfTeam(draft, team)]
    if (cap === undefined) continue
    team.authors.coder = Math.max(1, Math.min(team.authors.coder, cap))
    for (const other of plan.teams) {
      for (const judge of other.judges.filter(j => j.of.includes(team.name) && j.reviewer > 0)) {
        judge.reviewer = Math.min(judge.reviewer, team.authors.coder)
      }
    }
  }
  return plan
}

/**
 * The plan for the draft: planAllocation over one stream per task, so each
 * module's tasks share one authoring team, with one coder per task up to the
 * cap, review seats from another team, and final QA and Security on teams
 * that author nothing. Undefined while no task has an owner.
 */
export function planDraft(draft) {
  const streams = streamsOf(draft)
  if (streams.length === 0) return undefined
  const plan = capTeam(planAllocation({ task: draft.title, streams }), draft)
  for (const team of plan.teams.filter(t => t.authors)) team.module = moduleOfTeam(draft, team)
  return plan
}

/**
 * Refuses to measure or allocate from a mind map that mindMapStatus calls
 * stale, unless the client waived it for the next sprint for every team:
 * `teams` holds each team's names (hash, module or plan name).
 */
function checkMap(mapStale, { teams, waivers }) {
  if (mapStale === false) return
  const waived = names => isWaived(waivers, { sprint: NEXT_SPRINT, teams: names, gate: 'mindmap' })
  const left = teams.filter(names => !waived(names))
  need(left.length === 0, 'the mind map is stale or unsaved: refresh it with mindmap_build '
    + 'save=true (node scripts/devops-mindmap.mjs build --save), then retry'
    + waiverHint(left[0]?.findLast(Boolean) ?? 'TEAM', NEXT_SPRINT, 'mindmap'))
}

/** A draft: the tasks measured and an id each, the plan, and what the BA still has to answer. */
export function draftAutopilot(map, {
  title, tasks, weeks = DEFAULT_WEEKS, ba, mint, mapStale, waivers,
}) {
  need(Array.isArray(tasks) && tasks.length > 0, 'autopilot needs one task or more')
  need(isAgentId(ba), `the Business Analyst is an agent hash: ${ba ?? 'none given or set up'}`)
  const taken = {}
  const measured = tasks.map(task => {
    need(String(task.title ?? '').trim() !== '', 'every task needs a title')
    const id = mintId('task', taken, mint)
    taken[id] = true
    const measure = measureTask(map, task)
    const { objective, acceptance, priority } = task
    const fields = clientFields({ objective, acceptance, priority })
    return { ...task, ...fields, id, measure, owner: measure.owner, deferred: false }
  })
  const owners = measured.map(task => [task.owner ?? task.measure.suggestedOwner])
  checkMap(mapStale, { teams: owners, waivers })
  const name = String(title ?? 'Sprint 1')
  const draft = { title: name, weeks, ba, state: 'steering', tasks: measured }
  return withPlan(draft)
}

function withPlan(draft) {
  const next = { ...draft, plan: planDraft(draft) }
  return { ...next, questions: openQuestions(next) }
}

/**
 * A draft whose tasks lost their measure (the scripts migration deletes it)
 * is measured again and planned again, so allocation reads every task whole.
 * A task whose module is now ambiguous comes back as a question for the BA.
 */
export function remeasureAutopilot(map, draft) {
  if (draft.tasks.every(task => task.measure !== undefined)) return draft
  const tasks = draft.tasks.map(task => {
    if (task.measure !== undefined) return task
    const measure = measureTask(map, task)
    return { ...task, measure, owner: measure.owner }
  })
  return withPlan({ ...draft, tasks })
}

const STEERABLE = ['objective', 'acceptance', 'priority', 'risks', 'unknowns', 'newSurface']

/** One decision on one task: who owns it, its client fields, whether it waits. */
function steerTask(task, decision) {
  const next = { ...task }
  if (decision.owner !== undefined) {
    need(task.measure.modules.includes(decision.owner),
      `${task.id} touches ${task.measure.modules.join(', ')}, not ${decision.owner}`)
    next.owner = decision.owner
  }
  if (decision.defer !== undefined) next.deferred = decision.defer === true
  for (const key of STEERABLE) if (decision[key] !== undefined) next[key] = decision[key]
  const { objective, acceptance, priority } = next
  Object.assign(next, clientFields({ objective, acceptance, priority }))
  if (decision.risks !== undefined) {
    const unknown = decision.risks.filter(risk => !RISKS.includes(risk))
    need(unknown.length === 0, `unknown risk: ${unknown.join(', ')}`)
    next.measure = { ...next.measure, risks: uniq(decision.risks) }
  }
  return next
}

/**
 * The Business Analyst steers the draft: owners for tasks that span modules,
 * the client's objective and acceptance criteria, priority, risk flags,
 * deferring a task, and a coder cap per module. `rescope` holds tasks whose
 * new scope the caller measured again. Only the draft's BA steers, and only
 * before seats are allocated.
 */
export function steerAutopilot(draft, { by, decisions = [], caps = {}, rescope = {} }) {
  need(draft.state === 'steering', `the draft is ${draft.state}; steering ends at allocation`)
  need(by === draft.ba, `only the Business Analyst (${draft.ba}) steers autopilot`)
  for (const [module, cap] of Object.entries(caps)) {
    need(Number.isInteger(cap) && cap >= 1 && cap <= MAX_CODERS,
      `the coder cap for ${module} is 1 to ${MAX_CODERS}`)
  }
  const tasks = draft.tasks.map(task => {
    const fresh = rescope[task.id]
    const base = fresh ? { ...task, measure: fresh, owner: fresh.owner } : task
    const decision = decisions.find(d => d.task === task.id)
    return decision ? steerTask(base, decision) : base
  })
  const unknown = decisions.filter(d => !draft.tasks.some(task => task.id === d.task))
  need(unknown.length === 0, `no such task: ${unknown.map(d => d.task).join(', ')}`)
  return withPlan({ ...draft, tasks, caps: { ...(draft.caps ?? {}), ...caps } })
}

/**
 * The seats of one planned team: its coders and researchers when it
 * authors, and the review, QA and Security seats it holds for other teams'
 * work. The lead comes first, holding manager and the team's main job.
 */
function jobsOf(team) {
  const judging = job => team.judges.reduce((n, judge) => n + judge[job], 0)
  const counts = [
    ['coder', team.authors?.coder ?? 0], ['researcher', team.authors?.researcher ?? 0],
    ['reviewer', judging('reviewer')], ['qa', judging('qa')], ['security', judging('security')],
  ]
  return counts.flatMap(([job, count]) => Array.from({ length: count }, () => job))
}

/**
 * A team's seats for this sprint. A carried team keeps the seats whose job
 * is still needed, its lead first; new seats fill what is missing, and the
 * seats left over retire. The lead holds manager and its job.
 */
function seatsOf(team, mintAgent, carried) {
  const left = [...(carried?.seats ?? [])]
  const leadRank = seat => Number(seat.agent === carried?.lead)
  const leadFirst = left.sort((a, b) => leadRank(b) - leadRank(a))
  const kept = jobsOf(team).map(job => {
    const at = leadFirst.findIndex(seat => seat.job === job)
    if (at === -1) return { agent: mintAgent(), job, carried: false }
    return { ...leadFirst.splice(at, 1)[0], carried: true }
  })
  const seats = kept.map((seat, i) => ({
    agent: seat.agent, job: seat.job, carried: seat.carried,
    roles: i === 0 ? ['manager', seat.job] : [seat.job],
  }))
  return { seats, retired: leadFirst.map(({ agent, job }) => ({ agent, job })) }
}

/** The goals a team builds, in the BA's priority order (unranked last, then by task order). */
function rankedGoals(team, draft, goals) {
  const tasks = team.authors.streams.map(id => draft.tasks.find(task => task.id === id))
  const rank = task => task.priority ?? Number.MAX_SAFE_INTEGER
  const order = (a, b) => rank(a.task) - rank(b.task) || a.i - b.i
  return tasks.map((task, i) => ({ task, i })).sort(order)
    .map(({ task }) => ({ task, goal: goals[task.id] }))
}

/** The client's specification for a goal, as the team lead reads it. */
function specLine(task) {
  const acceptance = [task.acceptance ?? []].flat().join('; ')
  return [`${task.title}`, task.objective ? `objective: ${task.objective}` : '',
    acceptance ? `acceptance: ${acceptance}` : ''].filter(Boolean).join(' | ')
}

/**
 * Hands a team's goals to its coders in priority order, a goal each in turn,
 * without giving any coder more than the open-work limit. Goals past the
 * team's capacity stay on the backlog for the lead and the BA.
 */
function assignTeam(board, { team, seats, ranked, at, mint }) {
  const coders = seats.filter(seat => seat.job === 'coder')
  const capacity = coders.length * OPEN_WORK_LIMIT
  let next = board
  const given = []
  ranked.slice(0, capacity).forEach(({ task, goal }, i) => {
    const seat = coders[i % coders.length]
    const lead = seat.roles.includes('manager')
    const description = lead ? `Lead and code ${specLine(task)}` : `Code ${specLine(task)}`
    const made = assignWork(next, {
      goal, job: 'coder', agent: seat.agent, team, description, by: 'orchestration', at, mint,
    })
    next = made.board
    given.push({ work: made.id, agent: seat.agent, goal, task: task.id, scope: task.measure.scope })
  })
  return { board: next, given, overflow: ranked.slice(capacity).map(({ task }) => task.id) }
}

/** Researchers take the team's tasks that need research first: unknowns or a new surface. */
function assignResearch(board, { team, seats, ranked, at, mint }) {
  const researchers = seats.filter(seat => seat.job === 'researcher')
  const needsResearch = task => task.unknowns || task.newSurface || task.measure.risks.length > 0
  const deep = ranked.filter(({ task }) => needsResearch(task))
  let next = board
  const given = []
  deep.slice(0, researchers.length * OPEN_WORK_LIMIT).forEach(({ task, goal }, i) => {
    const seat = researchers[i % researchers.length]
    const made = assignWork(next, {
      goal, job: 'researcher', agent: seat.agent, team, description: `Research ${specLine(task)}`,
      by: 'orchestration', at, mint,
    })
    next = made.board
    given.push({ work: made.id, agent: seat.agent, goal, task: task.id, scope: task.measure.scope })
  })
  return { board: next, given }
}

/** The team hash, lead and seats for every planned team. */
/** The key a team carries over by: its module, or the name of a team that authors nothing. */
export const carryKey = team => team.module ?? team.name

/**
 * The team hash, lead and seats for every planned team. A team in `carry`
 * (from the sprint before, by module or by name) keeps its hash and seats.
 */
function mintTeams(plan, mintHash, carry = {}) {
  return Object.fromEntries(plan.teams.map(team => {
    const carried = carry[carryKey(team)]
    const { seats, retired } = seatsOf(team, () => mintHash('agent'), carried)
    const module = team.module ?? null
    const id = carried?.team ?? mintHash('team')
    const lead = seats[0].agent
    const record = { team: id, lead, seats, retired, module, carried: Boolean(carried) }
    return [team.name, record]
  }))
}

/** Records each goal's title and the BA's client fields, owned by its team. */
function recordSpecs(board, { draft, plan, goals, teams }) {
  const next = structuredClone(board)
  for (const team of plan.teams.filter(t => t.authors)) {
    for (const id of team.authors.streams) {
      const task = draft.tasks.find(t => t.id === id)
      const fields = clientFields({ ...task, owner: teams[team.name].team })
      Object.assign(next.goals[goals[id]], { title: task.title }, fields)
    }
  }
  return next
}

/**
 * Allocates the steered draft in one step: a team hash, lead and seats per
 * planned team; the sprint, its goals with the client's fields and each
 * team's Sprint Planning (spinUp); each team's board with its members; the
 * authoring work, spread so no seat passes the open-work limit. Returns the
 * board, the team boards to open, the work given (with each task's scope, for
 * its catalog), the overflow per team and the launch list.
 */
export function allocateAutopilot(board, draft, options) {
  const { by, at, mint, versions, carry } = options
  need(by === draft.ba, `only the Business Analyst (${draft.ba}) allocates`)
  need(draft.state === 'steering', `the draft is already ${draft.state}`)
  need(draft.questions.length === 0,
    `answer first: ${draft.questions.map(q => `${q.task} (${q.ask})`).join(', ')}`)
  need(draft.plan !== undefined, 'no task is ready to allocate')
  const taken = {}
  const mintHash = prefix => {
    const id = mintId(prefix, taken, mint)
    taken[id] = true
    return id
  }
  const parts = draft.plan.teams.filter(team => team.module !== null).map(carryKey)
  const held = handOverStanding(board, parts)
  const carried = handOverWhole({ ...carry, ...standingCarry(board) }, parts)
  const teams = mintTeams(draft.plan, mintHash, carried)
  const goalOf = id => draft.tasks.find(task => task.id === id).goal ?? mintHash('goal')
  const goals = Object.fromEntries(draft.plan.teams.filter(t => t.authors)
    .flatMap(t => t.authors.streams).map(id => [id, goalOf(id)]))
  const leads = Object.fromEntries(Object.entries(teams)
    .map(([name, t]) => [name, { team: t.team, lead: t.lead }]))
  const spun = spinUp(held, draft.plan, {
    name: draft.title, weeks: draft.weeks, goals, teams: leads, at, mint, versions,
  })
  checkAllocation(spun, { draft, teams, ...options })
  return finishAllocation(spun, { draft, teams, goals, at, mint, carry: carried })
}

/** Each minted team's names a next-sprint waiver may use: its hash, then its module or plan name. */
const namesOf = teams => Object.fromEntries(Object.entries(teams)
  .map(([name, t]) => [t.team, [t.team, t.module ?? name]]))

/** The allocation's gates: a current mind map, and every required seat (16.31). */
function checkAllocation(spun, { draft, teams, mapStale, waivers }) {
  const names = namesOf(teams)
  const rows = spun.board.allocations[spun.sprint].teams
  const building = rows.filter(row => (row.goals ?? []).length > 0)
  checkMap(mapStale, { teams: building.map(row => names[row.team]), waivers })
  const seats = Object.values(teams)
    .flatMap(t => t.seats.map(seat => ({ teams: [t.team], roles: seat.roles })))
  const waived = gap => isWaived(waivers, {
    sprint: NEXT_SPRINT, teams: names[gap.team], gate: 'seats',
  })
  const gaps = seatGaps(rows, seats, { ba: draft.ba }).filter(gap => !waived(gap))
  need(gaps.length === 0, `required seats are missing: ${describeGaps(gaps)}`
    + waiverHint(names[gaps[0]?.team]?.[1], NEXT_SPRINT, 'seats'))
}

function finishAllocation(spun, { draft, teams, goals, at, mint, carry = {} }) {
  let next = recordSpecs(spun.board, { draft, plan: draft.plan, goals, teams })
  for (const goal of Object.values(goals)) {
    next = carryOpenWork(next, { goal, sprint: spun.sprint, at })
  }
  const given = []
  const overflow = {}
  for (const team of draft.plan.teams.filter(t => t.authors)) {
    const { team: id, seats } = teams[team.name]
    const ranked = rankedGoals(team, draft, goals)
    const coded = assignTeam(next, { team: id, seats, ranked, at, mint })
    const researched = assignResearch(coded.board, { team: id, seats, ranked, at, mint })
    next = researched.board
    given.push(...coded.given, ...researched.given)
    if (coded.overflow.length > 0) overflow[team.name] = coded.overflow
  }
  const membersOf = t => t.seats.map(seat => ({ agent: seat.agent, roles: seat.roles }))
  const teamBoards = Object.values(teams).filter(t => !t.carried)
    .map(t => openBoard({ team: t.team, members: membersOf(t) }).board)
  const teamUpdates = Object.values(teams).filter(t => t.carried)
    .map(t => ({ team: t.team, members: membersOf(t) }))
  const carryOut = Object.fromEntries(draft.plan.teams.map(planned => {
    const t = teams[planned.name]
    return [carryKey(planned), { team: t.team, lead: t.lead, seats: t.seats, module: t.module }]
  }))
  const standing = standingCarry(next)
  return {
    sprint: spun.sprint, board: keepStanding(next, carryOut), teamBoards, teamUpdates,
    carry: carryOut, given, overflow, goals,
    launch: launchList({ draft, teams, given, goals, sprint: spun.sprint, carry, standing }),
  }
}

/** The board with each standing team holding the seats this sprint gave it. */
function keepStanding(board, carried) {
  const standing = standingCarry(board)
  const used = Object.keys(standing).filter(key => carried[key] !== undefined)
  if (used.length === 0) return board
  const teams = { ...standing }
  for (const key of used) {
    const { team, lead, seats, module } = carried[key]
    const kept = seats.map(({ agent, job }) => ({ agent, job }))
    teams[key] = { team, lead, seats: kept, module }
  }
  return { ...board, project: { ...board.project, teams } }
}

/**
 * Who to start and how: every seat with its team, roles, the subagent type
 * that plays its job, the settings that bind it, and the work it was given;
 * each lead with the client's specification for its goals and the line pointing
 * it at the team lead brief; the BA.
 */
export function launchList({ draft, teams, given, goals, sprint, carry = {}, standing = {} }) {
  const seats = Object.entries(teams).flatMap(([name, t]) => t.seats.map(seat => ({
    agent: seat.agent, team: t.team, teamName: name, module: t.module, roles: seat.roles,
    carried: seat.carried,
    subagent: `${PLUGIN}:${AGENT_TYPE[seat.job]}`,
    env: { DEVOPS_SEAT: seat.agent, DEVOPS_TEAM: t.team },
    work: given.filter(g => g.agent === seat.agent).map(g => g.work),
  })))
  const briefs = Object.entries(teams).filter(([, t]) => t.module !== null).map(([name, t]) => ({
    lead: t.lead, team: t.team, teamName: name, module: t.module, read: leadBriefLine(t.team),
    goals: draft.tasks.filter(task => task.owner === t.module && goals[task.id])
      .map(task => ({ goal: goals[task.id], spec: specLine(task) })),
  }))
  const analyst = AGENT_TYPE['business-analyst']
  const ba = { agent: draft.ba, subagent: `${PLUGIN}:${analyst}` }
  const planned = new Set(draft.plan.teams.map(carryKey))
  const idle = Object.entries(carry)
    .filter(([key]) => !planned.has(key) && standing[key] === undefined)
    .flatMap(([, t]) => t.seats.map(({ agent, job }) => ({ agent, job, team: t.team })))
  const resized = Object.values(teams)
    .flatMap(t => t.retired.map(seat => ({ ...seat, team: t.team })))
  const retired = [...resized, ...idle]
  return { sprint, ba, seats, retired, briefs }
}

/** The allocation rows of the loop's latest sprint, of `teams` when given. */
function sprintRows(board, loop, teams) {
  const rows = board.allocations?.[loop?.sprints?.at(-1)]?.teams ?? []
  return teams === undefined ? rows : rows.filter(row => teams.includes(row.team))
}

/** The goals a teammate works in this sprint, each with its title. */
const goalLines = (board, row, role) => goalsOfRole(row, role)
  .map(goal => `${goal} (${board.goals[goal]?.title ?? 'untitled'})`)

const listOf = items => (items.length === 0 ? 'none' : items.join(', '))

/** The slice of `meetingBrief` a seat reads; the teammate does not recompute a formula. */
export function briefSliceFor(role) {
  if (role === 'coder' || role === 'researcher') {
    return 'From meeting_brief (meetingBrief), read this item\'s budget, TE and sigma. '
      + 'Accept work from another team with handoff_ack and your estimate of it. '
      + 'Do not recompute a formula; the brief calls the math engine.'
  }
  if (role === 'reviewer') {
    return 'From meeting_brief (meetingBrief), read the z per closed item, outliers first. '
      + 'Do not recompute a formula; the brief calls the math engine.'
  }
  if (role === 'qa' || role === 'business-analyst') {
    return 'From meeting_brief (meetingBrief), read the chance to finish. '
      + 'Do not recompute a formula; the brief calls the math engine.'
  }
  return 'Read meeting figures from meeting_brief (meetingBrief). Do not recompute a formula; '
    + 'the brief calls the math engine. Split or spike a wide item, send the researcher at '
    + 'the refinement brief\'s widest_first, re-plan the item the daily brief names in replan '
    + '(the chance to finish fell), take open_blockers costliest first and ask the waiting '
    + 'teams early, read z-score outliers first at review, and feed measured ratios back '
    + 'at retro. Narrow the end that refine_first names, share out the planning buffer as '
    + 'the brief does, ask for help when the chance both teams finish (handoffs) is low, '
    + 'and answer the retro check (bias, coverage, commitment). Pass each subagent the '
    + 'slice of the brief for its role. Report an estimate as a validated work.estimate '
    + 'envelope. When teams share seats, the hand-off upper bound is sharedSeatBound '
    + '(pA × pB) from the math engine.'
}

/** The teammate's spawn brief, read from the role registry and the sprint's allocation. */
function teammateBrief(board, { role, team, seat, sprint, row, lead }) {
  const entry = roleEntry(role)
  const { meetings, handoffs } = entry.sprint
  return [
    `You are the ${entry.title} (${role}) on team ${team}, sprint ${sprint}, `
      + `seat ${seat ?? 'not yet seated'}.`,
    entry.description,
    `Goals: ${listOf(goalLines(board, row, role))}.`,
    `Meetings: ${listOf(meetings)}.`,
    `Handoffs: sends ${listOf(handoffs.sends)}; receives ${listOf(handoffs.receives)}.`,
    `Feedback: to ${listOf(entry.feedbackTo)}; from ${listOf(entry.feedbackFrom)}.`,
    `Gate: ${entry.gate} at the ${entry.flow.stage} stage. A task stays open while the board `
      + 'would refuse it: an open send-back, or a missing Review, QA or Security verdict, '
      + 'unless the client waived that gate.',
    `Pass caller ${seat ?? 'your seat hash'} on every devops tool call.`,
    briefSliceFor(role),
    ...(lead ? [leadBriefLine(team)] : []),
  ].join('\n')
}

/** A role subagent's name: `<role>-<team hash without team->`. */
export const teammateName = (role, team) => `${role}-${team.replace(/^team-/, '')}`

/** A team teammate's name, from the team hash. */
export const teamTeammateName = team => `team-${team.replace(/^team-/, '')}`

/** How many team teammates a plan starts: at most `MAX_TEAMMATES`. */
export const teammateCount = count => Math.min(MAX_TEAMMATES, count)

/** The subagent type a role starts as, from the plugin and as installed into `.claude/agents`. */
export function subagentTypeOf(role) {
  const installed = agentNameOf(role)
  return { plugin: `${PLUGIN}:${installed}`, installed }
}

/**
 * The environment that binds a server or session you start yourself to a seat
 * and team. The host cannot set it on a seat it starts, so the text that starts a
 * seat also names the hash to pass as `caller`.
 */
export const seatEnv = (seat, team) => ({ DEVOPS_SEAT: seat ?? null, DEVOPS_TEAM: team })

/** A member's registry role. A team file may give only `manager` or `assignee`. */
const jobOf = ({ roles }) => roles.find(role => roleEntry(role) !== undefined)
  ?? (roles.includes('manager') ? 'ticket-lead' : 'coder')

const PROFILE_ROLES = Object.freeze([
  'researcher', 'coder', 'reviewer', 'qa', 'security', 'manager', 'server', 'human',
])
const profileRole = job => PROFILE_ROLES.includes(job) ? job : 'coder'

const onTeam = (known, team) => known.filter(entry => (entry.teams ?? [entry.team]).includes(team))

function checked(envelope, bound) {
  const result = validateEnvelope(envelope, bound)
  need(result.ok, result.errors.join('; '))
  return envelope
}

function seatProfile(entry, team, lead, tick) {
  const role = jobOf(entry)
  const primary = entry.primary ?? role
  return checked({
    v: 1, kind: 'seat.profile', id: `seat-${entry.agent.slice(-6)}`,
    from: { agent: lead, role: 'manager', team }, sent_tick: tick,
    body: {
      agent: entry.agent, team, role: profileRole(role), initial_job: role, primary_job: primary,
      temp_job: primary === role ? null : role, status: 'active', capacity_points: OPEN_WORK_LIMIT,
      key_id: `key-${entry.agent.slice(-6)}`, active_tasks: [],
    },
  }, { lead, seats: [lead, entry.agent] })
}

function seatStart(board, entry, { team, lead, sprint, row }) {
  const role = jobOf(entry)
  return {
    agent: entry.agent, role, type: subagentTypeOf(role),
    prompt: teammateBrief(board, {
      role, team, seat: entry.agent, sprint, row, lead: isLead([entry], entry.agent),
    }),
    env: seatEnv(lead, team),
  }
}

/** What a team teammate runs for itself: its meetings, board, work, seats and dictionary. */
const ownDuties = team => [
  `Hold team ${team}'s own meetings; the Orchestrator does not hold them for you. When `
    + 'clock_status or schedule_due lists one due (capacity, planning, daily, refinement, '
    + 'retro), read meeting_brief, put it on the board with meeting_schedule if it is not '
    + 'there, and hold it with meeting_hold. The review is one joint meeting with every team. '
    + 'The BA and the QA float between teams: when one sits in another team\'s meeting, send '
    + 'your notes and mark them with schedule_forward.',
  'While a meeting that takes a seat is due, that seat takes no new work. Another team\'s '
    + 'meeting does not hold your seats.',
  'Keep your own board: team_board_open once, then team_item_add, team_item_move and '
    + 'team_item_signoff (Security signs).',
  'Assign each item by role with work_assign: name the job, and leave agent out to give it to '
    + 'your freest seat in that role. The seat takes it with work_accept.',
  'Keep every seat in work: your seats do your own team\'s work, and one is lent to another '
    + 'team only when your team\'s entire work is done. When a stalled seat is fired, end '
    + 'its subagent and start its replacement on your team from the brief Orchestration '
    + 'sends you.',
  `Read what a person or seat says with dictionary_lookup and team ${team}: a phrase about an `
    + 'item outside your allocation starts nothing.',
]

/**
 * The seats that work under `team` now: its members, less those lent away,
 * and the seats other teams lent it, each in the job of its loan (S-69).
 */
function workingSeats(team, { known, lends }) {
  const joined = lends.filter(lend => lend.to === team).map(({ seat, role, job }) => ({
    agent: seat, team, teams: [team], roles: [job], primary: role, lead: false,
  }))
  const moved = new Set(lends.filter(lend => [lend.from, lend.to].includes(team))
    .map(lend => lend.seat))
  return [...onTeam(known, team).filter(entry => !moved.has(entry.agent)), ...joined]
}

/** The seats working under `team` now, as its teammate's seat list has them. */
export const rosterSeats = (board, team, known) =>
  new Set(workingSeats(team, { known, lends: liveLends(board) }).map(entry => entry.agent))

const SEAT_START_RULE = 'Start each with the Agent tool from its row in `seats` of your entry in '
  + 'loop_status: its `type` as the subagent type and its `prompt`. Put them in one message so '
  + 'they run side by side, and leave out `name` and `run_in_background`: a teammate\'s subagents '
  + 'run in the foreground. A seat with nothing to do yet can start when it gets work.'

const LOAN_RULE = 'Seat loans: read `moves` in your entry of loop_status (team.teammates) after '
  + 'each turn. A move whose end names your team: end that seat\'s subagent. A move whose start '
  + 'names your team: start one subagent for that seat in its job, then acknowledge the lend '
  + '(handoff_ack with its handoff id). When a seat leaves your seat list, end its subagent; when '
  + 'it comes back, start it again in its own role. Do each once: a seat already as listed '
  + 'needs nothing.'

const FINISH_RULE = 'Progress p_t is signed over allocated goals; only the client\'s signature '
  + 'signs one. Read it from `progress` in your entry of loop_status, never count it yourself, '
  + 'and put it in every work.checkin. When loop_status lists your team under team.finished '
  + '(p_t = 1), end your subagents, report p_t = 1 to the main session and end your run. With '
  + 'nothing allocated p is null: you are not finished, you wait for work.'

/** One loan as a line of the teammate's brief, told from its team's side. */
const loanLine = team => ({ seat, job, goal, work, handoff, from, to }) => (to === team
  ? `Start seat ${seat}, lent by ${from}, as ${job} on ${goal} (${work}); acknowledge ${handoff}.`
  : `End seat ${seat}: lent to ${to} as ${job} on ${goal} (${handoff}).`)

const progressLine = ({ signed, allocated, p }) =>
  `Progress now: ${signed} of ${allocated} allocated goals signed, p = ${p ?? 'none yet'}.`

function teamPrompt(team, { lead, sprint, seats, progress, moves }) {
  const names = seats.map(seat => `${seat.role} ${seat.agent}`).join(', ')
  return [
    `You are team ${team} on sprint ${sprint}, lead seat ${lead}.`,
    `Start one subagent per seat: ${names || 'none'}.`, SEAT_START_RULE,
    `Pass caller ${lead} on every devops tool call.`,
    ...ownDuties(team),
    briefSliceFor('manager'),
    'Pass the coder its item\'s budget, TE and sigma; the reviewer the z per closed item; '
      + 'QA and the BA the chance to finish.',
    progressLine(progress), FINISH_RULE, LOAN_RULE, ...moves.map(loanLine(team)),
    leadBriefLine(team),
  ].join('\n')
}

/**
 * One team teammate: lead binding, seat subagents, setup/profile envelopes,
 * the team's progress and the subagents it ends or starts for seat loans.
 */
function teamTeammate(board, row, { known, sprint, lends }) {
  const lead = row.lead
  const members = workingSeats(row.team, { known, lends })
  const progress = progressOf(board, row.team)
  const moves = lends.filter(lend => [lend.from, lend.to].includes(row.team)).map(lendMove)
  const seats = members.map(entry => seatStart(board, entry, {
    team: row.team, lead, sprint, row,
  }))
  const setup = checked(setupPayload({ team: row.team, lead }))
  const profiles = members.map(entry => seatProfile(entry, row.team, lead, 0))
  return {
    name: teamTeammateName(row.team), team: row.team, seat: lead, role: 'manager',
    type: subagentTypeOf('ticket-lead'),
    prompt: teamPrompt(row.team, { lead, sprint, seats, progress, moves }),
    env: seatEnv(lead, row.team), seats, setup, profiles, progress, moves,
  }
}

/**
 * Who to start for the loop's latest sprint. With teams enabled (`enabled`,
 * read by the caller), one teammate per team up to `cap`; teams past the cap
 * wait in `deferred`. A team at p_t = 1 is in `finished`: its teammate ends
 * its run and gives its place to a deferred one. Otherwise the subagent
 * launch list (`launch`).
 */
export function teamPlan(board, loop, options = {}) {
  const { known = [], cap = MAX_TEAMMATES, teams, enabled = false, launch } = options
  if (!enabled) return { mode: 'subagents', ...launch }
  need(registryError() === undefined, `roles/roles.json: ${registryError()}`)
  need(Number.isInteger(cap) && cap >= 1, `cap is a whole number from 1 to ${MAX_TEAMMATES}`)
  const limit = teammateCount(cap)
  const progress = sprintRows(board, loop, teams).map(row => [row, progressOf(board, row.team)])
  const rows = progress.filter(([, now]) => !now.finished).map(([row]) => row)
  const sprint = loop?.sprints?.at(-1) ?? null
  const context = { known, sprint, lends: liveLends(board) }
  return {
    mode: 'team', sprint, cap: limit, ba: loop?.ba ?? null,
    teammates: rows.slice(0, limit).map(row => teamTeammate(board, row, context)),
    deferred: rows.slice(limit).map(row => ({ team: row.team })),
    finished: progress.map(([, now]) => now).filter(now => now.finished),
  }
}
