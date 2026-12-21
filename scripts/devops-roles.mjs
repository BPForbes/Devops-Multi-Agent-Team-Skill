import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkShape } from './devops-schema-lite.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const AGENTS_DIR = path.join(ROOT, 'agents')
const REGISTRY_REL = path.join('roles', 'roles.json')
const SCHEMA_REL = path.join('roles', 'roles.schema.json')

/** The brief the manager seat reads; devops_brief serves it by this role. */
export const LEAD_BRIEF_ROLE = 'team-lead'

/** Roles that have a brief only: no seat holds the job, so it is not a job. */
export const BRIEF_ONLY_ROLES = Object.freeze([LEAD_BRIEF_ROLE])

/** The spawn brief line pointing a team's lead at the team lead brief. */
export const leadBriefLine = team => `You lead team ${team}: read the team lead brief `
  + `with devops_brief role ${LEAD_BRIEF_ROLE} (budgets, the client's vision, duties).`

const FENCE = '---'
const FRONTMATTER = /^---\n[\s\S]*?\n---\n\n?/
const NAME_PREFIX = 'devops-'
const FRONTMATTER_LIMIT = 8192
const ROLE_RE = /^[a-z][a-z-]*$/

/** The roles used when roles/roles.json cannot be read; a test keeps them equal. */
export const BUILT_IN_ROLES = Object.freeze([
  'researcher', 'coder', 'reviewer', 'security', 'qa', 'ci', 'verifier',
  'integrator', 'communicator', 'cleaner', 'ticket-lead', 'business-analyst', 'advisor',
])
const BUILT_IN_STEMS = new Map([
  ['quality-engineer', 'qa'], ['security-engineer', 'security'], ['ci-engineer', 'ci'],
])

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'))

/** The first id a role's feedback names that is unknown or not routed back, or undefined. */
function routeProblem(role, byId) {
  for (const target of role.feedbackTo) {
    if (!byId.get(target)?.feedbackFrom.includes(role.id)) {
      return `${role.id} sends feedback to ${target}, which does not receive it`
    }
  }
  const source = role.feedbackFrom.find(from => !byId.get(from)?.feedbackTo.includes(role.id))
  if (source === undefined) return undefined
  return `${role.id} receives from ${source}, which does not send`
}

/** Throws on a duplicate id or stem or a one-way feedback route. */
function checkRoles(roles) {
  const byId = new Map(roles.map(role => [role.id, role]))
  const stems = new Set(roles.map(role => role.stem))
  if (byId.size !== roles.length || stems.size !== roles.length) {
    throw new Error('role ids and stems must be unique')
  }
  const problem = roles.map(role => routeProblem(role, byId)).find(Boolean)
  if (problem !== undefined) throw new Error(problem)
}

/** The registry's roles, or an empty list and the reason it could not be used. */
export function loadRegistry(root = ROOT) {
  try {
    const registry = readJson(path.join(root, REGISTRY_REL))
    checkShape(readJson(path.join(root, SCHEMA_REL)), registry, REGISTRY_REL, { strict: true })
    checkRoles(registry.roles)
    return { roles: Object.freeze(registry.roles.map(Object.freeze)) }
  } catch (err) {
    return { roles: [], error: err.message }
  }
}

const REGISTRY = loadRegistry()
const STANDARD_ROLES = REGISTRY.error === undefined
  ? Object.freeze(REGISTRY.roles.map(role => role.id))
  : BUILT_IN_ROLES
/** File stems whose role id is not the stem. */
const ROLE_OF_STEM = REGISTRY.error === undefined
  ? new Map(REGISTRY.roles.filter(r => r.stem !== r.id).map(r => [r.stem, r.id]))
  : BUILT_IN_STEMS

const STEM_OF_ROLE = new Map([...ROLE_OF_STEM].map(([stem, id]) => [id, stem]))

/** The subagent type a role spawns as: `devops-<stem>`. */
export function agentNameOf(id) {
  return `${NAME_PREFIX}${STEM_OF_ROLE.get(id) ?? id}`
}

/** The registry entries, in job order; empty when the registry failed to load. */
export function registryRoles() {
  return REGISTRY.roles
}

/** The reason the registry was refused, or undefined when it loaded. */
export function registryError() {
  return REGISTRY.error
}

/** The security-review command for `host`, or '' when the host has none. */
export function hostReviewCommand(host) {
  return roleEntry('security')?.hostReview?.[host] ?? ''
}

/** The hosts the registry names a security-review command for, '' included. */
export function reviewHosts() {
  return Object.keys(roleEntry('security')?.hostReview ?? {})
}

/** The longest host name kept from a client or seat setup, as other ids. */
export const MAX_HOST_NAME = 40

/** The registry host named as a word of `name`, or undefined. */
function namedHost(name) {
  const words = String(name ?? '').toLowerCase().split(/[^a-z0-9]+/)
  return reviewHosts().find(host => words.includes(host))
}

/**
 * The host a client runs on: a registry host named as a word of the MCP
 * clientInfo name (a host id followed by `-code` still counts), else of the
 * seat setup's `fallback`, else the client name as given, else the fallback
 * as given, else undefined. A host the registry lacks has no review command.
 * A name as given is normalised to a safe id: lowercase letters, digits and
 * single dashes, at most MAX_HOST_NAME characters.
 */
export function hostOfClient(name, fallback) {
  const given = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, MAX_HOST_NAME).replace(/-+$/, '')
  const plain = [given(name), given(fallback)].find(value => value !== '')
  return namedHost(name) ?? namedHost(fallback) ?? plain
}

/** The registry entry for a role id, or undefined. */
export function roleEntry(id) {
  return REGISTRY.roles.find(role => role.id === id)
}

/** Words the permission table and the publication chain use as roles. A file may not take one. */
const RESERVED_ROLES = new Set([
  'idle', 'orchestration', 'client', 'ba', 'orch', 'lead', 'seat', 'manager',
  'assignee', 'sender', 'party', 'anyone', 'unbound', 'member',
])

/** The lines between the opening and closing fence, or undefined when there are none. */
function frontmatterOf(text) {
  const lines = text.split('\n').map(line => line.trimEnd())
  if (lines[0] !== FENCE) return undefined
  const end = lines.indexOf(FENCE, 1)
  return end === -1 ? undefined : lines.slice(1, end)
}

/** The value of a top-level frontmatter key, or undefined when it is absent. */
export function frontmatterField(text, key) {
  const lines = frontmatterOf(text)
  if (lines === undefined) return undefined
  const prefix = `${key}:`
  const line = lines.find(each => each.startsWith(prefix))
  if (line === undefined) return undefined
  return line.slice(prefix.length).trim().replace(/^['"]|['"]$/g, '')
}

/** The first bytes of a file as text, so a large file is never read whole. */
function readHead(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const buffer = Buffer.alloc(FRONTMATTER_LIMIT)
    const count = fs.readSync(fd, buffer, 0, FRONTMATTER_LIMIT, 0)
    return buffer.subarray(0, count).toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}

/** The role id a frontmatter name stands for: the name without its prefix, mapped. */
function roleOfName(name) {
  const bare = name.slice(NAME_PREFIX.length)
  return ROLE_OF_STEM.get(bare) ?? bare
}

/** The role one file declares, or the reason it cannot be used. */
function roleOfFile(file) {
  const stat = fs.lstatSync(file)
  if (!stat.isFile()) return { reason: 'not a regular file' }
  const head = readHead(file)
  const name = frontmatterField(head, 'name')
  if (name === undefined) return { reason: 'no name in frontmatter' }
  if (!name.startsWith(NAME_PREFIX)) return { reason: `name lacks the ${NAME_PREFIX} prefix` }
  if (name !== path.basename(file, '.md')) return { reason: 'name does not match the file' }
  const role = roleOfName(name)
  if (!ROLE_RE.test(role)) return { reason: `not a role id: ${role}` }
  if (RESERVED_ROLES.has(role)) return { reason: `reserved word: ${role}` }
  const declared = frontmatterField(head, 'role')
  if (declared !== undefined && declared !== role) {
    return { reason: `role ${declared} does not match the name's role ${role}` }
  }
  return { role, brief: BRIEF_ONLY_ROLES.includes(role) }
}

/** The file names in a directory, or an error when it cannot be listed. */
function agentFiles(dir) {
  try {
    return { files: fs.readdirSync(dir).filter(name => name.endsWith('.md')).sort() }
  } catch (err) {
    return { error: `agents directory unreadable: ${err.code ?? 'error'}` }
  }
}

/**
 * The roles declared in `dir` (default: the package's agents/), the briefs
 * (files that are instructions only, never a seat's job) and the files skipped.
 */
export function discoverRoles(dir = AGENTS_DIR) {
  const listed = agentFiles(dir)
  if (listed.error !== undefined) {
    return { roles: [], briefs: [], skipped: [{ file: dir, reason: listed.error }] }
  }
  const roles = []
  const briefs = []
  const skipped = []
  const seen = new Set()
  for (const name of listed.files) {
    const file = path.join(dir, name)
    const found = safeRole(file)
    if (found.reason !== undefined) {
      skipped.push({ file, reason: found.reason })
    } else if (seen.has(found.role)) {
      skipped.push({ file, reason: `duplicate role: ${found.role}` })
    } else {
      seen.add(found.role)
      if (found.brief) briefs.push({ role: found.role, file })
      else roles.push({ role: found.role, file, standard: STANDARD_ROLES.includes(found.role) })
    }
  }
  return { roles, briefs, skipped }
}

/** The text below the frontmatter of a role file. */
export function bodyOf(text) {
  return text.replace(FRONTMATTER, '')
}

/** `roleOfFile` that reports a read or parse failure as a skip, never a throw. */
function safeRole(file) {
  try {
    return roleOfFile(file)
  } catch (err) {
    return { reason: `unreadable: ${err.code ?? 'error'}` }
  }
}

const DISCOVERED = discoverRoles()
const NON_STANDARD = Object.freeze(
  DISCOVERED.roles.filter(entry => !entry.standard).map(entry => entry.role),
)

/** The fixed roles, in the order the job list names them. */
export function standardRoles() {
  return STANDARD_ROLES
}

/** Roles discovered in agents/ beyond the fixed set. They hold no authority. */
export function nonStandardRoles() {
  return NON_STANDARD
}

/** Whether `name` is a fixed or discovered role. */
export function isRole(name) {
  return STANDARD_ROLES.includes(name) || NON_STANDARD.includes(name)
}
