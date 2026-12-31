// S-48: a tool declares its result format next to its code, with defineTool.
// One registry: a tool made any other way stops the server at start-up.
import { defineShape } from './output-shapes.mjs'

/** The declared format of a tool that returns an object with no keys, by design. */
export const NO_RESULT = Object.freeze({})

/** A closed object schema: these properties, the `required` ones, and no others. */
export const inputs = (properties, required) => ({
  type: 'object', properties, ...(required ? { required } : {}), additionalProperties: false,
})

const declared = new WeakSet()

/** A tool that names its result format in `output` (a key to kind map, or NO_RESULT). */
export function defineTool(tool) {
  const { name, output, run } = tool
  if (typeof name !== 'string' || typeof run !== 'function') {
    throw new TypeError(`a tool has a name and a run function: ${name}`)
  }
  if (output === null || typeof output !== 'object' || Array.isArray(output)) {
    throw new TypeError(`${name}: output names the result keys, or is NO_RESULT`)
  }
  declared.add(tool)
  return tool
}

/** Whether `tool` was made with defineTool. */
export const isDefined = tool => declared.has(tool)

/**
 * Checks the tool list is a registry (one tool per name) and that each tool is defined, then
 * records the format each declares. Returns the list.
 */
export function buildTools(tools) {
  const seen = new Set()
  for (const tool of tools) {
    if (seen.has(tool.name)) throw new Error(`two tools are named ${tool.name}`)
    seen.add(tool.name)
    if (!isDefined(tool)) throw new Error(`${tool.name} lists no output shape`)
    defineShape(tool.name, tool.output)
  }
  return tools
}
