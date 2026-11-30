#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMain } from './devops-main.mjs'
import { agentNameOf, registryError, registryRoles, roleBody } from './devops-roles.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WRAP = 76
const INHERIT = 'inherit'
const TABLE_FILE = 'commands/create-subagent.md'
const TABLE_BEGIN = '<!-- roles:begin -->'
const TABLE_END = '<!-- roles:end -->'
const TOML_LITERAL = "'''"
const TOML_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g
const HAS_TOML_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/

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

/** A role's instructions: its body with the Feedback line after the opening paragraph. */
export function agentBody(role, root = ROOT) {
  const body = roleBody(role, root)
  const cut = body.indexOf('\n\n') + 2
  return `${body.slice(0, cut)}${feedbackLine(role)}\n\n${body.slice(cut)}`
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

/** The `agents/<name>.md` file, in the plugin and in a project's .claude folder. */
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
    rel: `agents/${agentNameOf(role.id)}.md`,
    text: renderClaudeAgent(role, agentBody(role, root)),
  }))
  const table = fs.readFileSync(path.join(root, TABLE_FILE), 'utf8')
  return [...agents, { rel: TABLE_FILE, text: withTable(table) }]
}

/** Generated files that differ from the registry; writes them when `write`. */
export function syncAgents({ write = false, root = ROOT } = {}) {
  if (registryError() !== undefined) throw new Error(`roles/roles.json: ${registryError()}`)
  return generatedFiles(root).filter(({ rel, text }) => {
    const file = path.join(root, rel)
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    if (current === text) return false
    if (write) fs.writeFileSync(file, text)
    return true
  }).map(({ rel }) => rel)
}

if (isMain(import.meta.url)) {
  const check = process.argv.includes('--check')
  const changed = syncAgents({ write: !check })
  if (check && changed.length > 0) {
    console.error(`out of date (run node scripts/sync-agents.mjs): ${changed.join(', ')}`)
    process.exitCode = 1
  } else console.log(changed.length > 0 ? `wrote ${changed.join(', ')}` : 'agents are in sync')
}
