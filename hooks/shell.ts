/**
 * A small shell reader for the hook: it splits a command line into simple
 * commands, resolves quotes, and looks through the wrappers that run another
 * command (env, time, sudo, xargs, `sh -c`, eval). It never runs anything.
 * Whatever it cannot read (an expansion where a word is needed) is marked
 * `opaque`, so a caller can refuse instead of guessing.
 */

/**
 * Here-documents with a quoted delimiter, also the `"$(cat <<'X' … X)"` message
 * form.
 */
export const LITERAL_HEREDOCS = [
  /"\$\(cat <<'(\w+)'\n[\s\S]*?\n\1\n\)"/g,
  /<<'(\w+)'\n[\s\S]*?\n\1(?:\n|$)/g,
]

/** One simple command as the shell sees its words. */
export type Simple = {
  words: string[]; dyn: boolean[]; writes: string[]; reads: string[]; redirects: boolean
}

const ESCAPED_IN_DOUBLE = new Set(['$', '`', '"', '\\', '\n'])
const SEPARATORS = new Set([';', '&', '|', '\n', '(', ')'])
const REDIRECT = new Set(['<', '>'])

const blank = (): Simple => ({ words: [], dyn: [], writes: [], reads: [], redirects: false })

/** Reads a command line into simple commands; see `tokenize`. */
class Lexer {
  private at = 0
  private word = ''
  private started = false
  private dynamic = false
  private skipNext = false
  private target: 'word' | 'write' = 'word'
  private current = blank()
  private readonly out: Simple[] = []

  constructor(private readonly text: string) {}

  run(): Simple[] {
    while (this.at < this.text.length) this.step(this.text[this.at])
    this.cut()
    return this.out
  }

  private step(ch: string): void {
    if (ch === "'") this.single()
    else if (ch === '"') this.double()
    else if (ch === '\\') this.escape()
    else if (ch === '#' && !this.started) this.comment()
    else if (ch === '`') this.expansion()
    else if (SEPARATORS.has(ch)) this.separator()
    else if (REDIRECT.has(ch)) this.redirect()
    else if (/\s/.test(ch)) this.space()
    else this.add(ch)
  }

  private add(ch: string): void {
    this.word += ch
    this.started = true
    this.dynamic ||= ch === '$'
    this.at += 1
  }

  private single(): void {
    const end = this.text.indexOf("'", this.at + 1)
    const stop = end === -1 ? this.text.length : end
    this.word += this.text.slice(this.at + 1, stop)
    this.started = true
    this.at = stop + 1
  }

  private double(): void {
    this.started = true
    this.at += 1
    while (this.at < this.text.length && this.text[this.at] !== '"') {
      const ch = this.text[this.at]
      const next = this.text[this.at + 1] ?? ''
      if (ch === '\\' && ESCAPED_IN_DOUBLE.has(next)) {
        this.word += next === '\n' ? '' : next
        this.at += 2
      } else {
        this.dynamic ||= ch === '$' || ch === '`'
        this.word += ch
        this.at += 1
      }
    }
    this.at += 1
  }

  private escape(): void {
    const next = this.text[this.at + 1] ?? ''
    this.started ||= next !== '\n'
    this.word += next === '\n' ? '' : next
    this.at += 2
  }

  private comment(): void {
    while (this.at < this.text.length && this.text[this.at] !== '\n') this.at += 1
  }

  private expansion(): void {
    this.add('`')
    this.dynamic = true
    this.flush()
    this.cut()
  }

  private separator(): void {
    this.flush()
    this.at += 1
    this.cut()
  }

  private redirect(): void {
    const first = this.text[this.at]
    if (this.started && /^\d+$/.test(this.word) && !this.dynamic) this.reset()
    else this.flush()
    while (REDIRECT.has(this.text[this.at]) || this.text[this.at] === '&') this.at += 1
    this.current.redirects = true
    this.skipNext = this.text[this.at] !== '('
    this.target = first === '>' ? 'write' : 'word'
  }

  private space(): void {
    this.flush()
    this.at += 1
  }

  private flush(): void {
    if (!this.started) return
    if (this.skipNext) this.sink()
    else {
      this.current.words.push(this.word)
      this.current.dyn.push(this.dynamic)
    }
    this.reset()
  }

  private sink(): void {
    if (this.target === 'write') this.current.writes.push(this.word)
    else this.current.reads.push(this.word)
    this.skipNext = false
  }

  private reset(): void {
    this.word = ''
    this.started = false
    this.dynamic = false
  }

  private cut(): void {
    this.skipNext = false
    if (this.current.words.length > 0 || this.current.writes.length > 0
      || this.current.reads.length > 0) {
      this.out.push(this.current)
    }
    this.current = blank()
  }
}

/**
 * The simple commands of a line, in order, each with its words (quotes
 * resolved).
 */
export function tokenize(text: string): Simple[] {
  const masked = LITERAL_HEREDOCS.reduce((t, p) => t.replace(p, ' TEXT '), text.trim())
  return new Lexer(`${masked}\n`).run()
}

/**
 * One command that runs: its program, arguments, assignments and what the text
 * hid.
 */
export type Cmd = {
  head: string; args: string[]; env: string[]; opaque: boolean; writes: string[]; reads: string[]
  redirects: boolean; dynamic: boolean
}

const MAX_DEPTH = 4
const KEYWORDS = new Set([
  'if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', 'for', 'case', 'esac',
  'in', 'select', 'function', '!', '{', '}',
])
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish'])
const PLACEHOLDER = /\{\}|\$[@*0-9]|^\s*(?:\$|`)/

/**
 * How a wrapper's own options read: which take a value, and how many bare words
 * follow.
 */
const WRAPPERS: Record<string, { values: string[]; bare?: number }> = {
  sudo: { values: ['-u', '-g', '-h', '-p', '-C', '-r', '-t', '-U', '-D', '-T', '-R'] },
  doas: { values: ['-u', '-C'] },
  env: { values: ['-u', '-C', '--unset', '--chdir'] },
  command: { values: [] },
  builtin: { values: [] },
  exec: { values: ['-a'] },
  time: { values: ['-f', '-o', '--format', '--output'] },
  nohup: { values: [] },
  setsid: { values: [] },
  stdbuf: { values: ['-i', '-o', '-e'] },
  nice: { values: ['-n', '--adjustment'] },
  ionice: { values: ['-c', '-n', '-p', '-P', '-u'] },
  timeout: { values: ['-s', '-k', '--signal', '--kill-after'], bare: 1 },
  xargs: { values: ['-I', '-L', '-n', '-P', '-s', '-d', '-E', '-a', '-J', '--max-args'] },
  unbuffer: { values: [] },
  chronic: { values: [] },
}

/** A word's program name: its last path segment, without `.exe`. */
const baseOf = (word: string): string => (word.split('/').pop() ?? '').replace(/\.exe$/, '')

const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/
const isAssignment = (word: string): boolean => ASSIGNMENT.test(word)

/**
 * The index of the command a wrapper runs, or -1 when `words[at]` is no
 * wrapper.
 */
function skipWrapper(words: string[], at: number): number {
  const name = baseOf(words[at])
  const spec = Object.hasOwn(WRAPPERS, name) ? WRAPPERS[name] : undefined
  if (spec === undefined) return -1
  const probe = words[at + 1] ?? ''
  if (name === 'command' && /^-[vV]/.test(probe)) return -1
  let i = at + 1
  while (i < words.length) {
    const word = words[i]
    if (word === '--') return i + 1 + (spec.bare ?? 0)
    if (!word.startsWith('-') || word === '-') break
    else i += spec.values.includes(word) ? 2 : 1
  }
  return i + (spec.bare ?? 0)
}

/** The program's text when it is run as `sh -c TEXT`, or undefined. */
function shellCode(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i]
    if (['-o', '+o', '-O', '+O'].includes(word)) i += 1
    else if (/^-[A-Za-z]*c[A-Za-z]*$/.test(word)) return args[i + 1] ?? ''
    else if (!word.startsWith('-') && !word.startsWith('+')) return undefined
  }
  return undefined
}

/** The commands a `find -exec …` runs, up to its `;` or `+`. */
function findCommands(args: string[], depth: number): Cmd[] {
  const out: Cmd[] = []
  args.forEach((word, i) => {
    if (!['-exec', '-execdir', '-ok', '-okdir'].includes(word)) return
    const end = args.findIndex((w, j) => j > i && (w === ';' || w === '+'))
    const run = args.slice(i + 1, end === -1 ? undefined : end)
    out.push(...commandsOf([{ ...blank(), words: run, dyn: run.map(() => false) }], depth))
  })
  return out
}

const opaqueCmd = (): Cmd => ({
  head: '', args: [], env: [], opaque: true, writes: [], reads: [], redirects: false,
  dynamic: false,
})

/** The commands inside a program text: another reading, one level deeper. */
function nested(code: string, depth: number): Cmd[] {
  if (depth >= MAX_DEPTH) return [opaqueCmd()]
  const inner = commandsOf(tokenize(code), depth + 1)
  return PLACEHOLDER.test(code) ? [...inner, opaqueCmd()] : inner
}

/**
 * The command at `words[at]` and, for a shell or eval, the commands in its
 * text.
 */
function commandAt(simple: Simple, at: number, env: string[], depth: number): Cmd[] {
  const head = baseOf(simple.words[at])
  const args = simple.words.slice(at + 1)
  const self: Cmd = {
    head, args, env, opaque: simple.dyn[at], writes: simple.writes, reads: simple.reads,
    redirects: simple.redirects, dynamic: simple.dyn.some(Boolean),
  }
  if (SHELLS.has(head)) {
    const code = shellCode(args)
    return code === undefined ? [self] : [self, ...nested(code, depth)]
  }
  if (head === 'eval') return [self, ...nested(args.join(' '), depth)]
  if (head === 'find') return [self, ...findCommands(args, depth)]
  return [self]
}

/**
 * The command one simple command runs, past keywords, assignments and wrappers.
 */
function unwrap(simple: Simple, depth: number): Cmd[] {
  const env: string[] = []
  let at = 0
  while (at < simple.words.length) {
    const word = simple.words[at]
    if (KEYWORDS.has(word)) at += 1
    else if (isAssignment(word)) {
      env.push(word)
      at += 1
    } else {
      const next = skipWrapper(simple.words, at)
      if (next === -1) return commandAt(simple, at, env, depth)
      at = next
    }
  }
  const only = { ...opaqueCmd(), opaque: false, env, writes: simple.writes, reads: simple.reads }
  return env.length === 0 && simple.writes.length === 0 ? [] : [only]
}

function commandsOf(simples: Simple[], depth: number): Cmd[] {
  return simples.flatMap(simple => unwrap(simple, depth))
}

/**
 * Every command a line runs, looking through wrappers, `sh -c`, eval and find
 * -exec.
 */
export function commands(text: string): Cmd[] {
  return commandsOf(tokenize(text), 0)
}

/** A git invocation: its global options, subcommand and arguments. */
export type GitCall = {
  sub: string | undefined; args: string[]; dirs: string[]; configs: string[]
  gitDir?: string; workTree?: string; env: string[]; opaque: boolean; dynamic: boolean
}

const GIT_VALUE_OPTIONS = new Set([
  '-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix',
])

/**
 * Reads git's global options off `args`; the subcommand is the first word that
 * is no option.
 */
function gitOptions(args: string[]): { call: Partial<GitCall>; rest: string[] } {
  const call: Partial<GitCall> = { dirs: [], configs: [] }
  let i = 0
  for (; i < args.length && args[i].startsWith('-'); i += 1) {
    const [flag, attached] = args[i].split(/=(.*)/s)
    const value = attached ?? args[i + 1] ?? ''
    if (!GIT_VALUE_OPTIONS.has(flag)) continue
    if (attached === undefined) i += 1
    if (flag === '-C') call.dirs?.push(value)
    else if (flag === '-c' || flag === '--config-env') call.configs?.push(value)
    else if (flag === '--git-dir') call.gitDir = value
    else if (flag === '--work-tree') call.workTree = value
  }
  return { call, rest: args.slice(i) }
}

/** `git-merge` as a program name is `git merge`. */
const DASHED = /^git-([a-z][a-z-]*)$/

/** The git call a command makes, or undefined when it is not git. */
export function gitCallOf(cmd: Cmd): GitCall | undefined {
  const dashed = DASHED.exec(cmd.head)?.[1]
  if (cmd.head !== 'git' && dashed === undefined) return undefined
  if (dashed !== undefined) {
    return {
      sub: dashed, args: cmd.args, dirs: [], configs: [], env: cmd.env, opaque: cmd.opaque,
      dynamic: cmd.dynamic,
    }
  }
  const { call, rest } = gitOptions(cmd.args)
  return {
    dirs: [], configs: [], ...call, sub: rest[0], args: rest.slice(1), env: cmd.env,
    opaque: cmd.opaque, dynamic: cmd.dynamic,
  }
}

/** Names git's own commands: an alias of one of these is ignored by git. */
const BUILTINS = new Set([
  'merge', 'pull', 'push', 'fetch', 'rebase', 'reset', 'cherry-pick', 'checkout', 'switch',
  'branch', 'commit', 'config', 'update-ref', 'revert', 'am', 'status', 'log', 'diff', 'add',
])

/**
 * Expands an alias (not a shell alias) into the call it stands for, up to a few
 * levels.
 */
function expandAlias(call: GitCall, aliases: ReadonlyMap<string, string>, seen = 0): GitCall {
  const name = call.sub?.toLowerCase()
  const body = name === undefined || BUILTINS.has(name) ? undefined : aliases.get(name)
  if (body === undefined || body.startsWith('!')) return call
  if (seen >= MAX_DEPTH) return { ...call, opaque: true }
  const words = body.trim().split(/\s+/)
  const inner = gitOptions(words)
  const expanded: GitCall = {
    ...call, ...inner.call as GitCall, sub: inner.rest[0],
    args: [...inner.rest.slice(1), ...call.args],
    dirs: [...call.dirs, ...(inner.call.dirs ?? [])],
    configs: [...call.configs, ...(inner.call.configs ?? [])],
  }
  return expandAlias(expanded, aliases, seen + 1)
}

/**
 * What a command line does with git, and whether part of it could not be read.
 */
export type Reading = { calls: GitCall[]; cmds: Cmd[]; opaque: boolean }

/**
 * Every git call the line makes (through wrappers and aliases), and the
 * commands around them.
 */
export function read(command: string, aliases: ReadonlyMap<string, string> = new Map()): Reading {
  const cmds = commands(command)
  const calls = cmds.flatMap(cmd => {
    const call = gitCallOf(cmd)
    return call === undefined ? [] : [expandAlias(call, aliases)]
  })
  const unreadable = (call: GitCall): boolean => call.opaque || /[$`]/.test(call.sub ?? '')
    || call.dirs.some(dir => /[$`~]/.test(dir))
  return { calls, cmds, opaque: cmds.some(cmd => cmd.opaque) || calls.some(unreadable) }
}
