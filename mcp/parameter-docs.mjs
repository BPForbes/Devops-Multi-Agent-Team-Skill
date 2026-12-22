// The meaning of each tool parameter whose schema does not state it in place.
// A name that means one thing everywhere is in COMMON; where a tool means
// something else by it, BY_TOOL has the entry. A nested field is looked up by
// its path without list marks (`estimate.low`), then by its own name.

const COMMON = {
  caller: 'Your own agent hash (agent-<6 hex>): the seat making this call.',
  agent: 'Agent hash (agent-<6 hex>) of the seat acting.',
  team: 'Team hash (team-<6 hex>).',
  goal: 'Goal hash (goal-<6 hex>).',
  work: 'Work item hash (work-<6 hex>).',
  item: 'Item hash (item-<6 hex>) on the team board.',
  sprint: 'Sprint hash (sprint-<6 hex>).',
  thread: 'Thread hash (thread-<6 hex>).',
  report: 'Report hash (report-<6 hex>), as devops://reports lists it.',
  meeting: 'Meeting id, as the board or schedule_due lists it.',
  reason: 'Why, in a sentence the board can show.',
  note: 'A short note stored with the record.',
  notes: 'What you found, in a few sentences.',
  apply: 'false (default) shows the plan and writes nothing; true writes it.',
  title: 'Short title, one line.',
  name: 'Name shown on the board.',
  text: 'The text to store, in plain words.',
  topic: 'What it is about: a few words.',
  summary: 'What was done or found, in a few sentences.',
  description: 'What the seat has to do, in full sentences.',
  objective: 'What the client wants from it.',
  acceptance: 'Conditions that must hold for it to be accepted, one per entry.',
  criteria: 'Acceptance criteria, one per entry.',
  priority: '1 is first.',
  risks: 'Risk flags that apply.',
  unknowns: 'true when research is needed before anyone can code it.',
  newSurface: 'true when it adds a new public interface or entry point.',
  weeks: 'Length of the sprint in weeks.',
  files: 'Project-relative file paths.',
  file: 'Project-relative file path.',
  module: 'Module name from the mind map.',
  symbol: 'Name of a function, class or type.',
  search: 'Words to look for.',
  paths: 'Project-relative files or folders to look at.',
  exclude: 'Project-relative files or folders to leave out.',
  fresh: 'true parses every file again instead of reusing the saved map.',
  limit: 'The most entries to return.',
  ids: 'The ids to act on.',
  version: 'Semantic version, for example 1.4.0.',
  ref: 'Git commit, tag or branch.',
  base: 'Git ref the change is compared with.',
  head: 'Git ref that holds the change (default HEAD).',
  staged: 'true looks at the staged changes only.',
  branch: 'Git branch name.',
  commit: 'Full commit hash (40 or 64 hex digits).',
  tree: 'Full tree hash (40 or 64 hex digits).',
  engine: 'Which program runs it.',
  language: 'Language id from list_languages.',
  service: 'Service that holds the issue, for example github.',
  status: 'Current status.',
  low: 'Optimistic value.',
  likely: 'Most likely value.',
  high: 'Pessimistic value.',
  estimate: 'Points: likely alone, or low, likely and high together.',
  confidence: 'Chance the figure is enough, from 0 to 1.',
  unit: 'Unit of the figures (default points).',
  points: 'Story points.',
  hours: 'Hours worked.',
  ticks: 'Clock ticks; 8 ticks are one story point.',
  day: 'Day of the sprint, from 1.',
  tick: 'Tick of the day the meeting starts at, from 1.',
  minutes: 'How long the meeting took.',
  question: 'The question for the client, answerable without other context.',
  rule: 'Lint or review rule id.',
  case: 'Short name for the situation, so the same case is found again.',
  source: 'Who said it.',
  evidence: 'Proof the board can check, one entry per check.',
  severe: 'true when it cannot wait for the next daily.',
  checkpoint: 'What the seat hands over; its work must be committed first.',
}

const ESTIMATE = {
  estimate: 'Your points for the work: likely alone, or low, likely and high together.',
}
const ISSUE = {
  issue: 'The real issue: its service and its id there.',
  'issue.id': 'Id of the issue on that service.',
  'issue.status': 'Status of the issue on that service.',
}
const RESEARCH = {
  research: 'The task split into streams of work, from the allocation research.',
  'research.task': 'The whole task, in the client\'s words.',
  'research.streams': 'Pieces of work that can go to different teams.',
  'research.streams.name': 'Unique name of the stream; `dependsOn` refers to it.',
  'research.streams.files': 'How many files it touches.',
  'research.streams.modules': 'How many modules it touches.',
  'research.streams.languages': 'How many languages it touches.',
  'research.streams.dependsOn': 'Names of the streams that must finish first.',
}
const PACKAGE_ID = {
  id: 'Package request id (package-<6 hex>), from package_request or packages_list.',
}
const HANDOFF_ID = { id: 'Hand-off hash (handoff-<6 hex>), from handoff_send or your inbox.' }
const WORK_ID = { id: 'Work item hash (work-<6 hex>) you were given.' }
const IDEA_ID = { id: 'Idea hash (idea-<6 hex>), from idea_raise or ideas_list.' }
const DEADLOCK_ID = { id: 'Deadlock hash (deadlock-<6 hex>), from deadlock_raise.' }
const STORY_ID = { id: 'Item hash (item-<6 hex>) of the story.' }
const MEETING_KIND = { kind: 'Which meeting.' }
const THREAD_KIND = { kind: 'What the message is (default discussion).' }

const BY_TOOL = {
  get_language: { id: 'Language id from list_languages.' },
  list_services: { category: 'Only services in this category, for example cloud or ai.' },
  get_service: { id: 'Service id from list_services.' },
  check_toolchain: { ids: 'Language and service ids to check.' },
  sandbox_plan: {
    phase: 'What the command does (default test); only deps gets network access.',
    engine: 'Container program (default docker).',
  },
  mindmap_build: { save: 'true writes the map to .devops/mindmap/; false only reports it.' },
  mindmap_tree: {
    node: 'Node to open, for example a module, file or function; the project when left out.',
    depth: 'How many levels below the node to show (default 2).',
    limit: 'The most children to list per node.',
  },
  mindmap_note: {
    node: 'Module, file, function, type or doc the note is about.',
    text: 'How it works, in Markdown.',
  },
  mindmap_query: {
    file: 'Ask about this file.', module: 'Ask about this module.',
    symbol: 'Ask about this function, class or type.', library: 'Ask about this library.',
    search: 'Words to find in names, paths and doc titles.',
  },
  reuse_search: { terms: 'Nouns and verbs of the new concept.' },
  tag_history: {
    limit: 'The most tags to read (default 30).', save: 'true writes .devops/tags/history.json.',
  },
  tag_plan: {
    bump: 'Which part of the version to raise.',
    version: 'Explicit version to use instead of a bump.',
    ref: 'Commit the tag would point at (default HEAD).',
  },
  tag_create: {
    message: 'Tag message.', ref: 'Commit to tag (default HEAD).',
    release: 'true refuses unless the version files at the commit say this version.',
  },
  tag_pr: { number: 'Pull request number.', ref: 'Commit to tag (default HEAD).' },
  version_check: { mark: 'true records the current version as seen.' },
  comment_audit: {
    listed: 'The Push JSON `comments` array; comments not in it are flagged.',
    'listed.line': 'Line, or line range, of the comment.',
    'listed.why': 'Why the code needs it.',
    docs: 'The Push JSON `docs` array; documentation changes not in it are flagged.',
    'docs.section': 'Heading of the section.',
    'docs.from': 'The old text, or null when the section is new.',
    'docs.new': 'The new text.',
    'docs.why': 'Why it changed.',
  },
  config_get: { path: 'Dotted path of one setting; all settings when left out.' },
  config_set: { op: 'What to do with the setting.', path: 'Dotted path of the setting.' },
  formal_check: {
    paths: 'Lean files or folders to check (default: the project).',
    push: 'Push JSON file whose proof records are checked too.',
  },
  cleanup_brief: { statement: 'What to clean up, in plain English.' },
  cleanup_scan: {
    statement: 'What to clean up, in plain English; sets the goals and scope.',
    goals: 'Kinds of cleanup to look for.',
    thresholds: 'Limits a finding must pass; the project standards when left out.',
    maxFunctionLines: 'Longest function allowed.', maxNesting: 'Deepest nesting allowed.',
    maxParams: 'Most parameters allowed.',
    minDuplicateLines: 'Shortest repeated block to report.',
  },
  allocation_plan: RESEARCH,
  board_spin_up: { ...RESEARCH, name: 'Name of the sprint.' },
  board_create_sprint: { name: 'Name of the sprint.' },
  story_parse: { text: 'The full text of the issue or story file.' },
  story_graph: { dests: 'Project folders whose catalogs to link.' },
  story_new: {
    status: 'Where the story starts (default PROPOSED).',
    statusNote: 'A remark shown beside the status.',
    dependsOn: 'Story ids that must be done first.', neededBy: 'Story ids that wait for this.',
    absorbs: 'Story ids this one takes over.', supersedes: 'Story ids this one replaces.',
    refines: 'Story ids this one makes more exact.',
    sharesContract: 'Story ids that use the same interface.',
    change: 'What changes, in a sentence.', issue: 'Issue number, when one exists.',
    patterns: 'Reusable patterns the story establishes.',
  },
  story_link: {
    from: 'Story id the relation starts at.', to: 'Story id it points to.',
    relation: 'How `from` relates to `to`.',
  },
  story_check: { ref: 'Commit to compare with instead of the story\'s baseline.' },
  ghas_plan: { force: 'true overwrites files that already exist.' },
  board_add_goal: {
    sprint: 'Sprint hash to put it in; the backlog when left out.',
    state: 'Board state to start in.',
  },
  board_move_goal: { state: 'The next state, or blocked.' },
  handoff_send: {
    payload: 'The hand-off, in the format of references/handoff-payloads.md.',
  },
  handoff_route: {
    ...HANDOFF_ID, agent: 'Agent hash of the seat that receives it.',
    team: 'Team hash of the team that receives it.',
  },
  handoff_lead_decide: {
    ...HANDOFF_ID, decision: 'Approve the review request, or send it back to the coder.',
    reason: 'Feedback for the coder; needed to send it back.',
  },
  handoff_ack: { ...HANDOFF_ID, ...ESTIMATE },
  handoff_close: HANDOFF_ID,
  thread_open: {
    ...THREAD_KIND, body: 'The first message.', to: 'Agent hash of the seat you ask.',
    item: 'Item hash the thread is about, when it is one item of the goal.',
  },
  thread_reply: { ...THREAD_KIND, body: 'The reply.' },
  meeting_schedule: MEETING_KIND,
  meeting_hold: {
    id: 'Meeting id, from meeting_schedule.', attendees: 'Agent hashes of who was there.',
    record: 'What the meeting decided; the fields depend on its kind.',
  },
  goal_merge: {
    decision: 'ok passes the step; deny reopens the goal.', reason: 'Needed for deny.',
  },
  goal_scan: {
    verdict: 'ok lets merge-ok through; hold and deny block it.',
    reason: 'Needed for hold and deny.',
  },
  goal_done: {
    kind: 'What the goal delivers.', surface: 'Where it can be shown at the review.',
  },
  report_prepare: { ids: 'Done report ids the BA signed once.' },
  report_forward: {
    ids: 'Done report ids the BA signed twice.',
    merge: 'The merge plan the client decides on.',
    'merge.branch': 'The real branch it goes to.', 'merge.design': 'How it fits the design.',
    'merge.implementation': 'How it was built.', 'merge.risks': 'What could go wrong.',
  },
  report_new_approach: {
    report: 'Id of the denied merge report.',
    goals: 'New goals, each with its objective and acceptance criteria.',
  },
  bug_report: {
    meeting: 'Id of the held Daily Scrum that raised the bug.',
    index: 'Place of the bug in that meeting\'s record.bugs, from 0.',
    report: 'The bug.report body: issue, reason, proposals, files, lines, snippets, plan.',
  },
  bug_issue: { assign: 'Seat to give it to: { agent, job, description }.' },
  bug_filed: { number: 'Number of the issue you filed.' },
  work_decide: {
    decision: 'approve gives it to the seat, decline drops it, ask asks the client.',
    reason: 'Needed for decline and ask.',
  },
  board_allow_same_team: { team: 'Team hash of the team that may judge its own goal.' },
  work_assign: {
    job: 'Role that does it, for example coder or reviewer.',
    agent: 'Agent hash of the seat that gets it; picked by role when left out.',
    'scope.modules': 'Modules it touches.', 'scope.symbols': 'Functions or types it touches.',
  },
  work_accept: WORK_ID,
  work_complete: WORK_ID,
  team_board_open: {
    members: 'The seats on the team.', 'members.agent': 'Agent hash of the member.',
  },
  team_item_add: {
    job: 'Role that does it, for example coder.', points: 'Story points, 1 to 13.',
  },
  team_item_move: {
    to: 'in_progress, blocked, failed, in_review, in_qa, in_security, ready_for_human, done or '
      + 'queued, as the item\'s state and your role allow.',
  },
  catalog_index: { hash: 'Record hash whose module you want.' },
  catalog_decide: {
    id: 'Request id (request-<6 hex>), from catalog_request.',
    approve: 'true delivers the module; false refuses it.', reason: 'Needed for a refusal.',
  },
  autopilot_draft: {
    title: 'Name of the sprint.', ba: 'Agent hash of the Business Analyst; setup\'s when left out.',
    tasks: 'What to build, one entry per task.',
    'tasks.scope': 'Modules, files or symbols it touches; matched from the wording if absent.',
    'tasks.description': 'What the task asks for, in full sentences.',
  },
  autopilot_steer: {
    decisions: 'Your answers, one entry per task.',
    'decisions.task': 'Task id (task-<6 hex>) from the draft.',
    'decisions.owner': 'Module that owns the task.',
    'decisions.scope': 'Modules, files or symbols it touches.',
    'decisions.defer': 'true leaves the task out of this sprint.',
    caps: 'Most coders per module: { module: number }.',
  },
  autopilot_status: { sprint: 'Sprint hash (default: the current sprint).' },
  goal_vision: { text: 'How the client sees the result.', source: 'Whether BA or lead writes.' },
  rework_escalate: { rung: 'Which rung is done.', note: 'What was asked or found.' },
  blocker_note: { reason: 'What stops the work.' },
  blocker_clear: { how: 'How it was solved.' },
  blocker_raise: { meeting: 'Id of the daily they are raised at.' },
  blocker_try: {
    solution: 'Id of the solution being tried, such as s1.', result: 'How it ended.',
    note: 'What happened.',
  },
  blocker_advice: { options: 'The advisor\'s options.', 'options.text': 'One option.' },
  blocker_pair: { seats: 'Agent hashes of the two seats.' },
  advice_sign: { decision: 'sign accepts the options; decline refuses them.' },
  advice_check: {
    option: 'Option id, such as Y1.', fits: 'Whether it fits the client\'s vision.',
    note: 'Why it fits or not.',
  },
  pass_send: {
    kind: 'syn opens a pass; ack answers it.', ids: 'Ids the pass is about.',
    ranges: 'Number ranges, each as [low, high].',
  },
  retry_step: { step: 'Name of the step retried.', done: 'true when it worked.' },
  package_request: {
    name: 'Package name as its registry has it.', why: 'What the work needs it for.',
    work: 'Work item hash it is for.',
  },
  package_scan: { ...PACKAGE_ID, verdict: 'Result of the security scan.' },
  package_approve: { ...PACKAGE_ID, decision: 'Whether the work needs it.' },
  package_result: { ...PACKAGE_ID, result: 'How far the install is.', note: 'Error, if failed.' },
  deadlock_resolve: { ...DEADLOCK_ID, vision: 'The client\'s vision that settles it.' },
  deadlock_forward: { ...DEADLOCK_ID, meeting: 'Id of the held daily or refinement.' },
  loop_report_sign: {
    notes: 'How the vision was carried out.', askClient: 'Question for the client, if unclear.',
  },
  work_comment: {
    ...THREAD_KIND, thread: 'Thread hash to reply on; `goal` opens a new one.',
    checkin: 'Standing of your work, for kind checkin.',
    'checkin.status': 'How the work stands.', 'checkin.needs': 'Who you need something from.',
  },
  meeting_brief: {
    ...MEETING_KIND, id: 'Meeting id; or give kind and team.',
    sprint: 'Sprint hash (default: the open one).',
  },
  clock_advance: { ticks: 'How far to move the clock (default one day).' },
  clock_report: {
    done: 'true when the work item is finished.', idle: 'true for ticks spent waiting.',
    points: 'Story points instead of ticks.',
  },
  schedule_forward: { note: 'The meeting notes to pass on.' },
  schedule_book: {
    ...MEETING_KIND, with: 'Team hashes of the other teams that attend.',
    ticks: 'Length in ticks (default: the usual length of the kind).',
    users: 'Agent hashes of the attendees.', helpers: 'Agent hashes of optional guests.',
    goal: 'Goal hash it is about.', work: 'Work item hash it is about.',
  },
  schedule_hold: { attended: 'Agent hashes of who came (default: you).' },
  work_budget: { amount: 'The budget over-budget checks use.' },
  work_estimate: { envelope: 'A work.estimate envelope (docs/schemas/envelopes.schema.json).' },
  budget_suggest: {
    value: 'Value of the finished work.', cost: 'Cost of one point, on the same scale.',
  },
  work_reassign: { agents: 'Agent hashes of the seats that take it over.' },
  goal_concern: {
    kind: 'Where the bug was found, or where it was fixed.',
  },
  goal_close: {
    'evidence.type': 'A check that ran, or a reproduction.',
    'evidence.ref': 'For a check: the hand-off hash that records it.',
    'evidence.note': 'For a repro: what was reproduced and how.',
    paths: 'Files that make up the change.',
  },
  project_map: {
    topic: 'Rank the map for this topic.', symbol: 'Rank the map around this symbol.',
    files: 'Rank the map around these files.', maxTokens: 'Size of the answer in tokens.',
    refresh: 'false uses the stored index as it is.', mermaid: 'true adds the module graph.',
  },
  project_digest: { maxFiles: 'The most files to include.', topic: 'Rank files for this.' },
  boundaries_check: { base: 'Only report edges added since this git ref.' },
  gitdiagram_read: {
    repository: 'Public GitHub repository as owner/name.',
    search: 'Name to look for in the diagram library.',
  },
  symbol_find: { name: 'Function, class or type to find.' },
  strictness_show: { role: 'Only this role, for example reviewer; the team when left out.' },
  duty_run: {
    assign: 'true gives the idle seats work; false only lists them.',
    signer: 'Goal hash that needs a signer who did not write it.',
    lend: 'Agent hash of the idle seat to lend.',
  },
  seat_move: {
    seat: 'Agent hash of the seat to move.', to: 'Team hash it joins.',
    'checkpoint.doing': 'What the seat was in the middle of.',
    'checkpoint.next': 'What to do next.', 'checkpoint.questions': 'Questions still open.',
    'checkpoint.by': 'Who wrote the checkpoint.', 'checkpoint.files': 'Files it touched.',
  },
  seat_token_issue: {
    seat: 'The one lead or analyst seat whose token to replace; leave out for all without one.',
  },
  seat_pointer_issue: { seat: 'Seat ID (agent-xxxxxx) that holds no token.' },
  pointer_open: {
    work: 'The work item whose budget is shared.',
    team: 'Team hash of the finished team that helps.',
    seats: 'Seat hashes of that team that will help.',
    share: 'How much of the work item budget the helpers get, in the budget\'s unit.',
  },
  pointer_close: { id: 'Pointer ID (ptr-xxxxxx).' },
  seat_fire: {
    seat: 'Agent hash of the seat to fire.', kind: 'What the seat did (default ignored).',
    order: 'The person\'s own words.', policy: 'The skill rule it put first.',
  },
  memory_feedback_add: {
    outcome: 'How it ended.', finding: 'What was said about the change.',
    cause: 'Where the problem came from.', ref: 'Commit, pull request or run it is about.',
    falsePositive: 'true when the rule fired wrongly.',
  },
  memory_override_record: {
    reason: 'The reason the person gave.', of: 'Whose decision was overridden.',
    approach: 'The approach the person rejected.',
  },
  board_story_enter: {
    ...ISSUE, level: 'Size of the entry (default story).',
    kind: 'real has an issue elsewhere; virtual is on the board only.',
  },
  board_story_import: {
    issues: 'The issues as you read them.', 'issues.id': 'Id of the issue on its service.',
    'issues.level': 'Size of the entry (default story).',
  },
  board_story_plan: { goals: 'Goal hashes (default: every goal on the board).' },
  board_story_issue: { ...STORY_ID, ...ISSUE },
  board_story_resource: {
    ...STORY_ID, hash: 'Document id (doc-<6 hex>) or content hash of the resource.',
    why: 'Why the story needs it.',
  },
  board_story_criterion: {
    ...STORY_ID, criterion: 'Number of the criterion, from 1.', ok: 'Whether it passed.',
    note: 'What failed; needed when ok is false.',
  },
  idea_raise: { text: 'The idea, and what it improves.' },
  idea_lead_decide: { ...IDEA_ID, decision: 'forward sends it to the BA.', note: 'The reason.' },
  idea_ba_decide: {
    ...IDEA_ID, decision: 'approve updates the goal\'s vision.',
    basis: 'What the decision rests on.',
  },
  ideas_list: { id: 'Show this idea with the records the BA reads.' },
  client_message: { text: 'What the client said, in their own words.' },
  client_message_step: {
    id: 'Message hash (msg-<6 hex>), from client_message.', source: 'Where you looked.',
    found: 'true when the answer was there.', answer: 'The answer you found.',
  },
  staffing_plan: {
    teams: 'The teams, each with its lead and seats.',
    'teams.lead': 'Agent hash of the lead, who is one of its seats.',
    'teams.seats': 'The seats of the team.', 'teams.seats.agent': 'Agent hash of the seat.',
    'teams.seats.primary': 'Main role of the seat.', 'teams.seats.also': 'Its other roles.',
    shared: 'Seats that serve every team.', 'shared.agent': 'Agent hash of the seat.',
    'shared.primary': 'Main role of the seat.', 'shared.also': 'Its other roles.',
  },
}

/** What the parameter at `path` of `tool` means, or undefined. */
function docFor(tool, path) {
  const own = BY_TOOL[tool] ?? {}
  const name = path.at(-1)
  return own[path.join('.')] ?? own[name] ?? COMMON[name]
}

/** A copy of `schema` in which every property says what it means. */
export function documented(tool, schema, path = []) {
  if (schema === null || typeof schema !== 'object') return schema
  const copy = { ...schema }
  if (schema.items !== undefined) copy.items = documented(tool, schema.items, path)
  if (schema.properties !== undefined) {
    copy.properties = Object.fromEntries(Object.entries(schema.properties).map(([name, field]) => {
      const at = [...path, name]
      const description = field.description ?? docFor(tool, at)
      const inner = documented(tool, field, at)
      return [name, description === undefined ? inner : { ...inner, description }]
    }))
  }
  return copy
}

const ACRONYMS = { ba: 'BA', ghas: 'GHAS', gitdiagram: 'GitDiagram', pr: 'PR', devops: 'DevOps' }
const VERBS = new Set(['add', 'check', 'detect', 'ensure', 'get', 'install', 'list', 'needs'])

/** The name people read: `board_add_goal` is "Board: add goal", `get_language` "Get language". */
export function titleOf(name) {
  const [first, ...rest] = name.split('_')
  const words = rest.map(word => ACRONYMS[word] ?? word).join(' ')
  const head = ACRONYMS[first] ?? `${first[0].toUpperCase()}${first.slice(1)}`
  if (words === '') return head
  return VERBS.has(first) ? `${head} ${words}` : `${head}: ${words}`
}
