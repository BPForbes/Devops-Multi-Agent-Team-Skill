#!/usr/bin/env node
// Git pre-push and Cursor beforeShellExecution fallback:
// reuse publicationReady.
import fs from 'node:fs'

import { isMain } from './devops-main.mjs'
import { publicationReady } from './devops-loop.mjs'
import { checksNow, readBoard, readLoop } from './devops-orchestrate.mjs'
import { publicationOf } from './devops-publication.mjs'

const BLOCK = 2
const PUSH_WORD = /(?:^|[^\w.])(?:push|send-pack)(?![\w.-])/

const namesPush = text => PUSH_WORD.test(String(text ?? '').replace(/[\\'"]/g, ''))

function parseInput(text) {
  try {
    const value = JSON.parse(text)
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

function destOf(input) {
  return input?.cwd ?? input?.workspace_roots?.[0] ?? process.env.CLAUDE_PROJECT_DIR
    ?? process.cwd()
}

/** The publication-push refusal, or undefined when the push may go. */
export function pushRefusal(dest) {
  const loop = readLoop(dest)
  if (loop === undefined) return undefined
  const branch = publicationOf(dest)
  if (branch === undefined) return undefined
  const ready = publicationReady(loop, readBoard(dest), { checks: checksNow(dest) })
  return ready.ready ? undefined : ready.blockers.join('; ')
}

function hookCommand(text) {
  const input = parseInput(text)
  if (input === undefined) return { dest: process.cwd(), command: text }
  return { dest: destOf(input), command: input.command ?? input.tool_input?.command ?? '' }
}

function refuse(reason) {
  if (reason === undefined) return
  process.stderr.write(`${reason}\n`)
  process.exitCode = BLOCK
}

function main(argv) {
  const word = argv[2] ?? 'hook'
  const text = fs.readFileSync(0, 'utf8')
  if (word === 'pre-push') return refuse(pushRefusal(process.cwd()))
  const { dest, command } = hookCommand(text)
  if (!namesPush(command)) return
  refuse(pushRefusal(dest))
}

if (isMain(import.meta.url)) main(process.argv)
