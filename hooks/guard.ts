import { LITERAL_HEREDOCS } from './shell'

export { checkoutTargets, isMerge, mergeOf, type MergeOf } from './gitgate'

type Action =
  | { kind: 'publish'; what: string; problem?: string; repo?: string }
  | { kind: 'branch'; name: string | undefined; what: string }

const GIT_OPTIONS_WITH_ARGUMENT = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace'])

/** Quoted text is data: a commit message that says "git push" publishes nothing. */
const blankQuotes = (command: string): string =>
  command.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, "''")

const isAssignment = (word: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*=/.test(word)

function gitSubcommand(words: string[]): { sub: string | undefined; rest: string[] } {
  let i = 1
  for (let word = words[i]; word?.startsWith('-'); word = words[i]) {
    i += GIT_OPTIONS_WITH_ARGUMENT.has(word) ? 2 : 1
  }
  return { sub: words[i], rest: words.slice(i + 1) }
}

const valueAfter = (rest: string[], flags: string[]): string | undefined => {
  const at = rest.findIndex(word => flags.includes(word))
  return at === -1 ? undefined : rest[at + 1]
}

/** The text with quote marks and backslashes removed, so `git "pu"sh` and `p\ush` read as push. */
const unquoted = (command: string): string => command.replace(/[\\'"]/g, '')

const PUSH_WORD = /(?:^|[^\w.])(?:push|send-pack)(?![\w.-])/

/** True when the text names a push (an alias body, a command), however it is quoted. */
export const namesPush = (text: string): boolean => PUSH_WORD.test(unquoted(text))

/** The one push the gate lets through, typed exactly: `git push <remote> HEAD` or `HEAD:<branch>`. */
const ALLOWED_PUSH = new RegExp('^git push(?: +(?:-u|--set-upstream|-q|--quiet|-v|--verbose'
  + '|--force-with-lease(?:=[\\w./-]+(?::[0-9a-f]{7,40})?)?))*'
  + ' +(?!HEAD )\\w[\\w.-]* +\\+?HEAD(?::(?:refs/heads/)?[\\w./-]+)?$')

const PUSH_FORM = 'type it exactly as git push <remote> HEAD[:<branch>], as a command of its own, '
  + 'with no wrapper, prefix, quoting, alias, -c option or flag that widens it'

export const MESSAGE_COMMAND = /^git (?:commit|tag|notes|stash|merge|revert|cherry-pick)\s/

/** Literal text the shell does not expand: here-documents quoted as <<'X'. */
const LITERAL_TEXT = [...LITERAL_HEREDOCS, /'[^']*'|"[^"\\$`]*"/g]

const SHELL_SYNTAX = /[;&|`$()<>{}!\n\\'"]/

const withoutLiteralText = (command: string): string =>
  LITERAL_TEXT.reduce((text, pattern) => text.replace(pattern, ' TEXT '), command.trim())

/** True when the text is one plain command: no chain, pipe, subshell, here-doc that expands. */
export function isSingleCommand(command: string): boolean {
  return !SHELL_SYNTAX.test(withoutLiteralText(command))
}

const READ_COMMAND = /^(?:git (?:log|status)|gh (?:api|search)|grep|echo|printf|cat)\s/

const GIT_WORD = /(?:^|[^\w.-])git(?![\w.])/

/** What lets a git command read settings the check cannot see. */
const HIDDEN_CONFIG = /(?:^|\s)(?:-c\s*alias\.|--config-env|(?:GIT_\w*|HOME|XDG_CONFIG_HOME)=)/i

const isReadOnly = (command: string): boolean =>
  READ_COMMAND.test(command.trim()) && isSingleCommand(command)

const READ_GIT = /^git (?:log|status|ls-files)(?=\s|$)/
const READ_TOOL = /^(?:ls|echo|printf|cat|head|tail|wc|grep|pwd)(?=\s|$)/
const CHAIN_JOIN = /\s*(?:&&|\|\||[;&|])\s*/

/** A chain (`&&`, `||`, `;`, `|`, `&`) whose every part only reads. */
export function isReadOnlyChain(command: string): boolean {
  const text = withoutLiteralText(command)
  if (/[<>`\n]|\$\(/.test(text)) return false
  return text.split(CHAIN_JOIN).every(part => {
    const segment = part.trim()
    if (segment === '') return false
    if (GIT_WORD.test(segment) && /^git\s/.test(segment)) {
      return READ_GIT.test(segment) && !HIDDEN_CONFIG.test(segment) && !/[$`]/.test(segment)
    }
    return READ_TOOL.test(segment)
  })
}

/** The reason a git command could hide a push from the check, or undefined. */
function hiddenPushProblem(command: string): string | undefined {
  const text = unquoted(command)
  if (!GIT_WORD.test(text)) return undefined
  if (HIDDEN_CONFIG.test(text)) {
    return 'a git alias or setting given on the command line can hide a push'
  }
  if (/[$`]/.test(withoutLiteralText(command))) {
    return 'a $(…), ${…}, $\'…\', $? or backtick expansion in a git command can spell a push; '
      + 'run the git command on its own without the expansion'
  }
  return undefined
}

/** The push this command makes, if any: the allowed form, or a push with the reason it is refused. */
function pushAction(command: string): Action | undefined {
  if (isReadOnlyChain(command)) return undefined
  const hidden = hiddenPushProblem(command)
  if (hidden !== undefined) return { kind: 'publish', what: 'git push', problem: hidden }
  if (!PUSH_WORD.test(unquoted(command)) || isReadOnly(command)) return undefined
  const trimmed = command.trim()
  const asData = MESSAGE_COMMAND.test(trimmed) && isSingleCommand(command)
  const body = withoutLiteralText(trimmed).replace(/^git stash push\b/, 'git stash')
  if (asData && !PUSH_WORD.test(unquoted(body))) return undefined
  const problem = ALLOWED_PUSH.test(trimmed) ? undefined : PUSH_FORM
  return { kind: 'publish', what: 'git push', problem }
}

/** Prefix of the side branches agents work on. */
export const SIDE_PREFIX = 'side/'

/** A side branch: a `side/` name other than the publication branch. */
export function isSideBranch(name: string, publication: string | undefined): boolean {
  return publication !== undefined && name.startsWith(SIDE_PREFIX) && name !== publication
}

/** The branch an allowed push names (`HEAD:<branch>`); undefined for a bare `HEAD`, the current branch. */
export function pushTarget(command: string): string | undefined {
  const last = unquoted(command).trim().split(/\s+/).at(-1) ?? ''
  const colon = last.indexOf(':')
  return colon === -1 ? undefined : last.slice(colon + 1).replace(/^refs\/heads\//, '')
}

const GH_GROUPS = new Set([
  'alias', 'api', 'attestation', 'auth', 'browse', 'cache', 'codespace', 'completion', 'config',
  'extension', 'gist', 'gpg-key', 'help', 'issue', 'label', 'org', 'pr', 'project', 'release',
  'repo', 'ruleset', 'run', 'search', 'secret', 'ssh-key', 'status', 'variable', 'workflow',
])
const GH_READ_GROUPS = new Set(['browse', 'completion', 'help', 'search', 'status'])
const GH_READ_VERBS = new Set([
  'checks', 'diff', 'download', 'get', 'list', 'status', 'view', 'watch',
])

const GH_API_VALUE_FLAGS = new Set([
  '--method', '--field', '--raw-field', '--header', '--input', '--jq', '--template',
  '--preview', '--hostname', '--cache',
])
const GH_API_SHORT_VALUES = 'XFfHpqt'

/** gh api's options as [name, value] pairs, short ones by letter, and its first positional word. */
function ghApiOptions(args: string[]): { options: [string, string][]; path: string } {
  const options: [string, string][] = []
  let path = ''
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i] ?? ''
    if (word.startsWith('--')) {
      const [name = '', attached] = word.split(/=(.*)/s)
      if (!GH_API_VALUE_FLAGS.has(name)) continue
      if (attached === undefined) i += 1
      options.push([name, attached ?? args[i] ?? ''])
    } else if (word.startsWith('-') && word.length > 1) {
      const at = [...word.slice(1)].findIndex(ch => GH_API_SHORT_VALUES.includes(ch))
      if (at === -1) continue
      const attached = word.slice(at + 2)
      if (attached === '') i += 1
      options.push([word.charAt(at + 1), attached === '' ? args[i] ?? '' : attached])
    } else if (path === '') path = word
  }
  return { options, path }
}

interface GhApiCall { methods: string[]; fields: boolean; path: string; host: boolean }

/** A `gh api` call's methods, whether it sends fields, its path, and whether it names a host. */
function parseGhApi(args: string[]): GhApiCall {
  const { options, path } = ghApiOptions(args)
  const names = options.map(([name]) => name)
  return {
    methods: options.filter(([name]) => name === 'X' || name === '--method')
      .map(([, value]) => value.toUpperCase()),
    fields: names.some(name => ['f', 'F', '--field', '--raw-field', '--input'].includes(name)),
    path,
    host: names.includes('--hostname'),
  }
}

/** A `gh api` call writes unless every method it names is GET; with none. */
function isGhApiWrite(api: GhApiCall): boolean {
  return api.methods.length > 0 ? api.methods.some(m => m !== 'GET') : api.fields
}

/** gh api paths that merge or update a pull request's branch, which only the person does. */
const GH_API_MERGE = /\/pulls\/\d+\/(?:merge|update-branch)\/?$|\/merges\/?$/i

const GH_PROBLEMS = {
  alias: 'gh aliases and extensions can run anything',
  api: 'a gh api write must name repos/<owner>/<repo>',
  merge: 'merges are the person\'s to make on GitHub',
  host: 'a gh api write goes to this checkout\'s GitHub host only',
  path: 'a gh api path may not climb with .. or encode dots or slashes',
  wrapped: 'run gh as the command itself, not through a wrapper',
}

/** gh's global flags from `words[from]`: where the command starts, and the -R/--repo it names. */
function ghFlags(words: string[], from: number): { at: number; repo: string | undefined } {
  let at = from
  let repo: string | undefined
  for (let flag = words[at]; flag?.startsWith('-'); flag = words[at]) {
    const spaced = flag === '-R' || flag === '--repo'
    if (spaced) repo = words[at + 1]
    else if (/^(?:-R|--repo=)./.test(flag)) repo = flag.replace(/^(?:-R|--repo=)/, '')
    at += spaced ? 2 : 1
  }
  return { at, repo }
}

/** A `gh api` call's write, with the repository its path names, or undefined for a read. */
function ghApiAction(args: string[]): Action | undefined {
  const api = parseGhApi(args)
  if (!isGhApiWrite(api)) return undefined
  const refused = (problem: string): Action => ({ kind: 'publish', what: 'gh api', problem })
  if (api.host) return refused(GH_PROBLEMS.host)
  if (/(?:^|\/)\.\.(?:\/|$)|%2[ef]/i.test(api.path)) return refused(GH_PROBLEMS.path)
  const path = api.path.replace(/[?#][\s\S]*$/, '')
    .replace(/\/\.(?=\/|$)/g, '').replace(/\/{2,}/g, '/')
  if (GH_API_MERGE.test(path)) return refused(GH_PROBLEMS.merge)
  const repo = /^\/?repos\/([^/]+\/[^/]+)/.exec(path)?.[1]
  return repo === undefined ? refused(GH_PROBLEMS.api) : { kind: 'publish', what: 'gh api', repo }
}

/** The gh write at `words[at]` (the word `gh`), or undefined when it only reads. */
function ghAction(words: string[], at: number): Action | undefined {
  const { at: i, repo } = ghFlags(words, at + 1)
  const [group = '', verb = ''] = [words[i], words[i + 1]]
  if (group === '') return undefined
  const extension = group === 'alias' || group === 'extension'
  if (!GH_GROUPS.has(group) || (extension && verb !== 'list')) {
    return { kind: 'publish', what: `gh ${group}`, problem: GH_PROBLEMS.alias }
  }
  if (group === 'api') return ghApiAction(words.slice(i + 1))
  if (GH_READ_GROUPS.has(group) || GH_READ_VERBS.has(verb)) return undefined
  const what = `gh ${group} ${verb}`
  if (group === 'pr' && verb === 'merge') {
    return { kind: 'publish', what, problem: GH_PROBLEMS.merge }
  }
  return repo === undefined ? { kind: 'publish', what } : { kind: 'publish', what, repo }
}

/** gh writes, found wherever `gh` appears (after wrappers, past -R/--repo), quotes removed. */
function ghActions(command: string): Action[] {
  if (isReadOnly(command) && !command.trim().startsWith('gh ')) return []
  const words = unquoted(command).split(/[\s;&|()`{}<>]+/).filter(Boolean)
  const wrapped = !/^gh\s/.test(command.trim())
  return words.flatMap((word, at) => {
    if (word.split('/').pop() !== 'gh') return []
    const action = ghAction(words, at)
    if (action === undefined) return []
    if (!wrapped || action.kind !== 'publish') return [action]
    return [{ ...action, problem: action.problem ?? GH_PROBLEMS.wrapped }]
  })
}

const WRAPPERS = ['sudo', 'command', 'exec', 'time', 'env', 'nohup', 'nice', 'xargs', 'timeout']

const INNER = /\b(?:(?:ba|z|da|k)?sh\s+-c|eval)\s+(["'])((?:(?!\1).)*)\1/g

/** Words that may precede the real command: wrappers, assignments and wrapper flags. */
function isPrefix(word: string): boolean {
  return isAssignment(word) || WRAPPERS.includes(word) || (word !== 'git' && word.startsWith('-'))
}

/** Git subcommands that create a branch with a flag: the flags, and how the refusal names it. */
const BRANCH_FLAGS: [string, string[], string][] = [
  ['checkout', ['-b', '-B'], 'git checkout -b'],
  ['switch', ['-c', '-C', '--create', '--force-create'], 'git switch -c'],
  ['worktree', ['-b', '-B'], 'git worktree add -b'],
]

/** A git command that creates a branch, with the name it creates. */
function branchAction(segment: string): Action | undefined {
  const words = segment.trim().split(/\s+/).filter(Boolean)
  while (isPrefix(words[0] ?? '')) words.shift()
  if (words[0] !== 'git') return undefined
  const { sub, rest } = gitSubcommand(words)
  const [first] = rest
  if (sub === 'branch' && first !== undefined && !first.startsWith('-')) {
    return { kind: 'branch', name: first, what: 'git branch <name>' }
  }
  for (const [name, flags, what] of BRANCH_FLAGS) {
    if (sub !== name || (name === 'worktree' && first !== 'add')) continue
    if (!rest.some(w => flags.includes(w))) continue
    return { kind: 'branch', name: valueAfter(rest, flags), what }
  }
  return undefined
}

const SEPARATORS = /&&|\|\||;|\||&|\n|\(|\)|`|\$\(/

function branchActions(command: string): Action[] {
  const inner = [...command.matchAll(INNER)].flatMap(match => branchActions(match[2] ?? ''))
  return [...inner, ...classifySegments(command)
    .map(branchAction)
    .filter((action): action is Action => action !== undefined)]
}

/** Every push, gh write and branch creation the command makes. */
export function classify(command: string): Action[] {
  const push = pushAction(command)
  return [...(push === undefined ? [] : [push]), ...ghActions(command), ...branchActions(command)]
}

export function verdictOf(note: string): 'PASS' | 'BLOCKED' | undefined {
  const all = [...note.matchAll(/^Publish gate:\s*(PASS|BLOCKED)\b/gm)]
  return all.at(-1)?.[1] as 'PASS' | 'BLOCKED' | undefined
}

/** The latest "Security: CLEAR" or "Security: BLOCKED" line in a security note. */
export function securityVerdictOf(note: string): 'CLEAR' | 'BLOCKED' | undefined {
  const all = [...note.matchAll(/^Security:\s*(CLEAR|BLOCKED)\b/gm)]
  return all.at(-1)?.[1] as 'CLEAR' | 'BLOCKED' | undefined
}

export function splitArgs(args: string): { word: string; rest: string } {
  const trimmed = args.trim()
  const space = trimmed.search(/\s/)
  return space === -1 ? { word: trimmed, rest: '' } : { word: trimmed.slice(0, space), rest: trimmed.slice(space).trim() }
}

/** Words the person can type in chat to authorize one push on the current tree. */
const CHAT_PUSH_WORDS = new Set(['push', 'push it', 'push now'])

/** True when the person's own chat message is a push approval. */
export function chatAuthorizesPush(text: string, origin: string | undefined): boolean {
  return origin === 'composer' && CHAT_PUSH_WORDS.has(text.trim().toLowerCase())
}

const BRANCH_INTENT = /^(allow-branch|branch|cut(?:\s+a)?\s+branch)\s+/i

/** Map free-form /devops wording. */
export function interpretDevopsIntent(args: string): { word: string; rest: string } | undefined {
  const trimmed = args.trim()
  if (trimmed === '') return { word: 'status', rest: '' }
  const lower = trimmed.toLowerCase()
  if (/^(push-ok|push|go|publish|ship)(?:\s|$)/.test(lower)) {
    return { word: 'push-ok', rest: '' }
  }
  if (/^(push-reset|withdraw|revoke(?:\s+push)?)(?:\s|$)/.test(lower)) {
    return { word: 'push-reset', rest: '' }
  }
  if (/^(allow-branch|branch|cut(?:\s+a)?\s+branch)\b/.test(lower)) {
    const name = branchNameOf(trimmed.replace(BRANCH_INTENT, '').trim())
    return { word: 'allow-branch', rest: name ?? '' }
  }
  if (/^gates?\s+(on|off)\b/.test(lower)) {
    return { word: 'gates', rest: lower.includes('off') ? 'off' : 'on' }
  }
  if (/^monitor\s+(on|off)\b/.test(lower)) {
    return { word: 'monitor', rest: lower.includes('off') ? 'off' : 'on' }
  }
  if (/^comments?\s+(warn|strict|off)\b/.test(lower)) {
    const mode = /warn|strict|off/.exec(lower)?.[0] ?? ''
    return { word: 'comments', rest: mode }
  }
  return undefined
}

/** The tree hash a QA note approved: the 40-hex value on a line that names the tree. */
export function treeOf(text: string): string | undefined {
  return /\btree\b[^\n0-9a-f]*([0-9a-f]{40})\b/i.exec(text)?.[1]?.toLowerCase()
}

/** Words as a shell splits them: "a b" and 'a b' stay one word, quotes removed. */
export function shellWords(text: string): string[] {
  const words = [...text.matchAll(/"(?<double>(?:[^"\\]|\\.)*)"|'(?<single>[^']*)'|(?<bare>\S+)/g)]
  return words.map(({ groups = {} }) => (groups.double !== undefined
    ? groups.double.replace(/\\(.)/g, '$1')
    : groups.single ?? groups.bare ?? ''))
}

export function branchNameOf(text: string): string | undefined {
  return /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,99}$/.test(text) && !text.includes('..') ? text : undefined
}

/** The simple commands of a shell line, quotes blanked, trimmed, empties dropped. */
export function classifySegments(command: string): string[] {
  return blankQuotes(command).split(SEPARATORS).map(part => part.trim()).filter(part => part !== '')
}

/** Whether an assignment, `sudo`, `time` or `exec` comes before the command itself. */
export function startsWithRunner([first = '']: string[]): boolean {
  return isAssignment(first) || ['sudo', 'time', 'exec'].includes(first)
}

export function commitInfo(command: string): { isCommit: boolean; stagesAll: boolean } {
  for (const segment of classifySegments(command)) {
    const words = segment.split(/\s+/).filter(Boolean)
    while (startsWithRunner(words)) words.shift()
    if (words[0] !== 'git') continue
    const { sub, rest } = gitSubcommand(words)
    if (sub === 'commit') return { isCommit: true, stagesAll: rest.some(w => w === '--all' || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(w)) }
  }
  return { isCommit: false, stagesAll: false }
}

/** The scripts that write the board and the person's gates: a bound seat goes through the hook. */
const SEAT_SCRIPTS = ['devops-orchestrate.mjs', 'devops-chain.mjs', 'devops-token.mjs']
const INTERPRETERS = new Set([
  'node', 'nodejs', 'bun', 'deno', 'tsx', 'ts-node', 'npx', 'sh', 'bash', 'zsh', 'dash',
  'python', 'python3', 'perl', 'ruby',
])
const PREFIX_VALUE_FLAGS = new Set(['-u', '--unset', '-C', '--chdir', '-S', '-n'])

const baseName = (word: string): string => word.split('/').pop() ?? word

/** The words of one command after wrappers, assignments and wrapper flags, quotes removed. */
function commandWords(segment: string): string[] {
  const words = segment.replace(/[\\'"]/g, '').split(/\s+/).filter(Boolean)
  for (let flag = words[0]; flag !== undefined && isPrefix(flag); flag = words[0]) {
    words.shift()
    if (PREFIX_VALUE_FLAGS.has(flag)) words.shift()
  }
  return words
}

const isSeatScript = (word: string): boolean => SEAT_SCRIPTS.some(name => word.endsWith(name))

/** A direct run of a seat-sealed script, or an interpreter handed one. */
function runsSealedScript(words: string[]): boolean {
  const [cmd = '', ...args] = words
  if (isSeatScript(cmd)) return true
  const named = (arg: string): boolean => SEAT_SCRIPTS.some(name => arg.includes(name))
  return INTERPRETERS.has(baseName(cmd)) && args.some(named)
}

const CONFIG_READS = new Set(['--get', '--get-all', '--get-regexp', '-l', '--list'])
const CONFIG_WRITES = new Set([
  '--add', '--replace-all', '--unset', '--unset-all', '--remove-section', '--rename-section',
])
const DEVOPS_KEY = /^devops\./i

/** `git -c devops.x=y`, `git config devops.x v`, `--unset devops.x` and `git config -e`. */
function writesDevopsConfig(words: string[]): boolean {
  if (baseName(words[0] ?? '') !== 'git') return false
  if (words.some((w, i) => words[i - 1] === '-c' && DEVOPS_KEY.test(w))) return true
  const { sub, rest } = gitSubcommand(words)
  if (sub !== 'config') return false
  if (rest.includes('-e') || rest.includes('--edit')) return true
  if (!rest.some(w => DEVOPS_KEY.test(w))) return false
  if (rest.some(w => CONFIG_WRITES.has(w))) return true
  if (rest.some(w => CONFIG_READS.has(w))) return false
  return rest.filter(w => !w.startsWith('-')).length >= 2
}

/** Files a seat must not write because they decide a gate. Seat notes and Push JSON stay open. */
const PROTECTED_PATH = new RegExp('(?:^|/)(?:\\.git/(?:config|info/(?:exclude|attributes)'
  + '|hooks(?:/|$))'
  + '|\\.gitattributes$'
  + '|\\.claude/settings[^/]*\\.json'
  + '|\\.devops/(?:standards\\.json|advisor\\.json|languages\\.local\\.json'
  + '|catalogs\\.json|loop\\.json'
  + '|autopilot\\.json|teams(?:/|$))'
  + '|devops-skill/kit(?:/|$)'
  + '|devops-skill/thoughts/non-final/'
  + '(?:board|person-token|hook-key|seat-key|messages|recent-log|version)\\.json'
  + '|devops-skill/thoughts/non-final/seat-changes\\.jsonl)')

/** State files a seat must not touch whatever directory a command stands in. */
const SEALED_NAMES = new Set([
  'hook-key.json', 'hook-key.seen', 'person-token.json', 'board.json', 'messages.json',
  'seat-key.json', 'seat-changes.jsonl',
  'recent-log.json', 'version.json', 'loop.json', 'autopilot.json', 'catalogs.json',
  'standards.json', 'advisor.json',
])
const SEALED_DIRS = /(?:^|\/)(?:devops-skill|thoughts|non-final)$/

/** `path` with `..` and `.` removed, without following links. */
export function lexicalPath(path: string): string {
  const slash = path.replace(/\\/g, '/')
  const absolute = slash.startsWith('/')
  const out: string[] = []
  for (const part of slash.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (out.length > 0 && out.at(-1) !== '..') out.pop()
      else if (!absolute) out.push('..')
      continue
    }
    out.push(part)
  }
  return `${absolute ? '/' : ''}${out.join('/')}`
}

/** Whether a resolved path is a protected location. Bare state-file names are not sealed. */
export function isProtectedLocation(path: string): boolean {
  const joined = lexicalPath(path)
  return PROTECTED_PATH.test(joined) || SEALED_DIRS.test(joined)
}

/** Whether `path` is protected, including a bare state-file name from any directory. */
export function isProtectedPath(path: string): boolean {
  const base = lexicalPath(path).split('/').filter(part => part !== '').at(-1) ?? ''
  return isProtectedLocation(path) || SEALED_NAMES.has(base)
}

const FILE_WRITERS = new Set([
  'tee', 'cp', 'mv', 'rm', 'truncate', 'install', 'ln', 'dd', 'chmod', 'touch', 'unlink',
  'rmdir', 'shred',
])
const DD_OUTPUT = 'of='
const REDIRECT = /(\d*>>?)(.*)$/

/** A redirect target (`>f`, `> f`, `2>>f`, `echo x>f`) or a `of=f` operand. */
function targetsOf(words: string[]): string[] {
  return words.flatMap((word, at) => {
    const redirect = REDIRECT.exec(word)
    if (redirect === null) return word.startsWith(DD_OUTPUT) ? [word.slice(DD_OUTPUT.length)] : []
    return [redirect[2] || (words[at + 1] ?? '')]
  })
}

const editsInPlace = (word: string): boolean =>
  /^-[a-zA-Z]*i/.test(word) || word.startsWith('--in-place')

const COPIERS = new Set(['cp', 'install', 'ln'])

/** What a copy writes: the `-t DIR` operand, else the last operand; sources are only read. */
function copyDestinations(words: string[]): string[] {
  const at = words.findIndex(w => w === '-t' || w === '--target-directory')
  if (at !== -1) return [`${words[at + 1] ?? ''}/`]
  const joined = words.find(w => w.startsWith('--target-directory='))
  if (joined !== undefined) return [`${joined.slice('--target-directory='.length)}/`]
  const operands = words.slice(1).filter(w => !w.startsWith('-'))
  return operands.slice(-1)
}

/** A redirect, tee, cp, mv, rm, dd or `sed -i` aimed at a protected file. */
function writesProtected(words: string[]): boolean {
  if (targetsOf(words).some(isProtectedPath)) return true
  const cmd = baseName(words[0] ?? '')
  if (cmd === 'find' && words.includes('-delete') && words.some(isProtectedPath)) return true
  if (COPIERS.has(cmd)) return copyDestinations(words).some(isProtectedPath)
  const named = words.slice(1).some(isProtectedPath)
  if (cmd === 'sed') return named && words.some(editsInPlace)
  return named && FILE_WRITERS.has(cmd)
}

const HEREDOC_BODY = /(<<-?[ \t]*(['"]?)(\w+)\2[^\n]*)\n[\s\S]*?\n[ \t]*\3(?=\n|$)/g
const OPERAND_WRITERS = new Set(
  ['tee', 'mv', 'rm', 'truncate', 'touch', 'unlink', 'rmdir', 'shred'])
const SCRIPT_FLAG = /^-[a-zA-Z]*[ef]$|^--(?:expression|file)/

const operandsOf = (words: string[]): string[] =>
  words.slice(1).filter(word => !word.startsWith('-') && !REDIRECT.test(word))

/** The files one simple command writes, by redirect or by a program that writes. */
function segmentWrites(words: string[]): string[] {
  const cmd = baseName(words[0] ?? '')
  const redirected = targetsOf(words)
  if (COPIERS.has(cmd)) return [...redirected, ...copyDestinations(words)]
  if (cmd === 'sed' && words.some(editsInPlace)) {
    const scripted = words.some(word => SCRIPT_FLAG.test(word))
    return [...redirected, ...operandsOf(words).slice(scripted ? 0 : 1)]
  }
  return OPERAND_WRITERS.has(cmd) ? [...redirected, ...operandsOf(words)] : redirected
}

/** A target the text names outright: not quoted, a variable, a descriptor or a device. */
const isNamedFile = (target: string): boolean =>
  target !== '' && !/^[&$~]|''|\$|^\/dev\//.test(target)

/**
 * The files a shell command names as written. A best effort: a program that writes
 * on its own is not seen here, and after a `cd` only absolute paths are read.
 */
export function writeTargets(command: string): string[] {
  const found: string[] = []
  let moved = false
  for (const segment of blankQuotes(command.replace(HEREDOC_BODY, '$1')).split(SEPARATORS)) {
    const words = segment.split(/\s+/).filter(Boolean)
    while (startsWithRunner(words)) words.shift()
    if (words[0] === 'cd') moved = true
    found.push(...segmentWrites(words)
      .filter(target => isNamedFile(target) && (!moved || target.startsWith('/'))))
  }
  return found
}

/** Whether the command stages files before committing them in the same line. */
export const stagesThenCommits = (command: string): boolean => commitInfo(command).isCommit
  && classifySegments(command).some(segment => /^git(?: -C \S+)? add\b/.test(segment))

const SCRIPT_REASON = 'a seat does not run the orchestrator, chain or token scripts directly; '
  + 'type the /devops word or call the MCP tool, which carry its identity'

/** The reason a command is refused to a bound seat, or undefined. */
export function seatSealDenial(command: string): string | undefined {
  for (const segment of command.split(SEPARATORS)) {
    const words = commandWords(segment)
    if (writesDevopsConfig(words)) {
      return 'a seat does not write git config devops.* (the person sets gates with /devops)'
    }
    if (writesProtected(words)) return PROTECTED_REASON
    if (runsSealedScript(words)) return SCRIPT_REASON
  }
  return undefined
}

export const PROTECTED_REASON = 'a seat does not write the git config or hooks, the Claude '
  + 'settings, the board, token or loop state, the .devops settings or the kit; '
  + 'the person or the orchestrator does'
