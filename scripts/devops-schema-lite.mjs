// The size and shape limits of a tool's input schema, checked without ajv:
// type, maxItems, maxLength, required and additionalProperties, walked through
// properties and items. The plugin copy has no ajv, and an unbounded array or
// text must be refused either way. Anything else in a schema is ajv's to
// check.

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
  if (typeof value === 'string' && value.length > (schema.maxLength ?? Infinity)) {
    return `${where} is longer than ${schema.maxLength} characters`
  }
  if (Array.isArray(value) && value.length > (schema.maxItems ?? Infinity)) {
    return `${where} has more than ${schema.maxItems} items`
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

/** The first problem anywhere under `value`, or undefined. */
function problemOf(schema, value, where) {
  if (schema === null || typeof schema !== 'object') return undefined
  const own = kindProblem(schema, value, where) ?? sizeProblem(schema, value, where)
  if (own !== undefined) return own
  if (KIND_OF.object(value)) {
    const keys = keyProblem(schema, value, where)
    if (keys !== undefined) return keys
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      const found = value[key] === undefined ? undefined : problemOf(sub, value[key], key)
      if (found !== undefined) return found
    }
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    for (const [at, item] of value.entries()) {
      const found = problemOf(schema.items, item, `${where}[${at}]`)
      if (found !== undefined) return found
    }
  }
  return undefined
}

/** Throws, naming the tool and the first problem, when `args` break the schema's limits. */
export function checkShape(schema, args, tool) {
  const problem = problemOf(schema, args, 'arguments')
  if (problem !== undefined) throw new Error(`${tool}: ${problem}`)
}
