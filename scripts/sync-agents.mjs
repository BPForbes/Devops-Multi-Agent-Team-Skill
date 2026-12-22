#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMain } from './devops-main.mjs'
import {
  agentNameOf, bodyOf, discoverRoles, registryError, registryRoles,
} from './devops-roles.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WRAP = 76
const INHERIT = 'inherit'
const TABLE_FILE = 'commands/create-subagent.md'
const TABLE_BEGIN = '<!-- roles:begin -->'
const TABLE_END = '<!-- roles:end -->'
const TOML_LITERAL = "'''"
const TOML_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g
const HAS_TOML_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/
const FEEDBACK_LINE = /^\*\*Feedback to:\*\*.*$/m
const AGENT_FILE = /^devops-[a-z-]+\.md$/

/** `a`, `a` and `b`, or `a`, `b` and `c`; `none` for an empty list. */
function roleList(ids) {
  const named = ids.map(id => `\`${id}\``)
  if (named.length < 2) return named[0] ?? 'none'
  return `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`
}

/** The Feedback line every host's file carries, from the registry routes. */
export function feedbackLine(role) {
  const sends = roleList(role.feedbackTo)
  return `**Feedback to:** sends to ${sends}; receives from ${roleList(role.feedbackFrom)}.`
}

const agentRel = role => path.join('agents', `${agentNameOf(role.id)}.md`)

/**
 * A role's instructions: the hand-written text of agents/<name>.md below the
 * frontmatter, with the generated Feedback line put in (after the opening
 * paragraph when the file has none yet).
 */
export function agentBody(role, root = ROOT) {
  const body = bodyOf(fs.readFileSync(path.join(root, agentRel(role)), 'utf8'))
  const line = feedbackLine(role)
  if (FEEDBACK_LINE.test(body)) return body.replace(FEEDBACK_LINE, line)
  const split = body.indexOf('\n\n')
  if (split === -1) return `${body.replace(/\n+$/, '')}\n\n${line}\n`
  return `${body.slice(0, split + 2)}${line}\n\n${body.slice(split + 2)}`
}

/** `text` as a YAML folded block under `key`, wrapped at WRAP columns. */
function yamlFolded(key, text) {
  const lines = []
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1)
    const fits = last !== undefined && last.length + word.length < WRAP
    if (fits) lines[lines.length - 1] += ` ${word}`
    else lines.push(word)
  }
  return [`${key}: >-`, ...lines.map(line => `  ${line}`)]
}

const frontmatter = (fields, body) => `---\n${fields.join('\n')}\n---\n\n${body}`

/**
 * The `agents/<name>.md` file, in the plugin and in a project's .claude folder.
 * Cursor loads it too and reads `is_background`. Claude Code already starts
 * subagents in the background, and refuses a teammate's subagent whose file sets
 * `background: true`, so that field is left out.
 */
export function renderClaudeAgent(role, body) {
  const fields = [
    `name: ${agentNameOf(role.id)}`, `role: ${role.id}`,
    ...yamlFolded('description', role.description),
    ...(role.tools ? [`tools: ${role.tools.join(', ')}`] : []),
    ...(role.model === INHERIT ? [] : [`model: ${role.model}`]),
    `is_background: ${role.background}`,
  ]
  return frontmatter(fields, body)
}

/** The Cursor subagent file: .cursor/agents/<name>.md. */
export function renderCursorAgent(role, body) {
  const fields = [
    `name: ${agentNameOf(role.id)}`, ...yamlFolded('description', role.description),
    `model: ${role.model}`, `is_background: ${role.background}`,
  ]
  return frontmatter(fields, body)
}

const unicodeEscape = char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`

/** A TOML basic string; with `multiline`, newlines stay as written. */
export function tomlString(text, { multiline = false } = {}) {
  const escaped = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    .replace(TOML_CONTROL, unicodeEscape)
  return multiline ? `"""\n${escaped}"""` : `"${escaped.replace(/\n/g, '\\n')}"`
}

/**
 * A multi-line TOML string: a literal string (no escapes) when the text allows
 * one, else a basic string, since a literal string cannot hold `'''`, a
 * trailing quote or control characters.
 */
export function tomlMultiline(text) {
  const literal = !text.includes(TOML_LITERAL) && !text.endsWith("'")
    && !HAS_TOML_CONTROL.test(text)
  return literal ? `${TOML_LITERAL}\n${text}${TOML_LITERAL}` : tomlString(text, { multiline: true })
}

/** The Codex subagent file: .codex/agents/<name>.toml. */
export function renderCodexAgent(role, body) {
  const lines = [
    `name = ${tomlString(agentNameOf(role.id))}`,
    `description = ${tomlString(role.description)}`,
    ...(role.model === INHERIT ? [] : [`model = ${tomlString(role.model)}`]),
    `developer_instructions = ${tomlMultiline(body)}`,
  ]
  return `${lines.join('\n')}\n`
}

/** The role table in commands/create-subagent.md, between its markers. */
export function roleTable() {
  const rows = registryRoles().map(r => `| ${r.title} | \`${agentNameOf(r.id)}.md\` |`)
  return ['| Role | Agent file |', '|------|------------|', ...rows].join('\n')
}

function withTable(text) {
  const start = text.indexOf(TABLE_BEGIN)
  const end = text.indexOf(TABLE_END, start)
  if (start === -1 || end === -1) throw new Error(`${TABLE_FILE} has no ${TABLE_BEGIN} block`)
  return `${text.slice(0, start + TABLE_BEGIN.length)}\n${roleTable()}\n${text.slice(end)}`
}

/** Each generated file in the package, relative to `root`, with the text it must hold. */
export function generatedFiles(root = ROOT) {
  const agents = registryRoles().map(role => ({
    rel: agentRel(role), text: renderClaudeAgent(role, agentBody(role, root)),
  }))
  const table = fs.readFileSync(path.join(root, TABLE_FILE), 'utf8')
  return [...agents, { rel: TABLE_FILE, text: withTable(table) }]
}

/** Files in agents/ with no registry role, and registry roles with no file there. */
export function unmatchedAgents(root = ROOT) {
  const dir = path.join(root, 'agents')
  const listed = new Set(registryRoles().map(role => `${agentNameOf(role.id)}.md`))
  const briefs = discoverRoles(dir).briefs.map(brief => path.basename(brief.file))
  const present = fs.readdirSync(dir)
    .filter(name => AGENT_FILE.test(name) && !briefs.includes(name))
  return [
    ...present.filter(name => !listed.has(name))
      .map(name => `agents/${name}: not in roles/roles.json`),
    ...[...listed].filter(name => !present.includes(name)).map(name => `agents/${name}: missing`),
  ]
}

/**
 * Files whose generated parts (frontmatter, Feedback line, role table) differ from
 * the registry; `write` rewrites those parts and keeps the hand-written text.
 * Throws when the registry is invalid or a file in agents/ and a role do not match.
 */
export function syncAgents({ write = false, root = ROOT } = {}) {
  if (registryError() !== undefined) throw new Error(`roles/roles.json: ${registryError()}`)
  const unmatched = unmatchedAgents(root)
  if (unmatched.length > 0) throw new Error(unmatched.join('; '))
  return generatedFiles(root).filter(({ rel, text }) => {
    const file = path.join(root, rel)
    if (fs.readFileSync(file, 'utf8') === text) return false
    if (write) fs.writeFileSync(file, text)
    return true
  }).map(({ rel }) => rel)
}

function main(check) {
  const changed = syncAgents({ write: !check })
  if (check && changed.length > 0) {
    console.error(`out of date (run node scripts/sync-agents.mjs): ${changed.join(', ')}`)
    process.exitCode = 1
  } else console.log(changed.length > 0 ? `wrote ${changed.join(', ')}` : 'agents are in sync')
}

if (isMain(import.meta.url)) {
  try {
    main(process.argv.includes('--check'))
  } catch (err) {
    console.error(`sync-agents: ${err.message}`)
    process.exitCode = 1
  }
}
