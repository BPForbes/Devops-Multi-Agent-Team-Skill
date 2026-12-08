import assert from 'node:assert/strict'
import test from 'node:test'
import { GITDIAGRAM_URL, gitdiagram, repositoryName } from './devops-gitdiagram.mjs'

const reply = result => async () => ({
  ok: true, status: 200, text: async () => `event: message\ndata: ${JSON.stringify({ result })}\n`,
})

test('a public repository is named as owner/repo from either form', () => {
  assert.equal(repositoryName('fastapi/fastapi'), 'fastapi/fastapi')
  assert.equal(repositoryName('https://github.com/vercel/next.js/tree/canary/packages'), 'vercel/next.js')
  assert.equal(repositoryName('owner/repo.git'), 'owner/repo')
})

test('anything that is not a GitHub repository name is refused before a request', () => {
  for (const bad of ['../etc', 'a', '/etc/passwd', 'http://evil.test/a/b', 'a/b c', 42]) {
    assert.throws(() => repositoryName(bad), /public GitHub repository/, String(bad))
  }
})

test('the diagram is read from the hosted MCP with only the repository name sent', async () => {
  let sent
  const doFetch = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) }
    return reply({
      _meta: { 'com.gitdiagram/diagram': { status: 'found', diagramUrl: 'https://x/d', mermaid: 'flowchart TD' } },
      content: [{ type: 'text', text: '# Architecture' }],
    })()
  }
  const out = await gitdiagram({ repository: 'a/b' }, doFetch)
  assert.equal(sent.url, GITDIAGRAM_URL)
  assert.equal(sent.body.params.name, 'get_repository_diagram')
  assert.deepEqual(sent.body.params.arguments, { repository: 'a/b' })
  assert.equal(out.mermaid, 'flowchart TD')
  assert.equal(out.status, 'found')
})

test('a search calls the library search and returns its text', async () => {
  const out = await gitdiagram({ search: 'langchain' },
    reply({ content: [{ type: 'text', text: '- a/b' }] }))
  assert.equal(out.matches, '- a/b')
})

test('a network failure is reported, not thrown', async () => {
  const out = await gitdiagram({ repository: 'a/b' }, async () => { throw new Error('offline') })
  assert.equal(out.available, false)
  assert.match(out.note, /offline/)
})

test('exactly one of repository and search is needed', async () => {
  await assert.rejects(gitdiagram({}), /either repository or search/)
  await assert.rejects(gitdiagram({ repository: 'a/b', search: 'x' }), /either/)
})
