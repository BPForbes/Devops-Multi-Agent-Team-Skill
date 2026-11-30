/** A resolve hook that fails for ajv, as if node_modules were not installed. */
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('ajv')) throw new Error(`Cannot find package '${specifier}'`)
  return next(specifier, context)
}
