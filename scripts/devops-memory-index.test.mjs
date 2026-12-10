import assert from 'node:assert/strict'
import test from 'node:test'
import { moduleOfFile, reindexPaths } from './devops-memory-index.mjs'

const absent = () => Promise.reject(Object.assign(new Error('not found'), {
  code: 'ERR_MODULE_NOT_FOUND',
}))

test('with no index module the seam is a no-op, never an error', async () => {
  assert.deepEqual(await reindexPaths('/p', ['a.js'], absent), { indexed: false })
  assert.equal(await moduleOfFile('/p', 'a.js', absent), undefined)
})

test('a present index module is called with the touched paths', async () => {
  const calls = []
  const stub = { refreshIndex: async (dest, options) => { calls.push([dest, options]) } }
  assert.deepEqual(await reindexPaths('/p', ['a.js', 'b.js'], async () => stub), { indexed: true })
  assert.deepEqual(calls, [['/p', { paths: ['a.js', 'b.js'] }]])
})

test('a project with no stored index is not given a first one by a commit', async () => {
  let called = 0
  const none = { readIndex: async () => null, refreshIndex: async () => { called += 1 } }
  assert.deepEqual(await reindexPaths('/p', ['a.js'], async () => none), { indexed: false })
  assert.equal(called, 0)
})

test('no paths means no call, and a failing index is reported, not thrown', async () => {
  let called = 0
  const counting = { refreshIndex: async () => { called += 1 } }
  assert.deepEqual(await reindexPaths('/p', [], async () => counting), { indexed: false })
  assert.equal(called, 0)
  const failing = { refreshIndex: async () => { throw new Error('boom') } }
  const result = await reindexPaths('/p', ['a.js'], async () => failing)
  assert.deepEqual(result, { indexed: false, error: 'boom' })
})

test('the module of a file comes from the index when it can say', async () => {
  const stub = { readIndex: async () => ({ files: [{ path: 'src/a.js', module: 'api' }] }) }
  assert.equal(await moduleOfFile('/p', 'src/a.js', async () => stub), 'api')
  assert.equal(await moduleOfFile('/p', 'src/none.js', async () => stub), undefined)
  const broken = { readIndex: async () => { throw new Error('bad') } }
  assert.equal(await moduleOfFile('/p', 'src/a.js', async () => broken), undefined)
})

test('the default loader never throws, whether or not the index module exists yet', async () => {
  const result = await reindexPaths('/nonexistent-project', [])
  assert.deepEqual(result, { indexed: false })
})
