const KIND_OF = Object.freeze({
  object: v => v !== null && typeof v === 'object' && !Array.isArray(v),
  array: v => Array.isArray(v),
  string: v => typeof v === 'string',
  number: v => typeof v === 'number' && Number.isFinite(v),
  integer: v => Number.isInteger(v),
  boolean: v => typeof v === 'boolean',
})

/** The first problem with `value` against the type of `schema`, or undefined. */
function kindProblem(schema, value, where) {
  const check = KIND_OF[schema.type]
  return check === undefined || check(value) ? undefined : `${where} must be ${schema.type}`
}

/** The first size problem of a string or array, or undefined. */
function sizeProblem(schema, value, where) {
  if (typeof value === 'string' && [...value].length > (schema.maxLength ?? Infinity)) {
    return `${where} is longer than ${schema.maxLength} characters`
  }
  if (Array.isArray(value) && value.length > (schema.maxItems ?? Infinity)) {
    return `${where} has more than ${schema.maxItems} items`
  }
  return undefined
}

/** The first enum, pattern or minimum problem, which only a strict check looks for. */
function valueProblem(schema, value, where) {
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    return `${where} must be one of: ${schema.enum.join(', ')}`
  }
  const pattern = typeof value === 'string' && schema.pattern !== undefined
  if (pattern && !new RegExp(schema.pattern, 'u').test(value)) {
    return `${where} does not match ${schema.pattern}`
  }
  if (typeof value === 'number' && value < (schema.minimum ?? -Infinity)) {
    return `${where} is below ${schema.minimum}`
  }
  return undefined
}

/** The first problem with an object's keys, or undefined. */
function keyProblem(schema, value, where) {
  for (const key of schema.required ?? []) {
    if (value[key] === undefined) return `${where} needs ${key}`
  }
  if (schema.additionalProperties !== false) return undefined
  const known = Object.keys(schema.properties ?? {})
  const extra = Object.keys(value).find(key => !known.includes(key))
  return extra === undefined ? undefined : `${where} has an unknown property: ${extra}`
}

const LENIENT = Object.freeze([kindProblem, sizeProblem])
const STRICT = Object.freeze([...LENIENT, valueProblem])

/** The first problem anywhere under `value` by the given checks, or undefined. */
function problemOf(schema, value, where, checks) {
  if (schema === null || typeof schema !== 'object') return undefined
  const own = checks.map(check => check(schema, value, where)).find(Boolean)
  if (own !== undefined) return own
  if (KIND_OF.object(value)) {
    const keys = keyProblem(schema, value, where)
    if (keys !== undefined) return keys
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      const found = value[key] === undefined ? undefined : problemOf(sub, value[key], key, checks)
      if (found !== undefined) return found
    }
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    for (const [at, item] of value.entries()) {
      const found = problemOf(schema.items, item, `${where}[${at}]`, checks)
      if (found !== undefined) return found
    }
  }
  return undefined
}

/**
 * Throws, naming the tool and the first problem, when `args` break the schema's limits.
 * `strict` also checks enum, pattern and minimum; tool input stays lenient on those.
 */
export function checkShape(schema, args, tool, { strict = false } = {}) {
  const problem = problemOf(schema, args, 'arguments', strict ? STRICT : LENIENT)
  if (problem !== undefined) throw new Error(`${tool}: ${problem}`)
}
