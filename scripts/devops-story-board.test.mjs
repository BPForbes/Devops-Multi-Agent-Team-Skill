import assert from 'node:assert/strict'
import test from 'node:test'

import {
  COUNTERPART_POINTS, COUNTERPART_RULES, baCheckCriterion, checkCriterion, enterStory,
  fitChance, importIssues, linkIssue, needCounterpart, planStories, pullResource, rollUp,
  storiesView, storyState,
} from './devops-story-board.mjs'

const AT = '2026-12-15T00:00:00Z'
const BA = 'agent-0b0b0b'
const QA = 'agent-0c0c0c'
const GOAL = 'goal-3c9e41'
const ISSUE = { service: 'GitHub', id: '#71', status: 'open', text: 'Agents circle back' }

const EPIC = 'item-eeeeee'
const epicRow = () => ({
  id: EPIC, title: 'Epic', level: 'epic', parent: null, goal: null, kind: 'virtual',
  issue: null, counterpart: 'none', criteria: [], estimate: null, resources: [], notices: [],
})

const board = () => ({
  stories: { [EPIC]: epicRow() },
  goals: { [GOAL]: { title: 'Safe slugs' }, 'goal-4d5e6f': { title: 'Route titles' } },
  seatRoles: { [QA]: { current: 'qa' }, [BA]: { current: 'business-analyst' } },
})

/** Mints item ids 000001, 000002 and so on. */
function counter() {
  let n = 0
  return () => {
    n += 1
    return String(n).padStart(6, '0')
  }
}

const enter = (from, extra = {}) => enterStory(from, {
  by: BA, title: 'Slugs', at: AT,
  ...((extra.level ?? 'story') === 'story' ? { parent: EPIC } : {}), ...extra,
})

test('the board mints the item hash and keeps the parent, criteria and estimate', () => {
  const epic = enter(board(), { title: 'Epic', level: 'epic' })
  assert.match(epic.id, /^item-[0-9a-f]{6}$/)
  const story = enter(epic.board, {
    parent: epic.id, goal: GOAL, criteria: ['Slugs keep unicode'], estimate: { likely: 4 },
  })
  const row = story.board.stories[story.id]
  assert.deepEqual([row.parent, row.goal, row.kind, row.issue], [epic.id, GOAL, 'virtual', null])
  assert.deepEqual(row.criteria, [{ text: 'Slugs keep unicode', check: null }])
  assert.deepEqual(row.estimate, { low: 2.8, likely: 4, high: 7, cold: true })
  assert.deepEqual(Object.keys(board().stories), [EPIC], 'the given board is untouched')
})

test('a bad entry is refused by name', () => {
  const epic = enter(board(), { level: 'epic' })
  assert.throws(() => enter(board(), { title: ' ' }), /needs a title/)
  assert.throws(() => enter(board(), { level: 'saga' }), /story levels/)
  assert.throws(() => enter(board(), { parent: 'item-000000' }), /unknown parent story/)
  assert.throws(() => enter(epic.board, { level: 'project', parent: epic.id }),
    /a project cannot sit under a epic/)
  assert.throws(() => enter(board(), { kind: 'real' }), /names the issue/)
  assert.throws(() => enter(board(), { goal: 'nope' }), /not a goal hash/)
  assert.throws(() => enter(board(), { estimate: { likely: 4, low: 5, high: 9 } }),
    /low is at most likely/)
})

test('an imported issue is a real story with its external id and item hash', () => {
  const first = importIssues(board(), {
    issues: [{ ...ISSUE, title: 'Circle back', parent: EPIC }], by: BA, rule: 'none', at: AT,
  })
  const [id] = first.entered
  const row = first.board.stories[id]
  assert.deepEqual([row.kind, row.issue.service, row.issue.id], ['real', 'github', '#71'])
  assert.equal(storyState(row), 'entered')
  const same = importIssues(first.board, { issues: [{ ...ISSUE, title: 'x' }], by: BA, at: AT })
  assert.deepEqual([same.entered, same.changed], [[], []], 'an unchanged issue reports nothing')
})

test('a change in an issue status or text is reported to the BA', () => {
  const issues = [{ ...ISSUE, title: 'T', parent: EPIC }]
  const first = importIssues(board(), { issues, by: BA, at: AT })
  const [id] = first.entered
  const moved = { ...ISSUE, title: 'T', status: 'closed', text: 'Agents circle back twice' }
  const again = importIssues(first.board, { issues: [moved], by: BA, at: AT })
  assert.deepEqual(again.changed.map(change => [change.id, change.what, change.now === undefined]),
    [[id, 'status', false], [id, 'text', false]])
  const view = storiesView(again.board)
  assert.deepEqual(view.notices.map(notice => [notice.to, notice.what]),
    [['ba', 'status'], ['ba', 'text']])
  assert.equal(again.board.stories[id].issue.status, 'closed')
})

test('a goal with no story gets a virtual one; a goal with one is left alone', () => {
  const one = enter(board(), { goal: GOAL })
  const planned = planStories(one.board,
    { parent: EPIC, by: BA, rule: 'none', at: AT, mint: counter() })
  assert.equal(planned.made.length, 1)
  const made = planned.board.stories[planned.made[0]]
  assert.deepEqual([made.goal, made.title, made.kind], ['goal-4d5e6f', 'Route titles', 'virtual'])
  assert.deepEqual(planStories(planned.board, { by: BA, at: AT }).made, [])
  assert.throws(() => planStories(board(), { goals: ['goal-000000'], by: BA, at: AT }),
    /unknown goal/)
})

test('a pulled resource records its hash, what it is and why it was used', () => {
  const story = enter(board())
  const pull = { id: story.id, hash: 'abc123abc123', why: 'the slug rules', by: BA, at: AT }
  const found = { source: 'mindmap file', name: 'src/slug.js' }
  const next = pullResource(story.board, { ...pull, found })
  assert.deepEqual(next.stories[story.id].resources, [{
    hash: 'abc123abc123', source: 'mindmap file', name: 'src/slug.js', why: 'the slug rules',
    by: BA, at: AT,
  }])
  assert.throws(() => pullResource(story.board, pull), /no mind map entry or document/)
  assert.throws(() => pullResource(story.board, { ...pull, found, why: ' ' }), /records why/)
  assert.throws(() => pullResource(story.board, { ...pull, found, id: 'item-000000' }),
    /unknown story/)
})

test('a story is ready for review only after QA has passed each criterion', () => {
  const story = enter(board(), { criteria: ['one', 'two'] })
  const check = (from, criterion, ok, note) => checkCriterion(from,
    { id: story.id, criterion, ok, note, by: QA, at: AT })
  const first = check(story.board, 1, true)
  assert.equal(first.state, 'entered', 'one criterion is still unchecked')
  assert.deepEqual(storiesView(first.board).awaiting_review, [])
  const second = check(first.board, 2, true)
  assert.equal(second.state, 'ready_for_review')
  assert.deepEqual(storiesView(second.board).awaiting_review, [story.id])
})

test('a failed criterion sends the story back with the criterion named', () => {
  const story = enter(board(), { criteria: ['one', 'two'] })
  const check = { id: story.id, criterion: 2, ok: false, note: 'two is not met', by: QA, at: AT }
  const out = checkCriterion(story.board, check)
  assert.equal(out.state, 'sent_back')
  assert.deepEqual(out.sent_back, { criterion: 2, text: 'two', note: 'two is not met' })
  assert.deepEqual(storiesView(out.board).sent_back, [story.id])
  assert.throws(() => checkCriterion(story.board, { ...check, note: '' }), /needs a note/)
  assert.throws(() => checkCriterion(story.board, { ...check, by: BA }), /acting as QA/)
  assert.throws(() => checkCriterion(story.board, { ...check, criterion: 3 }), /no criterion 3/)
  const fixed = checkCriterion(out.board, { ...check, ok: true })
  assert.equal(fixed.state, 'entered', 'the other criterion is still unchecked')
})

test('strictness sets when a virtual story needs a real counterpart', () => {
  assert.deepEqual(COUNTERPART_RULES,
    { low: 'none', mid: 'before-review', high: 'before-work', max: 'before-work' })
  const pass = (from, id) => checkCriterion(from,
    { id, criterion: 1, ok: true, by: QA, at: AT })
  const relaxed = enter(board(), { criteria: ['one'], rule: 'none' })
  assert.equal(pass(relaxed.board, relaxed.id).state, 'ready_for_review')
  const standard = enter(board(), { criteria: ['one'], rule: 'before-review' })
  assert.equal(storyState(standard.board.stories[standard.id]), 'entered', 'work may start')
  const waiting = pass(standard.board, standard.id)
  assert.equal(waiting.state, 'held', 'no review without the counterpart')
  const strict = enter(board(), { criteria: ['one'], rule: 'before-work' })
  assert.equal(storyState(strict.board.stories[strict.id]), 'held', 'held, not dropped')
  const real = enter(board(), { kind: 'real', issue: ISSUE, rule: 'before-work' })
  assert.equal(storyState(real.board.stories[real.id]), 'entered', 'a real story is not held')
})

test('linking the real issue stores both ids and releases a held story', () => {
  const strict = enter(board(), { criteria: ['one'], rule: 'before-work' })
  const linked = linkIssue(strict.board, { id: strict.id, issue: ISSUE, by: BA, at: AT })
  const row = linked.stories[strict.id]
  assert.deepEqual([row.id, row.issue.service, row.issue.id], [strict.id, 'github', '#71'])
  assert.equal(storyState(row), 'entered')
  const other = enter(linked, { title: 'Other' })
  assert.throws(() => linkIssue(other.board, { id: other.id, issue: ISSUE, by: BA, at: AT }),
    /already linked to/)
  assert.throws(() => linkIssue(strict.board, { id: strict.id, issue: { id: '1' }, at: AT }),
    /names its service/)
})

test('estimates roll up as expected points and variances; a counterpart adds its time', () => {
  const range = { low: 2, likely: 4, high: 6 }
  const mint = counter()
  const project = enter(board(), { level: 'project', mint })
  const epic = enter(project.board, { level: 'epic', parent: project.id, mint })
  const one = enter(epic.board, { parent: epic.id, estimate: range, mint })
  const two = enter(one.board, { parent: epic.id, estimate: range, mint })
  const sum = rollUp(two.board.stories, project.id)
  assert.equal(sum.te, 8)
  assert.ok(Math.abs(sum.variance - 2 * (4 / 6) ** 2) < 1e-9)
  assert.equal(fitChance(sum, 8), 0.5)
  assert.ok(fitChance(sum, 10) > 0.95)
  const view = storiesView(two.board, { budget: 10 })
  const top = view.stories.find(row => row.id === project.id)
  assert.deepEqual([top.totals.te_points, top.totals.te_hours, top.totals.budget], [8, 16, 10])
  assert.ok(top.totals.fits > 0.95)
  const strict = enter(board(), { estimate: range, rule: 'before-work' })
  const { low, likely, high } = COUNTERPART_POINTS
  const extra = (low + 4 * likely + high) / 6
  assert.ok(Math.abs(rollUp(strict.board.stories, strict.id).te - (4 + extra)) < 1e-9)
})

test('an unsized story leaves the chance of fitting unknown', () => {
  const project = enter(board(), { level: 'project' })
  const epic = enter(project.board, { level: 'epic', parent: project.id })
  const leaf = enter(epic.board, { parent: epic.id })
  const sum = rollUp(leaf.board.stories, project.id)
  assert.equal(sum.unsized, 1)
  assert.equal(fitChance(sum, 10), null)
})

test('S-39: under before-work a held story stops work on its goal from starting', () => {
  const strict = enter(board(), { goal: GOAL, rule: 'before-work' })
  const work = { 'work-000001': { goal: GOAL }, 'work-000002': { goal: 'goal-4d5e6f' } }
  const held = { ...strict.board, assignments: work }
  assert.throws(() => needCounterpart(held, 'work-000001'), /held until board_story_issue/)
  needCounterpart(held, 'work-000002')
  needCounterpart(linkIssue(held, { id: strict.id, issue: ISSUE, by: BA, at: AT }), 'work-000001')
  const standard = enter(board(), { goal: GOAL, rule: 'before-review' })
  needCounterpart({ ...standard.board, assignments: work }, 'work-000001')
})

test('S-36: the BA records its own check beside the QA check, without moving the story', () => {
  const story = enter(board(), { criteria: ['one'], kind: 'real', issue: ISSUE })
  const check = { id: story.id, criterion: 1, ok: true, by: BA, ba: BA, at: AT }
  const out = baCheckCriterion(story.board, check)
  const row = out.board.stories[story.id].criteria[0]
  assert.deepEqual([row.ba, row.check, out.state],
    [{ ok: true, note: '', by: BA, at: AT }, null, 'entered'])
  const after = checkCriterion(out.board, { ...check, by: QA })
  assert.equal(after.board.stories[story.id].criteria[0].ba.by, BA)
  assert.throws(() => baCheckCriterion(story.board, { ...check, by: QA }), /Business Analyst/)
  assert.throws(() => baCheckCriterion(story.board, { ...check, ok: false }), /needs a note/)
})

test('S-35: a new story is refused without an epic, however it is made', () => {
  const how = /needs an epic: give `parent`/
  const project = enter(board(), { level: 'project' })
  assert.throws(() => enter(board(), { parent: null }), how)
  assert.throws(() => enter(project.board, { parent: project.id }), how)
  const issues = [{ ...ISSUE, title: 'T' }]
  assert.throws(() => importIssues(board(), { issues, by: BA, at: AT }), how)
  assert.throws(() => planStories(board(), { by: BA, at: AT }), how)
  assert.ok(enter(board(), { level: 'task', parent: null }).id, 'only stories need one')
})

test('S-35: a stored story with no epic still loads and is listed as needing one', () => {
  const old = board()
  old.stories['item-aaaaaa'] = { ...epicRow(), id: 'item-aaaaaa', level: 'story' }
  const view = storiesView(old, { budget: 8 })
  assert.deepEqual(view.needs_epic, ['item-aaaaaa'])
  assert.equal(view.stories.length, 2)
  const issue = { ...ISSUE, title: 'T' }
  const linked = linkIssue(old, { id: 'item-aaaaaa', issue, by: BA, at: AT })
  assert.deepEqual(importIssues(linked, { issues: [issue], by: BA, at: AT }).entered, [])
})
