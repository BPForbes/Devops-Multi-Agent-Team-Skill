import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { removeTempDirs, tempDir } from './devops-test-tmp.mjs'

const HELPER = fileURLToPath(new URL('./devops-test-tmp.mjs', import.meta.url))

test('removeTempDirs removes every folder tempDir made', () => {
  const plain = tempDir('tmp-plain-')
  const real = tempDir('tmp-real-', { real: true })
  assert.equal(real, fs.realpathSync(real))
  fs.writeFileSync(`${plain}/file`, 'x')
  removeTempDirs()
  assert.ok(!fs.existsSync(plain) && !fs.existsSync(real))
})

test('a temp folder is gone once its process exits', () => {
  const code = `import(${JSON.stringify(HELPER)}).then(m => console.log(m.tempDir('tmp-exit-')))`
  const dir = execFileSync(process.execPath, ['-e', code], { encoding: 'utf8' }).trim()
  assert.ok(dir && !fs.existsSync(dir))
})
