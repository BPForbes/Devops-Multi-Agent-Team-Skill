// The item pipeline, in order: research, coder, review, QA, security,
// BA, orchestrating, human.
import fs from 'node:fs'

import { need, returnToCoder, sendHandoff } from './devops-board.mjs'
import { HANDOFF_KINDS, makeHandoff, validateHandoff } from './devops-handoff.mjs'

const SCHEMA_PATH = new URL('../docs/schemas/envelopes.schema.json', import.meta.url)

/** Stages the schema accepts. An unknown stage is refused by this enum. */
export function pipelineStages() {
  const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'))
  return schema.$defs.pipelineStage.enum
}

export const PIPELINE = Object.freeze(pipelineStages())

/** Refuses a stage the schema does not list. */
export function assertStage(stage) {
  need(pipelineStages().includes(stage), `unknown stage: ${stage}`)
  return stage
}

const PASS_OF = Object.freeze({
  research: 'research-to-coder',
  coder: 'coder-to-review',
  review: 'review-to-qa',
  qa: 'qa-to-security',
  security: 'security-signoff',
  ba: 'ba-signoff',
  human: 'human-signoff',
})

const SEND_OF = Object.freeze({
  review: 'review-send-back',
  qa: 'triage',
  security: 'security-send-back',
  ba: 'ba-send-back',
  human: 'human-send-back',
  coder: 'research-send-back',
})

/** A stage pass: a validated Handoff that carries artifacts. */
export function passStage(board, { stage, payload, caller, at, mint, host }) {
  assertStage(stage)
  const kind = PASS_OF[stage]
  need(kind !== undefined, `${stage} has no pass hand-off`)
  need(payload.kind === kind, `${stage} passes with ${kind}`)
  const check = validateHandoff(payload)
  need(check.ok, check.errors.join('; '))
  return sendHandoff(board, { payload, caller, at, mint, host })
}

/**
 * A send-back from `stage` to the Coder. Names the failed point, carries
 * reason and blame, and voids signatures after `stage`.
 */
export function sendBack(board, {
  stage, point, payload, caller, at, mint, host,
}) {
  assertStage(stage)
  need(point, 'name the failed point')
  const kind = SEND_OF[stage]
  need(kind !== undefined, `${stage} has no send-back`)
  need(payload.kind === kind, `${stage} sends back with ${kind}`)
  need(String(payload.reason ?? '').includes(point) || payload.criterion === point,
    'name the failed point')
  const check = validateHandoff(payload)
  need(check.ok, check.errors.join('; '))
  const sent = sendHandoff(board, { payload, caller, at, mint, host })
  return sent
}

/** True when the human approved the item. */
export const isSigned = item => item.stage === 'human' && item.humanApproved === true

export { HANDOFF_KINDS, makeHandoff, returnToCoder }
