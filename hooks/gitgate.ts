import { read, type GitCall, type Reading } from './shell'

/** What one `git merge` brings in and how it commits. */
export type MergeOf = { branch?: string; noop: boolean; deferred: boolean; strategy: boolean }

const DEFERRING = ['--no-commit', '--squash', '--continue']
const VALUE_FLAGS = ['-m', '-F', '-s', '-X', '--into-name', '--file', '--message']
const STRATEGY_FLAG = /^(?:-[sX]\S*|--strategy(?:-option)?(?:=.*)?)$/

/**
 * What one `git merge` call brings in: the one non-option word after `merge`.
 * The words that are the value of a flag (`-m --abort` is a message) are set
 * aside before any flag is read. `noop` is `--abort` or `--quit`; `deferred`
 * stops before its commit or commits an index prepared by hand; `strategy`
 * picks a merge strategy or option, which can commit a tree other than the one
 * merge-tree computes.
 */
export function mergeOf(call: GitCall): MergeOf {
  const rest = call.args
  const own = rest.filter((word, i) => !VALUE_FLAGS.includes(rest[i - 1]))
  const positional = own.filter(word => !word.startsWith('-'))
  return {
    branch: positional.length === 1 ? positional[0] : undefined,
    noop: own.some(word => ['--abort', '--quit'].includes(word)),
    deferred: own.some(word => DEFERRING.includes(word)),
    strategy: rest.some(word => STRATEGY_FLAG.test(word)),
  }
}

/** The merge calls of a reading, in order. */
export const mergeCalls = (reading: Reading): GitCall[] => reading.calls
  .filter(call => call.sub === 'merge')

/**
 * True when the command runs `git merge`, however it is wrapped, quoted or
 * spelled.
 */
export const isMerge = (command: string, aliases?: ReadonlyMap<string, string>): boolean =>
  mergeCalls(read(command, aliases)).length > 0

/**
 * The branches a command checks out or switches to, so a merge after one can be
 * told apart.
 */
export function checkoutTargets(command: string): string[] {
  return read(command).calls
    .filter(call => call.sub === 'checkout' || call.sub === 'switch')
    .flatMap(call => call.args.filter(word => !word.startsWith('-')).slice(0, 1))
}

/** A git command that moves a branch without the merge gate seeing the tree. */
export type Mover = { verb: string; targets: string[]; harmless: boolean }

const branchOf = (ref: string): string => ref.replace(/^\+/, '').replace(/^refs\/heads\//, '')
const positional = (args: string[]): string[] => args.filter(word => !word.startsWith('-'))
const has = (args: string[], ...flags: string[]): boolean => args.some(word => flags.includes(word))
const STOPS = ['--abort', '--quit', '--help', '-h', '--show-current-patch']

/** The branch names a fetch or push refspec writes (`src:dst` gives dst). */
const refspecTargets = (args: string[]): string[] => positional(args)
  .filter(word => word.includes(':')).map(word => branchOf(word.split(':').pop() ?? ''))

/**
 * True when a push names this repository (`.` or a path), not a configured
 * remote.
 */
const LOCAL_REMOTE = /^(?:\.\.?(?:\/.*)?|\/.*|file:.*)$/
const localRemote = (args: string[]): boolean => LOCAL_REMOTE.test(positional(args)[0] ?? '')

/**
 * `git reset` that only unstages (no mode, no commit but HEAD) cannot move the
 * branch.
 */
const RESET_MODES = ['--hard', '--soft', '--keep', '--merge']
const resetHarmless = (args: string[]): boolean => !has(args, ...RESET_MODES)
  && positional(args.slice(0, args.indexOf('--') === -1 ? undefined : args.indexOf('--')))
    .every(word => word === 'HEAD')

/** The branches `git branch` forces, moves, copies or deletes. */
function branchTargets(args: string[]): string[] {
  const names = positional(args)
  const moves = has(args, '-m', '-M', '--move', '-c', '-C', '--copy')
  const forced = has(args, '-f', '-F', '--force')
  const deletes = has(args, '-d', '-D', '--delete')
  if (moves) return names.slice(-1)
  return forced || deletes ? names : []
}

/** `checkout -B` and `switch -C` reset the branch they name. */
function resetBranch(call: GitCall): string[] {
  const flags = call.sub === 'checkout' ? ['-B'] : ['-C', '--force-create']
  const at = call.args.findIndex(word => flags.includes(word))
  return at === -1 ? [] : [call.args[at + 1] ?? '']
}

/** The call as a branch mover, or undefined when it is not one. */
export function moverOf(call: GitCall): Mover | undefined {
  const { sub = '', args } = call
  const stops = has(args, ...STOPS)
  const movers: Record<string, () => Mover> = {
    pull: () => ({ verb: sub, targets: [], harmless: has(args, '--dry-run') }),
    'cherry-pick': () => ({ verb: sub, targets: [], harmless: stops }),
    rebase: () => ({ verb: sub, targets: [], harmless: stops }),
    revert: () => ({ verb: sub, targets: [], harmless: stops }),
    am: () => ({ verb: sub, targets: [], harmless: stops }),
    reset: () => ({ verb: sub, targets: [], harmless: resetHarmless(args) }),
    fetch: () => ({ verb: sub, targets: refspecTargets(args), harmless: true }),
    push: () => ({
      verb: sub, targets: localRemote(args) ? refspecTargets(args) : [], harmless: true,
    }),
    branch: () => ({ verb: sub, targets: branchTargets(args), harmless: true }),
    'update-ref': () => ({ verb: sub, targets: updateRefTargets(args), harmless: false }),
    'symbolic-ref': () => ({ verb: sub, targets: symbolicTargets(args), harmless: true }),
    checkout: () => ({ verb: sub, targets: resetBranch(call), harmless: true }),
    switch: () => ({ verb: sub, targets: resetBranch(call), harmless: true }),
  }
  return Object.hasOwn(movers, sub) ? movers[sub]() : undefined
}

/** What `git symbolic-ref` points: a write (two operands) names HEAD or the ref it sets. */
function symbolicTargets(args: string[]): string[] {
  const names = positional(args)
  return names.length < 2 ? [] : [branchOf(names[0]), branchOf(names[1])]
}

/** The branches `git update-ref` writes; `--stdin` names none, so it counts as every one. */
function updateRefTargets(args: string[]): string[] {
  return has(args, '--stdin') ? ['*'] : positional(args).slice(0, 1).map(branchOf)
}

/**
 * Whether a mover refuses near `publication`: it always does when it names
 * the branch, and when it has no named target and lands on it, unless it is
 * provably harmless (an abort, a plain fetch, an unstaging reset).
 */
export function nearPublication(
  mover: Mover, { publication, landing }: { publication: string; landing: string | undefined },
): boolean {
  const here = (name: string): boolean => name === 'HEAD' && landing === publication
  const names = mover.targets.some(name => name === publication || name === '*' || here(name))
  if (names) return true
  const named = ['fetch', 'push', 'branch', 'checkout', 'switch', 'update-ref', 'symbolic-ref']
    .includes(mover.verb)
  if (mover.harmless || named) return false
  return landing === publication
}

/**
 * The settings only the person sets: the publication branch and the push scope.
 */
const PERSON_SETTING = /^devops(?:\.|$)/i

const WRITE_FLAGS = ['--unset', '--unset-all', '--add', '--replace-all', '--rename-section',
  '--remove-section', '--edit', '-e']
const READ_FLAGS = ['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l',
  '--get-color', '--get-colorbool']
const VALUE_OPTIONS = ['--file', '-f', '--blob', '--type', '--default', '--comment']

/**
 * The words of a `git config` call that are keys or values (options and their
 * values removed).
 */
function configWords(args: string[]): string[] {
  return args.filter((word, i) => !word.startsWith('-') && !VALUE_OPTIONS.includes(args[i - 1]))
}

/**
 * True when a `git config` call writes: a write flag, or a key with a value and
 * no read flag.
 */
function configWrites(args: string[]): boolean {
  if (has(args, ...WRITE_FLAGS)) return true
  return !has(args, ...READ_FLAGS) && configWords(args).length >= 2
}

const CONFIG_REFUSAL = 'the devops.* settings (publication branch, push scope) are the '
  + "person's to set; an agent may read them with git config --get"

/**
 * Keys that change what git reads or runs: an include file can supply a
 * devops.* value, a hooks path, alias, remote, URL rewrite, credential helper,
 * filter, pager or editor can run code or redirect a push.
 */
const REDIRECTING_KEY = new RegExp('^(?:include|includeif)(?:\\.|$)|^core\\.(?:hookspath|fsmonitor'
  + '|sshcommand|editor|pager|askpass|gitproxy|attributesfile)$|^(?:alias|remote|url|credential'
  + '|filter|protocol|gpg|safe|uploadpack|receive|pager|http|submodule|difftool|trailer)\\.'
  + '|^(?:diff\\.external|sequence\\.editor|init\\.templatedir)$'
  + '|\\.(?:cmd|command|external|textconv|driver|editor|pager|helper|update)$', 'i')
const DYNAMIC_CONFIG = 'git config with an expansion in its arguments is refused: the key it '
  + 'sets cannot be read from the text'

/**
 * The reason a git command would change a devops.* setting, or undefined: a
 * `git config` write naming the key (any file, scope or alias), or a
 * `-c devops.…` / `--config-env` option that overrides it for one command.
 */
export function configProblem(reading: Reading): string | undefined {
  for (const call of reading.calls) {
    const guarded = (word: string): boolean => PERSON_SETTING.test(word)
      || REDIRECTING_KEY.test(word.split('=')[0])
    const overrides = call.configs.some(guarded)
    const config = call.sub === 'config'
    if (config && call.dynamic) return DYNAMIC_CONFIG
    const writes = config && configWrites(call.args)
      && (has(call.args, '--edit', '-e') || configWords(call.args).some(guarded))
    if (overrides || writes) return CONFIG_REFUSAL
  }
  return undefined
}

/** A command word that reads a file and cannot change it. */
const READERS = new Set([
  'cat', 'grep', 'rg', 'head', 'tail', 'less', 'more', 'ls', 'wc', 'stat', 'diff',
])
const CONFIG_FILE = /\.git[\\/]config|[\\/]config\.worktree\b/
/** A path inside the git directory, or a file named `config`, wherever the shell stands. */
const GIT_DIR_PATH = /(?:^|[\\/])\.git(?:[\\/]|$)|(?:^|[\\/])config(?:\.worktree)?$/
/** Programs that write the file named by an argument. */
const FILE_WRITERS = new Set(['tee', 'cp', 'mv', 'ln', 'install', 'rsync', 'ditto', 'dd', 'sed',
  'perl', 'truncate', 'touch'])

/**
 * The reason a command could write the repository's config file directly, or
 * undefined.
 */
export function configFileProblem(reading: Reading): string | undefined {
  const writesFile = (cmd: Reading['cmds'][number]): boolean => cmd.writes.some(word =>
    GIT_DIR_PATH.test(word)) || (FILE_WRITERS.has(cmd.head) && cmd.args.some(word =>
    GIT_DIR_PATH.test(word)))
  const touches = reading.cmds.some(cmd => cmd.head !== 'git' && !READERS.has(cmd.head)
    && ([...cmd.args, ...cmd.writes].some(word => CONFIG_FILE.test(word)) || writesFile(cmd)))
  return touches
    ? `the repository config file is not edited from the shell: ${CONFIG_REFUSAL}`
    : undefined
}

/**
 * Settings that make a merge commit a tree other than the one merge-tree
 * computes.
 */
const MERGE_SETTING = new RegExp('^(?:merge\\.(?:renormalize|renames)'
  + '|merge\\.[^.]+\\.(?:driver|recursive)|rerere\\.(?:enabled|autoupdate))$', 'i')
const BOOLEAN_OFF = ['false', 'no', 'off', '0']

/**
 * The first setting in `config` (`key value` lines from `git config
 * --get-regexp`) that changes what a merge into `landing` commits, or
 * undefined: the branch's mergeOptions, a merge driver, renormalize, rename
 * detection, rerere.
 */
export function mergeSettingIn(config: string, landing: string): string | undefined {
  for (const line of config.split('\n')) {
    const [key = '', value = ''] = line.split(/ (.*)/s)
    const options = /^branch\.(.+)\.mergeoptions$/i.exec(key)
    if (options !== null && options[1] === landing) return key
    const boolean = /^(?:merge\.renormalize|rerere\.)/i.test(key)
    const off = boolean && BOOLEAN_OFF.includes(value.toLowerCase())
    if (MERGE_SETTING.test(key) && !off) return key
  }
  return undefined
}
