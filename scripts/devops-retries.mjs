// A retry counter per step, with the limit set in the project's settings. At
// the limit the loop stops and reports. Counting is safe to repeat: the same
// step and attempt gives the same answer, and a success clears the step.
import path from 'node:path'

import { need } from './devops-store.mjs'

export const RETRIES_FILE = path.join('.devops', 'retries.json')
export const emptyRetries = () => ({ steps: {} })

const filled = text => typeof text === 'string' && text.trim() !== ''

/**
 * Counts one more attempt of `step`. Up to `limit` retries are allowed; the
 * attempt after that is refused and comes back with the report the loop shows.
 */
export function countRetry(state, { step, limit, at }) {
  need(filled(step), 'a retry names its step')
  need(Number.isInteger(limit) && limit >= 1, 'the retry limit is a whole number of at least 1')
  const attempt = (state.steps[step]?.attempts ?? 0) + 1
  const refused = attempt > limit
  const kept = refused ? limit : attempt
  const next = { steps: { ...state.steps, [step]: { attempts: kept, last: at } } }
  if (!refused) return { state: next, attempt, allowed: true }
  const report = { step, attempts: limit, limit, at,
    note: `${step} was tried ${limit} times; the loop stops until the cause is fixed` }
  return { state: next, attempt, allowed: false, report }
}

/** A step that worked starts from zero next time. */
export function clearRetries(state, { step }) {
  need(filled(step), 'a retry names its step')
  const { [step]: gone, ...rest } = state.steps
  return { steps: rest }
}
