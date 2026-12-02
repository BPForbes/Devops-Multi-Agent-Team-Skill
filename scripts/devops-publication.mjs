// The publication branch: the real git branch that people merge to main.
import { execFileSync } from 'node:child_process'

import { need } from './devops-board.mjs'

export const PUBLICATION_KEY = 'devops.publication'
export const PUSH_SCOPE_KEY = 'devops.pushScope'
export const SIDE_PREFIX = 'side/'
export const PUSH_SCOPES = Object.freeze(['publication', 'all'])

const SEGMENT = /^[a-z0-9][a-z0-9-]{0,39}$/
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

/** Marks branch as the publication branch; git checks the name. */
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

/** The publication branch for the first sprint, made from HEAD if missing. */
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

/** The push scope: publication (default) or all. */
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

/** The side branch name for a department's topic: side/<dept>-<topic>. */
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
