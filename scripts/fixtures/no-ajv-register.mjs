// Run a process as the plugin copy runs: `ajv` cannot be resolved.
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('ajv')) throw new Error(`Cannot find package '${specifier}'`)
    return next(specifier, context)
  },
})
