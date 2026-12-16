/**
 * S-48: the result format of each MCP tool. For a tool whose result is an
 * object, the keys it returns and the kind of each: `scalar` (a string, a
 * number or a boolean), `object`, `array`, or `any` where a key holds more
 * than one kind. A key may be absent or null. A tool made with defineTool
 * declares its own format instead.
 */
export const OUTPUT_SHAPES = Object.freeze({
  add_language: {
    applied: 'scalar', file: 'scalar', ok: 'scalar', problems: 'array', replaced: 'scalar',
  },
  advice_check: { blocker: 'scalar', option: 'any', usable: 'scalar' },
  advice_sign: { blocker: 'scalar', decision: 'any' },
  allocation_plan: { parallel: 'object', task: 'scalar', teams: 'array', totals: 'object' },
  autopilot_allocate: {
    catalogs: 'scalar', launch: 'object', overflow: 'object', publication: 'object',
    sprint: 'scalar',
  },
  autopilot_draft: {
    ba: 'scalar', plan: 'object', questions: 'array', state: 'scalar', tasks: 'array',
    title: 'scalar', totals: 'object', weeks: 'scalar',
  },
  autopilot_status: {
    at: 'scalar', ba: 'scalar', caps: 'object', launch: 'object', plan: 'object',
    questions: 'array', sprint: 'scalar', state: 'scalar', tasks: 'array', title: 'scalar',
    totals: 'object', weeks: 'scalar',
  },
  autopilot_steer: {
    ba: 'scalar', caps: 'object', plan: 'object', questions: 'array', state: 'scalar',
    tasks: 'array', title: 'scalar', totals: 'object', weeks: 'scalar',
  },
  blocker_advice: { blocker: 'scalar', state: 'scalar' },
  blocker_clear: { blocker: 'scalar', cleared: 'scalar' },
  blocker_concern: { blocker: 'scalar', concerns_client: 'scalar' },
  blocker_consult: { blocker: 'scalar', brief: 'any', model: 'any' },
  blocker_note: { blocker: 'scalar', state: 'scalar' },
  blocker_pair: { blocker: 'scalar', pair: 'any' },
  blocker_park: { blocker: 'scalar', sprint: 'any', state: 'scalar' },
  blocker_pass: { blocker: 'scalar', passed: 'scalar', state: 'scalar' },
  blocker_raise: { raised: 'array', team: 'scalar' },
  blocker_research: { blocker: 'scalar', none: 'scalar', solutions: 'array', sources: 'array' },
  blocker_try: {
    blocker: 'scalar', next: 'any', recorded: 'any', solution: 'any', state: 'scalar',
    trying: 'any',
  },
  blockers_list: { blockers: 'array' },
  board_create_sprint: { id: 'scalar' },
  board_spin_up: { meetings: 'array', setup: 'array', sprint: 'scalar' },
  board_stories: {
    awaiting_review: 'array', held: 'array', notices: 'array', sent_back: 'array',
    stories: 'array',
  },
  board_story_criterion: { id: 'scalar', sent_back: 'object', state: 'scalar' },
  board_story_enter: {
    counterpart: 'scalar', criteria: 'array', estimate: 'object', goal: 'scalar', id: 'scalar',
    issue: 'object', kind: 'scalar', level: 'scalar', parent: 'scalar', resources: 'array',
    state: 'scalar', title: 'scalar', totals: 'object',
  },
  board_story_import: { changed: 'array', entered: 'array' },
  board_story_issue: {
    counterpart: 'scalar', criteria: 'array', estimate: 'object', goal: 'scalar', id: 'scalar',
    issue: 'object', kind: 'scalar', level: 'scalar', parent: 'scalar', resources: 'array',
    state: 'scalar', title: 'scalar', totals: 'object',
  },
  board_story_plan: { made: 'array' },
  board_story_resource: { id: 'scalar', resources: 'array' },
  boundaries_check: {
    coverage: 'object', dest: 'scalar', rules: 'scalar', scope: 'scalar', violations: 'array',
  },
  budget_suggest: {
    amount: 'scalar', cold: 'scalar', confidence: 'scalar', high: 'scalar', likely: 'scalar',
    low: 'scalar', percent: 'scalar', points: 'scalar', ticks: 'scalar', unit: 'scalar',
  },
  bug_issue: { held: 'any', work: 'any' },
  bug_report: { id: 'scalar' },
  catalog_decide: { context: 'object', id: 'scalar', state: 'scalar' },
  catalog_finalize: {
    alreadyFinal: 'scalar', files: 'array', goal: 'scalar', mapReuse: 'object', modules: 'object',
    notified: 'object',
  },
  catalog_index: { generatedAt: 'scalar', index: 'object' },
  catalog_pull: { entry: 'object' },
  catalog_release: {
    changed: 'scalar', mapReuse: 'object', mapSaved: 'scalar', newHash: 'scalar',
    notified: 'array', oldHash: 'scalar',
  },
  catalog_request: { granted: 'scalar', request: 'scalar' },
  check_toolchain: { tools: 'array' },
  cleanup_brief: {
    constraints: 'array', defaultedGoals: 'scalar', defaults: 'object', dest: 'scalar',
    generic: 'scalar', goals: 'array', notScanned: 'array', scope: 'object', statement: 'scalar',
    thresholds: 'object', unrecognized: 'array',
  },
  cleanup_scan: {
    candidateCount: 'scalar', candidates: 'array', compare: 'object', dest: 'scalar',
    goals: 'array', note: 'scalar', scope: 'object', snapshot: 'object', summary: 'object',
    thresholds: 'object', unsupportedLanguages: 'object',
  },
  client_message: {
    ba: 'scalar', checked: 'array', forwarded: 'scalar', goal: 'scalar', history: 'array',
    id: 'scalar', state: 'scalar', text: 'scalar',
  },
  client_message_step: {
    answer: 'object', ba: 'scalar', checked: 'array', document: 'scalar', forwarded: 'scalar',
    goal: 'scalar', history: 'array', id: 'scalar', state: 'scalar', text: 'scalar',
  },
  client_messages: { messages: 'array', with_ba: 'array', with_client: 'array' },
  clock_advance: {
    carry: 'array', clock: 'scalar', delayed: 'array', due: 'array', moved: 'scalar',
    notes: 'array', stop: 'object', waiting_on: 'array',
  },
  clock_report: {
    clock: 'scalar', deferred: 'scalar', item: 'object', recorded: 'scalar', skipped: 'scalar',
  },
  clock_status: {
    clock: 'array', day: 'scalar', due: 'array', items: 'array', label: 'scalar', next: 'array',
    person_in: 'any', sprint: 'scalar', started: 'scalar', text: 'scalar', tick: 'scalar',
    waiting_on: 'array',
  },
  closure_show: { level: 'scalar', levels: 'object' },
  comment_audit: {
    blocking: 'scalar', codeLinesAdded: 'scalar', commentLinesAdded: 'scalar', dest: 'scalar',
    docLinesAdded: 'scalar', findings: 'array', nonBlocking: 'scalar', source: 'scalar',
  },
  config_get: {
    dest: 'scalar', language: 'any', path: 'scalar', source: 'scalar', value: 'any',
  },
  config_set: {
    changed: 'scalar', dest: 'scalar', file: 'scalar', now: 'scalar', op: 'scalar',
    path: 'scalar', problems: 'array', was: 'scalar', written: 'scalar',
  },
  deadlock_raise: { id: 'scalar' },
  deadlock_scan: { reworkLimit: 'scalar', stalled: 'array' },
  detect_project: {
    agentTeams: 'scalar', claude: 'scalar', codex: 'scalar', cursor: 'scalar', dest: 'scalar',
    detectedLanguages: 'array', detectedServices: 'array', gitignoreOk: 'scalar',
    ignoreFile: 'scalar', kit: 'scalar', languages: 'array', profile: 'scalar',
    recommendedPackages: 'array', sandboxDoc: 'scalar', services: 'array', thoughtsDirs: 'scalar',
  },
  dictionary_lookup: { matches: 'array' },
  duty_run: {
    assigned: 'array', idle: 'array', lent: 'object', line: 'scalar', plan: 'array',
    registry: 'array', roles: 'array', temporary: 'array',
  },
  ensure_gitignore: {
    applied: 'scalar', commands: 'array', created: 'array', dest: 'scalar', replaced: 'array',
    same: 'array', shareConfig: 'scalar', skipped: 'array', warnings: 'array',
  },
  fire_pending: { pending: 'array' },
  formal_check: {
    dest: 'scalar', files: 'scalar', findings: 'array', holes: 'scalar', ok: 'scalar',
    problems: 'array', records: 'array', skipped: 'array',
  },
  get_language: {
    comments: 'object', detect: 'object', docs: 'object', id: 'scalar', interactsWith: 'array',
    layers: 'array', name: 'scalar', sandboxImage: 'scalar', security: 'object',
    toolchain: 'object', validate: 'array',
  },
  get_profile: { text: 'scalar' },
  get_service: {
    category: 'scalar', config: 'any', detect: 'any', humanConfirm: 'any', id: 'scalar',
    interactsWith: 'any', name: 'scalar', sandbox: 'any', security: 'any', setup: 'any',
    toolchain: 'any',
  },
  ghas_plan: {
    applied: 'scalar', codeqlLanguages: 'array', dest: 'scalar', ecosystems: 'array',
    files: 'array', humanOnly: 'scalar', requiredChecks: 'array', warnings: 'array',
  },
  gitdiagram_read: {
    available: 'scalar', diagramUrl: 'scalar', explanation: 'scalar', matches: 'scalar',
    mermaid: 'scalar', note: 'scalar', repository: 'scalar', status: 'scalar',
  },
  goal_close: { by: 'any', closed: 'scalar', evidence: 'any', goal: 'scalar', level: 'any' },
  goal_concern: { concerns: 'object', goal: 'scalar' },
  goal_done: { id: 'scalar' },
  goal_signoff: { id: 'any' },
  goal_status: { goal: 'scalar', status: 'scalar' },
  goal_trail: {
    files: 'array', final: 'scalar', finalBy: 'scalar', finalized: 'object', goal: 'scalar',
    steps: 'array',
  },
  goal_vision: { goal: 'scalar', notes: 'scalar' },
  handoff_send: { id: 'scalar' },
  idea_ba_decide: {
    ba: 'object', by: 'scalar', goal: 'scalar', history: 'array', id: 'scalar', lead: 'object',
    raised: 'scalar', state: 'scalar', text: 'scalar',
  },
  idea_lead_decide: {
    by: 'scalar', goal: 'scalar', history: 'array', id: 'scalar', lead: 'object',
    raised: 'scalar', state: 'scalar', text: 'scalar',
  },
  idea_raise: {
    by: 'scalar', goal: 'scalar', history: 'array', id: 'scalar', raised: 'scalar',
    state: 'scalar', text: 'scalar',
  },
  ideas_list: {
    documents: 'array', idea: 'object', ideas: 'any', vision: 'array', with_ba: 'any',
    with_client: 'any', with_lead: 'any',
  },
  install_devops_team: {
    candidates: 'array', commands: 'array', created: 'array', dest: 'scalar', dryRun: 'scalar',
    kit: 'object', languages: 'array', replaced: 'array', same: 'array', services: 'array',
    shareConfig: 'scalar', skipped: 'array', warnings: 'array',
  },
  lint_check: {
    blocking: 'scalar', byRule: 'object', dest: 'scalar', findings: 'array',
    nonBlocking: 'scalar', source: 'scalar', verdict: 'scalar',
  },
  lint_commands: { commands: 'array', dest: 'scalar', languages: 'array' },
  list_languages: { items: 'array' },
  list_services: { items: 'array' },
  loop_advance: { action: 'scalar', busy: 'array', idle: 'array', reason: 'scalar' },
  loop_report_sign: { next: 'object', signed: 'scalar' },
  loop_status: {
    ba: 'scalar', client: 'any', deferred: 'array', limit: 'any', next: 'object', pause: 'any',
    reports: 'object', reworkLimit: 'scalar', sprints: 'array', started: 'scalar',
    state: 'scalar', team: 'object', waivers: 'object',
  },
  meeting_brief: {
    backlog: 'array', blockers: 'array', capacity: 'any', chance_to_finish: 'any',
    closed: 'any', commit: 'any', done: 'array', done_since: 'array', f: 'object',
    far_from_estimate: 'array', finish: 'any', flagged: 'array', goals: 'array', items: 'array',
    kind: 'scalar', measured: 'object', multipliers: 'any', open_blockers: 'any',
    over_budget: 'array', oversized: 'array', plan_points: 'any', record: 'object',
    shared: 'array', split_cutoff: 'any', sprint: 'scalar', team: 'scalar', unsized: 'array',
    velocity: 'any',
  },
  meeting_hold: { clockMeeting: 'scalar', meeting: 'scalar', note: 'scalar', retried: 'scalar' },
  meeting_schedule: { id: 'scalar' },
  memory_feedback_add: { entry: 'object' },
  memory_feedback_list: { entries: 'array', flags: 'array', rejected: 'array' },
  memory_learned_list: { learned: 'array' },
  memory_override_record: { entry: 'object', rejected: 'object' },
  mindmap_build: {
    counts: 'object', dest: 'scalar', overview: 'scalar', reuse: 'object', saved: 'array',
    summary: 'scalar',
  },
  mindmap_note: {
    action: 'scalar', applied: 'scalar', dest: 'scalar', file: 'scalar', key: 'scalar',
    node: 'scalar', section: 'scalar',
  },
  mindmap_overview: { dest: 'scalar', overview: 'scalar', source: 'scalar' },
  mindmap_query: {
    callees: 'array', callers: 'array', definitions: 'array', dest: 'scalar', source: 'scalar',
    symbol: 'scalar',
  },
  mindmap_status: {
    added: 'array', changed: 'array', dest: 'scalar', generatedAt: 'scalar',
    modulesTouched: 'array', next: 'scalar', removed: 'array', saved: 'scalar', stale: 'scalar',
  },
  mindmap_tree: {
    dest: 'scalar', links: 'object', node: 'object', path: 'array', source: 'scalar',
    text: 'scalar', tree: 'object',
  },
  module_map: {
    dest: 'scalar', edges: 'array', mermaid: 'scalar', modules: 'array', note: 'scalar',
    truncated: 'scalar',
  },
  needs_attention: { attention: 'array', catalogRequests: 'array', ok: 'scalar', team: 'scalar' },
  package_approve: { request: 'scalar', state: 'scalar' },
  package_plan: { plan: 'array' },
  package_request: { next: 'scalar', request: 'scalar', state: 'scalar' },
  package_result: { advice: 'scalar', blocker: 'scalar', request: 'scalar', state: 'scalar' },
  package_scan: { request: 'scalar', state: 'scalar' },
  packages_list: { requests: 'array', toInstall: 'array' },
  packages_report: { recommendations: 'array', tiers: 'object' },
  pass_retry: { item: 'scalar', report: 'any', retry: 'any' },
  pass_send: { item: 'scalar', kind: 'scalar' },
  project_digest: { dest: 'scalar', install: 'scalar', installed: 'scalar', note: 'scalar' },
  project_map: {
    budget: 'scalar', dest: 'scalar', files: 'array', focus: 'array', methods: 'array',
    note: 'scalar', text: 'scalar', tokens: 'scalar', truncated: 'scalar',
  },
  release_version: { changed: 'any', dest: 'scalar', version: 'scalar' },
  retry_step: {
    allowed: 'scalar', attempt: 'scalar', limit: 'scalar', report: 'object', step: 'scalar',
    stopped: 'scalar',
  },
  reuse_search: { dest: 'scalar', note: 'scalar', results: 'array', searchedFiles: 'scalar' },
  rework_escalate: { goal: 'scalar', rung: 'any' },
  roles_balance: { balance: 'array', registry: 'array' },
  sandbox_plan: { argv: 'array', shell: 'scalar' },
  schedule_book: { booked: 'any', meeting: 'any', value: 'any' },
  schedule_due: { attend: 'array', forward: 'array' },
  schedule_forward: { forwarded: 'any', meeting: 'any', value: 'any' },
  schedule_hold: { held: 'any', meeting: 'any', value: 'any' },
  schedule_skip: { meeting: 'any', skipped: 'any', value: 'any' },
  schedule_status: { schedule: 'array' },
  seat_fire: { brief: 'any', fired: 'any', work: 'any' },
  seat_move: { committed: 'any' },
  staffing_plan: { shared: 'any', teams: 'any' },
  staffing_report: { idle: 'array', moves: 'array', unowned: 'array' },
  status: {
    agentTeams: 'scalar', claude: 'scalar', codex: 'scalar', cursor: 'scalar', dest: 'scalar',
    detectedLanguages: 'array', detectedServices: 'array', gitignoreOk: 'scalar',
    ignoreFile: 'scalar', kit: 'scalar', profile: 'scalar', sandboxDoc: 'scalar',
    thoughtsDirs: 'scalar',
  },
  story_check: { blocks: 'array', ok: 'scalar', problems: 'array', story: 'object' },
  story_graph: {
    critical: 'array', crossProject: 'array', levels: 'array', mermaid: 'scalar',
    patterns: 'object', problems: 'array', projects: 'array', ready: 'array', stories: 'scalar',
    warnings: 'array',
  },
  story_guidance: { applied: 'scalar', file: 'scalar', patterns: 'scalar', text: 'scalar' },
  story_link: { applied: 'scalar', changes: 'array', foreign: 'array' },
  story_new: { applied: 'scalar', dest: 'scalar', file: 'scalar', story: 'object' },
  story_parse: {
    baseline: 'any', change: 'any', dependsOn: 'array', files: 'array', hasNotVerified: 'scalar',
    hasWhy: 'scalar', id: 'scalar', neededBy: 'array', newBlocks: 'array', oldBlocks: 'array',
    project: 'scalar', relationNotes: 'array', sections: 'array', status: 'scalar',
    statusNote: 'scalar', title: 'scalar',
  },
  strictness_show: {
    guidance: 'object', levels: 'object', role: 'any', roles: 'object', scale: 'scalar',
  },
  symbol_find: { definitions: 'array', dest: 'scalar', name: 'scalar', usedBy: 'array' },
  tag_create: {
    applied: 'scalar', commit: 'scalar', dest: 'scalar', next: 'scalar', note: 'scalar',
    tag: 'scalar',
  },
  tag_history: { dest: 'scalar', head: 'scalar', nonSemverTags: 'array', releases: 'array' },
  tag_plan: { commands: 'array', commit: 'scalar', dest: 'scalar', next: 'scalar', notes: 'array' },
  tag_pr: { applied: 'scalar', commit: 'scalar', dest: 'scalar', note: 'scalar', tag: 'scalar' },
  team_board_open: { members: 'array', team: 'scalar' },
  team_item_add: { item: 'scalar' },
  team_item_move: { item: 'scalar', to: 'scalar' },
  team_item_signoff: { item: 'scalar', signedOff: 'scalar' },
  thread_open: { message: 'object', thread: 'scalar' },
  thread_reply: { message: 'object', thread: 'scalar' },
  version_check: { current: 'scalar', newer: 'scalar', notice: 'scalar' },
  word_outcome: { decision: 'scalar', outcome: 'scalar', state: 'object', word: 'scalar' },
  work_assign: { context: 'object', held: 'scalar', id: 'scalar' },
  work_budget: { budget: 'object', work: 'scalar' },
  work_comment: { message: 'object', thread: 'scalar' },
  work_decide: { report: 'any' },
  work_hours: { budget: 'any', logged: 'scalar', over: 'scalar', work: 'scalar' },
  work_reassign: { assigned: 'any', released: 'any' },
})

const defined = new Map()

/** Records the format a tool declares for itself (see defineTool). */
export function defineShape(name, shape) {
  defined.set(name, shape)
}

/** The declared result format of a tool, or undefined. */
export const shapeOf = name => OUTPUT_SHAPES[name] ?? defined.get(name)

/** The tools whose result is a list or plain text, and the key it is wrapped under. */
export const WRAPPED = Object.freeze({ list: 'items', text: 'text', other: 'value' })

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

const SCALARS = Object.freeze(['string', 'number', 'boolean'])

const KIND = Object.freeze({
  scalar: v => SCALARS.includes(typeof v),
  object: isRecord,
  array: v => Array.isArray(v),
})

/** The result as an object: a list, a text or a bare value is wrapped under one key. */
export function structured(value) {
  if (isRecord(value)) return value
  if (Array.isArray(value)) return { [WRAPPED.list]: value }
  return typeof value === 'string' ? { [WRAPPED.text]: value } : { [WRAPPED.other]: value }
}

/** The JSON Schema a tool's structured result follows. */
export function outputSchemaOf(name) {
  const shape = shapeOf(name)
  if (shape === undefined) return { type: 'object' }
  const kinds = type => (type === 'scalar' ? SCALARS : [type])
  const typed = ([key, type]) => [key, type === 'any' ? {} : { type: [...kinds(type), 'null'] }]
  return { type: 'object', properties: Object.fromEntries(Object.entries(shape).map(typed)) }
}

const article = type => (type === 'scalar' ? 'a string, a number or a boolean' : `an ${type}`)

/** The first key of a result that breaks the tool's format, as a sentence, or undefined. */
export function outputProblem(name, value) {
  const shape = shapeOf(name)
  if (shape === undefined || !isRecord(value)) return undefined
  const bad = Object.entries(shape).find(([key, type]) => {
    const held = value[key]
    return held !== undefined && held !== null && type !== 'any' && !KIND[type](held)
  })
  return bad === undefined ? undefined : `${name}: result ${bad[0]} must be ${article(bad[1])}`
}

/**
 * The result with a `formatWarning` beside it when it breaks the tool's agreed format. The tool
 * already ran, so the mismatch is reported to `log` and shown, never turned into an error.
 */
export function withFormatWarning(name, value, log) {
  const problem = outputProblem(name, value)
  if (problem === undefined) return value
  log(`devops-mcp: ${problem}`)
  const formatWarning = `the call ran; its result breaks the agreed format: ${problem}`
  return { ...value, formatWarning }
}

/** The keys of a result that its tool's format does not name; a tool with no format names none. */
export function unnamedKeys(name, value) {
  const shape = shapeOf(name)
  if (shape === undefined || !isRecord(value)) return []
  return Object.keys(value).filter(key => !Object.hasOwn(shape, key))
}
