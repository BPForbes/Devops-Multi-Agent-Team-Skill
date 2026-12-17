/**
 * S-48: the result format of each MCP tool. For a tool whose result is an
 * object, the keys it returns and the kind of each: `scalar` (a string, a
 * number or a boolean), `object`, `array`, or `any` where a key holds more
 * than one kind. A key may be absent or null. A tool made with defineTool
 * declares its own format instead.
 */
export const OUTPUT_SHAPES = Object.freeze({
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
