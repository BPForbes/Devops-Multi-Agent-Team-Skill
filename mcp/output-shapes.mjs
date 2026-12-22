/**
 * S-48: the result format of each MCP tool. For a tool whose result is an
 * object, the keys it returns and the kind of each: `scalar` (a string, a
 * number or a boolean), `object`, `array`, or `any` where a key holds more
 * than one kind. A key may be absent or null. A tool that is not listed
 * returns an object with no named keys.
 */
export const OUTPUT_SHAPES = Object.freeze({
  add_language: {
    applied: 'scalar', file: 'scalar', ok: 'scalar', problems: 'array', replaced: 'scalar',
  },
  allocation_plan: {
    parallel: 'object', task: 'scalar', teams: 'array', totals: 'object',
  },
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
  board_add_goal: {
  },
  board_move_goal: {
  },
  board_spin_up: {
    meetings: 'array', setup: 'array', sprint: 'scalar',
  },
  boundaries_check: {
    coverage: 'object', dest: 'scalar', rules: 'scalar', scope: 'scalar', violations: 'array',
  },
  board_stories: {
    awaiting_review: 'array', held: 'array', notices: 'array', sent_back: 'array',
    needs_epic: 'array', stories: 'array',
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
  budget_suggest: {
    amount: 'scalar', cold: 'scalar', confidence: 'scalar', high: 'scalar', likely: 'scalar',
    low: 'scalar', percent: 'scalar', points: 'scalar', ticks: 'scalar', unit: 'scalar',
  },
  catalog_decide: {
    context: 'object', id: 'scalar', state: 'scalar',
  },
  catalog_finalize: {
    alreadyFinal: 'scalar', files: 'array', goal: 'scalar', mapReuse: 'object',
    modules: 'object', notified: 'object',
  },
  catalog_index: {
    generatedAt: 'scalar', index: 'object',
  },
  catalog_pull: {
    entry: 'object',
  },
  catalog_release: {
    changed: 'scalar', mapReuse: 'object', mapSaved: 'scalar', newHash: 'scalar',
    notified: 'array', oldHash: 'scalar',
  },
  catalog_request: {
    granted: 'scalar', request: 'scalar',
  },
  cleanup_brief: {
    constraints: 'array', defaultedGoals: 'scalar', defaults: 'object', dest: 'scalar',
    generic: 'scalar', goals: 'array', notScanned: 'array', scope: 'object',
    statement: 'scalar', thresholds: 'object', unrecognized: 'array',
  },
  cleanup_scan: {
    candidateCount: 'scalar', candidates: 'array', compare: 'object', dest: 'scalar',
    goals: 'array', note: 'scalar', scope: 'object', snapshot: 'object', summary: 'object',
    thresholds: 'object', unsupportedLanguages: 'object',
  },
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
  closure_show: {
    level: 'scalar', levels: 'object',
  },
  comment_audit: {
    blocking: 'scalar', codeLinesAdded: 'scalar', commentLinesAdded: 'scalar', dest: 'scalar',
    docLinesAdded: 'scalar', findings: 'array', nonBlocking: 'scalar', source: 'scalar',
  },
  config_get: {
    dest: 'scalar', language: 'any', path: 'scalar', source: 'scalar', value: 'scalar',
  },
  config_set: {
    changed: 'scalar', dest: 'scalar', file: 'scalar', now: 'scalar', op: 'scalar',
    path: 'scalar', problems: 'array', was: 'scalar', written: 'scalar',
  },
  deadlock_forward: {
  },
  deadlock_raise: {
    id: 'scalar',
  },
  deadlock_resolve: {
  },
  deadlock_scan: {
    reworkLimit: 'scalar', stalled: 'array',
  },
  detect_project: {
    agentTeams: 'scalar', claude: 'scalar', codex: 'scalar', cursor: 'scalar',
    dest: 'scalar', detectedLanguages: 'array', detectedServices: 'array',
    gitignoreOk: 'scalar', ignoreFile: 'scalar', kit: 'scalar', languages: 'array',
    profile: 'scalar', recommendedPackages: 'array', sandboxDoc: 'scalar', services: 'array',
    thoughtsDirs: 'scalar',
  },
  duty_run: {
    assigned: 'array', idle: 'array', lent: 'object', line: 'scalar', plan: 'array',
    registry: 'array', roles: 'array', temporary: 'array',
  },
  ensure_gitignore: {
    applied: 'scalar', commands: 'array', created: 'array', dest: 'scalar', replaced: 'array',
    same: 'array', shareConfig: 'scalar', skipped: 'array', warnings: 'array',
  },
  get_language: {
    comments: 'object', detect: 'object', docs: 'object', id: 'scalar', interactsWith: 'array',
    layers: 'array', name: 'scalar', sandboxImage: 'scalar', security: 'object',
    toolchain: 'object', validate: 'array',
  },
  ghas_plan: {
    applied: 'scalar', codeqlLanguages: 'array', dest: 'scalar', ecosystems: 'array',
    files: 'array', humanOnly: 'scalar', requiredChecks: 'array', warnings: 'array',
  },
  goal_concern: {
    concerns: 'object', goal: 'scalar',
  },
  goal_done: {
    id: 'scalar',
  },
  goal_merge: {
  },
  goal_scan: {
  },
  goal_status: {
    goal: 'scalar', status: 'scalar',
  },
  goal_trail: {
    files: 'array', final: 'scalar', finalBy: 'scalar', finalized: 'object', goal: 'scalar',
    steps: 'array',
  },
  goal_vision: {
    goal: 'scalar', notes: 'scalar',
  },
  handoff_lead_decide: {
  },
  handoff_route: {
  },
  handoff_send: {
    id: 'scalar',
  },
  install_devops_team: {
    candidates: 'array', commands: 'array', created: 'array', dest: 'scalar', dryRun: 'scalar',
    kit: 'object', languages: 'array', replaced: 'array', same: 'array', services: 'array',
    shareConfig: 'scalar', skipped: 'array', warnings: 'array',
  },
  loop_advance: {
    action: 'scalar', busy: 'array', idle: 'array', reason: 'scalar',
  },
  loop_report_sign: {
    next: 'object', signed: 'scalar',
  },
  loop_status: {
    ba: 'scalar', deferred: 'array', limit: 'any', next: 'object', pause: 'any',
    reports: 'object', reworkLimit: 'scalar', sprints: 'array', started: 'scalar',
    state: 'scalar', team: 'object', waivers: 'object',
  },
  meeting_brief: {
    done: 'array', f: 'object', far_from_estimate: 'array', items: 'array', kind: 'scalar',
    measured: 'object', oversized: 'array', record: 'object', shared: 'array', sprint: 'scalar',
    team: 'scalar', velocity: 'any',
  },
  meeting_hold: {
    clockMeeting: 'scalar', meeting: 'scalar', note: 'scalar', retried: 'scalar',
  },
  meeting_schedule: {
    id: 'scalar',
  },
  memory_feedback_add: {
    entry: 'object',
  },
  memory_feedback_list: {
    entries: 'array', flags: 'array', rejected: 'array',
  },
  memory_learned_list: {
    learned: 'array',
  },
  memory_override_record: {
    entry: 'object', rejected: 'object',
  },
  mindmap_build: {
    counts: 'object', dest: 'scalar', overview: 'scalar', reuse: 'object', saved: 'array',
    summary: 'scalar',
  },
  mindmap_note: {
    action: 'scalar', applied: 'scalar', dest: 'scalar', file: 'scalar', key: 'scalar',
    node: 'scalar', section: 'scalar',
  },
  mindmap_overview: {
    dest: 'scalar', overview: 'scalar', source: 'scalar',
  },
  mindmap_query: {
    callees: 'array', callers: 'array', definitions: 'array', dest: 'scalar', source: 'scalar',
    symbol: 'scalar',
  },
  mindmap_status: {
    added: 'array', changed: 'array', dest: 'scalar', generatedAt: 'scalar',
    modulesTouched: 'array', next: 'scalar', removed: 'array', saved: 'scalar',
    stale: 'scalar',
  },
  mindmap_tree: {
    dest: 'scalar', links: 'object', node: 'object', path: 'array', source: 'scalar',
    text: 'scalar', tree: 'object',
  },
  module_map: {
    dest: 'scalar', edges: 'array', mermaid: 'scalar', modules: 'array', note: 'scalar',
    truncated: 'scalar',
  },
  needs_attention: {
    attention: 'array', catalogRequests: 'array', ok: 'scalar', team: 'scalar',
  },
  packages_report: {
    recommendations: 'array', tiers: 'object',
  },
  project_map: {
    budget: 'scalar', dest: 'scalar', files: 'array', focus: 'array', methods: 'array',
    note: 'scalar', text: 'scalar', tokens: 'scalar', truncated: 'scalar',
  },
  reuse_search: {
    dest: 'scalar', note: 'scalar', results: 'array', searchedFiles: 'scalar',
  },
  sandbox_plan: {
    argv: 'array', shell: 'scalar',
  },
  schedule_due: {
    attend: 'array', forward: 'array',
  },
  schedule_status: {
    schedule: 'array',
  },
  status: {
    agentTeams: 'scalar', claude: 'scalar', codex: 'scalar', cursor: 'scalar',
    dest: 'scalar', detectedLanguages: 'array', detectedServices: 'array',
    gitignoreOk: 'scalar', ignoreFile: 'scalar', kit: 'scalar', profile: 'scalar',
    sandboxDoc: 'scalar', thoughtsDirs: 'scalar',
  },
  story_check: {
    blocks: 'array', ok: 'scalar', problems: 'array', story: 'object',
  },
  story_graph: {
    critical: 'array', crossProject: 'array', levels: 'array', mermaid: 'scalar',
    patterns: 'object', problems: 'array', projects: 'array', ready: 'array', stories: 'scalar',
    warnings: 'array',
  },
  story_guidance: {
    applied: 'scalar', file: 'scalar', patterns: 'scalar', text: 'scalar',
  },
  story_link: {
    applied: 'scalar', changes: 'array', foreign: 'array',
  },
  story_new: {
    applied: 'scalar', dest: 'scalar', file: 'scalar', story: 'object',
  },
  story_parse: {
    baseline: 'any', change: 'any', dependsOn: 'array', files: 'array',
    hasNotVerified: 'scalar', hasWhy: 'scalar', id: 'scalar', neededBy: 'array',
    newBlocks: 'array', oldBlocks: 'array', project: 'scalar', relationNotes: 'array',
    sections: 'array', status: 'scalar', statusNote: 'scalar', title: 'scalar',
  },
  symbol_find: {
    definitions: 'array', dest: 'scalar', name: 'scalar', usedBy: 'array',
  },
  team_board_open: {
    members: 'array', team: 'scalar',
  },
  team_item_add: {
    item: 'scalar',
  },
  team_item_move: {
    item: 'scalar', to: 'scalar',
  },
  team_item_signoff: {
    item: 'scalar', signedOff: 'scalar',
  },
  thread_open: {
    message: 'object', thread: 'scalar',
  },
  thread_reply: {
    message: 'object', thread: 'scalar',
  },
  thread_resolve: {
  },
  word_outcome: {
    decision: 'scalar', outcome: 'scalar', state: 'object', word: 'scalar',
  },
  work_accept: {
  },
  work_assign: {
    context: 'object', held: 'scalar', id: 'scalar',
  },
  work_budget: {
    budget: 'object', work: 'scalar',
  },
  work_comment: {
    message: 'object', thread: 'scalar',
  },
  work_complete: {
  },
  work_hours: {
    budget: 'any', logged: 'scalar', over: 'scalar', work: 'scalar',
  },
})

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
  const shape = OUTPUT_SHAPES[name]
  if (shape === undefined) return { type: 'object' }
  const kinds = type => (type === 'scalar' ? SCALARS : [type])
  const typed = ([key, type]) => [key, type === 'any' ? {} : { type: [...kinds(type), 'null'] }]
  return { type: 'object', properties: Object.fromEntries(Object.entries(shape).map(typed)) }
}

const article = type => (type === 'scalar' ? 'a string, a number or a boolean' : `an ${type}`)

/** The first key of a result that breaks the tool's format, as a sentence, or undefined. */
export function outputProblem(name, value) {
  const shape = OUTPUT_SHAPES[name]
  if (shape === undefined || !isRecord(value)) return undefined
  const bad = Object.entries(shape).find(([key, type]) => {
    const held = value[key]
    return held !== undefined && held !== null && type !== 'any' && !KIND[type](held)
  })
  return bad === undefined ? undefined : `${name}: result ${bad[0]} must be ${article(bad[1])}`
}
