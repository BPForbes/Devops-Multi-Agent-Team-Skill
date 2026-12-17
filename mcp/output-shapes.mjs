/**
 * S-48: the result format of each MCP tool. For a tool whose result is an
 * object, the keys it returns and the kind of each: `scalar` (a string, a
 * number or a boolean), `object`, `array`, or `any` where a key holds more
 * than one kind. A key may be absent or null. A tool declares its
 * own format with defineTool.
 */
const defined = new Map()

/** Records the format a tool declares for itself (see defineTool). */
export function defineShape(name, shape) {
  defined.set(name, shape)
}

/** The declared result format of a tool, or undefined. */
export const shapeOf = name => defined.get(name)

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
