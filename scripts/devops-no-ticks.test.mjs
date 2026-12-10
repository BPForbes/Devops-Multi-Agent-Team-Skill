import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE_DIRS = ['scripts', 'mcp', 'hooks']
const SOURCE_FILE = /\.(mjs|js|ts)$/
const TEST_FILE = /\.test\./
const RETIRED = 'devops-ticks'

const productionFiles = dir => readdirSync(join(ROOT, dir))
  .filter(name => SOURCE_FILE.test(name) && !TEST_FILE.test(name))
  .map(name => join(ROOT, dir, name))

test('the retired wall-clock tick module is gone', () => {
  assert.equal(existsSync(join(ROOT, 'scripts', `${RETIRED}.mjs`)), false)
})

test('no production file refers to the retired tick module', () => {
  const offenders = SOURCE_DIRS.flatMap(productionFiles)
    .filter(file => readFileSync(file, 'utf8').includes(RETIRED))
  assert.deepEqual(offenders, [])
})
