// The publication branch is the real git branch people see and merge to main.
// It is marked in git config (`devops.publication`), shared by every worktree
// of the clone. A name the person gives is used; otherwise the first sprint
// makes one. Side branches (`side/`) hold the agents' work.
import { execFileSync } from 'node:child_process'

import { need } from './devops-board.mjs'

/** The config key that names the publication branch. */
export const PUBLICATION_KEY = 'devops.publication'
/**
 * The config key for which pushes need the person's push-ok: `publication` or
 * `all`.
 */
export const PUSH_SCOPE_KEY = 'devops.pushScope'
/** Prefix of agents' side branches (see hooks/guard.ts). */
export const SIDE_PREFIX = 'side/'
/**
 * Pushes that need the person's push-ok: only the publication branch (default),
 * or every push.
 */
export const PUSH_SCOPES = Object.freeze(['publication', 'all'])

const SEGMENT = /^[a-z0-9][a-z0-9-]{0,39}$/
/** The longest slug a generated branch name takes. */
const MAX_SLUG_LENGTH = 40

const git = (dest, args) => execFileSync('git', dest === undefined ? args : ['-C', dest, ...args], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
}).trim()

/**
 * The values of `key` in the repository's own config. System and global config
 * are never read: a seat can write those without touching a path the hook
 * protects, so a setting that guards something is read from `.git/config`
 * only.
 */
export function localValues(dest, key) {
  try {
    const args = ['config', '--local', '--no-includes', '--get-all', key]
    return git(dest, args).split('\n').filter(Boolean)
  } catch {
    return []
  }
}

/** A ref given to git as an argument may not start with `-`: git would read it as an option. */
export function refArg(ref) {
  if (typeof ref !== 'string' || ref === '' || ref.startsWith('-')) {
    throw new Error(`not a usable ref: ${String(ref)}`)
  }
  return ref
}

/** True when git accepts `name` as a branch name and it cannot be read as an option. */
export function isBranchName(name) {
  if (typeof name !== 'string' || name === '' || name.startsWith('-')) return false
  if (name.includes('@{')) return false
  try {
    git(undefined, ['check-ref-format', '--branch', name])
    return true
  } catch {
    return false
  }
}

/** The publication branch marked for this clone, or undefined. */
export function publicationOf(dest) {
  const values = localValues(dest, PUBLICATION_KEY)
  return values.length === 1 ? values[0] : undefined
}

/**
 * Marks `branch` as the publication branch. git decides whether the name is
 * valid.
 */
export function setPublication(dest, branch) {
  if (typeof branch !== 'string' || branch.trim() === '') {
    throw new Error('name the publication branch')
  }
  const name = branch.trim()
  if (!isBranchName(name)) throw new Error(`not a valid branch name: ${name}`)
  git(dest, ['config', PUBLICATION_KEY, name])
  return name
}

/** Whether a local branch exists. */
function branchExists(dest, name) {
  try {
    git(dest, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`])
    return true
  } catch {
    return false
  }
}

/** `feat/<slug>` from a sprint title: lower-case words joined by hyphens. */
export function firstPublicationName(title) {
  const slug = String(title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, MAX_SLUG_LENGTH).replace(/-+$/, '')
  return `feat/${slug || 'first-sprint'}`
}

/**
 * The publication branch the first sprint uses. A name the person gave wins;
 * otherwise one is made from the sprint title. An existing mark is kept, and
 * its branch is created locally from HEAD whenever it is missing (never pushed
 * here), so a mark made before the first commit is completed by a later call.
 */
export function ensurePublication(dest, { name, title }) {
  if (!isRepository(dest)) return { branch: null, created: false, reason: 'not a git repository' }
  const branch = publicationOf(dest) ?? setPublication(dest, name ?? firstPublicationName(title))
  if (branchExists(dest, branch)) return { branch, created: false }
  if (!hasCommit(dest)) {
    return { branch, created: false, reason: 'no commit yet: made with the first one' }
  }
  git(dest, ['branch', branch, 'HEAD'])
  return { branch, created: true }
}

function isRepository(dest) {
  try {
    return git(dest, ['rev-parse', '--is-inside-work-tree']) === 'true'
  } catch {
    return false
  }
}

function hasCommit(dest) {
  try {
    git(dest, ['rev-parse', '--verify', '--quiet', 'HEAD'])
    return true
  } catch {
    return false
  }
}

/**
 * A setting kept in git config as one of a fixed set of choices. A missing,
 * unreadable or unknown value reads as `fallback`, so a damaged setting can
 * never widen what it guards.
 */
export function choiceOf(dest, { key, choices, fallback }) {
  const values = localValues(dest, key)
  return values.length === 1 && choices.includes(values[0]) ? values[0] : fallback
}

/** Stores `value` under `key` after checking it is one of `choices`; `label` names the setting. */
export function setChoice(dest, { key, choices, label }, value) {
  need(choices.includes(value), `the ${label} is ${choices.join(' or ')}`)
  git(dest, ['config', '--local', '--replace-all', key, value])
  return value
}

const PUSH_SCOPE_SETTING = { key: PUSH_SCOPE_KEY, choices: PUSH_SCOPES, label: 'push scope' }

/** The push scope: which pushes the person's push-ok covers. Default: the publication branch only. */
export function pushScopeOf(dest) {
  return choiceOf(dest, { ...PUSH_SCOPE_SETTING, fallback: 'publication' })
}

/** Sets the push scope, `publication` (default) or `all`. */
export function setPushScope(dest, scope) {
  return setChoice(dest, PUSH_SCOPE_SETTING, scope)
}

/**
 * The side branch for one department's topic: `side/<dept>-<topic>`. Both
 * parts are lower-case letters, digits and hyphens, at most 40 characters.
 */
export function sideBranchName(dept, topic) {
  if (!SEGMENT.test(dept ?? '') || !SEGMENT.test(topic ?? '')) {
    throw new Error(
      'a side branch needs a department and a topic: lower-case letters, digits, hyphens',
    )
  }
  return `${SIDE_PREFIX}${dept}-${topic}`
}

/** The tree `ref` (default HEAD) points at: what the signatures and the push-ok stand for. */
export function treeOf(dest, ref = 'HEAD') {
  return git(dest, ['rev-parse', `${refArg(ref)}^{tree}`])
}

/** The commit `ref` (default HEAD) points at; the trees are what signatures key on, the commit is what people look up. */
export function commitOf(dest, ref = 'HEAD') {
  return git(dest, ['rev-parse', refArg(ref)])
}

/** Where `ref` (default HEAD) is: { branch, commit, tree }, or undefined outside a repository or before a commit. */
export function placeAt(dest, ref = 'HEAD') {
  try {
    const named = git(dest, ['rev-parse', '--abbrev-ref', refArg(ref)])
    return {
      branch: named === 'HEAD' ? undefined : named,
      commit: commitOf(dest, ref),
      tree: treeOf(dest, ref),
    }
  } catch {
    return undefined
  }
}

/** The paths that differ between two trees, or undefined when git cannot compare them. */
export function changedPaths(dest, from, to) {
  try {
    const args = ['diff', '--name-only', '--no-renames', '-z', refArg(from), refArg(to), '--']
    return git(dest, args).split('\0').filter(Boolean)
  } catch {
    return undefined
  }
}

/** The commit where `other` left `branch`, or undefined when git cannot say. */
export function mergeBase(dest, branch, other) {
  try {
    return git(dest, ['merge-base', refArg(branch), refArg(other)])
  } catch {
    return undefined
  }
}
