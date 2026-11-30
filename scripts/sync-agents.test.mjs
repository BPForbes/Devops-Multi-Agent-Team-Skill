import assert from 'node:assert/strict'
import test from 'node:test'

import { AGENT_TYPE } from './devops-autopilot.mjs'
import { roleEntry, standardRoles } from './devops-roles.mjs'
import {
  agentBody, renderCodexAgent, renderCursorAgent, roleTable, syncAgents, tomlMultiline,
} from './sync-agents.mjs'

const VERIFIER = roleEntry('verifier')
const BODY = 'You are the DevOps Verifier.\n\nSmoke the UI.\n'

test('the committed agent files and role table match the registry', () => {
  assert.deepEqual(syncAgents({ write: false }), [])
})

test('the Feedback line goes after the opening paragraph', () => {
  const body = agentBody(roleEntry('qa'))
  const [opening, feedback] = body.split('\n\n')
  assert.equal(opening, 'You are the DevOps **QA / Quality Engineer**.')
  assert.equal(feedback, '**Feedback to:** sends to `coder`, `reviewer` and `cleaner`; '
    + 'receives from `security` and `verifier`.')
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
