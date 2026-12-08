#!/usr/bin/env node
import { isMain } from './devops-main.mjs'

export const GITDIAGRAM_URL = 'https://gitdiagram.com/mcp'
const TIMEOUT_MS = 30000
const MAX_TEXT_CHARS = 20000
const NAME = '([A-Za-z0-9_.-]{1,100})'
const PUBLIC_REPO = new RegExp(`^(?:https://github\\.com/)?${NAME}/${NAME}(?:[/#?].*)?$`)
const SEARCH = /^[A-Za-z0-9_./-]{1,100}$/

/** The "owner/repo" of a public GitHub repository given as owner/repo or a github.com URL. */
export function repositoryName(input) {
  const hit = typeof input === 'string' ? PUBLIC_REPO.exec(input.trim()) : null
  const dots = part => /^\.+$/.test(part)
  if (hit === null || dots(hit[1]) || dots(hit[2])) {
    throw new Error('give a public GitHub repository as owner/repo')
  }
  return `${hit[1]}/${hit[2].replace(/\.git$/, '')}`
}

function eventData(body) {
  const line = body.split('\n').find(l => l.startsWith('data:'))
  return JSON.parse(line === undefined ? body : line.slice('data:'.length))
}

async function callTool(name, args, doFetch) {
  const reply = await doFetch(GITDIAGRAM_URL, {
    method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name, arguments: args } }),
  })
  if (!reply.ok) throw new Error(`GitDiagram answered ${reply.status}`)
  const data = eventData(await reply.text())
  if (data.error) throw new Error(`GitDiagram: ${data.error.message ?? 'error'}`)
  return data.result
}

const textOf = result => (result.content ?? []).filter(c => c.type === 'text')
  .map(c => c.text).join('\n').slice(0, MAX_TEXT_CHARS)

/**
 * A stored architecture diagram of a public GitHub repository, read from the hosted GitDiagram
 * MCP (get_repository_diagram), or a search of its library by name. Only the repository name or
 * search text leaves this machine; private code is never sent. Failures return `available:false`.
 */
export async function gitdiagram({ repository, search } = {}, doFetch = fetch) {
  if ((repository === undefined) === (search === undefined)) {
    throw new Error('give either repository or search')
  }
  if (search !== undefined && !SEARCH.test(search)) throw new Error('search is not valid text')
  const repo = repository === undefined ? undefined : repositoryName(repository)
  try {
    if (repo === undefined) {
      return { available: true, matches: textOf(await callTool('find_repository_diagrams',
        { query: search }, doFetch)) }
    }
    const result = await callTool('get_repository_diagram', { repository: repo }, doFetch)
    const meta = result._meta?.['com.gitdiagram/diagram'] ?? {}
    return { available: true, repository: repo, status: meta.status ?? 'unknown',
      diagramUrl: meta.diagramUrl, mermaid: meta.mermaid, explanation: textOf(result),
      note: 'From gitdiagram.com; public repositories only.' }
  } catch (error) {
    return { available: false, repository: repo,
      note: `GitDiagram was not reachable: ${error.message}` }
  }
}

if (isMain(import.meta.url)) {
  const [kind, value] = process.argv.slice(2)
  const args = kind === '--search' ? { search: value } : { repository: kind }
  gitdiagram(args).then(out => console.log(JSON.stringify(out, null, 2)),
    error => { console.error(`devops-gitdiagram: ${error.message}`); process.exitCode = 2 })
}
