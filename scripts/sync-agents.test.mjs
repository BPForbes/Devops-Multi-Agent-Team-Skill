import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { tempDir } from './devops-test-tmp.mjs'
import { AGENT_TYPE } from './devops-autopilot.mjs'
import { roleEntry, standardRoles } from './devops-roles.mjs'
import {
  agentBody, renderCodexAgent, renderCursorAgent, roleTable, syncAgents, tomlMultiline,
  unmatchedAgents,
} from './sync-agents.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** A copy of the package's agents and commands to sync in. */
function packageCopy() {
  const root = tempDir('sync-agents-')
  for (const dir of ['agents', 'commands']) {
    fs.cpSync(path.join(ROOT, dir), path.join(root, dir), { recursive: true })
  }
  return root
}

const VERIFIER = roleEntry('verifier')
const BODY = 'You are the DevOps Verifier.\n\nSmoke the UI.\n'

test('the committed agent files and role table match the registry', () => {
  assert.deepEqual(syncAgents({ write: false }), [])
})

test('every agent file runs in the background in Cursor, and a Claude Code teammate can start it', () => {
  const dir = path.join(ROOT, 'agents')
  for (const name of fs.readdirSync(dir)) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8')
    assert.match(text, /^is_background: true$/m, name)
    assert.doesNotMatch(text, /^background:/m, name)
  }
})

test('the Feedback line goes after the opening paragraph', () => {
  const body = agentBody(roleEntry('qa'))
  const [opening, feedback] = body.split('\n\n')
  assert.equal(opening, 'You are the DevOps **QA / Quality Engineer**.')
  assert.equal(feedback, '**Feedback to:** sends to `coder`, `reviewer` and `cleaner`; '
    + 'receives from `security` and `verifier`.')
})

test('a single-paragraph body gets the Feedback line as its own paragraph', () => {
  const root = tempDir('sync-body-')
  fs.mkdirSync(path.join(root, 'agents'))
  const file = path.join(root, 'agents/devops-quality-engineer.md')
  fs.writeFileSync(file, '---\nname: devops-quality-engineer\n---\n\nYou are QA.\n')
  const [opening, feedback] = agentBody(roleEntry('qa'), root).split('\n\n')
  assert.equal(opening, 'You are QA.')
  assert.match(feedback, /^\*\*Feedback to:\*\*/)
})

test('the Cursor agent matches its snapshot', () => {
  assert.equal(renderCursorAgent(VERIFIER, BODY), [
    '---',
    'name: devops-verifier',
    'description: >-',
    '  Browser verification specialist. Smokes critical UI paths after DevOps',
    '  changes using whatever browser MCP the host has (Cursor, Claude in Chrome,',
    '  Browserbase).',
    'model: inherit',
    'is_background: true',
    '---',
    '',
    BODY,
  ].join('\n'))
})

test('the Codex agent matches its snapshot', () => {
  const role = { ...VERIFIER, model: 'gpt-5', description: 'Says "hi"\\now.' }
  assert.equal(renderCodexAgent(role, BODY), [
    'name = "devops-verifier"',
    'description = "Says \\"hi\\"\\\\now."',
    'model = "gpt-5"',
    "developer_instructions = '''",
    "You are the DevOps Verifier.\n\nSmoke the UI.\n'''",
    '',
  ].join('\n'))
})

test('a body a literal string cannot hold becomes an escaped basic string', () => {
  assert.equal(tomlMultiline('a \\d\n'), "'''\na \\d\n'''")
  const awkward = "keep ''' and C:\\path and \"q\"\u0001\n"
  assert.equal(tomlMultiline(awkward),
    '"""\nkeep \'\'\' and C:\\\\path and \\"q\\"\\u0001\n"""')
  assert.match(tomlMultiline("ends in a quote'"), /^"""/)
})

test('the role table and the autopilot agent map cover every standard role', () => {
  const table = roleTable()
  for (const role of standardRoles()) {
    assert.ok(table.includes(`\`${AGENT_TYPE[role]}.md\``), role)
  }
  assert.equal(Object.keys(AGENT_TYPE).length, standardRoles().length)
  assert.equal(AGENT_TYPE.cleaner, 'devops-cleaner')
  assert.equal(AGENT_TYPE.qa, 'devops-quality-engineer')
})

test('a sync rewrites only the frontmatter and the Feedback line', () => {
  const root = packageCopy()
  const file = path.join(root, 'agents', 'devops-cleaner.md')
  const original = fs.readFileSync(file, 'utf8')
  const edited = original.replace('name: devops-cleaner', 'name: devops-other')
    .replace(/^\*\*Feedback to:\*\*.*$/m, '**Feedback to:** nobody.')
    .replace('You are a DevOps **cleaner**', 'You are a careful DevOps **cleaner**')
  fs.writeFileSync(file, edited)
  assert.deepEqual(syncAgents({ root }), ['agents/devops-cleaner.md'])
  syncAgents({ root, write: true })
  const synced = fs.readFileSync(file, 'utf8')
  fs.rmSync(root, { recursive: true })
  assert.equal(synced, original.replace('You are a DevOps', 'You are a careful DevOps'))
})

test('an agent file with no role, or a role with no file, is refused', () => {
  const root = packageCopy()
  fs.writeFileSync(path.join(root, 'agents', 'devops-scout.md'), '---\nname: devops-scout\n---\n')
  fs.rmSync(path.join(root, 'agents', 'devops-verifier.md'))
  const unmatched = unmatchedAgents(root)
  assert.throws(() => syncAgents({ root }), /devops-scout\.md: not in roles\/roles\.json/)
  fs.rmSync(root, { recursive: true })
  assert.deepEqual(unmatched, [
    'agents/devops-scout.md: not in roles/roles.json', 'agents/devops-verifier.md: missing',
  ])
})
