// Stories on the board (S-32 to S-39): pure rules over `board.stories`.
import crypto from 'node:crypto'

import { mintId, need } from './devops-board.mjs'
import {
  checkRange, closedItems, pert, phi, rangeMultipliers, rangeOf,
} from './math-engine/index.mjs'
import { isGoalId, isItemId } from './devops-ids.mjs'

/** The levels estimates roll up through, lowest first. */
export const STORY_LEVELS = Object.freeze(['task', 'story', 'epic', 'project'])
/** A real story came from an outside service; a virtual one was made here. */
export const STORY_KINDS = Object.freeze(['real', 'virtual'])
/** When a virtual story needs a real counterpart, by the `stories` strictness band. */
export const COUNTERPART_RULES = Object.freeze({
  low: 'none', mid: 'before-review', high: 'before-work', max: 'before-work',
})
/** The points a counterpart costs, as a low, likely, high range. */
export const COUNTERPART_POINTS = Object.freeze({ low: 0.5, likely: 1, high: 2 })
const HOURS_PER_POINT = 2
const HASH_CHARS = 12
const ROUND = 100

const storiesOf = board => board.stories ?? {}
const roundTo = value => Math.round(value * ROUND) / ROUND
const textHash = text => crypto.createHash('sha256').update(String(text ?? '')).digest('hex')
  .slice(0, HASH_CHARS)

function checkIssue(issue) {
  need(typeof issue?.service === 'string' && issue.service.trim() !== '',
    'an issue names its service, for example github')
  need(/^[A-Za-z0-9#._/-]{1,64}$/.test(String(issue.id ?? '')),
    'an issue has an external id of letters, digits and # . _ / -')
}

const issueKey = issue => `${issue.service.trim().toLowerCase()}:${issue.id}`

/** The board entry a real issue is already linked to, or undefined. */
export function storyOfIssue(board, issue) {
  return Object.values(storiesOf(board))
    .find(story => story.issue !== null && issueKey(story.issue) === issueKey(issue))
}

function checkParent(stories, level, parent) {
  if (parent === null) return
  need(isItemId(parent) && stories[parent] !== undefined, `unknown parent story: ${parent}`)
  const above = STORY_LEVELS.indexOf(stories[parent].level) > STORY_LEVELS.indexOf(level)
  need(above, `a ${level} cannot sit under a ${stories[parent].level}`)
}

/** The client's ruling: every story sits under an epic. */
const HOW_EPIC = 'a story needs an epic: give `parent`, the item hash of an epic '
  + '(enter one with board_story_enter and level "epic")'

const lacksEpic = (stories, { level, parent }) => level === 'story'
  && stories[parent]?.level !== 'epic'

function criteriaOf(list) {
  need(Array.isArray(list) && list.every(c => typeof c === 'string' && c.trim() !== ''),
    'acceptance criteria are a list of non-empty text')
  return list.map(text => ({ text: text.trim(), check: null }))
}

/** The stored estimate: the range given, one from the board's multipliers, or null. */
function estimateOf(board, estimate) {
  if (estimate === undefined || estimate === null) return null
  checkRange(estimate)
  const { low, likely, high, cold } = rangeOf(estimate, rangeMultipliers(closedItems(board)))
  return { low, likely, high, cold }
}

function storedIssue(issue, at) {
  if (issue === null) return null
  checkIssue(issue)
  return {
    service: issue.service.trim().toLowerCase(), id: String(issue.id),
    status: issue.status ?? 'open', text: textHash(issue.text), linked: at,
  }
}

function checkEntry(stories, { title, level, parent, goal, kind }) {
  need(String(title ?? '').trim() !== '', 'a story needs a title')
  need(STORY_LEVELS.includes(level), `story levels: ${STORY_LEVELS.join(', ')}`)
  need(STORY_KINDS.includes(kind), `story kinds: ${STORY_KINDS.join(', ')}`)
  need(goal === null || isGoalId(goal), `not a goal hash: ${goal}`)
  checkParent(stories, level, parent)
  need(!lacksEpic(stories, { level, parent }), HOW_EPIC)
}

/**
 * Enters one story: the board mints its `item-<6 hex>`. `rule` is the
 * counterpart rule in force (COUNTERPART_RULES), stored on the entry.
 */
export function enterStory(board, entry) {
  const {
    by, title, level = 'story', parent = null, goal = null, kind = 'virtual', issue = null,
    criteria = [], estimate, rule = 'none', at, mint,
  } = entry
  const next = structuredClone(board)
  next.stories = { ...storiesOf(next) }
  checkEntry(next.stories, { title, level, parent, goal, kind })
  need(kind !== 'real' || issue !== null, 'a real story names the issue it came from')
  need(issue === null || storyOfIssue(next, issue) === undefined,
    'that issue is already linked to a story')
  const id = mintId('item', next.stories, mint)
  next.stories[id] = {
    id, title: title.trim(), level, parent, goal, kind, issue: storedIssue(issue, at),
    counterpart: rule, criteria: criteriaOf(criteria), estimate: estimateOf(board, estimate),
    resources: [], notices: [], entered: { by, at },
  }
  return { id, board: next }
}

/** Whether a virtual story still lacks the real counterpart its rule asks for. */
const lacksCounterpart = story => story.kind === 'virtual' && story.issue === null
  && story.counterpart !== 'none'

const failed = story => story.criteria.filter(c => c.check?.ok === false)
const allPassed = story => story.criteria.length > 0
  && story.criteria.every(c => c.check?.ok === true)

/**
 * Where a story stands: `held` while it waits for a counterpart (before work
 * at the strict rule, before review at the standard one), `sent_back` with a
 * failed criterion, `ready_for_review` once QA passed every criterion, else
 * `entered`.
 */
export function storyState(story) {
  const lacks = lacksCounterpart(story)
  if (lacks && story.counterpart === 'before-work') return 'held'
  if (failed(story).length > 0) return 'sent_back'
  if (!allPassed(story)) return 'entered'
  return lacks ? 'held' : 'ready_for_review'
}

function changed(board, id, change) {
  need(isItemId(id) && storiesOf(board)[id] !== undefined, `unknown story: ${id}`)
  const next = structuredClone(board)
  change(next.stories[id])
  return next
}

/** Links a story to its real issue: the item hash and the external id are stored together. */
export function linkIssue(board, { id, issue, by, at }) {
  checkIssue(issue)
  const other = storyOfIssue(board, issue)
  need(other === undefined || other.id === id, `that issue is already linked to ${other?.id}`)
  return changed(board, id, story => {
    story.issue = { ...storedIssue(issue, at), by }
  })
}

/** The changes between a stored issue and the same issue read again. */
function issueChanges(stored, issue) {
  const status = issue.status ?? stored.status
  const changes = []
  if (status !== stored.status) changes.push({ what: 'status', was: stored.status, now: status })
  const text = textHash(issue.text)
  if (issue.text !== undefined && text !== stored.text) {
    changes.push({ what: 'text', was: stored.text, now: text })
  }
  return { status, text: issue.text === undefined ? stored.text : text, changes }
}

function refreshIssue(story, issue, at) {
  const { status, text, changes } = issueChanges(story.issue, issue)
  story.issue = { ...story.issue, status, text }
  story.notices.push(...changes.map(change => ({ to: 'ba', ...change, at })))
  return changes.map(change => ({ id: story.id, ...change }))
}

function importOne(state, issue, { by, rule, at, mint }) {
  checkIssue(issue)
  const known = storyOfIssue(state.board, issue)
  if (known !== undefined) {
    state.board = changed(state.board, known.id, story => {
      state.changed.push(...refreshIssue(story, issue, at))
    })
    return
  }
  const entry = {
    by, title: issue.title, level: issue.level ?? 'story', parent: issue.parent ?? null,
    kind: 'real', issue, criteria: issue.criteria ?? [], estimate: issue.estimate, rule, at, mint,
  }
  const made = enterStory(state.board, entry)
  state.board = made.board
  state.entered.push(made.id)
}

/**
 * Imports real issues: a new one becomes a real story with its external id
 * and item hash; one already known is compared, and a change of status or
 * text is noted for the BA.
 */
export function importIssues(board, { issues, ...rest }) {
  need(Array.isArray(issues) && issues.length > 0, 'name at least one issue to import')
  const state = { board, entered: [], changed: [] }
  for (const issue of issues) importOne(state, issue, rest)
  return state
}

/** Makes a virtual story under epic `parent` for each named (or every) goal that has none. */
export function planStories(board, { goals, parent = null, by, rule, at, mint }) {
  const ids = goals ?? Object.keys(board.goals ?? {})
  for (const goal of ids) need(board.goals?.[goal] !== undefined, `unknown goal: ${goal}`)
  const covered = new Set(Object.values(storiesOf(board)).map(story => story.goal))
  const state = { board, made: [] }
  for (const goal of ids.filter(id => !covered.has(id))) {
    const title = board.goals[goal].title ?? goal
    const made = enterStory(state.board,
      { by, title, goal, parent, kind: 'virtual', rule, at, mint })
    state.board = made.board
    state.made.push(made.id)
  }
  return state
}

/**
 * Records a resource pulled for a story by its hash, with why it was used.
 * `found` is what the hash names ({ source, name }), resolved by the caller.
 */
export function pullResource(board, { id, hash, found, why, by, at }) {
  need(found !== undefined, `no mind map entry or document has the hash ${hash}`)
  need(String(why ?? '').trim() !== '', 'a pulled resource records why it was used')
  return changed(board, id, story => {
    story.resources.push({ hash, source: found.source, name: found.name, why: why.trim(), by, at })
  })
}

/** S-39: under `before-work`, no work on a goal starts while its story is held. */
export function needCounterpart(board, work) {
  const goal = board.assignments?.[work]?.goal
  const held = Object.values(storiesOf(board)).filter(story => goal !== undefined
    && story.goal === goal && story.counterpart === 'before-work' && lacksCounterpart(story))
  const ids = held.map(story => story.id).join(', ')
  need(held.length === 0, `work ${work} cannot start: ${ids} on ${goal} is held until `
    + 'board_story_issue links its real issue')
}

/** Whether `by` is a seat acting as QA now. */
const isQa = (board, by) => board.seatRoles?.[by]?.current === 'qa'

/**
 * QA's check of one acceptance criterion, by its number from 1. A failed
 * criterion needs a note and sends the entry back with the criterion named.
 */
export function checkCriterion(board, { id, criterion, ok, note = '', by, at }) {
  need(isQa(board, by), 'only a seat acting as QA checks a story against its criteria')
  need(typeof ok === 'boolean', 'a criterion check says ok: true or false')
  need(ok || note.trim() !== '', 'a failed criterion needs a note')
  const story = storiesOf(board)[id]
  const held = story?.criteria[criterion - 1]
  need(story === undefined || held !== undefined, `story ${id} has no criterion ${criterion}`)
  const next = changed(board, id, target => {
    target.criteria[criterion - 1].check = { ok, note: note.trim(), by, at }
  })
  const state = storyState(next.stories[id])
  const sentBack = ok ? {} : { sent_back: { criterion, text: held.text, note: note.trim() } }
  return { board: next, state, ...sentBack }
}

/**
 * S-36: records the Business Analyst's check of one criterion. State depends
 * on QA's checks alone.
 */
export function baCheckCriterion(board, { id, criterion, ok, note = '', by, ba, at }) {
  need(by !== undefined && by === ba, 'only the Business Analyst records the BA check')
  need(typeof ok === 'boolean', 'a criterion check says ok: true or false')
  need(ok || note.trim() !== '', 'a failed criterion needs a note')
  const story = storiesOf(board)[id]
  const held = story?.criteria[criterion - 1]
  need(story === undefined || held !== undefined, `story ${id} has no criterion ${criterion}`)
  const next = changed(board, id, target => {
    target.criteria[criterion - 1].ba = { ok, note: note.trim(), by, at }
  })
  return { board: next, state: storyState(next.stories[id]) }
}

/** A story's own expected points and variance, with its counterpart's when one is asked for. */
function ownEstimate(story) {
  if (story.estimate === null) return { te: 0, variance: 0, unsized: 1 }
  const parts = [story.estimate]
  if (story.kind === 'virtual' && story.counterpart !== 'none') parts.push(COUNTERPART_POINTS)
  const sums = parts.map(({ low, likely, high }) => pert(low, likely, high))
  return {
    te: sums.reduce((total, part) => total + part.te, 0),
    variance: sums.reduce((total, part) => total + part.sigma ** 2, 0), unsized: 0,
  }
}

/**
 * The roll-up of one story: a story with children is the sum of their
 * expected points and variances (never of their budgets); a leaf is its own.
 */
export function rollUp(stories, id, seen = new Set()) {
  need(!seen.has(id), `story ${id} is its own ancestor`)
  const children = Object.values(stories).filter(story => story.parent === id)
  if (children.length === 0) return ownEstimate(stories[id])
  const below = children.map(child => rollUp(stories, child.id, new Set([...seen, id])))
  return {
    te: below.reduce((total, part) => total + part.te, 0),
    variance: below.reduce((total, part) => total + part.variance, 0),
    unsized: below.reduce((total, part) => total + part.unsized, 0),
  }
}

/** The chance the rolled-up work fits `budget` points; null while a story is unsized. */
export function fitChance({ te, variance, unsized }, budget) {
  if (unsized > 0) return null
  if (variance === 0) return te <= budget ? 1 : 0
  return roundTo(phi((budget - te) / Math.sqrt(variance)))
}

function totalsOf(stories, id, budget) {
  const sum = rollUp(stories, id)
  return {
    te_points: roundTo(sum.te), te_hours: roundTo(sum.te * HOURS_PER_POINT),
    variance: roundTo(sum.variance), unsized: sum.unsized,
    ...(budget === undefined ? {} : { budget, fits: fitChance(sum, budget) }),
  }
}

const rowOf = (stories, story, budget) => ({
  id: story.id, title: story.title, level: story.level, kind: story.kind, parent: story.parent,
  goal: story.goal, state: storyState(story), issue: story.issue, counterpart: story.counterpart,
  criteria: story.criteria, resources: story.resources, estimate: story.estimate,
  totals: totalsOf(stories, story.id, story.parent === null ? budget : undefined),
})

/**
 * The stories on the board: every row with its state and roll-up, the ones
 * awaiting the BA's review, the held and sent-back ones, the BA's notices of
 * issue changes, for each top story the chance of fitting `budget`, and the
 * stored stories that still need an epic.
 */
export function storiesView(board, { budget } = {}) {
  const stories = storiesOf(board)
  const rows = Object.values(stories).map(story => rowOf(stories, story, budget))
  const inState = state => rows.filter(row => row.state === state).map(row => row.id)
  const notices = Object.values(stories)
    .flatMap(story => story.notices.map(notice => ({ id: story.id, ...notice })))
  return {
    stories: rows, awaiting_review: inState('ready_for_review'), held: inState('held'),
    sent_back: inState('sent_back'), notices,
    needs_epic: rows.filter(row => lacksEpic(stories, row)).map(row => row.id),
  }
}
