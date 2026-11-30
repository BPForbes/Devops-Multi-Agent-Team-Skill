import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { hasWord, runWord, wordOf } from './devops-orchestrate.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** The quoted names in one of the hook's word sets. */
function hookWords(name) {
  const text = fs.readFileSync(path.join(root, 'hooks', 'register.ts'), 'utf8')
  const match = text.match(new RegExp(`const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\)`))
  assert.ok(match, `${name} is in hooks/register.ts`)
  return [...match[1].matchAll(/'([a-z-]+)'/g)].map(m => m[1])
}

test('every word the hook routes to the orchestrator runs something there', () => {
  const routed = [...hookWords('ORCHESTRATION_WORDS'), ...hookWords('PERSON_WORDS')]
  const missing = routed.filter(word => !hasWord(word))
  assert.deepEqual(missing, [], 'the hook routes words the script does not know')
})

test('the short words resolve to their loop and deadlock words', () => {
  assert.equal(wordOf('advance'), 'loop-advance')
  assert.equal(wordOf('scan'), 'deadlock-scan')
  assert.equal(wordOf('publish-sign'), 'publish-sign')
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'words-'))
  assert.deepEqual(runWord(dest, 'scan', {}), { stalled: [] })
})
