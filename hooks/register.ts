import type { EngineInterface, Register } from 'claude-code'

import type { Found } from '../types'
import { CLOCK_LINE_SCRIPT, clockPromptLine } from './clock'
import { scriptProblem } from './forge'
import { fencedOutput, untrusted } from './untrusted'
import {
  configFileProblem, configProblem, mergeCalls, mergeOf, mergeSettingIn, moverOf, nearPublication,
  type Mover,
} from './gitgate'
import {
  branchNameOf, checkoutTargets, chatAuthorizesPush, classify, classifySegments, commitInfo,
  interpretDevopsIntent, isProtectedLocation, isSideBranch, isSingleCommand, namesPush,
  PROTECTED_REASON, pushTarget, securityVerdictOf, seatSealDenial, shellWords, splitArgs,
  lexicalPath, stagesThenCommits, startsWithRunner,
  treeOf, verdictOf, writeTargets,
} from './guard'
import {
  helpCatalog, interpretSkillIntent, isGateWord, isSkillWord, orchestrationCard, parseSkillMode,
  scriptArgsFor, scriptNameFor, skillWords, type SkillMode,
} from './modes'
import {
  BRIEF_SPEC, BRIEF_TOOL, briefFor, card, isSetupHost, readStandards, setupHost,
} from './orchestrate'
import { read, type GitCall, type Reading } from './shell'
import {
  claimedSeat, codeEditDenial, DEVOPS_TOOL, isNotePath, orchestrationToken, SEAT_KEY_NAME,
  SEAT_KEY_REASON, seatBoard, tokensOn, withOrchestration, type SeatBoard,
} from './seats'
import {
  MEMORY_SCRIPT, MEMORY_USAGE, OVERRIDE_USAGE, flagNote, lintRows, memoryCommand, overrideArgs,
  overrideText,
} from './memory'

const PLUGIN = 'devops-multi-agent-team'
const SCRIPT_TIMEOUT_MS = 20000
const THOUGHT_DIRS = ['devops-skill/thoughts/non-final', 'devops-skill/thoughts/final']
const LANGUAGES_REF = { plugin: 'devops-multi-agent-team', key: 'languages' } as const
const GATES_REF = { plugin: 'devops-multi-agent-team', key: 'gates' } as const

const HUMAN_ONLY_WORDS = new Set([
  'on', 'off', 'enable', 'disable', 'skill', 'skills',
  'push-ok', 'push-reset', 'gates', 'allow-branch', 'comments', 'monitor', 'bug', 'load',
  'satisfied', 'continue', 'answer', 'vision', 'messages', 'publication', 'push-scope',
  'documents', 'publish-approve', 'sprint-waive', 'override', 'limits', 'package-override',
  'blocker-answer', 'clock-waive', 'clock-join', 'clock-leave', 'token-off', 'token-accept',
])
/** Words only the person types: the client's own voice, the sign-offs. */
const PERSON_WORDS = new Set([
  'vision', 'answer', 'satisfied', 'continue', 'messages', 'publication', 'push-scope',
  'documents', 'publish-approve', 'closure', 'sprint-waive', 'strictness', 'limits',
  'package-override', 'blocker-answer',
  'clock-waive', 'clock-join', 'clock-leave', 'token-off', 'token-accept',
])
const ORCHESTRATION_WORDS = new Set([
  'draft', 'steer', 'allocate', 'advance', 'sign', 'raise', 'resolve', 'forward', 'scan',
  'publish-sign', 'publish-deny', 'ba-document', 'ba-pass', 'log',
  'comment', 'hours', 'budget', 'estimate', 'budget-suggest', 'reassign',
  'status', 'concern', 'close', 'duty',
  'roles', 'open',
  'identity', 'seat-move', 'fire', 'clock', 'clock-advance', 'clock-report', 'outcome',
  'schedule', 'schedule-due', 'schedule-skip', 'schedule-forward', 'schedule-book',
  'schedule-hold', 'meeting-brief', 'token-issue',
  'token-status', 'pointer-open', 'pointer-close', 'pointer-seat',
])
const ACTIVE_REF = { plugin: 'devops-multi-agent-team', key: 'active' } as const
const SETTINGS_SCRIPT = 'scripts/devops-claude-settings.mjs'

/** The skill is on unless the person typed `/devops off` / `disable`. */
async function skillActive($: EngineInterface): Promise<boolean> {
  return (await $.state.get(ACTIVE_REF)).value !== false
}

/** Run devops-claude-settings.mjs against the session root; returns its printout. */
async function runClaudeSettings(
  $: EngineInterface,
  args: string[],
): Promise<string> {
  const root = await $.session.root()
  const script = `${$.plugin.root}/${SETTINGS_SCRIPT}`
  const command = ['node', script, ...args, '--dest', root]
  const ran = await $.process
    .run(command, { timeoutMs: SCRIPT_TIMEOUT_MS })
    .catch(() => undefined)
  if (ran === undefined) return 'devops-claude-settings could not run.'
  return `${ran.stdout}${ran.stderr}`.trim() || 'devops-claude-settings printed nothing.'
}

const CONFIG_WRITES = new Set(['set', 'unset', 'add', 'remove', 'rule'])

function isPersonOnly(word: string, rest: string): boolean {
  if (HUMAN_ONLY_WORDS.has(word)) return true
  if (word === 'config') return CONFIG_WRITES.has(shellWords(rest)[0] ?? '')
  if (word === 'closure') return shellWords(rest).length > 0
  if (word === 'strictness') return withoutFlags(shellWords(rest), ['--role']).length > 0
  if (word === 'memory') return shellWords(rest)[0] === 'forget'
  return word === 'setup' && isSetupHost(rest.split(/\s+/)[0])
}

function personOnlyText(word: string): string {
  return `/devops ${word} changes a gate, so only the person can run it by typing it; `
    + 'an agent cannot.'
}

// Seats run these for their own step; the hook acts as the seat in DEVOPS_SEAT.
const CHAIN_WORDS = new Set(['merge-ok', 'merge-deny', 'done', 'raise'])
const CHAIN_SCRIPT = 'devops-chain.mjs'
const PUSH_REPORTS = { plugin: 'devops-multi-agent-team', key: 'pushReports' } as const

const REPORT_ID = /^report-[0-9a-f]{6}$/
const GOAL_ID = /^goal-[0-9a-f]{6}$/

/** The merge report ids named in typed words, and the words left over. */
function reportIds(rest: string): { ids: string[]; words: string[] } {
  const all = shellWords(rest)
  const isReport = (w: string) => REPORT_ID.test(w)
  return { ids: all.filter(isReport), words: all.filter(w => !isReport(w)) }
}

/** `--risk REASON` and `--goal` hashes in the words left after report ids. */
function riskOverride(words: string[]): { risk?: string; goals: string[]; error?: string } {
  const goals: string[] = []
  let risk: string | undefined
  for (let i = 0; i < words.length; i += 1) {
    if (words[i] === '--goal') {
      const goal = words[i + 1]
      if (goal === undefined || !GOAL_ID.test(goal)) {
        return { goals, error: 'Usage: /devops push-ok --risk REASON --goal goal-<hex>' }
      }
      goals.push(goal)
      i += 1
      continue
    }
    if (words[i] !== '--risk') continue
    const reason = words[i + 1]
    if (reason === undefined || reason.startsWith('--') || reason.trim() === '') {
      return {
        goals,
        error: 'a risk override needs a reason: /devops push-ok REPORT... --risk REASON',
      }
    }
    risk = reason
    i += 1
  }
  return { risk, goals }
}

function approveArgs(ids: string[], goals: string[], risk?: string): string[] {
  return [
    'approve', ...ids,
    ...goals.flatMap(goal => ['--goal', goal]),
    ...(risk === undefined ? [] : ['--risk', risk]),
  ]
}

/** The person's approval of the current tree: grants one push (PUSH_KEY). */
async function grantPush(
  $: EngineInterface,
  ids: string[] = [],
  risk?: string,
  goals: string[] = [],
  implied?: Implied,
): Promise<string> {
  const tree = await headTree($)
  if (tree === undefined) return `The tree cannot be read; no push is allowed. ${NO_CHECKOUT_HINT}`
  const boardCall = ids.length > 0 || goals.length > 0
  const ran = boardCall
    ? await personChain($, approveArgs(ids, goals, risk))
    : await waitingRefusal($)
  if (!ran.ok) return `No push granted: ${ran.out ?? 'the board could not be updated'}`
  if (goals.length > 0 && ids.length === 0) {
    return `${ran.out ?? 'Risk recorded.'}\nNo push is granted until a merge report is approved.`
  }
  await $.state.set(PUSH_KEY, tree)
  await $.state.set(PUSH_REPORTS, ids)
  await $.state.set(IMPLIED_REF, implied === undefined ? false : { ...implied, tree })
  const board = ids.length > 0 ? `\n${ran.out ?? ''}`
    : '\nNo merge report waits for you, so this push approves none.'
  return `One push is allowed on tree ${tree.slice(0, 12)} (human word is final; `
    + 'same as saying "push" in chat). A missing QA PASS or Security CLEAR is '
    + 'recorded as an override, not a refusal. A new commit voids the grant. '
    + 'It is consumed by that push. Keep development running.' + board
}

/** What a chat "push" stands for at the project's strictness (scripts/devops-strictness.mjs). */
type Implied = {
  grant: boolean; approve: boolean; branch: boolean; risk: boolean
  missingQa: boolean; missingSecurity: boolean
}
const IMPLIED_REF = { plugin: 'devops-multi-agent-team', key: 'impliedPush' } as const
const IMPLIED_NOTE = { plugin: 'devops-multi-agent-team', key: 'impliedNote' } as const
const STRICTNESS_SCRIPT = 'devops-strictness.mjs'

/** The outcome of the person's chat "push", shown once to the model. */
const impliedSection = (note: string) => ({
  id: `${PLUGIN}:chat-push`,
  text: 'The person\'s message holds "push". Push first, then do everything else it asks. '
    + `What the word did:\n${untrusted(note, { source: 'chat-push' })}`,
  scope: 'session' as const,
})
const IMPLIED_RISK = 'implied by the person\'s chat "push" at the project\'s strictness'
/** Today's chat push, when the strictness cannot be read: the grant alone. */
const GRANT_ONLY: Implied = {
  grant: true, approve: false, branch: false, risk: false, missingQa: true, missingSecurity: true,
}

/** The steps a chat "push" implies, read from the checkout's strictness settings. */
async function impliedSteps($: EngineInterface): Promise<Implied> {
  const checkout = await checkoutRoot($)
  const where = checkout === undefined ? [] : ['--dest', checkout]
  const ran = await runPluginScript($, STRICTNESS_SCRIPT, ['implied', ...where])
  try {
    const steps = ran.ok ? (JSON.parse(ran.out ?? '') as { steps?: Implied }).steps : undefined
    return typeof steps?.grant === 'boolean' ? steps : GRANT_ONLY
  } catch {
    return GRANT_ONLY
  }
}

/** The merge reports waiting for the person, as the chain lists them. */
async function waitingIds($: EngineInterface): Promise<string[]> {
  const ran = await runPluginScript($, CHAIN_SCRIPT, ['waiting'])
  return reportIds(ran.out ?? '').ids
}

/**
 * The person's chat "push" with its prerequisites: the waiting merge reports
 * approved (with a risk override when the strictness allows one), the branch
 * the push needs allowed, then the grant. At prereqs 100 it implies nothing.
 */
async function chatPush($: EngineInterface): Promise<string> {
  const steps = await impliedSteps($)
  if (!steps.grant) {
    return 'Strictness prereqs is 100, so a chat "push" implies nothing: type /devops push-ok.'
  }
  const ids = steps.approve ? await waitingIds($) : []
  const first = await grantPush($, ids, undefined, [], steps)
  const granted = typeof (await $.state.get(PUSH_KEY)).value === 'string'
  if (granted || !steps.risk || ids.length === 0) return first
  return grantPush($, ids, IMPLIED_RISK, [], steps)
}

/** The end of a refusal on the publish path: no other route is to be tried. */
const STOP_NOTE = ' Stop: do not try another remote, branch, tool or command to get around this; '
  + 'report it and wait for the person.'

/** A refusal that ends with the stop note once: the person decides, no other route is tried. */
const refused = (text: string): { deny: string } =>
  ({ deny: text.includes(STOP_NOTE) ? text : `${text}${STOP_NOTE}` })

/** How much of a refused command the refusal quotes. */
const SHOWN_COMMAND_CHARS = 60

/** What a gate answers when its own check throws or times out: a refusal, never a pass. */
const gateFailed = (what: string): { deny: string } =>
  refused(`${PLUGIN}: its gate failed to evaluate, so ${what} is refused.`)

/** The refusal for a missing verdict a chat "push" may not pass over at this strictness. */
async function impliedVerdictDenial(
  $: EngineInterface, tree: string, rules: { rule: string }[],
): Promise<string | undefined> {
  const implied = (await $.state.get(IMPLIED_REF)).value
  if (implied === undefined || implied === false || implied.tree !== tree) return undefined
  const kept = rules.find(({ rule }) => (rule === 'qa-pass' ? !implied.missingQa
    : rule === 'security-clear' && !implied.missingSecurity))
  if (kept === undefined) return undefined
  const name = kept.rule === 'qa-pass' ? 'QA PASS' : 'Security CLEAR'
  return `${PLUGIN}: the ${name} for this tree is missing, and at the project's strictness a `
    + 'chat "push" does not pass over it. The person types /devops push-ok to override it, '
    + `or the seat finishes its check.${STOP_NOTE}`
}

/**
 * Whether a branch may be created because the person's chat "push" on this
 * tree implies it; the branch is then recorded as allowed.
 */
async function impliedBranch($: EngineInterface, name: string): Promise<boolean> {
  const implied = (await $.state.get(IMPLIED_REF)).value
  if (implied === undefined || implied === false || !implied.branch) return false
  const tree = await headTree($)
  if (tree === undefined || implied.tree !== tree) return false
  if ((await $.state.get(PUSH_KEY)).value !== tree) return false
  const allowed = (await $.state.get(ALLOWED_BRANCHES)).value ?? []
  await $.state.set(ALLOWED_BRANCHES, [...new Set([...allowed, name])])
  return true
}

const ALLOWED_BRANCHES = { plugin: 'devops-multi-agent-team', key: 'allowedBranches' } as const
const BOARD_PATH = 'devops-skill/thoughts/non-final/board.json'

/**
 * The refusal for a bound seat that was fired (`/devops fire`): every Bash
 * and write call it makes is refused, so its session can do nothing more.
 */
async function firedDenial($: EngineInterface): Promise<string | undefined> {
  const probe = await seatProbe($)
  const seat = probe?.exitCode === 0 ? probe.value : ''
  if (seat === '' || seat === 'orchestration') return undefined
  const root = await $.session.root()
  const text = await $.fs.read(`${root}/${BOARD_PATH}`).catch(() => '')
  let fired: Record<string, { replacement?: string }> | undefined
  try {
    fired = (JSON.parse(typeof text === 'string' ? text : '') as { fired?: typeof fired }).fired
  } catch {
    return undefined
  }
  const record = fired?.[seat]
  if (record === undefined) return undefined
  return `${PLUGIN}: seat ${seat} was fired for not doing what the person said. It may do `
    + `nothing more; seat ${record.replacement ?? 'its replacement'} holds its work. Stop now.`
}

/** A push-ok naming no report is refused while merge reports wait for the person. */
async function waitingRefusal($: EngineInterface): Promise<{ out?: string; ok: boolean }> {
  const ran = await runPluginScript($, CHAIN_SCRIPT, ['waiting'])
  const waiting = reportIds(ran.out ?? '').ids
  if (waiting.length === 0) return { ok: true }
  return {
    ok: false,
    out: `merge reports wait for you (${waiting.join(', ')}); name the ones you `
      + `approve: /devops push-ok ${waiting[0]}`,
  }
}

/**
 * Consumes the push grant. With `pushed`, also records the reports as pushed
 * (only after a successful remote push, never after a local merge).
 */
async function consumeGrant(
  $: EngineInterface, { pushed = false }: { pushed?: boolean } = {},
): Promise<void> {
  const tree = (await $.state.get(PUSH_KEY)).value
  const ids = (await $.state.get(PUSH_REPORTS)).value ?? []
  await $.state.set(PUSH_KEY, false)
  await $.state.set(PUSH_REPORTS, [])
  await $.state.set(IMPLIED_REF, false)
  if (pushed && typeof tree === 'string' && ids.length > 0) {
    await personChain($, ['pushed', '--tree', tree, ...ids])
  }
}

/** A seat's typed chain word: its own step on the board, never a push grant. */
async function seatChainWord($: EngineInterface, word: string, rest: string): Promise<string> {
  const [goal = '', ...words] = shellWords(rest)
  const says = word === 'merge-deny' || word === 'raise'
  const reason = says && !words.includes('--reason')
    ? ['--reason', words.join(' ')] : words
  const ran = await runPluginScript($, CHAIN_SCRIPT, [word, goal, ...reason])
  return `Seat ${word} (routed to the board as DEVOPS_SEAT; no push is granted): `
    + (ran.out ?? 'the board could not be updated')
}

const BUG_USAGE = 'Usage: /devops bug REPORT fine | fix N | fix YOUR ALTERNATIVE'

/** The person's answer to the BA's bug report: the behavior is fine. */
async function bugAnswer($: EngineInterface, rest: string): Promise<string> {
  const { ids, words } = reportIds(rest)
  const [decision, ...how] = words
  const [id] = ids
  if (id === undefined || ids.length !== 1) return BUG_USAGE
  if (decision !== 'fine' && decision !== 'fix') return BUG_USAGE
  if (decision === 'fix' && how.length === 0) return BUG_USAGE
  const picked = /^[0-9]+$/.test(how.join(' ')) ? ['--proposal', how.join(' ')]
    : ['--alternative', how.join(' ')]
  const args = ['bug', id, decision, ...(decision === 'fix' ? picked : [])]
  const ran = await personChain($, args)
  return ran.out ?? 'the board could not be updated'
}

/** Runs devops-memory in a project that has a .devops folder; undefined when it has none. */
async function memoryRun($: EngineInterface, args: string[]) {
  const root = await $.session.root()
  if (!(await $.fs.exists(`${root}/.devops`).catch(() => false))) return undefined
  return runPluginScript($, MEMORY_SCRIPT, args)
}

/** The checkout flag for a memory call, when the checkout is not the session root. */
async function repoFlag($: EngineInterface): Promise<string[]> {
  const checkout = await checkoutRoot($)
  return checkout === undefined ? [] : ['--repo', checkout]
}

/** The person's own memory word (override, forget): their token proves it, the script checks it. */
async function memoryWord($: EngineInterface, word: string, userArgs: string[]): Promise<string> {
  const proof = await personProof($, word, await boundArgs($, userArgs))
  if (proof === undefined) return NO_TOKEN
  const ran = await runPluginScript($, MEMORY_SCRIPT, [word, ...userArgs, ...proof])
  const out = ran.out === undefined ? undefined : redacted(ran.out, proof[1] ?? '')
  if (word === 'override') return overrideText(out)
  return fencedOutput(out ?? `/devops ${word} did nothing`)
}

/** `/devops override REASON ...`: the person's decision wins; it is logged with the reason. */
async function overrideWord($: EngineInterface, rest: string): Promise<string> {
  const typed = withoutFlags(shellWords(rest), PERSON_DROPPED)
  const args = overrideArgs(typed)
  return args === undefined ? OVERRIDE_USAGE : memoryWord($, 'override', args)
}

/** `/devops memory show|flags|learned|forget ID`: the log, and the person's forget. */
async function memoryText($: EngineInterface, rest: string): Promise<string> {
  const command = memoryCommand(withoutFlags(shellWords(rest), PERSON_DROPPED))
  if (command === undefined) return MEMORY_USAGE
  if (command[0] === 'forget') return memoryWord($, 'forget', command.slice(1))
  const ran = await memoryRun($, command)
  return ran?.out === undefined ? 'Project memory is empty.' : fencedOutput(ran.out)
}

/** Logs the lint findings that refused a commit; the note for the person if a rule is flagged. */
async function recordLintDenial($: EngineInterface, audit: AuditSummary): Promise<string> {
  const ran = await memoryRun($, ['record-lint', '--findings', lintRows(audit.findings)])
  return flagNote(ran?.out)
}

/** Logs a monitored check's result by reference to the check ledger, not by copying it. */
async function recordCheck(
  $: EngineInterface, check: string, outcome: string, attempt: number,
): Promise<void> {
  const ref = `${LEDGER_REF} attempt ${attempt}`
  const record = ['record', '--source', 'ci', '--outcome', outcome, '--rule', check]
  await memoryRun($, [...record, '--ref', ref])
}

/** Re-indexes the files a successful commit touched, once, and only where an index exists. */
async function reindexCommit($: EngineInterface): Promise<void> {
  await memoryRun($, ['touch', ...await repoFlag($)])
}

/** A real push on a tree that no verdict was overridden for: its HEAD commit is learned. */
async function learnFromPush($: EngineInterface, tree: unknown): Promise<void> {
  const overrides = (await $.state.get(OVERRIDES_KEY)).value ?? []
  if (typeof tree !== 'string' || overrides.some(row => row.tree === tree)) return
  const probe = await seatProbe($)
  const seat = probe?.exitCode === 0 && probe.value !== '' ? probe.value : 'orchestration'
  await memoryRun($, ['learn', '--seat', seat, ...await repoFlag($)])
}

/** Logs the person's push-ok over a missing or blocking verdict as an override, with its reason. */
async function recordPushOverrides(
  $: EngineInterface, rules: { rule: string; subject: string }[], what: string,
): Promise<void> {
  for (const { rule, subject } of rules) {
    const of = rule === 'qa-pass' ? 'qa' : 'security'
    const reason = `push-ok for ${what} over ${rule} (${subject})`
    const args = ['--of', of, '--rule', rule, '--case', 'push', '--reason', reason]
    await memoryWord($, 'override', args)
  }
}
const LEDGER_REF = 'devops-skill/thoughts/non-final/check-ledger.md'

const ORCHESTRATE_SCRIPT = 'devops-orchestrate.mjs'
const TOKEN_SCRIPT = 'devops-token.mjs'
const HOOK_KEY_BYTES = 24
const HEX_RADIX = 16

/** A random key from the platform's generator, as hex. */
function hookKey(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(HOOK_KEY_BYTES))
  return [...bytes].map(b => b.toString(HEX_RADIX).padStart(2, '0')).join('')
}
const HOOK_KEY_SLOT = Symbol.for('devops-multi-agent-team.hook-key')

/**
 * The hook's key for this host process, kept on globalThis and out of every seat's reach.
 * A reload of this module in the same process registers the same key; a new random key
 * would be refused while the host lives.
 */
function sessionHookKey(): string {
  const slot = globalThis as unknown as Record<symbol, string | undefined>
  const held = slot[HOOK_KEY_SLOT]
  if (typeof held === 'string') return held
  const fresh = hookKey()
  slot[HOOK_KEY_SLOT] = fresh
  return fresh
}
const HOOK_KEY_ENV = { DEVOPS_HOOK_KEY: sessionHookKey() }
const TOKEN_FLAG = '--person-token'
const UNKNOWN_TARGET = 'this write call names no file path the hook recognises, so it is refused'
const PROTECTED_WRITE_TOOL = /^(?:Write|Edit|MultiEdit|NotebookEdit)$/

/** The seat each teammate or subagent loop has named; a loop stays one seat. */
const loopSeats = new Map<string, string>()

async function boardNow($: EngineInterface): Promise<SeatBoard> {
  const root = await $.session.root()
  return seatBoard(await $.fs.read(`${root}/${BOARD_PATH}`).catch(() => ''))
}

/** The nearest folder of `path` that exists. */
async function folderOf($: EngineInterface, path: string): Promise<string> {
  let at = path.slice(0, path.lastIndexOf('/')) || '/'
  while (at !== '/' && !(await $.fs.exists(at).catch(() => true))) {
    at = at.slice(0, at.lastIndexOf('/')) || '/'
  }
  return at
}

/** Where `target` sits in its checkout, or undefined outside one. */
async function repoPath($: EngineInterface, target: string): Promise<string | undefined> {
  const path = lexicalPath(target)
  const folder = await folderOf($, path)
  const prefix = await gitOut($, folder, ['rev-parse', '--show-prefix'])
  if (prefix === undefined) return undefined
  return `${prefix}${path.slice(folder === '/' ? 1 : folder.length + 1)}`
}

/** With seat tokens on, why this loop may not change the file at `target`. */
async function loopEditDenial(
  $: EngineInterface, loop: string, target: string,
): Promise<string | undefined> {
  const board = await boardNow($)
  if (!tokensOn(board) || isNotePath(target)) return undefined
  const file = await repoPath($, target)
  return file === undefined ? undefined : codeEditDenial(board, loopSeats.get(loop), file)
}

/** The repo paths `git diff` names in `folder`; the staged ones with `--cached`. */
async function diffNames($: EngineInterface, folder: string, args: string[]): Promise<string[]> {
  const out = await gitOut($, folder, ['diff', ...args, '--name-only'])
  return (out ?? '').split('\n').filter(file => file !== '')
}

/** The refusal of a commit that would take a file outside the loop's work. */
async function loopCommitDenial(
  $: EngineInterface, loop: string, command: string,
): Promise<string | undefined> {
  const commit = commitInfo(command)
  const board = await boardNow($)
  if (!commit.isCommit || !tokensOn(board)) return undefined
  if (stagesThenCommits(command)) return 'stage with git add first, then commit on its own'
  const folder = await $.session.cwd()
  const staged = await diffNames($, folder, ['--cached'])
  const tracked = commit.stagesAll ? await diffNames($, folder, []) : []
  return [...staged, ...tracked].filter(file => !isNotePath(file))
    .map(file => codeEditDenial(board, loopSeats.get(loop), file))
    .find(reason => reason !== undefined)
}

/** The refusal of a command that writes or commits code outside the loop's work. */
async function loopShellDenial(
  $: EngineInterface, loop: string, command: string,
): Promise<string | undefined> {
  const cwd = await $.session.cwd()
  for (const target of writeTargets(command)) {
    const path = target.startsWith('/') ? target : `${cwd}/${target}`
    const denial = await loopEditDenial($, loop, path)
    if (denial !== undefined) return denial
  }
  return loopCommitDenial($, loop, command)
}

/** The reason to refuse a write tool's call, if there is one. */
async function writeDenial(
  $: EngineInterface, loop: string | undefined, target: string | undefined,
): Promise<string | undefined> {
  if (target !== undefined && SEAT_KEY_NAME.test(target)) return SEAT_KEY_REASON
  if (target !== undefined && !isProtectedLocation(target)) {
    return loop === undefined ? undefined : loopEditDenial($, loop, target)
  }
  if (loop === undefined && !(await seatIsBound($))) return undefined
  return target === undefined ? UNKNOWN_TARGET : PROTECTED_REASON
}

type ServerCall = Record<string, unknown> & { tool: string; agentId?: string }

/** Orchestration's token, once this session has seen it issued. */
let heldToken: string | undefined

const keepToken = (output: unknown): void => {
  heldToken = orchestrationToken(output) ?? heldToken
}

/** The file a write tool's call names. */
function fileTargetOf(e: unknown): string | undefined {
  const call = e as { file_path?: unknown; notebook_path?: unknown; path?: unknown }
  const target = call.file_path ?? call.notebook_path ?? call.path
  return typeof target === 'string' ? target : undefined
}

/** The person's words that change the project's state (vision, answer, satisfied, continue, messages). */
async function wordRun($: EngineInterface, word: string, args: string[]): Promise<string> {
  // The publication words read the gate's checkout, wherever the root is.
  const repo = REPO_WORDS.has(word) ? await checkoutRoot($) : undefined
  const where = repo === undefined ? [] : ['--repo', repo]
  const since = new Date().toISOString()
  const ran = await runPluginScript($, ORCHESTRATE_SCRIPT, [word, ...args, ...where])
  return ran.out === undefined ? await unknownOutcome($, word, since) : fencedOutput(ran.out)
}

/**
 * A word that timed out or printed nothing: its outcome is unknown, so the
 * word log is read before anyone runs it again.
 */
async function unknownOutcome($: EngineInterface, word: string, since: string): Promise<string> {
  const lead = `/devops ${word} did not answer`
  const checked = await runPluginScript($, ORCHESTRATE_SCRIPT, ['outcome', word, since])
  const found = parsedOutcome(checked.out, 'outcome')
  if (found === 'applied') return `${lead}, but the log shows it was applied. Do not run it again.`
  if (found === 'refused') return `${lead}; the log shows it was refused, so nothing changed.`
  const decision = parsedOutcome(checked.out, 'decision')
  if (decision === 'rerun') {
    return `${lead}, and the log has no record of it. The board, the clock and the loop were `
      + 'not written since it started, so nothing changed and it may be run again.'
  }
  return `${lead}, and the log has no record of it. A log write can fail, so check the `
    + 'state before running it again.'
}

function parsedOutcome(out: string | undefined, key: 'outcome' | 'decision'): string | undefined {
  try {
    const value = (JSON.parse(out ?? '') as Record<string, unknown>)[key]
    return typeof value === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

const UNBOUND_WARNING = 'WARNING: "unbound" can also mean the hook child cannot see the seat\'s '
  + 'environment (printenv exits 1 for both). Run /devops identity once inside a seat session '
  + 'to confirm the seat shows as a bound seat.'
const NO_TOKEN = 'the person token could not be issued, so nothing was run. Another session may '
  + 'hold the hook key: close every Claude Code session open on this project, start one and type '
  + 'the command again'

/** The argument list the script hashes: the word's args, repo flags, then `--dest`. */
async function boundArgs($: EngineInterface, args: string[], word?: string): Promise<string[]> {
  const root = await $.session.root()
  const repo = word !== undefined && REPO_WORDS.has(word) ? await checkoutRoot($) : undefined
  const where = repo === undefined ? [] : ['--repo', repo]
  return [...args, ...where, '--dest', root]
}

/** The person's word: typed flags dropped, the issued token appended. */
async function personWord($: EngineInterface, word: string, rest: string): Promise<string> {
  const userArgs = withoutFlags(shellWords(rest), PERSON_DROPPED)
  const proof = await personProof($, word, await boundArgs($, userArgs, word))
  if (proof === undefined) return NO_TOKEN
  const out = await wordRun($, word, [...userArgs, ...proof])
  if (word === 'token-issue') keepToken(out)
  return redacted(out, proof[1])
}

/** The text with the token removed: it must never reach the transcript. */
const redacted = (text: string, token: string): string => text.split(token).join('[token]')

/** A seat's word: it speaks only as itself, so `--as` and any token are dropped. */
const seatWord = ($: EngineInterface, word: string, rest: string): Promise<string> =>
  wordRun($, word, withoutFlags(shellWords(rest), OTHER_DROPPED))

/** The token for the person's word, bound to `bound`, or undefined when it could not be issued. */
async function personProof(
  $: EngineInterface, word: string, bound: string[],
): Promise<[flag: string, token: string] | undefined> {
  const issue = () => runPluginScript(
    $, TOKEN_SCRIPT, ['issue', '--word', word, '--args', JSON.stringify(bound)], HOOK_KEY_ENV,
  )
  let issued = await issue()
  if (!issued.ok) {
    await runPluginScript($, TOKEN_SCRIPT, ['register'], HOOK_KEY_ENV)
    issued = await issue()
  }
  return issued.ok && issued.out !== undefined ? [TOKEN_FLAG, issued.out] : undefined
}

/** A chain command that is the person's, with the token the chain script checks. */
async function personChain($: EngineInterface, args: string[]) {
  const [word = '', ...rest] = args
  const proof = await personProof($, word, await boundArgs($, rest))
  if (proof === undefined) return { out: NO_TOKEN, ok: false }
  const ran = await runPluginScript($, CHAIN_SCRIPT, [...args, ...proof])
  return { ...ran, out: ran.out === undefined ? undefined : redacted(ran.out, proof[1]) }
}

/** Typed flags dropped for the person: the hook sets the folder and the token itself. */
const PERSON_DROPPED = ['--dest', '--repo', '--tree', TOKEN_FLAG] as const
/** Typed flags dropped for anyone else: only the person may speak for a seat with `--as`. */
const OTHER_DROPPED = ['--dest', '--as', '--repo', '--tree', TOKEN_FLAG] as const
const REPO_WORDS = new Set([
  'publication', 'publish-sign', 'publish-deny', 'publish-approve', 'push-scope', 'allocate',
  'advance', 'sign', 'strictness', 'seat-move',
])

/** Whether the hook's caller must be treated as a bound seat. */
async function seatIsBound($: EngineInterface): Promise<boolean> {
  const probe = await seatProbe($)
  if (probe === undefined) return true
  if (probe.exitCode === 1 && probe.value === '') return false
  return probe.exitCode !== 0 || !['', 'orchestration'].includes(probe.value)
}

type Probe = { exitCode: number; value: string }

/** What `printenv DEVOPS_SEAT` printed in a child of the hook; undefined when it cannot run. */
async function seatProbe($: EngineInterface): Promise<Probe | undefined> {
  const ran = await $.process
    .run(['printenv', 'DEVOPS_SEAT'], { timeoutMs: SCRIPT_TIMEOUT_MS })
    .catch(() => undefined)
  return ran === undefined ? undefined : { exitCode: ran.exitCode, value: ran.stdout.trim() }
}

/** `/devops identity`: the script's facts, then what the hook's own probe saw. */
async function identityText($: EngineInterface): Promise<string> {
  const facts = await wordRun($, 'identity', [])
  const probe = await seatProbe($)
  const seen = probe === undefined
    ? 'could not run (treated as a bound seat)'
    : `exit ${probe.exitCode}, value "${probe.value}"`
  const bound = await seatIsBound($)
  return `${facts}\n${UNBOUND_WARNING}\nhook probe: printenv DEVOPS_SEAT -> ${seen}; `
    + `the Bash seal treats this caller as ${bound ? 'a bound seat' : 'unbound or orchestration'}`
}

/** The words without the named flags and their values; a body after `--` is kept as typed. */
function withoutFlags(words: string[], names: readonly string[]): string[] {
  const stop = words.indexOf('--')
  const head = stop === -1 ? words : words.slice(0, stop)
  const body = stop === -1 ? [] : words.slice(stop)
  const kept = head.filter((w, i) => !names.includes(w) && !names.includes(head[i - 1] ?? ''))
  return [...kept, ...body]
}

const LOAD_USAGE = 'Usage: /devops load REPORT approve|decline [REASON]'

/** The person's answer to the BA's load report. */
async function loadAnswer($: EngineInterface, rest: string): Promise<string> {
  const { ids, words } = reportIds(rest)
  const [decision, ...why] = words
  const [id] = ids
  if (id === undefined || ids.length !== 1) return LOAD_USAGE
  if (decision !== 'approve' && decision !== 'decline') return LOAD_USAGE
  const reason = why.length > 0 ? ['--reason', why.join(' ')] : []
  const ran = await personChain($, ['load', id, decision, ...reason])
  return ran.out ?? 'the board could not be updated'
}

function isHuman(e: unknown): boolean {
  return (e as { origin?: { kind?: unknown } }).origin?.kind === 'composer'
}
const LINT_MODE_REF = { plugin: 'devops-multi-agent-team', key: 'commentAudit' } as const
const BRIEFED_REF = { plugin: 'devops-multi-agent-team', key: 'briefed' } as const
const STANDARDS_REF = { plugin: 'devops-multi-agent-team', key: 'standards' } as const
const STANDARDS_FILE_REF = { plugin: 'devops-multi-agent-team', key: 'standardsFile' } as const

/** The standards summary, read again only when .devops/standards.json changed since the last read. */
async function currentStandards($: EngineInterface, root: string): Promise<string> {
  const text = await $.fs.read(`${root}/.devops/standards.json`).catch(() => '')
  const seen = await $.state.get(STANDARDS_FILE_REF)
  const cached = await $.state.get(STANDARDS_REF)
  if (seen.value === text && cached.value !== undefined) return cached.value
  const summary = (await readStandards($, root)) ?? ''
  await $.state.set(STANDARDS_REF, summary)
  await $.state.set(STANDARDS_FILE_REF, text)
  return summary
}
const MINDMAP_OVERVIEW = '.devops/mindmap/OVERVIEW.md'
const MINDMAP_TEXT_OVERRIDE = '.devops/mindmap/text.json'
const MAX_OVERVIEW_CHARS = 4000

/** The mind-map wording: package defaults, overridden key by key. */
async function mindmapText($: EngineInterface, root: string): Promise<Record<string, string>> {
  const parse = (raw: unknown): Record<string, string> => {
    try {
      const text = (JSON.parse(typeof raw === 'string' ? raw : '') as { text?: Record<string, unknown> }).text ?? {}
      return Object.fromEntries(Object.entries(text).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    } catch {
      return {}
    }
  }
  const defaults = parse(await $.fs.read(`${$.plugin.root}/mindmap-text.json`).catch(() => ''))
  const project = parse(await $.fs.read(`${root}/${MINDMAP_TEXT_OVERRIDE}`).catch(() => ''))
  return { ...defaults, ...project }
}

async function detect($: EngineInterface): Promise<Found[]> {
  const root = await $.session.root()
  const ran = await $.process
    .run(
      ['node', `${$.plugin.root}/scripts/devops-setup.mjs`, 'detect', '--json', '--dest', root],
      { timeoutMs: SCRIPT_TIMEOUT_MS },
    )
    .catch(() => undefined)
  if (ran === undefined || ran.exitCode !== 0) return []
  try {
    return JSON.parse(ran.stdout) as Found[]
  } catch {
    return []
  }
}

const PUSH_KEY = { plugin: 'devops-multi-agent-team', key: 'pushAuthorized' } as const
const OVERRIDES_KEY = { plugin: 'devops-multi-agent-team', key: 'overrides' } as const

/** The HEAD tree of a git call's worktree, or of the session checkout. */
async function headTreeFor(
  $: EngineInterface, call?: GitCall,
): Promise<string | undefined> {
  if (call !== undefined) {
    const hash = await gitAs($, call, ['rev-parse', 'HEAD^{tree}']) ?? ''
    return /^[0-9a-f]{40}$/.test(hash) ? hash : undefined
  }
  return headTree($)
}

/** The publish check shared by every path that publishes (git push, GitHub write tools). */
async function publishDenial(
  $: EngineInterface, what: string, call?: GitCall,
): Promise<string | undefined> {
  const tree = await headTreeFor($, call)
  if (tree === undefined) {
    return `${PLUGIN}: ${what} is refused: the tree cannot be read. ${NO_CHECKOUT_HINT}${STOP_NOTE}`
  }
  const granted = (await $.state.get(PUSH_KEY)).value
  if (granted !== tree) {
    return `${PLUGIN}: ${what} is refused until the person authorizes it `
      + '(/devops push-ok, or "push" in chat) on the current tree. '
      + `Their word is final and overrides seat gates for that one push.${STOP_NOTE}`
  }
  const qa = await latestQaVerdict($)
  const security = await latestSecurityVerdict($)
  const rules: { rule: string; subject: string }[] = []
  if (qa.verdict !== 'PASS' || qa.tree !== tree) {
    rules.push({ rule: 'qa-pass', subject: qa.verdict ?? 'none' })
  }
  if (security.verdict !== 'CLEAR' || security.tree !== tree) {
    rules.push({ rule: 'security-clear', subject: security.verdict ?? 'none' })
  }
  const strict = await impliedVerdictDenial($, tree, rules)
  if (strict !== undefined) return strict
  if (rules.length > 0) {
    const past = (await $.state.get(OVERRIDES_KEY)).value ?? []
    const stamped = new Date().toISOString()
    const recorded = rules.map(({ rule, subject }) => ({
      tree, rule, verdict: subject, what, at: stamped,
    }))
    await $.state.set(OVERRIDES_KEY, [...past, ...recorded])
    await $.state.set(
      { plugin: 'devops-multi-agent-team', key: 'lastOverride' } as const,
      recorded[recorded.length - 1],
    )
    await recordPushOverrides($, rules, what)
  }
  return undefined
}

const GITHUB_READ = /^(?:get_|list_|search_)|_read$|^run_secret_scanning$/
const GITHUB_WRITES = [
  'create_pull_request', 'merge_pull_request', 'push_files', 'create_or_update_file', 'delete_file',
  'update_pull_request_branch', 'enable_pr_auto_merge', 'create_branch',
] as const

/** GitHub tools refused outright: they write file content that is not the checked HEAD, or merge. */
const GITHUB_REFUSED = new Set([
  'push_files', 'create_or_update_file', 'delete_file',
  'merge_pull_request', 'enable_pr_auto_merge', 'update_pull_request_branch',
])

const GITHUB_TOOL = /^mcp__.*github.*__.+$/i

/** `owner/repo` of a remote URL (https, ssh or a proxy path), lower-cased. */
function repoOf(url: string): string | undefined {
  const match = /([^/:]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.trim())
  return match === null ? undefined : `${match[1]}/${match[2]}`.toLowerCase()
}

/** Refuses a GitHub tool that writes content, or one aimed at another repository than origin. */
async function githubTargetDenial(
  $: EngineInterface, tool: string, owner: unknown, repo: unknown,
): Promise<string | undefined> {
  if (GITHUB_REFUSED.has(tool)) {
    return `${PLUGIN}: GitHub ${tool} is refused: it writes files that are not the checked HEAD, `
      + `or merges. Push HEAD with git push <remote> HEAD; the person merges on GitHub.${STOP_NOTE}`
  }
  return repoDenial($, `GitHub ${tool}`, `${String(owner ?? '')}/${String(repo ?? '')}`)
}

/** Refuses a write aimed at another repository than this checkout's origin. */
async function repoDenial(
  $: EngineInterface, what: string, target: string,
): Promise<string | undefined> {
  const checkout = await checkoutRoot($)
  const origin = checkout === undefined
    ? undefined
    : await gitOut($, checkout, ['remote', 'get-url', 'origin'])
  const home = origin === undefined ? undefined : repoOf(origin)
  if (home !== undefined && home === target.toLowerCase()) return undefined
  return `${PLUGIN}: ${what} is refused: it names ${target}, `
    + `not this checkout's origin (${home ?? 'none'}).${STOP_NOTE}`
}

/** The newest note whose name starts with `prefix`, read from the thought folders. */
async function newestNote(
  $: EngineInterface, prefix: string,
): Promise<{ text: string; file: string } | undefined> {
  const root = await $.session.root()
  const notes: { path: string; mtimeMs: number }[] = []
  for (const dir of THOUGHT_DIRS) {
    const entries = await $.fs.list(`${root}/${dir}`).catch(() => [])
    for (const entry of entries) {
      if (entry.kind === 'file' && entry.name.startsWith(prefix) && entry.name.endsWith('.md')) {
        notes.push({ path: `${root}/${dir}/${entry.name}`, mtimeMs: entry.mtimeMs })
      }
    }
  }
  const newest = notes.sort((a, b) => b.mtimeMs - a.mtimeMs)[0]
  if (newest === undefined) return undefined
  return { text: await $.fs.read(newest.path).catch(() => ''), file: newest.path }
}

async function latestQaVerdict($: EngineInterface): Promise<{
  verdict: 'PASS' | 'BLOCKED' | undefined; tree?: string; file?: string
}> {
  const note = await newestNote($, 'qa-')
  if (note === undefined) return { verdict: undefined }
  return { verdict: verdictOf(note.text), tree: treeOf(note.text), file: note.file }
}

async function latestSecurityVerdict($: EngineInterface): Promise<{
  verdict: 'CLEAR' | 'BLOCKED' | undefined; tree?: string
}> {
  const note = await newestNote($, 'security-')
  if (note === undefined) return { verdict: undefined }
  return { verdict: securityVerdictOf(note.text), tree: treeOf(note.text) }
}

const GIT_TIMEOUT_MS = 10000

/** How the status line shows the grant: it counts only for the current tree. */
function grantText(granted: string | false, tree: string | undefined): string {
  if (granted === false) return 'no'
  return granted === tree ? 'yes (one push)' : 'no (the grant is for another tree)'
}

/** git's output in `dir`, trimmed, or undefined when git fails. */
async function gitOut(
  $: EngineInterface, dir: string, args: string[],
): Promise<string | undefined> {
  const argv = ['git', '-C', dir, ...args]
  const ran = await $.process.run(argv, { timeoutMs: GIT_TIMEOUT_MS }).catch(() => undefined)
  return ran?.exitCode === 0 ? ran.stdout.trim() : undefined
}

const OWN_CONFIG = ['--local', '--no-includes']

/** What to do when no checkout can be found, said with every refusal for that reason. */
const NO_CHECKOUT_HINT = 'The session root is not in a git repository and the shell is not '
  + 'in one under it: cd into the repository, then try again.'

/** True when `dir` is `root` or lies below it. */
const isWithin = (dir: string, root: string): boolean => {
  const base = root.replace(/\/+$/, '')
  return dir === base || dir.startsWith(`${base}/`)
}

/** The checkout the gate reads and pushes from: the repository holding the session root, or. */
async function checkoutRoot($: EngineInterface): Promise<string | undefined> {
  const root = await $.session.root()
  const home = await gitOut($, root, ['rev-parse', '--show-toplevel'])
  if (home !== undefined) return home
  const cwd = await $.session.cwd().catch(() => undefined)
  if (cwd === undefined) return undefined
  const shell = await gitOut($, cwd, ['rev-parse', '--show-toplevel'])
  return shell !== undefined && isWithin(shell, root) ? shell : undefined
}

/** The tree the push would send: HEAD^{tree}, or undefined when git cannot say. */
async function headTree($: EngineInterface): Promise<string | undefined> {
  const checkout = await checkoutRoot($)
  if (checkout === undefined) return undefined
  const hash = await gitOut($, checkout, ['rev-parse', 'HEAD^{tree}']) ?? ''
  return /^[0-9a-f]{40}$/.test(hash) ? hash : undefined
}

/** The publication branch the person marked (`devops.publication` in git config), or undefined. */
async function publicationOf($: EngineInterface): Promise<string | undefined> {
  const checkout = await checkoutRoot($)
  if (checkout === undefined) return undefined
  const name = await gitOut($, checkout, ['config', '--get', 'devops.publication', ...OWN_CONFIG])
  return name === undefined || name === '' ? undefined : name
}

/** The branch checked out now, or undefined when HEAD is detached or git cannot say. */
async function currentBranch($: EngineInterface): Promise<string | undefined> {
  const checkout = await checkoutRoot($)
  if (checkout === undefined) return undefined
  const name = await gitOut($, checkout, ['rev-parse', '--abbrev-ref', 'HEAD'])
  return name === undefined || name === 'HEAD' ? undefined : name
}

/** True when the push lands on a side branch only: no push-ok is needed. */
async function sidePush($: EngineInterface, command: string): Promise<boolean> {
  // Only a git push is the seat's own work; a PR still needs push-ok.
  if (!/(?:^|[;&|]\s*)git\s/.test(command) || !namesPush(command)) return false
  const publication = await publicationOf($)
  const target = pushTarget(command) ?? await currentBranch($)
  if (target === undefined || !isSideBranch(target, publication)) return false
  return await pushScopeSetting($) !== 'all'
}

const UNREADABLE = `${PLUGIN}: a git command near the publication branch is refused: part of the `
  + 'command (an expansion, a variable or a quoted program text) cannot be read, so the branch '
  + 'it moves cannot be told. Type the git command out on its own.'

const UNSAFE_GIT_ENV = /^GIT_(?!AUTHOR_|COMMITTER_|EDITOR=|MERGE_AUTOEDIT=)/

const UNREAD = Symbol('unreadable')
type Landing = string | undefined | typeof UNREAD

/** The shell's directory, or the session root when the shell cannot say. */
async function shellDir($: EngineInterface): Promise<string> {
  return await $.session.cwd().catch(() => undefined) ?? await $.session.root()
}

/** git's output for a call as the shell would run it: in the shell's directory. */
async function gitAs(
  $: EngineInterface, call: GitCall, args: string[],
): Promise<string | undefined> {
  const options = [
    ...call.dirs.flatMap(dir => ['-C', dir]),
    ...(call.gitDir === undefined ? [] : ['--git-dir', call.gitDir]),
    ...(call.workTree === undefined ? [] : ['--work-tree', call.workTree]),
  ]
  return gitOut($, await shellDir($), [...options, ...args])
}

const HERE: GitCall = {
  sub: undefined, args: [], dirs: [], configs: [], env: [], opaque: false, dynamic: false,
}

/** The branch a git call lands on; unreadable when git cannot be asked in its folder. */
async function landingOf($: EngineInterface, call: GitCall): Promise<Landing> {
  const name = await gitAs($, call, ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (name === undefined) return UNREAD
  return name === 'HEAD' ? undefined : name
}

/** The refusal for a branch mover aimed at, or standing on, the publication branch. */
async function moverDenial(
  $: EngineInterface, found: { call: GitCall; mover: Mover }[], publication: string,
): Promise<string | undefined> {
  for (const { call, mover } of found) {
    const landing = await landingOf($, call)
    const where = landing === UNREAD ? publication : landing
    if (!nearPublication(mover, { publication, landing: where })) continue
    return `${PLUGIN}: git ${mover.verb} near the publication branch ${publication} is refused: `
      + 'it moves a branch without the gate seeing the tree that lands. Merge a side branch '
      + 'with git merge, or ask the person.'
  }
  return undefined
}

/** The refusal when a setting makes a merge commit a tree other than the checked one. */
async function mergeSettingDenial(
  $: EngineInterface, call: GitCall, publication: string,
): Promise<string | undefined> {
  if (call.configs.length > 0 || call.env.some(word => UNSAFE_GIT_ENV.test(word))) {
    return `${PLUGIN}: a merge into the publication branch ${publication} is refused: a -c `
      + 'option or a GIT_* variable on the command can change what the merge commits.'
  }
  const config = await gitAs($, call, ['config', '--get-regexp', '^(merge|branch|rerere)\\.'])
  const key = mergeSettingIn(config ?? '', publication)
  return key === undefined ? undefined
    : `${PLUGIN}: a merge into the publication branch ${publication} is refused: the setting `
      + `${key} changes what a merge commits, so the tree the gate checked would not be the `
      + 'tree that lands. Remove the setting (the person may), then merge.'
}

/** What a `git merge` needs when it lands on the publication branch. */
async function mergeGate(
  $: EngineInterface, command: string, reading: Reading,
): Promise<{ deny?: string; consume?: boolean }> {
  const merges = mergeCalls(reading)
  const movers = reading.calls.flatMap(call => {
    const mover = moverOf(call)
    return mover === undefined ? [] : [{ call, mover }]
  })
  const unreadable = reading.opaque && /\bgit\b/i.test(command)
  if (merges.length === 0 && movers.length === 0 && !unreadable) return {}
  const publication = await publicationOf($)
  if (publication === undefined) return {}
  if (unreadable) return { deny: UNREADABLE }
  const moved = await moverDenial($, movers, publication)
  if (moved !== undefined) return { deny: moved }
  return merges.length === 0 ? {} : mergeLanding($, command, merges, publication)
}

/** The gate for the merge calls of a command, once a publication branch is marked. */
async function mergeLanding(
  $: EngineInterface, command: string, merges: GitCall[], publication: string,
): Promise<{ deny?: string; consume?: boolean }> {
  const infos = merges.map(mergeOf)
  if (infos.every(merge => merge.noop)) return {}
  const landings = await Promise.all(merges.map(call => landingOf($, call)))
  const [merge] = merges
  const [info] = infos
  const single = isSingleCommand(command) && merges.length === 1
  if (!single || merge === undefined || info === undefined) {
    const here = await landingOf($, HERE)
    const named = [here, ...landings, ...checkoutTargets(command)]
    return named.some(name => name === publication || name === UNREAD)
      ? { deny: `${PLUGIN}: a merge near the publication branch is refused in a longer command: `
        + 'run the merge as a command of its own, on the branch it is meant for.' }
      : {}
  }
  if (landings[0] === UNREAD) return { deny: UNREADABLE }
  if (landings[0] !== publication) return {}
  return mergeInto($, merge, info, publication)
}

/** The gate for one merge that lands on the publication branch. */
async function mergeInto(
  $: EngineInterface, call: GitCall, merge: ReturnType<typeof mergeOf>, publication: string,
): Promise<{ deny?: string; consume?: boolean }> {
  if (merge.deferred || merge.strategy) {
    return { deny: `${PLUGIN}: a merge into the publication branch ${publication} commits in one `
      + 'step with the default strategy: no --no-commit, --squash, --continue, -s or -X, so the '
      + 'gate sees the tree that lands.' }
  }
  const setting = await mergeSettingDenial($, call, publication)
  if (setting !== undefined) return { deny: setting }
  const tree = merge.branch === undefined ? undefined : await mergedTree($, call, merge.branch)
  if (tree === undefined) {
    return { deny: `${PLUGIN}: git merge into the publication branch ${publication} is refused: `
      + 'the tree it would make cannot be computed (name one branch, with no conflicts).' }
  }
  const gated = await gateDenial($, { tree })
  if (gated !== undefined) return { deny: gated }
  const denied = await publishDenial(
    $, `git merge into the publication branch ${publication}`, call,
  )
  return denied === undefined ? { consume: true } : { deny: denied }
}

/** The tree `git merge BRANCH` would make, without touching the checkout, or undefined. */
async function mergedTree(
  $: EngineInterface, call: GitCall, branch: string,
): Promise<string | undefined> {
  const out = await gitAs($, call, ['merge-tree', '--write-tree', 'HEAD', branch])
  const tree = out?.split('\n')[0] ?? ''
  return /^[0-9a-f]{40}$/.test(tree) ? tree : undefined
}

/** The push scope the person set (`devops.pushScope`): `publication` by default, or `all`. */
async function pushScopeSetting($: EngineInterface): Promise<string> {
  const checkout = await checkoutRoot($)
  if (checkout === undefined) return 'publication'
  const read = ['config', '--get', 'devops.pushScope', ...OWN_CONFIG]
  return await gitOut($, checkout, read) ?? 'publication'
}

/** The publication gate, read from the orchestrator's `publication` word. */
/** What the publication word prints. */
type Gate = {
  gate?: { complete?: unknown; next?: unknown }; ready?: unknown; blockers?: unknown
}

/** The publication gate's refusal, read from the orchestrator's word. */
async function gateDenial(
  $: EngineInterface, { tree }: { tree?: string } = {},
): Promise<string | undefined> {
  const repo = await checkoutRoot($)
  const where = repo === undefined ? [] : ['--repo', repo]
  const asked = tree === undefined ? [] : ['--tree', tree]
  const args = ['publication', ...where, ...asked]
  const { out, ok } = await runPluginScript($, ORCHESTRATE_SCRIPT, args)
  let word: Gate = {}
  try {
    word = JSON.parse((out ?? '').split('\n').at(-1) ?? '')
  } catch {
    word = {}
  }
  const gate = word.gate
  if (!ok || gate === undefined) {
    return `${PLUGIN}: publication is refused: the publication gate cannot be read.`
  }
  if (gate.complete === true && word.ready !== true) {
    const left = Array.isArray(word.blockers) ? word.blockers.join('; ') : 'work remains'
    return `${PLUGIN}: publication is refused: signed, but the work is not ready (${left}).`
  }
  if (gate.complete === true) return undefined
  return `${PLUGIN}: publication is refused until the gate is signed; the next signature is `
    + `${String(gate.next ?? 'none')} `
    + '(order: researcher, coder, reviewer, qa, security, ba, client, then push-ok).'
}

const WIDENING_SETTINGS = '^(push\\.followtags|push\\.recursesubmodules|remote\\..*\\.mirror)$'

/** True for a `key value` line of a setting that widens a push. */
function widens(line: string): boolean {
  const [key = '', value = ''] = line.toLowerCase().split(/ (.*)/)
  if (key === 'push.recursesubmodules') return !['no', 'false', 'off', '0', 'check'].includes(value)
  return ['true', 'yes', 'on', '1'].includes(value)
}

/** Refuses a push the gate cannot match to the checked tree. */
async function pushSetupDenial($: EngineInterface, what: string): Promise<string | undefined> {
  const cwd = await $.session.cwd()
  const home = await checkoutRoot($)
  if (home === undefined) return `${PLUGIN}: ${what} is refused. ${NO_CHECKOUT_HINT}`
  if (await gitOut($, cwd, ['rev-parse', '--show-toplevel']) !== home) {
    return `${PLUGIN}: ${what} is refused: run it from the session's checkout (${home}); `
      + `the shell is in ${cwd}.`
  }
  const settings = (await gitOut($, home, ['config', '--get-regexp', WIDENING_SETTINGS]) ?? '')
    .split('\n').filter(widens)
  if (settings.length > 0) {
    return `${PLUGIN}: ${what} is refused: ${settings.join(', ')} would send more than HEAD.`
  }
  return undefined
}

/** The git aliases the project defines, by lower-case name; none when git cannot say. */
async function aliasMap($: EngineInterface, command: string): Promise<Map<string, string>> {
  if (!GIT_WORD.test(command)) return new Map()
  const config = await gitOut($, await shellDir($), ['config', '--get-regexp', '^alias\\.']) ?? ''
  return new Map(config.split('\n').flatMap(line => {
    const match = /^alias\.(\S+) (.*)$/.exec(line)
    return match === null ? [] : [[(match[1] ?? '').toLowerCase(), match[2] ?? ''] as const]
  }))
}

const GIT_WORD = /(?:^|[^\w.-])git(?![\w.])/i

/** The git aliases this command uses whose body pushes or runs a shell command. */
function pushAliasesIn(aliases: ReadonlyMap<string, string>, command: string): string[] {
  const words = command.replace(/[\\'"]/g, '').toLowerCase().split(/[^\w.-]+/)
  const pushes = (name: string, seen: Set<string>): boolean => {
    const body = aliases.get(name)
    if (body === undefined || seen.has(name)) return false
    seen.add(name)
    if (body.startsWith('!') || namesPush(body)) return true
    return pushes(body.trim().split(/\s+/)[0]?.toLowerCase() ?? '', seen)
  }
  return [...new Set(words.filter(word => pushes(word, new Set())))]
}

const CHECK_BINARIES = new Set([
  'make', 'cmake', 'ctest', 'npm', 'npx', 'pnpm', 'yarn', 'pytest', 'ruff', 'mypy', 'pyright', 'bundle', 'rubocop', 'composer',
  'mix', 'rebar3', 'cabal', 'stack', 'dune', 'opam', 'sbt', 'gradle', './gradlew', 'mvn', './mvnw', 'fpm', 'eslint', 'tsc', 'prettier',
  'jest', 'vitest', 'phpunit', 'hlint', 'shfmt', 'shellcheck', 'hadolint', 'tflint', 'checkov', 'trivy', 'gitleaks', 'actionlint',
  'cargo', 'go', 'dotnet', 'python', 'python3', 'node', 'dart', 'flutter', 'swift', 'zig', 'terraform', 'clj-kondo', 'clojure', 'lein',
  'luacheck', 'busted', 'stylua', 'gdformat', 'gdlint', 'Rscript', 'julia', 'sqlfluff', 'stylelint', 'html-validate', 'ormolu', 'bandit',
  'pip-audit', 'govulncheck', 'staticcheck', 'clippy-driver', 'cppcheck', 'clang-tidy', 'codeql',
])
const DEFAULT_RETRY_CAP = 3
const MAX_RETRY_CAP = 10
const MAX_SHOWN_FINDINGS = 6

/** "cargo test --locked" -> "cargo test"; "pytest -q" -> "pytest". Words that are flags or placeholders are not part of the key. */
function checkKeyOf(words: string[]): string | undefined {
  const first = words[0]
  if (first === undefined || !CHECK_BINARIES.has(first)) return undefined
  const second = words[1]
  return second !== undefined && /^[a-z][a-z0-9:_-]*$/.test(second) ? `${first} ${second}` : first
}

async function knownChecks($: EngineInterface): Promise<Set<string>> {
  const root = await $.session.root()
  const text = await $.fs.read(`${root}/.devops/languages.json`).catch(() => $.fs.read(`${$.plugin.root}/languages.json`)).catch(() => '')
  const keys = new Set<string>()
  try {
    const data = JSON.parse(typeof text === 'string' ? text : '') as { languages?: { validate?: string[] }[] }
    for (const language of data.languages ?? []) {
      for (const line of language.validate ?? []) {
        const key = checkKeyOf(line.trim().split(/\s+/))
        if (key !== undefined) keys.add(key)
      }
    }
  } catch { /* no data file: nothing is monitored */ }
  return keys
}

async function checkRunBy($: EngineInterface, command: string): Promise<string | undefined> {
  const known = await knownChecks($)
  for (const segment of classifySegments(command)) {
    const words = segment.split(/\s+/).filter(Boolean)
    while (startsWithRunner(words)) words.shift()
    const key = checkKeyOf(words)
    if (key !== undefined && (known.has(key) || known.has(words[0] ?? ''))) return key
  }
  return undefined
}

async function retryCap($: EngineInterface): Promise<number> {
  const root = await $.session.root()
  const text = await $.fs.read(`${root}/.devops/project.md`).catch(() => '')
  const m = /check retry cap\*\* for auto-correction: `(\d+)`/.exec(typeof text === 'string' ? text : '')
  const cap = m ? Number(m[1]) : DEFAULT_RETRY_CAP
  return cap >= 1 && cap <= MAX_RETRY_CAP ? cap : DEFAULT_RETRY_CAP
}

async function appendLedger($: EngineInterface, row: string): Promise<void> {
  const root = await $.session.root()
  if (!(await $.fs.exists(`${root}/.devops`).catch(() => false))) return
  const file = `${root}/devops-skill/thoughts/non-final/check-ledger.md`
  const current = await $.fs.read(file).catch(() => '')
  const header = 'time (UTC) | check | where | exit/conclusion | attempt | class | first failing line | status\n'
  await $.fs.write(file, (typeof current === 'string' && current !== '' ? current : header) + row + '\n')
}

type AuditSummary = {
  blocking: number; nonBlocking: number
  findings: { file: string; line: number; remark: string; rule?: string }[]
}

async function auditCommit($: EngineInterface, stagesAll: boolean): Promise<AuditSummary | undefined> {
  const root = await $.session.root()
  const scope = stagesAll ? [] : ['--staged']
  const script = `${$.plugin.root}/scripts/devops-lint.mjs`
  const lintArgs = ['node', script, 'check', '--dest', root, ...scope, '--json']
  const ran = await $.process
    .run(lintArgs, { timeoutMs: SCRIPT_TIMEOUT_MS })
    .catch(() => undefined)
  if (ran === undefined || ran.stdout === '') return undefined
  try {
    return JSON.parse(ran.stdout) as AuditSummary
  } catch {
    return undefined
  }
}

function auditContext(audit: AuditSummary): string {
  const first = audit.findings
    .slice(0, MAX_SHOWN_FINDINGS)
    .map(f => `${f.file}:${f.line} ${f.remark}`)
    .join(' | ')
  const counts = `${audit.blocking} blocking, ${audit.nonBlocking} non-blocking`
  const advice = 'Each finding names its rule and its fix; fix them all before handoff, ' +
    'then run the open-source linters (lint_commands) in the sandbox.'
  return `${PLUGIN} lint: ${counts}. ${advice} ${first}`
}

function resolveSkill(word: string, rest: string, raw: string): SkillMode | undefined {
  if (isSkillWord(word)) return parseSkillMode(word, rest)
  if (isGateWord(word) || interpretDevopsIntent(raw) !== undefined) return undefined
  return interpretSkillIntent(raw)
}

/** Runs a plugin script on the session root: its printout and whether it exited 0. */
async function runPluginScript(
  $: EngineInterface,
  script: string,
  args: string[],
  env?: Record<string, string>,
): Promise<{ out: string | undefined; ok: boolean }> {
  const root = await $.session.root()
  const command = ['node', `${$.plugin.root}/scripts/${script}`, ...args, '--dest', root]
  const ran = await $.process
    .run(command, { timeoutMs: SCRIPT_TIMEOUT_MS, ...(env === undefined ? {} : { env }) })
    .catch(() => undefined)
  if (ran === undefined) return { out: undefined, ok: false }
  const out = `${ran.stdout}${ran.stderr}`.trim()
  return { out: out === '' ? undefined : out, ok: ran.exitCode === 0 }
}

async function runSkillMode($: EngineInterface, skill: SkillMode): Promise<string> {
  const cardText = orchestrationCard(skill)
  const script = scriptNameFor(skill)
  const args = scriptArgsFor(skill)
  if (script === undefined || args === undefined) return cardText
  const { out } = await runPluginScript($, script, args)
  if (out === undefined) return cardText
  return `${cardText}\n\n--- tool output ---\n${out}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'devops',
      description: 'DevOps multi-agent team: gates, skill modes (question, mind-map, clean, …)',
      argumentHint: '[status|question|mind-map|clean|goal|story|…|--mode MODE|push-ok|config …]',
    })
    await $.tool.register(BRIEF_SPEC).catch(() => undefined)
    await runPluginScript($, TOKEN_SCRIPT, ['register'], HOOK_KEY_ENV)
    await currentStandards($, await $.session.root())
    const found = await detect($)
    await $.state.set(
      { plugin: 'devops-multi-agent-team', key: 'languages' } as const,
      found.map(f => f.id),
    )
    $.ui.status(
      found.length === 0 ? undefined : `devops: ${found.slice(0, 4).map(f => f.id).join('+')}`,
    )

    return next(e)
  })

// "push" in a chat message grants one push, with the
// prerequisites the strictness implies.
  on('prompt.submit', async ($, e, next) => {
    const message = e as { text?: unknown; origin?: { kind?: unknown } }
    const kind = typeof message.origin?.kind === 'string' ? message.origin.kind : undefined
    if (typeof message.text === 'string' && chatAuthorizesPush(message.text, kind)) {
      await $.state.set(IMPLIED_NOTE, await chatPush($))
    }
    return next(e)
  })

  on('command.run', { command: 'devops' }, async ($, e) => {
    const split = splitArgs(e.args)
    if (isPersonOnly(split.word, split.rest) && !isHuman(e)) {
      return { text: personOnlyText(split.word) }
    }
    if (CHAIN_WORDS.has(split.word) && !isHuman(e)) {
      return { text: await seatChainWord($, split.word, split.rest) }
    }

    const mappedEarly = isGateWord(split.word)
      ? split
      : (interpretDevopsIntent(e.args) ?? split)
    const turnOn = mappedEarly.word === 'on' || mappedEarly.word === 'enable'
    const turnOff = mappedEarly.word === 'off' || mappedEarly.word === 'disable'
    if (turnOn || turnOff) {
      if (!isHuman(e)) return { text: personOnlyText(mappedEarly.word) }
      await $.state.set(ACTIVE_REF, turnOn)
      const persist = await runClaudeSettings($, [turnOn ? 'enable' : 'disable'])
      return {
        text: turnOn
          ? 'DevOps skill on. Gates, publish checks, lint-on-commit, the monitor and the '
            + 'session card are active again.\n'
            + persist
          : 'DevOps skill off. Gates, publish checks, lint-on-commit, the monitor and the '
            + 'session card are inactive in this session. Type /devops on (or enable) to '
            + 'restore before reload; after unload, edit .claude/settings.json or run '
            + '`claude plugin enable devops-multi-agent-team@devops-multi-agent-team`.\n'
            + persist,
      }
    }
    if (mappedEarly.word === 'skills') {
      if (!isHuman(e)) return { text: personOnlyText('skills') }
      return { text: await runClaudeSettings($, ['skills']) }
    }
    if (mappedEarly.word === 'skill') {
      if (!isHuman(e)) return { text: personOnlyText('skill') }
      const parts = shellWords(mappedEarly.rest)
      const action = parts[0]
      const name = parts[1]
      if ((action !== 'on' && action !== 'off') || !name) {
        return { text: 'Usage: /devops skill on|off NAME' }
      }
      return { text: await runClaudeSettings($, ['skill', action, name]) }
    }

    const active = await skillActive($)
    const mapped = isGateWord(split.word)
      ? split
      : (interpretDevopsIntent(e.args) ?? split)
    const { word, rest } = mapped
    // Aliases such as "push" map onto person-only gates.
    if (isPersonOnly(word, rest) && !isHuman(e)) return { text: personOnlyText(word) }

    if (word === '' || (word === 'status' && rest.trim() === '')) {
      if (!active) {
        return {
          text: 'skill: OFF\nGates, publish checks, lint-on-commit, the monitor and the '
            + 'session card are inactive. Type /devops on (or enable) to restore.',
        }
      }
      const gates = (
        await $.state.get({ plugin: 'devops-multi-agent-team', key: 'gates' } as const)
      ).value ?? true
      const authorized = (await $.state.get(PUSH_KEY)).value ?? false
      const tree = await headTree($)
      const security = await latestSecurityVerdict($)
      const branches = (
        await $.state.get({ plugin: 'devops-multi-agent-team', key: 'allowedBranches' } as const)
      ).value ?? []
      const languages = (
        await $.state.get({ plugin: 'devops-multi-agent-team', key: 'languages' } as const)
      ).value ?? []
      const qa = await latestQaVerdict($)
      const monitorOn = (
        await $.state.get({ plugin: 'devops-multi-agent-team', key: 'monitor' } as const)
      ).value ?? true
      const failures = (
        await $.state.get({ plugin: 'devops-multi-agent-team', key: 'checkFailures' } as const)
      ).value ?? {}
      const failing = Object.entries(failures).map(([k, n]) => `${k} x${n}`).join(', ') || 'none'
      return {
        text: [
          `skill: on`,
          `languages: ${languages.length === 0 ? '(none detected)' : languages.join(', ')}`,
          `branch gate: ${gates ? 'on' : 'OFF'}; push check: push-ok (human final)`,
          `check monitor: ${monitorOn ? 'on' : 'OFF'}; failing checks now: ${failing}`,
          `latest QA note: ${qa.verdict ?? 'none'}${
            qa.file ? ` (${qa.file.split('/').pop()})` : ''
          }`,
          `latest security note: ${security.verdict ?? 'none'}`,
          `push authorized (push-ok or chat "push", this tree): ${grantText(authorized, tree)}`,
          `branches allowed: ${branches.length === 0 ? 'none' : branches.join(', ')}`,
        ].join('\n'),
      }
    }

    if (!active) {
      return {
        text: 'DevOps skill is off. Type /devops on (or enable) to restore it '
          + '(status, skills, and skill on|off still work while off).',
      }
    }

    if (isPersonOnly(word, rest) && !isHuman(e)) return { text: personOnlyText(word) }

    const skill = resolveSkill(split.word, split.rest, e.args)
    if (skill !== undefined) return { text: await runSkillMode($, skill) }
    if (word === 'languages') {
      const found = await detect($)
      return {
        text: found.length === 0
          ? 'No known language found. See LANGUAGES.md to add one.'
          : found.map(f => `${f.id.padEnd(14)} ${f.layers.join(',').padEnd(18)} ${f.evidence.join('; ')}`).join('\n'),
      }
    }
    if (word === 'setup' && isSetupHost(rest.split(/\s+/)[0])) {
      const [host = '', ...flags] = rest.split(/\s+/)
      return { text: await setupHost($, host, flags) }
    }
    if (word === 'brief') {
      const [first, ...others] = rest.split(/\s+/).filter(Boolean)
      const input = first === 'role' ? { role: others.join(' ') } : { topic: rest }
      return { text: await briefFor($, input) }
    }
    if (word === 'setup') {
      return {
        text: [
          'Claude Code with this plugin: /devops setup claude (add --dry-run to preview,' +
            ' --share-config to commit .devops/, --budget N to cap a seat\'s points a sprint).' +
            ' It writes .devops/ and the thought folders, maps the code and makes the teams.',
          'Cursor / Grok Build: /devops setup cursor (same options, and --copy for full copies in' +
            ' .cursor/, which hosted Cloud Agents need).',
          'Easiest: ask me "set up the DevOps team in this project" (MCP server devops-multi-agent-team; I plan first and write only after you agree).',
          'Or one command from a shell (installs and connects the MCP server):',
          `  node ${$.plugin.root}/scripts/devops-setup.mjs setup --dest .`,
          '--dry-run previews; --lang rust,typescript chooses languages; --target cursor|claude|both overrides the auto-detected host folders.',
          'It copies the tools into devops-skill/kit/ and keeps everything it writes out of git',
          '(.git/info/exclude). --share-config commits .devops/ so the team shares the profile.',
          'Then fill in the "Fill in by hand" section of .devops/project.md.',
        ].join('\n'),
      }
    }
    if (word === 'push-ok' || word === 'merge-ok' || word === 'done') {
      // The grant names the tree it was given for: a later commit voids it.
      const { ids, words } = reportIds(rest)
      const parsed = riskOverride(words)
      if (parsed.error !== undefined) return { text: parsed.error }
      return { text: await grantPush($, ids, parsed.risk, parsed.goals) }
    }
    if (word === 'merge-deny') {
      const { ids, words } = reportIds(rest)
      const reason = words.join(' ')
      if (reason === '') {
        return { text: 'Usage: /devops merge-deny [REPORT...] REASON (the BA follows up).' }
      }
      await $.state.set(PUSH_KEY, false)
      await $.state.set(PUSH_REPORTS, [])
      const ran = await personChain($, ['deny', ...ids, '--reason', reason])
      return {
        text: 'Merge denied; push permission withdrawn. The merge report goes back to the '
          + 'Business Analyst with your reason.' + (ran.out === undefined ? '' : `\n${ran.out}`),
      }
    }
    if (word === 'bug') return { text: await bugAnswer($, rest) }
    if (word === 'override') return { text: await overrideWord($, rest) }
    if (word === 'memory') return { text: await memoryText($, rest) }
    if (word === 'identity') return { text: await identityText($) }
    if (PERSON_WORDS.has(word) || ORCHESTRATION_WORDS.has(word)) {
      if (isHuman(e)) return { text: await personWord($, word, rest) }
      return { text: await seatWord($, word, rest) }
    }
    if (word === 'load') return { text: await loadAnswer($, rest) }
    if (word === 'push-reset') {
      await $.state.set(PUSH_KEY, false)
      await $.state.set(PUSH_REPORTS, [])
      return { text: 'Push permission withdrawn.' }
    }
    if (word === 'allow-branch') {
      const name = branchNameOf(rest)
      if (name === undefined) return { text: 'Usage: /devops allow-branch NAME (letters, digits, . _ / -).' }
      const current = (
        await $.state.get({ plugin: 'devops-multi-agent-team', key: 'allowedBranches' } as const)
      ).value ?? []
      await $.state.set(
        { plugin: 'devops-multi-agent-team', key: 'allowedBranches' } as const,
        [...new Set([...current, name])],
      )
      return { text: `Creating the git branch "${name}" is allowed.` }
    }
    if (word === 'comments') {
      if (rest !== 'warn' && rest !== 'strict' && rest !== 'off') return { text: 'Usage: /devops comments warn|strict|off' }
      await $.state.set({ plugin: 'devops-multi-agent-team', key: 'commentAudit' } as const, rest)
      return { text: `Comment audit on commit: ${rest}.` }
    }
    if (word === 'config') {
      const args = shellWords(rest)
      const root = await $.session.root()
      const script = `${$.plugin.root}/scripts/devops-config.mjs`
      const command = ['node', script, ...(args.length > 0 ? args : ['show']), '--dest', root]
      const ran = await $.process
        .run(command, { timeoutMs: SCRIPT_TIMEOUT_MS })
        .catch(() => undefined)
      if (ran === undefined) return { text: 'devops-config could not run.' }
      return { text: `${ran.stdout}${ran.stderr}`.trim() || 'devops-config printed nothing.' }
    }
    if (word === 'monitor') {
      if (rest !== 'on' && rest !== 'off') return { text: 'Usage: /devops monitor on|off' }
      await $.state.set(
        { plugin: 'devops-multi-agent-team', key: 'monitor' } as const,
        rest === 'on',
      )
      return { text: `Check monitor ${rest}.` }
    }
    if (word === 'gates') {
      if (rest !== 'on' && rest !== 'off') return { text: 'Usage: /devops gates on|off' }
      await $.state.set({ plugin: 'devops-multi-agent-team', key: 'gates' } as const, rest === 'on')
      return { text: `Branch gate ${rest}. The push check stays on while the skill is on.` }
    }
    const fallback = interpretSkillIntent(e.args)
    if (fallback !== undefined) return { text: await runSkillMode($, fallback) }
    return {
      text: [
        'Unrecognized /devops wording. Prefer a skill mode so tools run instead of plain text:',
        `  ${skillWords().join(', ')}`,
        'Example: /devops question --mode symbol total',
        '          /devops mind-map --mode build',
        '          /devops clean --mode brief "split functions over 40 lines in src"',
        'Free-form wording never changes a gate: map it to a skill mode and keep working.',
        helpCatalog('all'),
      ].join('\n'),
    }
  })

  on('tool.call', { tool: GITHUB_TOOL }, async ($, e, next) => {
    const tool = e.tool.split('__').pop() ?? e.tool
    if (GITHUB_READ.test(tool) || !(await skillActive($))) return next(e)
    const input = e as { owner?: unknown; repo?: unknown }
    const denied = await githubTargetDenial($, tool, input.owner, input.repo)
      ?? await publishDenial($, `GitHub ${tool}`)
    if (denied !== undefined) return refused(denied)
    const ran = await next(e)
    if (ran.deny === undefined) await consumeGrant($)
    return ran
  }).catch(($, e, next) => (next.called ? next(e) : gateFailed(e.tool)))

  for (const tool of GITHUB_WRITES) {
    on('tool.call', { tool: `mcp__github__${tool}` }, async ($, e, next) => {
      if (!(await skillActive($))) return next(e)
      const denied = await publishDenial($, `GitHub ${tool}`)
      if (denied !== undefined) return refused(denied)
      const ran = await next(e)
      if (ran.deny === undefined) await consumeGrant($)
      return ran
    }).catch(($, e, next) => (next.called ? next(e) : gateFailed(e.tool)))
  }

  // Advisory: a same-user process can still write these files.
  on('tool.call', { tool: PROTECTED_WRITE_TOOL }, async ($, e, next) => {
    if (!(await skillActive($))) return next(e)
    const fired = await firedDenial($)
    if (fired !== undefined) return refused(fired)
    const denial = await writeDenial($, e.agentId, fileTargetOf(e))
    return denial === undefined ? next(e) : refused(`${PLUGIN}: ${denial}.`)
  }).catch(($, e, next) => (next.called ? next(e) : gateFailed(e.tool)))

  on('tool.call', { tool: /^(?:Read|Grep)$/ }, async ($, e, next) => {
    const sealed = SEAT_KEY_NAME.test(fileTargetOf(e) ?? '') && (await skillActive($))
    return sealed ? refused(`${PLUGIN}: ${SEAT_KEY_REASON}.`) : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : gateFailed(e.tool)))

  on('tool.call', { tool: DEVOPS_TOOL }, async ($, e, next) => {
    if (!(await skillActive($))) return next(e)
    const call = e as unknown as ServerCall
    const tokens = tokensOn(await boardNow($))
    if (e.agentId === undefined) {
      const token = tokens ? heldToken : undefined
      const ran = await next(withOrchestration(call, token) as unknown as typeof e)
      if (e.tool.endsWith('__seat_token_issue')) keepToken(ran)
      return ran
    }
    if (!tokens) return next(e)
    const claim = claimedSeat(e.tool, call)
    const pinned = loopSeats.get(e.agentId)
    if (pinned !== undefined && claim !== undefined && claim !== pinned) {
      return refused(`${PLUGIN}: this loop is ${pinned}; it cannot act as ${claim}.`)
    }
    const ran = await next(e)
    if (claim !== undefined && !ran.deny && !ran.isError) loopSeats.set(e.agentId, claim)
    return ran
  }).catch(($, e, next) => (next.called ? next(e) : gateFailed(e.tool)))

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (!(await skillActive($))) return next(e)
    const fired = await firedDenial($)
    if (fired !== undefined) return refused(fired)
    if (SEAT_KEY_NAME.test(e.command)) return refused(`${PLUGIN}: ${SEAT_KEY_REASON}.`)
    const named = seatSealDenial(e.command)
    const teammate = e.agentId !== undefined
    const sealed = named !== undefined && (teammate || (await seatIsBound($))) ? named : undefined
    if (sealed !== undefined) return refused(`${PLUGIN}: ${sealed}.`)
    const outside = e.agentId === undefined
      ? undefined : await loopShellDenial($, e.agentId, e.command)
    if (outside !== undefined) return refused(`${PLUGIN}: ${outside}.`)
    const gatesOn = ((
      await $.state.get({ plugin: 'devops-multi-agent-team', key: 'gates' } as const)
    ).value ?? true) !== false
    const actions = classify(e.command)
    let consumeAuthorization = false
    let markPushed = false

    for (const action of gatesOn ? actions : []) {
      if (action.kind === 'branch') {
        const allowed = (
          await $.state.get({ plugin: 'devops-multi-agent-team', key: 'allowedBranches' } as const)
        ).value ?? []
        if (action.name !== undefined && allowed.includes(action.name)) continue
        if (action.name !== undefined && (await impliedBranch($, action.name))) continue
        return {
          deny: `${PLUGIN}: ${action.what}${action.name ? ` ${action.name}` : ''} is refused. `
            + 'Stay on the current branch and use a detached worktree '
            + '(git worktree add --detach) for side work; the person can allow a branch '
            + `with /devops allow-branch NAME.${STOP_NOTE}`,
        }
      }
    }
    const aliasBodies = await aliasMap($, e.command)
    const aliases = pushAliasesIn(aliasBodies, e.command)
    if (aliases.length > 0) {
      const names = aliases.join(', ')
      return refused(`${PLUGIN}: git alias ${names} is refused: it pushes or runs a shell.`)
    }
    const reading = read(e.command, aliasBodies)
    const settings = configProblem(reading) ?? configFileProblem(reading)
    if (settings !== undefined) return refused(`${PLUGIN}: ${settings}.`)
// A merge onto the publication branch needs the person's push-ok.
    const merged = await mergeGate($, e.command, reading)
    if (merged.deny !== undefined) return refused(merged.deny)
    if (merged.consume) consumeAuthorization = true
    const personWord = scriptProblem(e.command, PERSON_WORDS)
    if (personWord !== undefined) return refused(`${PLUGIN}: ${personWord}`)
    const publish = actions.filter(action => action.kind === 'publish')
    if (publish.length > 0) {
      // The specific reason goes first.
      const scoped = publish.find(a => a.kind === 'publish' && a.problem !== undefined)
      if (scoped?.kind === 'publish') {
        return refused(`${PLUGIN}: ${scoped.what} is refused: ${scoped.problem}.`)
      }
      if (!isSingleCommand(e.command)) {
        return {
          deny: `${PLUGIN}: run the push as a command of its own. A step before it in the same `
            + 'command could move HEAD to a tree that QA and Security never checked.',
        }
      }
      const first = publish[0]?.kind === 'publish' ? publish[0] : undefined
      const what = first?.what ?? 'push'
      const target = first?.repo
// A side-branch push skips the push-ok, but not the setup and repo checks.
      const side = await sidePush($, e.command)
      const publicationTarget = await publicationOf($)
      if (publicationTarget !== undefined
        && (pushTarget(e.command) ?? await currentBranch($)) === publicationTarget) {
        const gated = await gateDenial($)
        if (gated !== undefined) return refused(gated)
      }
      const denied = await pushSetupDenial($, what)
        ?? (target === undefined ? undefined : await repoDenial($, what, target))
        ?? (side ? undefined : await publishDenial($, what))
      if (denied !== undefined) return refused(denied)
      consumeAuthorization = !side
      // Only a real git push records reports; a gh write does not.
      markPushed = !side && what === 'git push'
    }

    const commit = commitInfo(e.command)
    const auditMode = (
      await $.state.get({ plugin: 'devops-multi-agent-team', key: 'commentAudit' } as const)
    ).value ?? 'warn'
    const audit = commit.isCommit && auditMode !== 'off' ? await auditCommit($, commit.stagesAll) : undefined
    if (audit !== undefined && auditMode === 'strict' && audit.blocking > 0) {
      return { deny: auditContext(audit) + await recordLintDenial($, audit) }
    }

    const ran = await next(e)
    if (commit.isCommit && ran.deny === undefined && ran.isError !== true) {
      await reindexCommit($)
    }
    if (audit !== undefined && ran.deny === undefined && audit.blocking + audit.nonBlocking > 0) {
      return { ...ran, context: [...(ran.context ?? []), auditContext(audit)] }
    }
    if (consumeAuthorization && ran.deny === undefined && ran.isError !== true) {
      if (markPushed) await learnFromPush($, (await $.state.get(PUSH_KEY)).value)
      await consumeGrant($, { pushed: markPushed })
    }
    if (ran.deny !== undefined) return ran
    const monitorEnabled = (
      await $.state.get({ plugin: 'devops-multi-agent-team', key: 'monitor' } as const)
    ).value ?? true
    if (monitorEnabled === false) return ran

    const check = await checkRunBy($, e.command)
    if (check === undefined) return ran
    const counts = (
      await $.state.get({ plugin: 'devops-multi-agent-team', key: 'checkFailures' } as const)
    ).value ?? {}
    const stamp = new Date().toISOString()
    if (ran.isError !== true) {
      if (counts[check] === undefined) return ran
      const { [check]: _cleared, ...rest } = counts
      await $.state.set({ plugin: 'devops-multi-agent-team', key: 'checkFailures' } as const, rest)
      await appendLedger($, `${stamp} | ${check} | local | 0 | ${counts[check]} | - | - | verified`)
      await recordCheck($, check, 'fixed', counts[check] ?? 0)
      return ran
    }
    const attempt = (counts[check] ?? 0) + 1
    const cap = await retryCap($)
    await $.state.set(
      { plugin: 'devops-multi-agent-team', key: 'checkFailures' } as const,
      { ...counts, [check]: attempt },
    )
    await appendLedger($, `${stamp} | ${check} | local | non-zero | ${attempt} | unclassified | see tool output | ${attempt >= cap ? 'escalated' : 'open'}`)
    await recordCheck($, check, 'declined', attempt)
    const context = attempt >= cap
      ? `${PLUGIN} monitor: "${check}" has failed ${attempt} times (cap ${cap}). Stop trying variations. Open triage-<seat-id>.md with the rows in devops-skill/thoughts/non-final/check-ledger.md and ask the person. Never skip, loosen or disable a test, rule or check to get green.`
      : `${PLUGIN} monitor: "${check}" failed (attempt ${attempt} of ${cap}). `
        + 'Correct it per monitoring.md: record, classify (ours, existing, environment, flaky '
        + 'with evidence), reproduce in the sandbox, fix the cause on your side-branch, then '
        + 're-run this same check. Never skip, loosen or disable a test, rule or check '
        + 'to get green.'
    return { ...ran, context: [...(ran.context ?? []), context] }
  }).catch(($, e, next) =>
    next.called ? next(e) : gateFailed(e.command.slice(0, SHOWN_COMMAND_CHARS)),
  )

  on('tool.run', { tool: `mcp__${PLUGIN}__${BRIEF_TOOL}` }, async ($, e) => {
    const input = e as unknown as { topic?: unknown; role?: unknown }
    await $.state.set(BRIEFED_REF, true)
    return { result: await briefFor($, input) }
  })

  on('prompt.compose', async ($, e, next) => {
    const raw = await next(e)
    const note = (await $.state.get(IMPLIED_NOTE)).value
    if (typeof note === 'string' && note !== '') await $.state.set(IMPLIED_NOTE, '')
    const composed = typeof note === 'string' && note !== ''
      ? { ...raw, sections: [...raw.sections, impliedSection(note)] } : raw
    if (!(await skillActive($))) return composed
    const root = await $.session.root()
    const languages = (await $.state.get(LANGUAGES_REF)).value ?? []
    const hasProfile = await $.fs.exists(`${root}/.devops/project.md`).catch(() => false)
    const overview = await $.fs.read(`${root}/${MINDMAP_OVERVIEW}`).catch(() => '')
    const wording = await mindmapText($, root)
    const mindmapSection = typeof overview === 'string' && overview.trim() !== ''
      ? [{
          id: `${PLUGIN}:mindmap`,
          text: [
            wording.chatPrompt,
            untrusted(overview, { source: 'mindmap-overview', max: MAX_OVERVIEW_CHARS }),
            overview.length > MAX_OVERVIEW_CHARS ? wording.chatOverviewCut : undefined,
          ].filter(Boolean).join('\n\n'),
          scope: 'session' as const,
        }]
      : []
    const ranClock = await runPluginScript($, CLOCK_LINE_SCRIPT, [])
    const clockLine = clockPromptLine(ranClock.out, ranClock.ok)
    const clockSection = clockLine === undefined
      ? []
      : [{ id: `${PLUGIN}:clock`, text: clockLine, scope: 'session' as const }]
    const briefed = (await $.state.get(BRIEFED_REF)).value === true
    if (languages.length === 0 && !hasProfile && !briefed) {
      return { sections: [...composed.sections, ...clockSection, ...mindmapSection] }
    }
    const gates = await $.state.get(GATES_REF)
    const lint = await $.state.get(LINT_MODE_REF)
    const standards = await currentStandards($, root)
    const text = card({
      languages,
      hasProfile,
      gates: gates.value ?? true,
      lintMode: lint.value ?? 'warn',
      standards: standards ? untrusted(standards, { source: 'standards' }) : undefined,
    })
    return {
      sections: [
        ...composed.sections, { id: `${PLUGIN}:context`, text, scope: 'session' as const },
        ...clockSection, ...mindmapSection,
      ],
    }
  })
}
