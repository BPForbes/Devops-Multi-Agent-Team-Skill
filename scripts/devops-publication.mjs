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

const git = (dest, args) => execFileSync('git', ['-C', dest, ...args], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
}).trim()

/** The publication branch marked for this clone, or undefined. */
export function publicationOf(dest) {
  try {
    return git(dest, ['config', '--get', PUBLICATION_KEY]) || undefined
  } catch {
    return undefined
  }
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
  try {
    // Git expands `@{-1}` to a branch name, so a name with `@{` is refused.
    if (name.includes('@{')) throw new Error('shorthand')
    git(dest, ['check-ref-format', '--branch', name])
  } catch {
    throw new Error(`not a valid branch name: ${name}`)
  }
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
 * The push scope: which pushes the person's push-ok covers. Default: the
 * publication branch only.
 */
export function pushScopeOf(dest) {
  try {
    return git(dest, ['config', '--get', PUSH_SCOPE_KEY]) || 'publication'
  } catch {
    return 'publication'
  }
}

/** Sets the push scope, `publication` (default) or `all`. */
export function setPushScope(dest, scope) {
  need(PUSH_SCOPES.includes(scope), `the push scope is ${PUSH_SCOPES.join(' or ')}`)
  git(dest, ['config', PUSH_SCOPE_KEY, scope])
  return scope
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

/** The tree HEAD points at: what the signatures and the push-ok stand for. */
export function treeOf(dest) {
  return git(dest, ['rev-parse', 'HEAD^{tree}'])
}
