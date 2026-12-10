#!/usr/bin/env node
// The project's feedback log and learned entries, from the command line.
import { need } from './devops-store.mjs'
import { argOf, isMain } from './devops-main.mjs'
import { resolveDest } from './devops-setup.mjs'
import { git } from './devops-tags.mjs'
import { personProof, requireProof } from './devops-token.mjs'
import {
  addLearned, briefText, flagsOf, forgetLearned, listFeedback, listLearned, memoryProblems,
  recordFeedback, recordOverride, rejectedFor,
} from './devops-memory-log.mjs'
import { moduleOfFile, reindexPaths } from './devops-memory-index.mjs'

const MAX_LINT_ROWS = 20
const USAGE = [
  'usage: devops-memory <command> [--dest DIR]',
  '  record --source S --outcome O [--rule R] [--finding T] [--file F] [--cause C] [--who W]',
  '         [--reason T] [--ref R] [--false-positive]',
  '  override --reason T [--case C] [--of SOURCE] [--rule R] [--file F] [--approach A]',
  '         (the person\'s own word: it needs the token the /devops hook issues)',
  '  record-lint --findings JSON   one declined lint entry per finding of a refused commit',
  '  learn [--seat S] [--kind K] [--summary T] [--repo DIR]   record the HEAD commit as accepted',
  '  touch [--files a,b] [--repo DIR]              re-index the files of HEAD, or these',
  '  list [--source S] [--rule R] [--limit N]  |  learned  |  rejected [--case C]  |  flags',
  '  forget ID (the person\'s word, with the hook\'s token)  |  brief --role R [--area A]',
  '  validate',
].join('\n')

const FLAG_FIELDS = {
  '--source': 'source', '--outcome': 'outcome', '--rule': 'rule', '--finding': 'finding',
  '--file': 'file', '--cause': 'cause', '--who': 'who', '--reason': 'reason', '--ref': 'ref',
  '--case': 'case', '--of': 'of', '--approach': 'approach',
}

/** The seat this process acts as, or Orchestration. */
const seatOf = () => process.env.DEVOPS_SEAT || 'orchestration'

/** The feedback fields the command line names. */
function fieldsOf(argv) {
  const out = {}
  for (const [flag, field] of Object.entries(FLAG_FIELDS)) {
    const value = argOf(argv, flag)
    if (value !== undefined) out[field] = value
  }
  return out
}

/** The HEAD commit's hash, subject and changed files, read in `--repo` when it is named. */
function headFacts(dest, argv) {
  const repo = argOf(argv, '--repo') ?? dest
  const commit = git(repo, ['rev-parse', 'HEAD'])
  need(commit.ok, 'there is no commit to learn from')
  const subject = git(repo, ['log', '-1', '--format=%s']).out.trim()
  const listed = ['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', '-m', 'HEAD']
  const files = [...new Set(git(repo, listed).out.split('\0').filter(Boolean))]
  return { commit: commit.out.trim(), subject, files }
}

/** The learned entry for HEAD, with the module the index knows for its first file. */
async function learn(dest, argv) {
  const head = headFacts(dest, argv)
  const module = head.files[0] === undefined ? undefined : await moduleOfFile(dest, head.files[0])
  const row = addLearned(dest, {
    commit: head.commit, seat: argOf(argv, '--seat') ?? seatOf(),
    kind: argOf(argv, '--kind') ?? 'change', summary: argOf(argv, '--summary') ?? head.subject,
    files: head.files, module,
  })
  return { learned: row, index: await reindexPaths(dest, head.files) }
}

/** Re-indexes the files named, or those of HEAD. */
function touch(dest, argv) {
  const named = argOf(argv, '--files')
  return reindexPaths(dest, named === undefined ? headFacts(dest, argv).files : named.split(','))
}

/** One declined lint entry per finding of a refused commit; the flags they raised. */
function recordLint(dest, argv) {
  const rows = JSON.parse(argOf(argv, '--findings') ?? '[]').slice(0, MAX_LINT_ROWS)
  const flags = []
  let recorded = 0
  for (const row of rows) {
    try {
      const done = recordFeedback(dest, {
        source: 'lint', outcome: 'declined', who: seatOf(), ...row,
      })
      recorded += 1
      if (done.flag !== undefined) flags.push(done.flag)
    } catch {
      continue
    }
  }
  return { recorded, flags }
}

/** Removes a learned entry: the person's word, proved by the hook's token. */
function forget(dest, argv) {
  requireProof(personProof(argv, dest), 'forget')
  return { removed: forgetLearned(dest, argv[1]) }
}

/** The person's override: it is attested only by the token the hook issued. */
function override(dest, argv) {
  requireProof(personProof(argv, dest), 'an override')
  return recordOverride(dest, {
    ...fieldsOf(argv), who: argOf(argv, '--who') ?? 'person', attested: true,
  })
}

/** The role and area a brief is for. */
const briefOf = argv => ({ role: argOf(argv, '--role'), area: argOf(argv, '--area') })

/** The command's result, or a promise of it. */
function run(command, dest, argv) {
  const limit = Number(argOf(argv, '--limit') ?? '50')
  switch (command) {
    case 'record': return recordFeedback(dest, {
      who: seatOf(), ...fieldsOf(argv),
      falsePositive: argv.includes('--false-positive') || undefined,
    })
    case 'override': return override(dest, argv)
    case 'learn': return learn(dest, argv)
    case 'touch': return touch(dest, argv)
    case 'list': return listFeedback(dest, { ...fieldsOf(argv), limit })
    case 'learned': return listLearned(dest, { limit })
    case 'rejected': return rejectedFor(dest, argOf(argv, '--case'))
    case 'flags': return flagsOf(dest)
    case 'forget': return forget(dest, argv)
    case 'record-lint': return recordLint(dest, argv)
    case 'brief': return { text: briefText(dest, briefOf(argv)) }
    case 'validate': return { problems: memoryProblems(dest) }
    default: throw new Error(USAGE)
  }
}

async function main(argv) {
  const dest = resolveDest(argOf(argv, '--dest') ?? '.')
  const result = await run(argv[0], dest, argv)
  console.log(JSON.stringify(result))
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(`devops-memory: ${error.message}`)
    process.exitCode = 2
  })
}
