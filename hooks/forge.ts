import { isReadOnlyChain, isSingleCommand, MESSAGE_COMMAND } from './guard'
import { gitCallOf, read, type Cmd } from './shell'

const CHAIN_PERSON_WORDS = new Set(['approve', 'deny', 'load', 'bug', 'pushed'])

const INTERPRETERS = new Set(['node', 'nodejs', 'bun', 'deno', 'tsx', 'ts-node'])
const LOADER_FLAGS = ['-r', '--require', '--import', '--loader', '--experimental-loader']
const EVAL_OWN = '-e|--eval|-p|--print|--input-type(?:=.*)?'
const EVAL_FLAGS = new RegExp(`^(?:${EVAL_OWN}|${LOADER_FLAGS.join('|')})$`)
const FLAG_VALUES = [...LOADER_FLAGS, '-C', '--cwd']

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

/** The named script, undefined if none, UNCLASSIFIED if braces run out. */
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

/** The words after the script, up to a `--` body. */
const optionsOf = (args: string[]): string[] => {
  const stop = args.indexOf('--')
  return stop === -1 ? args : args.slice(0, stop)
}

/** The script file an interpreter runs: its first non-option word. */
function scriptArgOf(cmd: Cmd): { at: number; word: string } | undefined {
  for (let i = 0; i < cmd.args.length; i += 1) {
    const word = cmd.args[i]
    if (FLAG_VALUES.includes(word)) i += 1
    else if (!word.startsWith('-')) return { at: i, word }
  }
  return undefined
}

const personWordsOf = (name: string, orchestrate: ReadonlySet<string>): ReadonlySet<string> =>
  (name === 'devops-chain.mjs' ? CHAIN_PERSON_WORDS : orchestrate)

/** The refusal for a person's word passed to a script not in SCRIPTS. */
function copyRunProblem(
  cmd: Cmd, at: number, orchestrate: ReadonlySet<string>,
): string | undefined {
  const word = optionsOf(cmd.args.slice(at + 1))[0]
  return word !== undefined && orchestrate.has(word)
    ? `${word} is the person's: type /devops ${word}; a script of another name does not run it.`
    : undefined
}

/** The refusal for a script run with a person's word or with --as. */
function runProblem(cmd: Cmd, orchestrate: ReadonlySet<string>): string | undefined {
  const script = scriptArgOf(cmd)
  if (script === undefined) return undefined
  const name = scriptNamed(script.word, SCRIPTS)
  if (name === UNCLASSIFIED) return UNCLASSIFIED_RUN
  if (name === undefined) return copyRunProblem(cmd, script.at, orchestrate)
  // A word built by an expansion cannot be read from the text: refuse it.
  if (cmd.dynamic) {
    return 'the orchestrator script is refused with an expansion in the command: the word it '
      + "would run cannot be read, and the person's words are typed as /devops WORD."
  }
  const rest = optionsOf(cmd.args.slice(script.at + 1))
  if (rest.includes('--as')) {
    return 'a seat cannot speak for another seat through the script with --as; '
      + 'the person types /devops WORD --as SEAT.'
  }
  const word = rest.find(each => !each.startsWith('-'))
  return word !== undefined && personWordsOf(name, orchestrate).has(word)
    ? `${word} is the person's: type /devops ${word}, not the script.`
    : undefined
}

const LOADS_CALL = /\b(?:import|require)\s*\(/
const NEAR_SCRIPTS = /devops-|\bscripts\//

/** The refusal for code that loads a devops script instead of running it. */
function loadProblem(command: string, cmds: Cmd[]): string | undefined {
  const evaluating = cmds.some(cmd => INTERPRETERS.has(cmd.head)
    && cmd.args.some(word => EVAL_FLAGS.test(word)))
  if (evaluating && /devops|\bscripts\b/i.test(command)) {
    return 'node -e, --eval, --import and -r may not load the devops scripts: run a script '
      + 'by name with a word the seat may type.'
  }
  const loads = LOADS_CALL.test(command) && NEAR_SCRIPTS.test(command)
  return loads && !isReadOnlyChain(command)
    ? 'code that imports or requires a devops script is refused: it would run the '
      + "person's words from another file."
    : undefined
}

/** True when a word names a script, or its braces cannot be classified. */
const namesScript = (word: string): boolean => SCRIPT_NAME.test(word)
  || scriptNamed(word, SCRIPTS) !== undefined

const UNCLASSIFIED_RUN = 'a script name whose braces cannot be classified is refused: '
  + 'the expansion is too large to tell which file would run.'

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
    const wrote = cmd.writes.some(realWrite)
    if (renamed || wrote || pipeCopies(cmds, i)) return COPY_REFUSAL
  }
  return undefined
}

/** True when the command reads file text out, so a redirect copies. */
function copyable(cmd: Cmd): boolean {
  if (cmd.head === 'git') return GIT_READERS.has(gitCallOf(cmd)?.sub ?? '')
  return COPIERS.has(cmd.head) || CONTENT_READERS.has(cmd.head)
}

/** True when a copy keeps a devops script name or goes into a folder. */
const toScriptName = (cmd: Cmd): boolean => {
  const last = cmd.args.at(-1) ?? ''
  return last.endsWith('/') || SCRIPT_NAME.test(last.split('/').pop() ?? '')
}

const SEAT_ASSIGN = /^DEVOPS_(?:SEAT|TEAM)\+?=/
const SEAT_NAME = /^DEVOPS_(?:SEAT|TEAM)(?:=|$)/
const SEAT_UNSET = /(?:-u|--unset)[\s=]+DEVOPS_(?:SEAT|TEAM)/
const SEAT_BUILTINS = new Set(['unset', 'export', 'readonly', 'declare', 'typeset', 'local'])

/** The refusal for a command that sets, unsets or overrides the seat. */
function seatProblem(command: string, cmds: Cmd[]): string | undefined {
  const sets = cmds.some(cmd => cmd.env.some(word => SEAT_ASSIGN.test(word))
    || (SEAT_BUILTINS.has(cmd.head) && cmd.args.some(word => SEAT_NAME.test(word))))
  return sets || SEAT_UNSET.test(command)
    ? 'DEVOPS_SEAT and DEVOPS_TEAM bind this shell to its seat: a command may not set, '
      + 'unset or override them.'
    : undefined
}

/** True for a git message command, whose quoted text runs nothing. */
const isMessageData = (command: string): boolean =>
  MESSAGE_COMMAND.test(command.trim()) && isSingleCommand(command)

/** The refusal for a command that could run a person's word, or undefined. */
export function scriptProblem(
  command: string, orchestrate: ReadonlySet<string>,
): string | undefined {
  if (isMessageData(command)) return undefined
  const { cmds } = read(command)
  const runs = cmds.filter(cmd => INTERPRETERS.has(cmd.head))
  for (const cmd of runs) {
    const problem = runProblem(cmd, orchestrate)
    if (problem !== undefined) return problem
  }
  return loadProblem(command, cmds) ?? copyProblem(cmds) ?? seatProblem(command, cmds)
}
