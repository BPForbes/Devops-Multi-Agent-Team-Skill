#!/usr/bin/env node
// Git pre-push and Cursor beforeShellExecution fallback:
// reuse publicationReady.
import fs from 'node:fs'

import { isMain, parseInput } from './devops-main.mjs'
import { publicationReady } from './devops-loop.mjs'
import { checksNow, readBoard, readLoop } from './devops-orchestrate.mjs'
import { publicationOf } from './devops-publication.mjs'

const BLOCK = 2
const PUSH_WORD = /(?:^|[^\w.])(?:push|send-pack)(?![\w.-])/

const namesPush = text => PUSH_WORD.test(String(text ?? '').replace(/[\\'"]/g, ''))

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

/** The reason to refuse the shell command; an error while checking a push is one. */
function hookRefusal() {
  try {
    const { dest, command } = hookCommand(fs.readFileSync(0, 'utf8'))
    return namesPush(command) ? pushRefusal(dest) : undefined
  } catch (error) {
    return `the push check could not run: ${error.message}`
  }
}

/** The decision as JSON: the hook is failClosed, so printing nothing would block. */
function decide(reason) {
  const decision = reason === undefined
    ? { permission: 'allow' }
    : { permission: 'deny', user_message: reason, agent_message: reason }
  console.log(JSON.stringify(decision))
  refuse(reason)
}

function main(argv) {
  if (argv[2] !== 'pre-push') return decide(hookRefusal())
  fs.readFileSync(0, 'utf8')
  refuse(pushRefusal(process.cwd()))
}

if (isMain(import.meta.url)) main(process.argv)
