import { isReadOnlyChain, isSingleCommand, MESSAGE_COMMAND } from './guard'
import { gitCallOf, read, type Cmd } from './shell'

/** The scripts that carry the person's words, and the words only the person types. */
const CHAIN_PERSON_WORDS = new Set(['approve', 'deny', 'load', 'bug', 'pushed'])

/** Programs that run a script file or code. */
const INTERPRETERS = new Set(['node', 'nodejs', 'bun', 'deno', 'tsx', 'ts-node'])
const LOADER_FLAGS = ['-r', '--require', '--import', '--loader', '--experimental-loader']
const EVAL_OWN = '-e|--eval|-p|--print|--input-type(?:=.*)?'
const EVAL_FLAGS = new RegExp(`^(?:${EVAL_OWN}|${LOADER_FLAGS.join('|')})$`)
const FLAG_VALUES = [...LOADER_FLAGS, '-C', '--cwd']

/** Programs that copy, link or write a file from another. */
const COPIERS = new Set(['cp', 'mv', 'ln', 'install', 'rsync', 'ditto', 'dd', 'tee'])
const GIT_READERS = new Set(['show', 'cat-file', 'archive'])
const SCRIPT_NAME = /devops-[\w-]*\.(?:mjs|js|ts)/

const MAX_BRACES = 64

/** Shell brace expansion of one word: `a.{b,c}` gives `a.b`, `a.c` (bounded). */
function braces(word: string): string[] {
  const open = /\{([^{}]*,[^{}]*)\}/.exec(word)
  if (open === null) return [word]
  const head = word.slice(0, open.index)
  const tail = word.slice(open.index + open[0].length)
  const all = open[1].split(',').flatMap(part => braces(`${head}${part}${tail}`))
  return all.slice(0, MAX_BRACES)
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

/** The script a word names or could name (a glob, a brace set, a path), or undefined. */
function scriptNamed(word: string, names: string[]): string | undefined {
  for (const form of braces(word)) {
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

/** The script file an interpreter runs: its first word that is not an option or an option value. */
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

/** A person's word handed to any other script: a copy of the orchestrator keeps its words. */
function copyRunProblem(
  cmd: Cmd, at: number, orchestrate: ReadonlySet<string>,
): string | undefined {
  const word = optionsOf(cmd.args.slice(at + 1))[0]
  return word !== undefined && orchestrate.has(word)
    ? `${word} is the person's: type /devops ${word}; a script of another name does not run it.`
    : undefined
}

/** The refusal for an interpreter that runs a devops script with a person's word or `--as`. */
function runProblem(cmd: Cmd, orchestrate: ReadonlySet<string>): string | undefined {
  const script = scriptArgOf(cmd)
  if (script === undefined) return undefined
  if (scriptNamed(script.word, TOKEN_SCRIPTS) !== undefined) {
    return 'the person token is issued by the /devops hook only: a command may not run the '
      + "token script, so nothing but the person's typed word can mint one."
  }
  const name = scriptNamed(script.word, SCRIPTS)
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
  const word = rest.find(each => personWordsOf(name, orchestrate).has(each))
  return word === undefined ? undefined
    : `${word} is the person's: type /devops ${word}, not the script.`
}

const LOADS_CALL = /\b(?:import|require)\s*\(/
const NEAR_SCRIPTS = /devops-|\bscripts\//

/** The refusal for code that loads a devops script instead of running it by name. */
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

/** True when a word is, globs to, or names a devops script file. */
const namesScript = (word: string): boolean => SCRIPT_NAME.test(word)
  || scriptNamed(word, SCRIPTS) !== undefined

/** Programs that pass a file's text through unchanged enough to make a copy of it. */
const CONTENT_READERS = new Set([
  'cat', 'head', 'tail', 'sed', 'awk', 'tr', 'base64', 'xxd', 'perl',
])

/** True when the command is a copy or write whose source or text is a devops script. */
function copyProblem(cmds: Cmd[]): string | undefined {
  const sources = cmds.filter(cmd => cmd.args.some(namesScript) && copyable(cmd))
  const writing = cmds.some(cmd => COPIERS.has(cmd.head) && !cmd.args.some(namesScript))
    || cmds.some(cmd => cmd.writes.some(target => !/^(?:\d+|\/dev\/null)$/.test(target)))
  const copied = sources.some(cmd => COPIERS.has(cmd.head) && !toScriptName(cmd))
  return copied || (sources.length > 0 && writing)
    ? 'copying, linking or writing a copy of a devops script is refused: a copy under another '
      + "name would run the person's words."
    : undefined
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

/**
 * The refusal for a command that could run a person's word through the scripts
 * or forge who is running it: a person word given to a devops script (through
 * a glob, brace or path), `--as` through the script, code that loads a script
 * (`node -e`, `--import`, `import(`, `require(`), a copy or link of a script,
 * or a change to DEVOPS_SEAT. Undefined when the command is none of these.
 */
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
