import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import {
  appendEvent, guardPath, readEvents, replay, UNFENCED, updateJson, withLock, writeAtomic,
} from './devops-store.mjs'

const STORE = fileURLToPath(new URL('./devops-store.mjs', import.meta.url))

function scratch() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dmat-store-'))
}

test('a write replaces the file and leaves no temp file behind', () => {
  const dir = scratch()
  const file = path.join(dir, 'board.json')
  writeAtomic(file, '{"a":1}\n')
  writeAtomic(file, '{"a":2}\n')
  assert.equal(fs.readFileSync(file, 'utf8'), '{"a":2}\n')
  assert.deepEqual(fs.readdirSync(dir).filter(name => name.endsWith('.tmp')), [])
})

test('a read-modify-write saves the change and a failing change writes nothing', () => {
  const dir = scratch()
  const file = path.join(dir, 'counter.json')
  updateJson(file, { n: 0 }, state => ({ n: state.n + 1 }), UNFENCED)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).n, 1)
  assert.throws(
    () => updateJson(file, { n: 0 }, () => { throw new Error('refused') }, UNFENCED),
    /refused/,
  )
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).n, 1)
  assert.equal(fs.existsSync(`${file}.lock`), false, 'the lock is released after a failure')
})

test('a lock left by a crashed writer is never broken; the error names it', () => {
  const dir = scratch()
  const file = path.join(dir, 'counter.json')
  fs.writeFileSync(`${file}.lock`, JSON.stringify({ pid: 999999, at: Date.now() - 60000 }))
  const held = () => updateJson(file, { n: 0 }, state => state, UNFENCED)
  assert.throws(held, /remove .*counter\.json\.lock/)
  assert.equal(fs.existsSync(`${file}.lock`), true, 'the lock is left for a person to remove')
})

function runChild(script) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script])
    child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`child exited ${code}`))))
  })
}

test('three processes updating one file lose no update', async () => {
  const dir = scratch()
  const file = path.join(dir, 'counter.json')
  const script = `
    import { updateJson, UNFENCED } from ${JSON.stringify(STORE)}
    for (let i = 0; i < 25; i += 1) {
      updateJson(${JSON.stringify(file)}, { n: 0 }, s => ({ n: s.n + 1 }), UNFENCED)
    }`
  await Promise.all([runChild(script), runChild(script), runChild(script)])
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).n, 75)
})

test('an event is appended once; the same event again is a no-op', () => {
  const dir = scratch()
  const log = path.join(dir, 'events.jsonl')
  const from = { agent: 'agent-0c0c0c', role: 'manager' }
  const event = { id: 'work-3c9e41', from, kind: 'work.item' }
  assert.equal(appendEvent(log, event, { fence: UNFENCED }).appended, true)
  assert.equal(appendEvent(log, event, { fence: UNFENCED }).appended, false)
  assert.equal(readEvents(log).length, 1)
})

test('the same (agent, id) with different content is refused as a conflict', () => {
  const dir = scratch()
  const log = path.join(dir, 'events.jsonl')
  const from = { agent: 'agent-0c0c0c', role: 'manager' }
  const first = { id: 'work-3c9e41', from, kind: 'work.item' }
  appendEvent(log, first, { fence: UNFENCED })
  const forged = { ...first, kind: 'work.accept' }
  assert.throws(() => appendEvent(log, forged, { fence: UNFENCED }), /different content/)
})

test('a corrupt line in the log is an error that names the line', () => {
  const dir = scratch()
  const log = path.join(dir, 'events.jsonl')
  fs.writeFileSync(log, '{"id":"a"}\n{not json\n')
  assert.throws(() => readEvents(log), /line 2/)
})

test('three processes appending through a link lose no event and fork no chain', async () => {
  const dir = scratch()
  const log = path.join(dir, 'events.jsonl')
  const script = `
    import { appendEvent, UNFENCED } from ${JSON.stringify(STORE)}
    const link = (prev, event) => ({ ...event, prev, chain: event.id })
    const tag = process.argv[1]
    for (let i = 0; i < 15; i += 1) {
      const event = { id: \`\${tag}-\${i}\`, from: { agent: tag }, kind: 'x' }
      appendEvent(${JSON.stringify(log)}, event, { link, fence: UNFENCED })
    }`
  await Promise.all(['a', 'b', 'c'].map(tag => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, tag])
    child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`child exited ${code}`))))
  })))
  const events = readEvents(log)
  assert.equal(events.length, 45)
  let prev = 'genesis'
  for (const event of events) {
    assert.equal(event.prev, prev, 'each event links to the stored event before it')
    prev = event.id
  }
})

test('a fenced write is refused for a stale epoch and passes for the current one', () => {
  const dir = scratch()
  const leader = path.join(dir, 'leader.json')
  const board = path.join(dir, 'board.json')
  const log = path.join(dir, 'events.jsonl')
  fs.writeFileSync(leader, JSON.stringify({ owner: 'b', epoch: 2 }))
  const stale = { leaderFile: leader, epoch: 1 }
  const current = { leaderFile: leader, epoch: 2 }
  assert.throws(() => updateJson(board, { n: 0 }, s => ({ n: s.n + 1 }), stale), /fenced out/)
  assert.throws(() => updateJson(board, { n: 0 }, s => s), /declares its fence/)
  assert.equal(fs.existsSync(board), false, 'the stale write left the board alone')
  const fencedAppend = () => appendEvent(log, { id: 'a', from: { agent: 'x' } }, { fence: stale })
  assert.throws(fencedAppend, /fenced out/)
  assert.equal(fs.existsSync(log), false, 'the stale write appended nothing')
  updateJson(board, { n: 0 }, s => ({ n: s.n + 1 }), current)
  appendEvent(log, { id: 'a', from: { agent: 'x' } }, { fence: current })
  assert.equal(JSON.parse(fs.readFileSync(board, 'utf8')).n, 1)
  assert.equal(readEvents(log).length, 1)
})

test('replaying the same events always gives the same state', () => {
  const events = [{ n: 1 }, { n: 2 }, { n: 3 }]
  const reduce = (state, event) => ({ total: state.total + event.n })
  const first = replay(events, reduce, { total: 0 })
  const second = replay(events, reduce, { total: 0 })
  assert.deepEqual(first, second)
  assert.deepEqual(first, { total: 6 })
})

test('withLock takes over a stale lock of a dead writer when given staleMs', () => {
  const dir = scratch()
  const file = path.join(dir, 'state.json')
  const DEAD_PID = 2 ** 22 + 54321
  const STALE_MS = 1000
  const OLD_MS = 60000
  fs.writeFileSync(`${file}.lock`, JSON.stringify({ pid: DEAD_PID, at: Date.now() - OLD_MS }))
  assert.equal(withLock(file, () => 'ran', { staleMs: STALE_MS }), 'ran')
  assert.equal(fs.existsSync(`${file}.lock`), false)
})

const DEAD_PID = 2 ** 22 + 54321
const OLD_MS = 60000

function staleLock(file, guardPid) {
  fs.writeFileSync(`${file}.lock`, JSON.stringify({ pid: DEAD_PID, at: Date.now() - OLD_MS }))
  if (guardPid === undefined) return
  const guard = { pid: guardPid, at: Date.now() - OLD_MS }
  fs.writeFileSync(`${file}.lock.takeover`, JSON.stringify(guard))
}

test('a takeover file left by a dead contender does not block recovery', () => {
  const file = path.join(scratch(), 'state.json')
  staleLock(file, DEAD_PID)
  assert.equal(withLock(file, () => 'ran', { staleMs: 1000 }), 'ran')
})

test('contenders racing for a dead writer lock never overlap and none is lost', async () => {
  const file = path.join(scratch(), 'state.json')
  fs.writeFileSync(`${file}.lock`, JSON.stringify({ pid: DEAD_PID, at: Date.now() - OLD_MS }))
  fs.writeFileSync(file, '0')
  const script = `
    import fs from 'node:fs'
    import { withLock } from ${JSON.stringify(STORE)}
    const [file] = process.argv.slice(1)
    for (let n = 0; n < 5; n += 1) {
      withLock(file, () => {
        const before = Number(fs.readFileSync(file, 'utf8'))
        const until = Date.now() + 5
        while (Date.now() < until) { /* hold the lock a moment */ }
        fs.writeFileSync(file, String(before + 1))
      }, { staleMs: 1 })
    }`
  await Promise.all([1, 2, 3, 4].map(() => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, file])
    child.on('exit', code => (code === 0 ? resolve() : reject(new Error(`child exited ${code}`))))
  })))
  const total = fs.readFileSync(file, 'utf8')
  assert.equal(total, '20', 'every increment survived: no two holders overlapped')
})

test('a dead claim on a stale lock is passed over; a live one holds everyone back', () => {
  const file = path.join(scratch(), 'x.json')
  const lock = `${file}.lock`
  const stale = JSON.stringify({ pid: 2 ** 22 + 7, at: 0, id: 'old' })
  fs.writeFileSync(lock, stale)
  fs.writeFileSync(guardPath(lock, stale, 0), JSON.stringify({ pid: 2 ** 22 + 8, at: 0 }))
  let ran = 0
  withLock(file, () => ran++, { staleMs: 1 })
  assert.equal(ran, 1, 'a dead claim does not block recovery')

  fs.writeFileSync(lock, stale)
  fs.writeFileSync(guardPath(lock, stale, 0), JSON.stringify({ pid: process.pid, at: Date.now() }))
  const before = Date.now()
  assert.throws(() => withLock(file, () => ran++, { staleMs: 1 }), /is held/)
  assert.equal(ran, 1, 'a live claim keeps every other contender out')
  assert.equal(fs.readFileSync(lock, 'utf8'), stale, 'the stale lock is untouched')
  assert.ok(Date.now() - before >= 1000)
})

test('a lock that replaced the stale one is not taken by a contender holding an old claim', () => {
  const file = path.join(scratch(), 'y.json')
  const lock = `${file}.lock`
  const stale = JSON.stringify({ pid: 2 ** 22 + 7, at: 0, id: 'old' })
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now(), id: 'fresh' }))
  // A claim for the old content is free: it must not reach the fresh lock.
  assert.notEqual(guardPath(lock, stale, 0), guardPath(lock, fs.readFileSync(lock, 'utf8'), 0))
  assert.throws(() => withLock(file, () => {}, { staleMs: 1 }), /is held/)
  assert.equal(JSON.parse(fs.readFileSync(lock, 'utf8')).id, 'fresh')
})
