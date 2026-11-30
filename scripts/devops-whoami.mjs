#!/usr/bin/env node
// A read-only diagnostic: how a command run by THIS process is identified, and
// what guards the gate files. It grants and changes nothing, never reads the
// token file, and says "(unverified)" for what a process cannot know. Run by
// the hook, it shows what the hook's child process sees.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { BOARD_FILE } from './devops-board.mjs'
import { isAgentId } from './devops-ids.mjs'
import { LOG_FILE } from './devops-log.mjs'
import { LOOP_FILE } from './devops-loop.mjs'
import { AUTOPILOT_FILE } from './devops-autopilot.mjs'
import { CATALOG_FILE } from './devops-catalog.mjs'
import { argOf, isMain } from './devops-main.mjs'
import { MESSAGES_FILE } from './devops-messages.mjs'
import { PUBLICATION_KEY, PUSH_SCOPE_KEY } from './devops-publication.mjs'
import { SEEN_FILE } from './devops-tags.mjs'
import { TEAM_DIR } from './devops-teams.mjs'
import { TOKEN_FILE } from './devops-token.mjs'

export const CLOSURE_CONFIG_KEY = 'devops.closure'
const CONFIG_KEYS = [PUBLICATION_KEY, PUSH_SCOPE_KEY, CLOSURE_CONFIG_KEY]
const UNVERIFIED = '(unverified)'
const UNBOUND_NOTE = 'no DEVOPS_SEAT: the person, or a process that cannot see it'
const OCTAL = 8
const MODE_DIGITS = 3
const GROUP_OTHER_WRITE = 0o022
const GROUP_OTHER_ANY = 0o077

/** Project files the Bash and file-tool seal protects, relative to the project. */
export const SEALED_FILES = Object.freeze([
  BOARD_FILE, TOKEN_FILE, LOOP_FILE, AUTOPILOT_FILE, CATALOG_FILE, MESSAGES_FILE, LOG_FILE,
  SEEN_FILE, path.join(TEAM_DIR, 'team-000000.json'), '.devops/standards.json',
  '.claude/settings.json', '.claude/settings.local.json',
])
const SEALED_DIRS = Object.freeze([
  '.devops', path.join('devops-skill', 'kit'), path.join('.git', 'hooks'),
])

const git = (dest, args) => execFileSync('git', ['-C', dest, ...args], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
}).trim()

function tryGit(dest, args) {
  try {
    return git(dest, args)
  } catch {
    return undefined
  }
}

/** Who a command from this process acts as, from its environment alone. */
export function identityOf(env) {
  const seat = env.DEVOPS_SEAT ?? ''
  if (seat === '') return { kind: 'unbound', note: UNBOUND_NOTE }
  if (seat === 'orchestration') return { kind: 'orchestration' }
  if (isAgentId(seat)) return { kind: 'seat', seat }
  return { kind: 'invalid', seat, note: 'DEVOPS_SEAT is neither orchestration nor an agent hash' }
}

/** The state of one path: whether it exists, its mode, and whether this process may write it. */
function pathFacts(file) {
  try {
    const mode = fs.statSync(file).mode % 0o1000
    let writable = true
    try {
      fs.accessSync(file, fs.constants.W_OK)
    } catch {
      writable = false
    }
    const loose = (mode & GROUP_OTHER_WRITE) !== 0
    return { exists: true, mode: mode.toString(OCTAL).padStart(MODE_DIGITS, '0'), writable, loose }
  } catch {
    return { exists: false }
  }
}

/** The token file's presence and mode; its content is never read. */
function tokenFacts(dest) {
  const facts = pathFacts(path.join(dest, TOKEN_FILE))
  if (!facts.exists) return { file: TOKEN_FILE, exists: false }
  const mode = Number.parseInt(facts.mode, OCTAL)
  const open = (mode & GROUP_OTHER_ANY) !== 0
  return { file: TOKEN_FILE, exists: true, mode: facts.mode, groupOrOtherAccess: open }
}

/** One devops.* key as git resolves it: the value and the file it comes from. */
function configFact(dest, key) {
  const out = tryGit(dest, ['config', '--show-origin', '--get', key])
  if (out === undefined) return { value: null }
  const [origin, ...value] = out.split('\t')
  return { value: value.join('\t'), origin: origin.replace(/^file:/, '') }
}

/** The absolute paths git uses for these names in this clone. */
function gitPaths(dest, names) {
  return names.map(name => tryGit(dest, ['rev-parse', '--git-path', name]))
    .filter(rel => rel !== undefined).map(rel => path.resolve(dest, rel))
}

/** The git config files that can hold a devops.* value: local, worktree and global. */
function configFiles(dest, env) {
  const named = gitPaths(dest, ['config', 'config.worktree'])
  const home = env.HOME === undefined ? [] : [path.join(env.HOME, '.gitconfig')]
  return [...named, ...home]
}

function looseWarnings(dest, env) {
  const files = [...configFiles(dest, env), ...SEALED_DIRS.map(dir => path.join(dest, dir))]
  return files.map(file => ({ file, ...pathFacts(file) }))
    .filter(facts => facts.exists && facts.loose)
    .map(facts => `${facts.file} is writable by group or other (mode ${facts.mode})`)
}

function sealedFacts(dest) {
  const rels = [...gitPaths(dest, ['config', 'info/exclude']), ...SEALED_DIRS, ...SEALED_FILES]
  return rels.map(rel => ({ path: rel, ...pathFacts(path.resolve(dest, rel)) }))
    .map(({ loose, ...facts }) => facts)
}

/** Whether DEVOPS_TEAM is set, and its value (a team hash, not a secret). */
function teamOf(env) {
  const team = env.DEVOPS_TEAM ?? ''
  return team === '' ? { set: false } : { set: true, value: team }
}

/** Facts about how this process is identified and what guards the gate files. */
export function whoami(env, dest) {
  const config = Object.fromEntries(CONFIG_KEYS.map(key => [key, configFact(dest, key)]))
  return {
    caller: identityOf(env),
    team: teamOf(env),
    token: tokenFacts(dest),
    config,
    warnings: looseWarnings(dest, env),
    sealed: sealedFacts(dest),
    unverified: [
      `whether the host gives a seat's tool processes this DEVOPS_SEAT ${UNVERIFIED}`,
      `whether a person word reaches the hook with origin composer ${UNVERIFIED}`,
    ],
  }
}

function main(argv) {
  const dest = argOf(argv, '--dest')
  if (dest === undefined) {
    console.error('usage: devops-whoami --dest DIR')
    return 2
  }
  console.log(JSON.stringify(whoami(process.env, dest), null, 2))
  return 0
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`devops-whoami: ${error.message}`)
    process.exitCode = 2
  }
}
