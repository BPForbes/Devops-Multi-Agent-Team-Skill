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
  while (i < words.length && words[i].startsWith('-')) i += GIT_OPTIONS_WITH_ARGUMENT.has(words[i]) ? 2 : 1
  return { sub: words[i], rest: words.slice(i + 1) }
}

const valueAfter = (rest: string[], flags: string[]): string | undefined => {
  const at = rest.findIndex(word => flags.includes(word))
  return at === -1 ? undefined : rest[at + 1]
}

/** The text with quote marks and backslashes removed, so `git "pu"sh` and `p\ush` read as push. */
const unquoted = (command: string): string => command.replace(/[\\'"]/g, '')

/** `push` or `send-pack` as a word, also as `git-push` or `http-push`: what names a push to git. */
const PUSH_WORD = /(?:^|[^\w.])(?:push|send-pack)(?![\w.-])/

/** True when the text names a push (an alias body, a command), however it is quoted. */
export const namesPush = (text: string): boolean => PUSH_WORD.test(unquoted(text))

/**
 * The one push the gate lets through, typed exactly: `git push <remote> HEAD`
 * or `HEAD:<branch>`, with only flags that cannot widen what is sent (a lease
 * such as `--force-with-lease=<branch>:<sha>` only refuses a moved branch).
 */
const ALLOWED_PUSH = new RegExp('^git push(?: +(?:-u|--set-upstream|-q|--quiet|-v|--verbose'
  + '|--force-with-lease(?:=[\\w./-]+(?::[0-9a-f]{7,40})?)?))*'
  + ' +(?!HEAD )\\w[\\w.-]* +\\+?HEAD(?::(?:refs/heads/)?[\\w./-]+)?$')

const PUSH_FORM = 'type it exactly as git push <remote> HEAD[:<branch>], as a command of its own, '
  + 'with no wrapper, prefix, quoting, alias, -c option or flag that widens it'

/** Git commands that take a message, whose literal text is data when nothing else runs. */
const MESSAGE_COMMAND = /^git (?:commit|tag|notes|stash|merge|revert|cherry-pick)\s/

/**
 * Literal text the shell does not expand: here-documents quoted as <<'X'
 * (also inside the `"$(cat <<'X' … X)"` message form; `<<-` is never
 * literal, since a tab before X also ends it), single quotes, and double
 * quotes with no `$` or backtick.
 */
const LITERAL_TEXT = [
  /"\$\(cat <<'(\w+)'\n[\s\S]*?\n\1\n\)"/g,
  /<<'(\w+)'\n[\s\S]*?\n\1(?:\n|$)/g,
  /'[^']*'|"[^"\\$`]*"/g,
]

/** Shell syntax that could run a second command or change what runs. */
const SHELL_SYNTAX = /[;&|`$()<>{}!\n\\'"]/

const withoutLiteralText = (command: string): string =>
  LITERAL_TEXT.reduce((text, pattern) => text.replace(pattern, ' TEXT '), command.trim())

/**
 * True when the text is one plain command: no chain, pipe, subshell, here-doc
 * that expands, or redirection outside literal text. A push must be its own
 * command, since the check reads HEAD before the command runs.
 */
export function isSingleCommand(command: string): boolean {
  return !SHELL_SYNTAX.test(withoutLiteralText(command))
}

/**
 * Commands that only read or print and run nothing else: a push word in
 * their arguments is data. (`git grep -O`, `rg --pre`, and the diff drivers
 * of `git show` and `git diff` can run a program, so those are not here.)
 */
const READ_COMMAND = /^(?:git (?:log|status)|gh (?:api|search)|grep|echo|printf|cat)\s/

const GIT_WORD = /(?:^|[^\w.-])git(?![\w.])/

/**
 * What lets a git command read settings the check cannot see: aliases or
 * config given on the command line, a variable that points git at other
 * config, or an expansion that could spell any word.
 */
const HIDDEN_CONFIG = /(?:^|\s)(?:-c\s*alias\.|--config-env|(?:GIT_\w*|HOME|XDG_CONFIG_HOME)=)/i

const isReadOnly = (command: string): boolean =>
  READ_COMMAND.test(command.trim()) && isSingleCommand(command)

/** Each part of a chain that only reads: git log/status/ls-files, or ls, echo, cat, head, tail, wc, grep. */
const READ_GIT = /^git (?:log|status|ls-files)(?=\s|$)/
const READ_TOOL = /^(?:ls|echo|printf|cat|head|tail|wc|grep|pwd)(?=\s|$)/
/** `&&` / `||` before single `&` / `|`, so a background `&` is still a join. */
const CHAIN_JOIN = /\s*(?:&&|\|\||[;&|])\s*/

/**
 * A chain (`&&`, `||`, `;`, `|`, `&`) whose every part only reads. A word that
 * appears as data, such as a grep pattern, is not a push; a git part must
 * still pass the settings and expansion checks. A lone `&` is split so a
 * backgrounded push cannot hide behind a read. `diff` and `show` are not
 * here: their diff drivers can run a program.
 */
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

/** Prefix of the side branches agents work on. The publication branch is never one of them. */
export const SIDE_PREFIX = 'side/'

/**
 * A side branch: a `side/` name other than the publication branch. Only these
 * pushes skip the person's push-ok. With no publication branch marked, none do.
 */
export function isSideBranch(name: string, publication: string | undefined): boolean {
  return publication !== undefined && name.startsWith(SIDE_PREFIX) && name !== publication
}

/** The branch an allowed push names (`HEAD:<branch>`); undefined for a bare `HEAD`, the current branch. */
export function pushTarget(command: string): string | undefined {
  const last = unquoted(command).trim().split(/\s+/).at(-1) ?? ''
  const colon = last.indexOf(':')
  return colon === -1 ? undefined : last.slice(colon + 1).replace(/^refs\/heads\//, '')
}

const GIT_OPTIONS = '(?:\\s+-[cC]\\s+\\S+)*'
const MERGE_COMMAND = new RegExp(`(?:^|[;&|]\\s*)git${GIT_OPTIONS}\\s+merge(?=\\s|$)`)
const MERGE_SEGMENT = new RegExp(`^git${GIT_OPTIONS}\\s+merge(?=\\s|$)`)
const CHECKOUT_COMMAND =
  /(?:^|[;&|]\s*)git\s+(?:-C\s+\S+\s+)?(?:checkout|switch)\s+(?:-\S+\s+)*(\S+)/g

/**
 * The command as the shell hands it to git: quoted text with a space, such as a
 * commit message, stays literal text; every other quote is dropped and every
 * backslash escape is undone, so `git "merge"`, `git 'mer'\\ge` and `git me"rge"`
 * all read as `git merge`. Here-documents are masked first so their quotes are
 * left alone.
 */
export function asGitSeesIt(command: string): string {
  const masked = (text: string, p: RegExp): string => text.replace(p, ' TEXT ')
  const docs = LITERAL_TEXT.slice(0, -1).reduce(masked, command.trim()).replace(/\\\n/g, '')
  const spaced = docs.replace(/'[^']*\s[^']*'|"[^"\\$`]*\s[^"\\$`]*"/g, ' TEXT ')
  return spaced.replace(/["']/g, '').replace(/\\(\S)/g, '$1')
}

/** True when the command runs `git merge` (quoted text, such as a commit message, does not count). */
export const isMerge = (command: string): boolean => MERGE_COMMAND.test(asGitSeesIt(command))

/** The branches a command checks out or switches to, so a merge after one can be told apart. */
export function checkoutTargets(command: string): string[] {
  return [...asGitSeesIt(command).matchAll(CHECKOUT_COMMAND)].map(m => m[1])
}

/** The `git ... merge` commands of a line, one for each command in a chain. */
export function mergeSegments(command: string): string[] {
  return asGitSeesIt(command).split(/[;&|\n]+/).map(piece => piece.trim())
    .filter(piece => MERGE_SEGMENT.test(piece))
}

export type MergeOf = {
  branch?: string; dir?: string; noop: boolean; deferred: boolean; strategy: boolean
}

const DEFERRING = ['--no-commit', '--squash', '--continue']
const VALUE_FLAGS = ['-m', '-F', '-s', '-X', '--into-name', '--file', '--message']
const STRATEGY_FLAG = /^(?:-[sX]\S*|--strategy(?:-option)?(?:=.*)?)$/

/**
 * What one `git merge` command brings in and where it runs: the one non-option
 * word after `merge` and `-C DIR` when given. The words that are the value of
 * a flag (`-m --abort` is a message) are set aside before any flag is read.
 * `noop` is `--abort` or `--quit`; `deferred` stops before its commit or
 * commits an index prepared by hand; `strategy` picks a merge strategy or
 * option, which can commit a tree other than the one merge-tree computes.
 */
export function mergeOf(segment: string): MergeOf {
  const words = shellWords(asGitSeesIt(segment))
  const at = words.indexOf('merge')
  if (at === -1) return { noop: false, deferred: false, strategy: false }
  const cwd = words.indexOf('-C')
  const rest = words.slice(at + 1)
  const own = rest.filter((word, i) => !VALUE_FLAGS.includes(rest[i - 1]))
  const positional = own.filter(word => !word.startsWith('-'))
  return {
    branch: positional.length === 1 ? positional[0] : undefined,
    dir: cwd === -1 || cwd > at ? undefined : words[cwd + 1],
    noop: own.some(word => ['--abort', '--quit'].includes(word)),
    deferred: own.some(word => DEFERRING.includes(word)),
    strategy: rest.some(word => STRATEGY_FLAG.test(word)),
  }
}

/** gh's own command groups; any other first word is an alias or an extension. */
const GH_GROUPS = new Set([
  'alias', 'api', 'attestation', 'auth', 'browse', 'cache', 'codespace', 'completion', 'config',
  'extension', 'gist', 'gpg-key', 'help', 'issue', 'label', 'org', 'pr', 'project', 'release',
  'repo', 'ruleset', 'run', 'search', 'secret', 'ssh-key', 'status', 'variable', 'workflow',
])
const GH_READ_GROUPS = new Set(['browse', 'completion', 'help', 'search', 'status'])
const GH_READ_VERBS = new Set([
  'checks', 'diff', 'download', 'get', 'list', 'status', 'view', 'watch',
])

/** `gh api` flags that take a value, long and short. */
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
    const word = args[i]
    if (word.startsWith('--')) {
      const [name, attached] = word.split(/=(.*)/s)
      if (!GH_API_VALUE_FLAGS.has(name)) continue
      if (attached === undefined) i += 1
      options.push([name, attached ?? args[i] ?? ''])
    } else if (word.startsWith('-') && word.length > 1) {
      const at = [...word.slice(1)].findIndex(ch => GH_API_SHORT_VALUES.includes(ch))
      if (at === -1) continue
      const attached = word.slice(at + 2)
      if (attached === '') i += 1
      options.push([word[at + 1], attached === '' ? args[i] ?? '' : attached])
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

/** A `gh api` call writes unless every method it names is GET; with none, sending fields makes it a POST. */
function isGhApiWrite(api: GhApiCall): boolean {
  return api.methods.length > 0 ? api.methods.some(m => m !== 'GET') : api.fields
}

/** gh api paths that merge or update a pull request's branch, which only the person does. */
const GH_API_MERGE = /\/pulls\/\d+\/(?:merge|update-branch)\/?$|\/merges\/?$/i

/** The reasons a gh command is refused outright, by case. */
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
  while (words[at]?.startsWith('-')) {
    const flag = words[at]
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
  const path = api.path.split(/[?#]/)[0].replace(/\/\.(?=\/|$)/g, '').replace(/\/{2,}/g, '/')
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

/** Shell wrappers whose quoted argument is itself a command: their inner text is classified too. */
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
  while (words.length > 0 && isPrefix(words[0])) words.shift()
  if (words[0] !== 'git') return undefined
  const { sub, rest } = gitSubcommand(words)
  if (sub === 'branch' && rest.length > 0 && !rest[0].startsWith('-')) {
    return { kind: 'branch', name: rest[0], what: 'git branch <name>' }
  }
  for (const [name, flags, what] of BRANCH_FLAGS) {
    if (sub !== name || (name === 'worktree' && rest[0] !== 'add')) continue
    if (!rest.some(w => flags.includes(w))) continue
    return { kind: 'branch', name: valueAfter(rest, flags), what }
  }
  return undefined
}

/** What splits a shell line into separate commands. */
const SEPARATORS = /&&|\|\||;|\||&|\n|\(|\)|`|\$\(/

function branchActions(command: string): Action[] {
  const inner = [...command.matchAll(INNER)].flatMap(match => branchActions(match[2]))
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
  return all.length === 0 ? undefined : (all[all.length - 1][1] as 'PASS' | 'BLOCKED')
}

/** The latest "Security: CLEAR" or "Security: BLOCKED" line in a security note. */
export function securityVerdictOf(note: string): 'CLEAR' | 'BLOCKED' | undefined {
  const all = [...note.matchAll(/^Security:\s*(CLEAR|BLOCKED)\b/gm)]
  return all.length === 0 ? undefined : (all[all.length - 1][1] as 'CLEAR' | 'BLOCKED')
}

export function splitArgs(args: string): { word: string; rest: string } {
  const trimmed = args.trim()
  const space = trimmed.search(/\s/)
  return space === -1 ? { word: trimmed, rest: '' } : { word: trimmed.slice(0, space), rest: trimmed.slice(space).trim() }
}

/** Words the person can type in chat to authorize one push on the current tree. */
const CHAT_PUSH_WORDS = new Set(['push', 'push it', 'push now'])

/**
 * True when the person's own chat message is a push approval. Only the person's
 * composer counts; messages from any other origin never authorize a push.
 */
export function chatAuthorizesPush(text: string, origin: string | undefined): boolean {
  return origin === 'composer' && CHAT_PUSH_WORDS.has(text.trim().toLowerCase())
}

const BRANCH_INTENT = /^(allow-branch|branch|cut(?:\s+a)?\s+branch)\s+/i

/**
 * Map free-form /devops wording (and chat aliases like "push") onto a known
 * gate subcommand so the person's word is final and development is not stuck.
 * Empty args → status. Unknown wording → undefined (skill modes may claim it).
 */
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

export function commitInfo(command: string): { isCommit: boolean; stagesAll: boolean } {
  for (const segment of classifySegments(command)) {
    const words = segment.split(/\s+/).filter(Boolean)
    while (words.length > 0 && (isAssignment(words[0]) || ['sudo', 'time', 'exec'].includes(words[0]))) words.shift()
    if (words[0] !== 'git') continue
    const { sub, rest } = gitSubcommand(words)
    if (sub === 'commit') return { isCommit: true, stagesAll: rest.some(w => w === '--all' || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(w)) }
  }
  return { isCommit: false, stagesAll: false }
}
