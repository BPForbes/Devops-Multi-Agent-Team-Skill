import fs from 'node:fs'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'

import { teamSeats } from './devops-board.mjs'

const SCHEMA_PATH = new URL('../docs/schemas/envelopes.schema.json', import.meta.url)

const KIND_SHAPE = /^[a-z]+\.[a-z.-]+$/

let compiled

function validator() {
  if (compiled === undefined) {
    const ajv = new Ajv2020({ allErrors: true, strict: true })
    addFormats(ajv)
    compiled = ajv.compile(JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8')))
  }
  return compiled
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
  const check = validator()
  const schemaOk = check(envelope) === true
  const errors = schemaOk ? [] : (check.errors ?? [])
    .map(e => `${e.instancePath || '/'} ${e.message}`)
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
  walk(JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8')).$defs)
  return [...kinds].sort()
}
