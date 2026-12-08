import { isReadOnlyChain, isSingleCommand, MESSAGE_COMMAND } from './guard'
import { gitCallOf, read, tokenize, type Cmd, type Simple } from './shell'

/** The scripts that carry the person's words, and the words only the person types. */
const CHAIN_PERSON_WORDS = new Set(['approve', 'deny', 'load', 'bug', 'pushed'])

const NODE_HEAD = /^(?:node|nodejs)\d*$/i
const RUNNER_HEAD = new RegExp('^(?:bun|deno|tsx|ts-node|npx|python[\\d.]*|ruby|perl|php|awk|gawk'
  + '|mawk|nawk|lua[\\d.]*|luajit|osascript|pwsh|powershell|sh|bash|zsh|dash|ksh|ash|fish|csh|tcsh'
  + '|eval|exec|source|xargs|env|sudo|doas|command|builtin|time|nohup|setsid|stdbuf|nice|ionice'
  + '|timeout|unbuffer|chronic|find|make|npm|pnpm|yarn)$', 'i')
/** Programs whose script operand is looked up for a person's word handed to a copy. */
const SCRIPT_RUNNERS = /^(?:node|nodejs|bun|deno|tsx|ts-node)\d*$/i
const EVAL_FLAG = new RegExp('^(?:-e|--eval|-p|--print|-r|--require|--import|--loader'
  + '|--experimental-loader|-)$|^--(?:eval|print|input-type|require|import|loader'
  + '|experimental-loader)=?')
const BENIGN = new Set([
  'git', 'cat', 'head', 'tail', 'grep', 'rg', 'ls', 'wc', 'stat', 'diff', 'cp', 'mv', 'ln',
  'install', 'rsync', 'ditto', 'dd', 'tee', 'sed', 'echo', 'printf', 'cd', 'pwd', 'mkdir', 'touch',
  'rm', 'sort', 'uniq', 'cut', 'tr', 'less', 'more', 'file', 'basename', 'dirname', 'realpath',
  'test', '[', 'true', 'false', 'xxd', 'base64',
])
const CANONICAL_SCRIPT = /^devops-(?:orchestrate|chain)\.mjs$/
const GLOB_CHARS = /[*?[\]{},]/

const COPIERS = new Set(['cp', 'mv', 'ln', 'install', 'rsync', 'ditto', 'dd', 'tee'])
const GIT_READERS = new Set(['show', 'cat-file', 'archive'])
const SCRIPT_NAME = /devops-[\w-]*\.(?:mjs|js|ts)/

const MAX_BRACES = 64
const UNCLASSIFIED = Symbol('unclassified')

/** Expands one word's braces; each visit spends one, undefined when spent. */
function braces(word: string, budget = { left: MAX_BRACES }): string[] | undefined {
  if (budget.left <= 0) return undefined
  budget.left -= 1
  const open = /\{([^{}]*,[^{}]*)\}/.exec(word)
  if (open === null) return [word]
  const head = word.slice(0, open.index)
  const tail = word.slice(open.index + open[0].length)
  const out: string[] = []
  for (const part of open[1].split(',')) {
    const more = braces(`${head}${part}${tail}`, budget)
    if (more === undefined) return undefined
    out.push(...more)
  }
  return out
}

/** A shell glob as a regular expression over one path segment. */
function globOf(pattern: string): RegExp {
  const body = [...pattern].map(ch => {
    if (ch === '*') return '[^/]*'
    if (ch === '?') return '[^/]'
    return ch === '[' || ch === ']' ? ch : ch.replace(/[.+^$(){}|\\]/g, '\\$&')
  }).join('')
  try {
    return new RegExp(`^${body}$`)
  } catch {
    return /^$/
  }
}

/** The script a word names or could name (a glob, a brace set, a path); undefined when none or unclassifiable. */
function scriptNamed(
  word: string, names: string[],
): string | undefined | typeof UNCLASSIFIED {
  const forms = braces(word)
  if (forms === undefined) return UNCLASSIFIED
  for (const form of forms) {
    const last = form.split('/').pop() ?? ''
    const globs = /[*?[]/.test(last)
    const found = names.find(name => name === last || (globs && globOf(last).test(name)))
    if (found !== undefined) return found
  }
  return undefined
}

const SCRIPTS = ['devops-orchestrate.mjs', 'devops-chain.mjs']
const TOKEN_SCRIPTS = ['devops-token.mjs']

/** The words after the script, up to a `--` body. */
const optionsOf = (args: string[]): string[] => {
  const stop = args.indexOf('--')
  return stop === -1 ? args : args.slice(0, stop)
}

const personWordsOf = (name: string, orchestrate: ReadonlySet<string>): ReadonlySet<string> =>
  (name === 'devops-chain.mjs' ? CHAIN_PERSON_WORDS : orchestrate)

/** A word's program name: its last path segment. */
const baseOf = (word: string | undefined): string => (word ?? '').split('/').pop() ?? ''

const ALL_SCRIPTS = [...SCRIPTS, ...TOKEN_SCRIPTS]
const SCRIPT_TEXT = /devops-(?:orchestrate|chain|token)\.m?js/

/** True when a word, or a piece of a program text it holds, names or could name a devops script. */
function mentions(text: string): boolean {
  if (SCRIPT_TEXT.test(text)) return true
  const pieces = text.split(/[\s;&|()<>`'"=:]+/)
  return pieces.some(piece => scriptNamed(piece, ALL_SCRIPTS) !== undefined)
}

const simpleMentions = (simple: Simple): boolean =>
  [...simple.words, ...simple.writes, ...simple.reads].some(mentions)

/** What a simple command runs: its first word past leading assignments. */
function headOf(simple: Simple): { at: number; name: string } {
  const at = simple.words.findIndex(word => !/^[A-Za-z_]\w*\+?=/.test(word))
  return { at, name: at === -1 ? '' : baseOf(simple.words[at]) }
}

/** The refusal for a node command that runs text, reads its program from stdin or is unreadable. */
function nodeProblem(cmd: Cmd): string | undefined {
  if (cmd.args.some(word => EVAL_FLAG.test(word)) || cmd.reads.length > 0) {
    return 'node -e, --eval, -p, --print, -r, --import, --loader, --input-type, `node -` and a '
      + 'program on stdin are refused: run a script file by name.'
  }
  return cmd.dynamic
    ? 'node with an expansion in its command is refused: the script it would run cannot be read.'
    : undefined
}

/** A person's word handed to any script the interpreter runs: a copy of the orchestrator keeps its words. */
function copyRunProblem(cmd: Cmd, orchestrate: ReadonlySet<string>): string | undefined {
  const at = cmd.args.findIndex(word => /\.(?:mjs|cjs|js|ts)$/.test(word))
  const word = at === -1 ? undefined : optionsOf(cmd.args.slice(at + 1))[0]
  return word !== undefined && orchestrate.has(word)
    ? `${word} is the person's: type /devops ${word}; a script of another name does not run it.`
    : undefined
}

const NOT_CANONICAL = 'a command that names a devops script must be exactly `node '
  + 'PATH/devops-orchestrate.mjs WORD args` (or devops-chain.mjs): no node options, wrapper, '
  + 'pipe, expansion, glob or other program may carry it.'

/** The refusal when a node command naming a devops script is not the canonical form. */
function canonicalProblem(simple: Simple, orchestrate: ReadonlySet<string>): string | undefined {
  const [program, script, ...args] = simple.words
  const name = baseOf(script)
  const plain = headOf(simple).at === 0 && !simple.dyn.some(Boolean) && !simple.redirects
  const shaped = plain && /^(?:node|nodejs)$/.test(baseOf(program)) && script !== undefined
    && !GLOB_CHARS.test(script)
  if (shaped && name === TOKEN_SCRIPTS[0]) {
    return 'the person token is issued by the /devops hook only: a command may not run the '
      + "token script, so nothing but the person's typed word can mint one."
  }
  if (!shaped || !CANONICAL_SCRIPT.test(name)) return NOT_CANONICAL
  const own = optionsOf(args)
  if (own.includes('--as')) {
    return 'a seat cannot speak for another seat through the script with --as; '
      + 'the person types /devops WORD --as SEAT.'
  }
  const word = own[0]
  return word !== undefined && personWordsOf(name, orchestrate).has(word)
    ? `${word} is the person's: type /devops ${word}, not the script.`
    : undefined
}

/** The refusal for a simple command on a line that names a devops script, or undefined. */
function simpleProblem(simple: Simple, orchestrate: ReadonlySet<string>): string | undefined {
  const { name } = headOf(simple)
  if (NODE_HEAD.test(name)) return canonicalProblem(simple, orchestrate)
  const risky = RUNNER_HEAD.test(name) || (simpleMentions(simple) && !BENIGN.has(name))
  return risky ? NOT_CANONICAL : undefined
}

/** The allow-list: on a line that names a devops script, only the canonical command runs it. */
function allowListProblem(command: string, orchestrate: ReadonlySet<string>): string | undefined {
  const simples = tokenize(command)
  const named = SCRIPT_TEXT.test(command) || simples.some(simpleMentions)
  if (!named) return undefined
  for (const simple of simples) {
    const problem = simpleProblem(simple, orchestrate)
    if (problem !== undefined) return problem
  }
  const canonical = simples.some(simple => NODE_HEAD.test(headOf(simple).name))
  return canonical && /[|<`]|\$\(/.test(command)
    ? 'a devops script is not fed by a pipe, a redirect or a substitution: type the word itself.'
    : undefined
}

const LOADS_CALL = /\b(?:import|require)\s*\(/
const NEAR_SCRIPTS = /devops-|\bscripts\//

const SERVER_NAME = 'server.mjs'
const SERVER_REFUSAL = 'a command may not start the MCP server (mcp/server.mjs): a server of '
  + 'its own has no seat bound and would trust any caller it is told.'

/** True when a word names, or globs to, mcp/server.mjs (a bare server.mjs counts beside `mcp`). */
function namesServer(word: string, line: string): boolean {
  const forms = braces(word)
  if (forms === undefined) return true
  return forms.some(form => {
    const [last = '', dir = ''] = form.split('/').reverse()
    const matches = (part: string, name: string): boolean =>
      part === name || (/[*?[]/.test(part) && globOf(part).test(name))
    return matches(last, SERVER_NAME) && (matches(dir, 'mcp') || /\bmcp\b/.test(line))
  })
}

const SERVER_COPIERS = new Set(['cp', 'mv', 'ln', 'install', 'rsync', 'ditto'])

/** Operands a copier reads: everything except the destination (`-t` or the last operand). */
function copySources(args: string[]): string[] {
  const at = args.findIndex(word => word === '-t' || word === '--target-directory')
  if (at !== -1) return args.filter((word, i) => i !== at && i !== at + 1 && !word.startsWith('-'))
  const joined = args.findIndex(word => word.startsWith('--target-directory='))
  if (joined !== -1) return args.filter((word, i) => i !== joined && !word.startsWith('-'))
  return args.filter(word => !word.startsWith('-')).slice(0, -1)
}

/** True when a copier reads mcp/server.mjs. A copy under another name would start unbound. */
function copiesServer(simple: Simple, command: string): boolean {
  const head = headOf(simple)
  if (!SERVER_COPIERS.has(head.name)) return false
  return copySources(simple.words.slice(head.at + 1)).some(word => namesServer(word, command))
}

/** The refusal for any program other than a reader that is handed the MCP server file. */
function serverProblem(command: string): string | undefined {
  const named = (simple: Simple): boolean => [...simple.words, ...simple.reads]
    .some(word => word.split(/[\s;&|()<>`'"=:]+/).some(piece => namesServer(piece, command)))
  const runs = tokenize(command).filter(simple => copiesServer(simple, command)
    || (named(simple) && !BENIGN.has(headOf(simple).name)))
  return runs.length > 0 ? SERVER_REFUSAL : undefined
}

/** The refusal for code that loads a devops script instead of running it by name. */
function loadProblem(command: string): string | undefined {
  const loads = LOADS_CALL.test(command) && NEAR_SCRIPTS.test(command)
  return loads && !isReadOnlyChain(command)
    ? 'code that imports or requires a devops script is refused: it would run the '
      + "person's words from another file."
    : undefined
}

/** True when a word is, globs to, or names a devops script file. */
const namesScript = (word: string): boolean => SCRIPT_NAME.test(word)
  || scriptNamed(word, SCRIPTS) !== undefined

const CONTENT_READERS = new Set([
  'cat', 'head', 'tail', 'sed', 'awk', 'tr', 'base64', 'xxd', 'perl',
])

/** True when a write target is a real file, not /dev/null or an fd. */
const realWrite = (target: string): boolean => !/^(?:\d+|\/dev\/null)$/.test(target)

const COPY_REFUSAL = 'copying, linking or writing a copy of a devops script is refused: a copy '
  + "under another name would run the person's words."

/** True when a later stage of this pipeline copies or redirects the text. */
function pipeCopies(cmds: Cmd[], from: number): boolean {
  let at = from
  while (cmds[at]?.pipeNext === true) {
    const next = cmds[at + 1]
    if (next === undefined) return false
    if (COPIERS.has(next.head) || next.writes.some(realWrite)) return true
    at += 1
  }
  return false
}

/** The refusal for a copy, link or write of a devops script. */
function copyProblem(cmds: Cmd[]): string | undefined {
  for (let i = 0; i < cmds.length; i += 1) {
    const cmd = cmds[i]
    if (!copyable(cmd) || !cmd.args.some(namesScript)) continue
    const renamed = COPIERS.has(cmd.head) && !toScriptName(cmd)
    if (renamed || cmd.writes.some(realWrite) || pipeCopies(cmds, i)) return COPY_REFUSAL
  }
  return undefined
}

/** True when a command reads file text out (so a redirect or tee after it makes a copy). */
function copyable(cmd: Cmd): boolean {
  if (cmd.head === 'git') return GIT_READERS.has(gitCallOf(cmd)?.sub ?? '')
  return COPIERS.has(cmd.head) || CONTENT_READERS.has(cmd.head)
}

/** True when a copy keeps a devops script name (the last word), or goes into a folder. */
const toScriptName = (cmd: Cmd): boolean => {
  const last = cmd.args.at(-1) ?? ''
  return last.endsWith('/') || SCRIPT_NAME.test(last.split('/').pop() ?? '')
}

const SEAT_ASSIGN = /^DEVOPS_(?:SEAT|TEAM)\+?=/
const SEAT_NAME = /^DEVOPS_(?:SEAT|TEAM)(?:=|$)/
const SEAT_UNSET = /(?:-u|--unset)[\s=]+DEVOPS_(?:SEAT|TEAM)/
const SEAT_BUILTINS = new Set(['unset', 'export', 'readonly', 'declare', 'typeset', 'local'])

/** The refusal for a command that sets, unsets or overrides the seat the shell is bound to. */
function seatProblem(command: string, cmds: Cmd[]): string | undefined {
  const sets = cmds.some(cmd => cmd.env.some(word => SEAT_ASSIGN.test(word))
    || (SEAT_BUILTINS.has(cmd.head) && cmd.args.some(word => SEAT_NAME.test(word))))
  return sets || SEAT_UNSET.test(command)
    ? 'DEVOPS_SEAT and DEVOPS_TEAM bind this shell to its seat: a command may not set, '
      + 'unset or override them.'
    : undefined
}

/** A git message command (`git commit -m "…"`) is data: what its text mentions runs nothing. */
const isMessageData = (command: string): boolean =>
  MESSAGE_COMMAND.test(command.trim()) && isSingleCommand(command)

/** The refusal for a command that could run a person's word through the scripts or forge who is runn... */
export function scriptProblem(
  command: string, orchestrate: ReadonlySet<string>,
): string | undefined {
  if (isMessageData(command)) return undefined
  const { cmds } = read(command)
  for (const cmd of cmds.filter(each => SCRIPT_RUNNERS.test(each.head))) {
    const problem = (NODE_HEAD.test(cmd.head) ? nodeProblem(cmd) : undefined)
      ?? copyRunProblem(cmd, orchestrate)
    if (problem !== undefined) return problem
  }
  return allowListProblem(command, orchestrate) ?? serverProblem(command)
    ?? loadProblem(command) ?? copyProblem(cmds) ?? seatProblem(command, cmds)
}
