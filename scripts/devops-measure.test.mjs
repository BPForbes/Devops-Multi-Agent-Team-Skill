import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { measure } from './devops-measure.mjs'
import { tempDir } from './devops-test-tmp.mjs'

const MODULES = 40
const WHO = ['-c', 'user.name=t', '-c', 'user.email=t@t']

function repo() {
  const dir = tempDir('measure-', { real: true })
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.writeFileSync(path.join(dir, rel), text)
  }
  for (let i = 0; i < MODULES; i++) {
    const next = `../mod${(i + 1) % MODULES}/file.js`
    const body = Array.from({ length: 20 }, (_, n) => `export function work${i}x${n}() {}`)
    write(`src/mod${i}/file.js`, `import { work1x1 } from '${next}'\n${body.join('\n')}\n`)
  }
  write('src/mod0/main.js', "import { work1x1 } from './file.js'\nexport const main = work1x1\n")
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['add', '-A'], { cwd: dir })
  execFileSync('git', [...WHO, 'commit', '-q', '-m', 'x'], { cwd: dir })
  return dir
}

test('the map costs a seat fewer tokens than module_map plus reuse_search', () => {
  const dir = repo()
  const tasks = [{ name: 'task', files: ['src/mod0/main.js'], terms: ['work1x1', 'main'] }]
  const result = measure(dir, tasks)
  assert.equal(result.rows.length, 1)
  assert.ok(result.after < result.before, `${result.after} !< ${result.before}`)
  assert.ok(result.afterMapOnly > 0)
  assert.ok(!fs.existsSync(path.join(dir, 'node_modules')))
})

test('a checked-out submodule is copied as a directory, not read as a file', () => {
  const dir = repo()
  const sub = path.join(dir, 'lib', 'sub')
  fs.mkdirSync(sub, { recursive: true })
  fs.writeFileSync(path.join(sub, 'part.js'), 'export function partOne() {}\n')
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: sub })
  execFileSync('git', ['add', '-A'], { cwd: sub })
  execFileSync('git', [...WHO, 'commit', '-q', '-m', 'x'], { cwd: sub })
  execFileSync('git', ['add', 'lib/sub'], { cwd: dir, stdio: 'ignore' })
  const tasks = [{ name: 'task', files: ['src/mod0/main.js'], terms: ['partOne'] }]
  const result = measure(dir, tasks)
  assert.equal(result.rows.length, 1)
  assert.ok(result.rows[0].before.reuse_search > 0)
})
