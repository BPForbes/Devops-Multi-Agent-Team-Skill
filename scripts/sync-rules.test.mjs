import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { syncContents, syncRules, withContents } from './sync-rules.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LONG = 'A line.\n'.repeat(120)
const MAX_DESCRIPTION = 1024
const MAX_BODY_LINES = 500

test('the committed rule files and contents lists are in sync', () => {
  assert.deepEqual([...syncRules(), ...syncContents()], [], 'run npm run rules')
})

test('a long page lists its sections under the title, a short one does not', () => {
  const short = '# Page\n\nIntro.\n\n## One\n\nText.\n'
  assert.equal(withContents(short), short)
  const long = `# Page\n\nIntro.\n\n## Step 1: \`run\` it\n\n\`\`\`\n## Sample\n\`\`\`\n\n${LONG}`
  const listed = withContents(long)
  assert.ok(listed.startsWith(
    '# Page\n\n**Contents**\n\n- [Step 1: `run` it](#step-1-run-it)\n\nIntro.\n',
  ))
  assert.equal(withContents(listed), listed)
  assert.equal(withContents(listed.replace(LONG, '')), long.replace(LONG, ''))
})

const skills = fs.readdirSync(path.join(ROOT, 'skills'))

test('each skill keeps to the size the Agent Skills guidance gives', () => {
  for (const name of skills) {
    const text = fs.readFileSync(path.join(ROOT, 'skills', name, 'SKILL.md'), 'utf8')
    const [, head, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text)
    const description = /^description: (?:>-\n)?([\s\S]*?)(?=\n\S|$(?![\s\S]))/m.exec(head)[1]
    const length = description.replace(/\s+/g, ' ').trim().length
    assert.ok(length > 0 && length <= MAX_DESCRIPTION, `${name}: description is ${length}`)
    const lines = body.split('\n').length
    assert.ok(lines < MAX_BODY_LINES, `${name}: body is ${lines} lines`)
  }
})

const LINK = /\]\(((?:\.\.\/|[\w-]+\/)*[\w.-]+\.md)(?:#[\w-]*)?\)/g

test('every link from a skill page to another file resolves', () => {
  for (const rel of fs.globSync('skills/**/*.md', { cwd: ROOT })) {
    const file = path.join(ROOT, rel)
    for (const [, target] of fs.readFileSync(file, 'utf8').matchAll(LINK)) {
      assert.ok(fs.existsSync(path.resolve(path.dirname(file), target)), `${rel}: ${target}`)
    }
  }
})
