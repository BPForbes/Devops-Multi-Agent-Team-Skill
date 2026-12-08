// Run a process as the plugin copy runs: `ajv` cannot be resolved.
import { register } from 'node:module'

register(new URL('./no-ajv-hooks.mjs', import.meta.url))
