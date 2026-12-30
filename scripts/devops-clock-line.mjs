import { clockLine } from './devops-clock.mjs'
import { argOf, isMain } from './devops-main.mjs'
import { clockNow } from './devops-orchestrate.mjs'

/** The line for the project at `dest`, or undefined before the clock starts. */
export function clockLineOf(dest) {
  const view = clockNow(dest)
  return view.started ? clockLine(view) : undefined
}

if (isMain(import.meta.url)) {
  const line = clockLineOf(argOf(process.argv.slice(2), '--dest') ?? process.cwd())
  if (line !== undefined) console.log(line)
}
