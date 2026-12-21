import fs from 'node:fs'

import { teamSeats } from './devops-board.mjs'

const SCHEMA_PATH = new URL('../docs/schemas/envelopes.schema.json', import.meta.url)

const KIND_SHAPE = /^[a-z]+\.[a-z.-]+$/
const ID_SHAPE = /^[a-z]+-[0-9a-f]{6}$/
const ENVELOPE_VERSION = 1

const Ajv2020 = await import('ajv/dist/2020.js').then(mod => mod.default, () => null)
const addFormats = await import('ajv-formats').then(mod => mod.default, () => null)

let compiled

function schema() {
  return JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'))
}

function validator() {
  if (compiled !== undefined) return compiled
  if (Ajv2020 === null || addFormats === null) return null
  const ajv = new Ajv2020({ allErrors: true, strict: true })
  addFormats(ajv)
  compiled = ajv.compile(schema())
  return compiled
}

function headerErrors(envelope) {
  const errors = []
  if (envelope?.v !== ENVELOPE_VERSION) errors.push('/v must be 1')
  if (!envelopeKinds().includes(envelope?.kind)) errors.push('/kind is not an envelope kind')
  if (!ID_SHAPE.test(envelope?.id ?? '')) errors.push('/id is not an envelope id')
  return errors
}

function schemaErrors(envelope) {
  const check = validator()
  if (check === null) return headerErrors(envelope)
  if (check(envelope) === true) return []
  return (check.errors ?? []).map(e => `${e.instancePath || '/'} ${e.message}`)
}

function seatSet(bound, team) {
  if (bound.seats !== undefined) return new Set(bound.seats)
  if (bound.board !== undefined && team !== undefined) return teamSeats(bound.board, team)
  return undefined
}

function bindingErrors(envelope, bound) {
  if (bound === undefined) return []
  const agent = envelope.from?.agent
  const team = envelope.from?.team
  if (typeof agent !== 'string') return []
  const errors = []
  if (typeof team !== 'string') errors.push('/from needs agent and team')
  const seats = seatSet(bound, team)
  if (seats !== undefined && typeof team === 'string' && !seats.has(agent)) {
    errors.push(`/from/agent ${agent} is not a seat of ${team}`)
  }
  if (bound.lead !== undefined && agent !== bound.lead) {
    errors.push(`/from/agent ${agent} is not the lead ${bound.lead}`)
  }
  return errors
}

/** Returns { ok, errors }. Unknown kinds, unknown versions and bad ids are refused. */
export function validateEnvelope(envelope, bound) {
  const errors = schemaErrors(envelope)
  if (errors.length > 0) return { ok: false, errors }
  const extra = bindingErrors(envelope, bound)
  return { ok: extra.length === 0, errors: extra }
}

/** The envelope kinds the schema accepts, from its own definitions. */
export function envelopeKinds() {
  const kinds = new Set()
  const walk = node => {
    if (Array.isArray(node)) node.forEach(walk)
    else if (node && typeof node === 'object') {
      const kind = node.const
      if (typeof kind === 'string' && KIND_SHAPE.test(kind)) kinds.add(kind)
      Object.values(node).forEach(walk)
    }
  }
  walk(schema().$defs)
  return [...kinds].sort()
}
