// A small stdio client for tests that talk to the MCP server as one seat of a
// fixture project.
import { spawn } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { rpcChannel } from '../scripts/mcp-stdio-client.mjs'

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'server.mjs')
const REQUEST_MS = 8000

/** The shape recording switch is the one variable the server child inherits. */
export const recording = () => (process.env.DEVOPS_RECORD_SHAPES
  ? { DEVOPS_RECORD_SHAPES: process.env.DEVOPS_RECORD_SHAPES } : {})

const FENCE = /^<untrusted[^>]*>\n|\n<\/untrusted>$/g

/** The value with the untrusted-text fence the server puts around strings taken off. */
export function unfenced(value) {
  if (typeof value === 'string') return value.replace(FENCE, '')
  if (Array.isArray(value)) return value.map(unfenced)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, unfenced(item)]))
}

/** Starts the server bound to `seat` (or to the person when undefined) on project `dest`. */
export async function openServer(dest, seat) {
  const env = { PATH: process.env.PATH, DEVOPS_MCP_ROOTS: dest, ...recording(),
    ...(seat === undefined ? {} : { DEVOPS_SEAT: seat }) }
  const child = spawn(process.execPath, [SERVER], {
    cwd: os.tmpdir(), env, stdio: ['pipe', 'pipe', 'inherit'],
  })
  const { rpc, send } = rpcChannel(child, REQUEST_MS)
  const call = async (name, args = {}) => {
    const { result, error } = await rpc('tools/call', { name, arguments: args })
    const text = result?.content?.[0]?.text ?? error?.message ?? ''
    const isError = result?.isError === true || error !== undefined
    return { isError, text, structured: unfenced(result?.structuredContent) }
  }
  const info = { name: 'test', version: '0' }
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: info })
  send({ method: 'notifications/initialized' })
  return { rpc, call, close: () => child.kill() }
}
