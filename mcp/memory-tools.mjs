// The memory_* MCP tools: read and add feedback, read learned entries,
// record an override.
import {
  CAUSES, OUTCOMES, SOURCES, TEXT_LIMITS, flagsOf, listFeedback, listLearned, recordFeedback,
  recordHandoff, recordOverride, rejectedFor,
} from '../scripts/devops-memory-log.mjs'
import { reindexPaths } from '../scripts/devops-memory-index.mjs'
import { defineTool } from './define-tool.mjs'

const { short: SHORT, line: LINE, finding: FINDING, reason: REASON } = TEXT_LIMITS
const MAX_LIST = 200
const line = max => ({ type: 'string', maxLength: max })
const SEAT_SOURCES = SOURCES.filter(source => source !== 'human')
const SEAT_OUTCOMES = OUTCOMES.filter(outcome => outcome !== 'override')

const ENTRY_FIELDS = ['source', 'outcome', 'rule', 'finding', 'file', 'cause', 'reason', 'ref']

/** The fields of a feedback or override call that go into the entry as they are. */
const pick = (args, keys) => Object.fromEntries(keys.filter(k => args[k] !== undefined)
  .map(k => [k, args[k]]))

/** The four tools; `projectDir` resolves the folder and `seatCaller` names who is calling. */
export function memoryTools({ dest, projectDir, seatCaller }) {
  const read = { readOnlyHint: true, destructiveHint: false }
  const write = { readOnlyHint: false, destructiveHint: false }
  return [
    defineTool({
      name: 'memory_feedback_add',
      output: { entry: 'object' },
      description: [
        'Record one piece of feedback in the project\'s feedback log (.devops/memory/):',
        'what a reviewer, QA, security, lint or CI said about a change, and how it ended.',
        'The person\'s overrides go through memory_override_record. Set falsePositive when',
        'you report that a lint rule fired wrongly; the person is told when it repeats.',
      ].join(' '),
      inputSchema: {
        type: 'object',
        properties: {
          dest, source: { enum: SEAT_SOURCES }, outcome: { enum: SEAT_OUTCOMES },
          rule: line(SHORT), finding: line(FINDING), file: line(FINDING), cause: { enum: CAUSES },
          reason: line(REASON), ref: line(LINE), falsePositive: { type: 'boolean' },
        },
        required: ['source', 'outcome'],
        additionalProperties: false,
      },
      annotations: write,
      run: args => recordFeedback(projectDir(args), {
        ...pick(args, ENTRY_FIELDS),
        falsePositive: args.falsePositive, who: seatCaller(),
      }),
    }),
    defineTool({
      name: 'memory_feedback_list',
      output: { entries: 'array', flags: 'array', rejected: 'array' },
      description: [
        'Read the project\'s feedback log, newest first, with the false-positive flags standing',
        'and, when `case` is named, the approaches the person rejected for that case.',
      ].join(' '),
      inputSchema: {
        type: 'object',
        properties: {
          dest, source: { enum: SOURCES }, rule: line(SHORT), file: line(FINDING),
          case: line(SHORT),
          limit: { type: 'integer', minimum: 1, maximum: MAX_LIST },
        },
        additionalProperties: false,
      },
      annotations: read,
      run: args => ({
        entries: listFeedback(projectDir(args), pick(args, ['source', 'rule', 'file', 'limit'])),
        flags: flagsOf(projectDir(args)),
        rejected: args.case === undefined ? [] : rejectedFor(projectDir(args), args.case),
      }),
    }),
    defineTool({
      name: 'memory_learned_list',
      output: { learned: 'array' },
      description: [
        'Read what the project learned from real pushes: each entry names its commit, seat and',
        'date and the command that removes it.',
      ].join(' '),
      inputSchema: {
        type: 'object',
        properties: { dest, limit: { type: 'integer', minimum: 1, maximum: MAX_LIST } },
        additionalProperties: false,
      },
      annotations: read,
      run: args => ({ learned: listLearned(projectDir(args), pick(args, ['limit'])) }),
    }),
    defineTool({
      name: 'memory_override_record',
      output: { entry: 'object', rejected: 'object' },
      description: [
        'Record that the person overrode a seat\'s decision, with the reason they gave, and follow',
        'it without reopening it. `approach` stores the approach they rejected for this `case`',
        'so it is not proposed again. A seat\'s report is marked as not typed by the person.',
      ].join(' '),
      inputSchema: {
        type: 'object',
        properties: {
          dest, reason: { type: 'string', minLength: 1, maxLength: REASON }, case: line(SHORT),
          of: { enum: SEAT_SOURCES }, rule: line(SHORT), file: line(FINDING),
          approach: line(FINDING),
        },
        required: ['reason'],
        additionalProperties: false,
      },
      annotations: write,
      run: args => recordOverride(projectDir(args), {
        ...pick(args, ['reason', 'case', 'of', 'rule', 'file', 'approach']), who: seatCaller(),
        attested: false,
      }),
    }),
  ]
}

/** After a handoff is sent: its verdict goes in the feedback log and its files are re-indexed. */
export function afterHandoff(dir, payload) {
  try {
    recordHandoff(dir, payload)
    const files = payload?.review?.files
    if (Array.isArray(files)) void reindexPaths(dir, files)
  } catch {
    // Memory never stands in the way of a handoff.
  }
}
