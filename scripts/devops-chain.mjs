#!/usr/bin/env node
// The Done chain's typed words, run by the /devops hook for a seat (as
// DEVOPS_SEAT) or the person, through the server's board functions and lock.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { BOARD_FILE, emptyBoard, normalizeBoard } from './devops-board.mjs'
import { isAgentId, isGoalId, isTeamId } from './devops-ids.mjs'
import { isMain } from './devops-main.mjs'
import { assertAllowed } from './devops-permissions.mjs'
import { placeAt } from './devops-publication.mjs'
import {
  clientSignOff, decideBug, decideLoad, goalDone, goalVerdict, raiseToAnalyst, recordMerged,
  recordPush, reportsFor,
} from './devops-scrum.mjs'
import { UNFENCED, projectPath, updateJson } from './devops-store.mjs'
import { TEAM_DIR, readMembers } from './devops-teams.mjs'
import { TOKEN_FLAG, personProof } from './devops-token.mjs'

const USAGE = [
  'usage: devops-chain <command> [--dest DIR]',
  '  approve REPORT... [--risk REASON] [--goal GOAL]',
  '                                    the client approves the named reports;',
  '                                    --risk records a skipped check or dependency',
  '                                    (a seat bound with DEVOPS_SEAT cannot)',
  '  deny [REPORT...] --reason TEXT    the client denies them (all waiting when none named)',
  '  pushed --tree TREE REPORT...      record the push of approved reports',
  '  waiting                           list the merge reports waiting for the client',
  '  merged --base REF REPORT...       once the real PR is merged into REF, record it and',
  '                                    delete the temporary virtual-git branches',
  '  bug REPORT fine|fix [--proposal N | --alternative TEXT]',
  '                                    the client answers a bug report',
  '  load REPORT approve|decline [--reason TEXT]',
  '                                    the client decides work held past a seat\'s limit',
  '  merge-ok|merge-deny|done GOAL     a seat (DEVOPS_SEAT) on its own Done-chain step',
  '    [--reason TEXT] [--kind K] [--surface S] [--demoer AGENT] [--meets]',
  '    [--override TEXT]               the BA signs over a reported bug for a big matter',
  '  raise GOAL --reason TEXT          the lead raises a bug found in development to the BA',
].join('\n')

const SEAT_WORDS = new Set(['merge-ok', 'merge-deny', 'done', 'raise'])

/** The client's words on merge and bug reports. */
const PERSON_WORDS = Object.freeze({
  approve: (board, { ids, goals = [], at, risk }) => {
    const done = clientSignOff(board, { ids, goals, at, risk })
    const approved = done.approved.length === 0 ? 'No merge report approved.'
      : `Merge report approved: ${done.approved.join(', ')}`
    const note = done.risks > 0 ? ` Risk recorded (${done.risks}).`
      : (risk === undefined ? '' : ' No check or dependency was skipped.')
    return { board: done.board, text: `${approved}${note}` }
  },
  deny: denyReports,
  load: (board, { ids, words, reason, at }) => {
    const [id] = ids
    const next = decideLoad(board, { id, decision: words[0], reason, at })
    return { board: next, text: `Load report ${id}: held work ${next.reports[id].state.slice(5)}` }
  },
  bug: (board, { ids, words, extra = {}, at }) => {
    const [id] = ids
    const decision = words[0]
    const { proposal, alternative } = extra
    const next = decideBug(board, { id, decision, proposal, alternative, at })
    const how = next.reports[id].fix ?? 'the behavior is fine'
    return { board: next, text: `Bug report ${id}: ${decision === 'fix' ? `fix, ${how}` : how}` }
  },
})

/**
 * The client denies the named merge reports, or all waiting when none is named.
 */
function denyReports(board, { ids, reason, at }) {
  const named = ids.length > 0 ? ids : reportsFor(board, { state: 'to_person' }).map(r => r.id)
  let next = board
  for (const id of named) {
    const row = next.reports[id]
    if (row?.state !== 'to_person') throw new Error(`report ${id} is not waiting for the client`)
    next = goalVerdict(next, { goal: row.goal, by: 'client', decision: 'deny', reason, at })
  }
  const text = named.length === 0 ? 'No merge report waits for you.'
    : `Merge report sent back to the Business Analyst: ${named.join(', ')}`
  return { board: next, text }
}

/** `who.seat` for a seat word; `who` itself when DEVOPS_SEAT is that hash. */
function seatActor(who) {
  const seat = typeof who === 'object' && who !== null ? who.seat : who
  return isAgentId(seat) ? seat : undefined
}

/** The client's risk reason, or undefined when they did not pass one. */
function statedRisk(risk) {
  if (risk === undefined) return undefined
  const reason = String(risk).trim()
  if (reason === '' || reason.startsWith('--')) throw new Error('a risk override needs a reason')
  return reason
}

/**
 * Applies one decision to the board. `who` is the seat for a seat word,
 * the pusher for `pushed`. Returns { board, text }. A risk override is the
 * client's alone: a seat's words never grant a push.
 */
export function decide(board, options) {
  const { command, ids, goals = [], tree, place, who, at, onBase } = options
  const risk = statedRisk(options.risk)
  if ((risk !== undefined || goals.length > 0) && seatActor(who) !== undefined) {
    throw new Error('only the client records a risk override; a seat\'s words never grant a push')
  }
  for (const goal of goals) {
    if (!isGoalId(goal)) throw new Error(`a risk override names a goal hash: ${goal}`)
  }
  const caller = typeof who === 'object' && who !== null ? who.seat : who
  assertAllowed(`chain.${command}`, caller, board, { goal: goals[0], person: options.person })
  const acting = { ...options, risk, goals }
  if (Object.hasOwn(PERSON_WORDS, command)) return PERSON_WORDS[command](board, acting)
  if (command === 'pushed') {
    const next = recordPush(board, {
      ids, by: who, tree, branch: place?.branch, commit: place?.commit, at,
    })
    return { board: next, text: `Push recorded on ${ids.join(', ')} by ${who}` }
  }
  if (command === 'merged') return merged(board, { ids, who, at, onBase })
  if (!SEAT_WORDS.has(command)) throw new Error(USAGE)
  return seatWord(board, options)
}

/**
 * A seat's own Done-chain step: merge-ok, merge-deny, done, or a lead's raise.
 */
function seatWord(board, { command, goal, reason, who, extra = {}, at }) {
  if (command === 'raise') {
    const next = raiseToAnalyst(board, { goal, lead: who.seat, reason, at })
    return { board: next, text: `${goal}: raised to the Business Analyst` }
  }
  const acting = { goal, by: who.seat, team: who.team, members: who.members, at }
  const decision = command === 'merge-ok' ? 'ok' : 'deny'
  const next = command === 'done' ? goalDone(board, { ...acting, ...extra }).board
    : goalVerdict(board, { ...acting, decision, reason, override: extra.override })
  const fix = next.goals[goal]?.bug_fix
  const denied = fix?.at === at ? `not signed, ${fix.reason}; the coders are told` : command
  return { board: next, text: `${goal}: ${denied}` }
}

/**
 * Records the merge of the real PR for pushed reports, refused unless each
 * pushed tree is on the base (`onBase`). Returns the temporary virtual-git
 * branches to delete now (`side`).
 */
function merged(board, { ids, who, at, onBase }) {
  for (const id of ids) {
    const tree = board.reports[id]?.pushed_tree
    if (tree === undefined || !onBase(tree)) {
      throw new Error(`report ${id}'s pushed tree is not on the base: the real PR is not merged`)
    }
  }
  const done = recordMerged(board, { ids, by: who, at })
  return { board: done.board, side: done.side, text: `Merge recorded on ${ids.join(', ')}` }
}

const LOCAL_REF = /^local\/[a-z0-9][a-z0-9._-]*$/

/** The trees of the commits on `base`. */
function treesOn(root, base) {
  const args = ['log', '--format=%T', base, '--']
  const out = execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  return new Set(out.split('\n').filter(Boolean))
}

/**
 * A side branch (`side/<dept>-<topic>`): agents' work, removed from origin once
 * merged.
 */
const SIDE_REF = /^side\/[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/

/** The publication branch marked with `devops.publication`, or undefined. */
function publicationName(git) {
  try {
    const args = ['config', '--local', '--no-includes', '--get', 'devops.publication']
    return git(args).trim() || undefined
  } catch {
    return undefined
  }
}

/** Whether `name` exists as a branch of `remote`; undefined when the remote cannot be asked. */
function onRemote(git, remote, name) {
  try {
    return git(['ls-remote', '--heads', remote, name]).trim() !== ''
  } catch {
    return undefined
  }
}

/**
 * Whether `name` is a ref git accepts: no `..`, no `.lock` ending, no trailing
 * dot or slash.
 */
const isCleanRef = name => !name.includes('..') && !/(?:\.lock|[./])$/.test(name)

/**
 * Whether the tip of `name` is already on `into`; false when git cannot tell.
 */
function mergedInto(git, name, into) {
  if (into === undefined) return false
  try {
    git(['merge-base', '--is-ancestor', name, into])
    return true
  } catch {
    return false
  }
}

/**
 * The reason a branch stays, or undefined when it may go (merged, with a clean
 * ref name).
 */
function keepReason(git, name, into) {
  if (!isCleanRef(name)) return 'not a clean ref name'
  return mergedInto(git, name, into) ? undefined : 'not merged into the publication branch'
}

/**
 * Deletes the local copy and the origin copy of a `side/` branch; one line
 * about it.
 */
function deleteSideRef(git, name) {
  if (git(['branch', '--list', '--', name]).trim() !== '') git(['branch', '-D', '--', name])
  const remote = onRemote(git, 'origin', name)
  if (remote) git(['push', 'origin', '--delete', '--', name])
  if (remote === undefined) {
    return `deleted ${name} locally; origin could not be asked, so delete it there again later`
  }
  return `deleted ${name}${remote ? ' (and on origin)' : ''}`
}

/**
 * The line for one name: deleted, removed (a side worktree) or left with the
 * reason.
 */
function deleteOne(git, name, { publication, into, worktrees }) {
  const isRef = (LOCAL_REF.test(name) || SIDE_REF.test(name)) && name !== publication
  if (isRef) {
    const why = keepReason(git, name, into)
    if (why !== undefined) return `left ${name}: ${why}`
    if (LOCAL_REF.test(name)) git(['branch', '-D', '--', name])
    return LOCAL_REF.test(name) ? `deleted ${name}` : deleteSideRef(git, name)
  }
  if (path.isAbsolute(name) && worktrees.slice(1).includes(name)) {
    git(['worktree', 'remove', '--force', name])
    return `removed ${name}`
  }
  return `left ${name}: not a local/ or side/ ref, a side worktree, `
    + 'or the publication branch'
}

/**
 * Deletes the temporary virtual-git branches of a merged PR: local refs
 * (`local/...`), side branches (`side/...`, also on origin) and side
 * worktrees git lists. A branch goes only when its tip is already on the
 * publication branch (or on `base` when none is marked); the publication
 * branch itself, an unmerged branch and anything else is left alone and
 * named. Returns one line per branch.
 */
function deleteSide(root, side, base) {
  if (side.length === 0) return []
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  const worktrees = git(['worktree', 'list', '--porcelain']).split('\n')
    .filter(line => line.startsWith('worktree ')).map(line => line.slice('worktree '.length))
  const publication = publicationOf(root)
  const own = { publication, into: publication ?? base, worktrees }
  return side.map(name => deleteOne(git, name, own))
}

function parse(argv) {
  const values = name => argv.flatMap((a, i) => (a === name ? [argv[i + 1]] : []))
  const valued = new Set(['--dest', '--reason', '--tree', '--kind', '--surface', '--demoer',
    '--base', '--override', '--proposal', '--alternative', '--risk', '--goal', TOKEN_FLAG])
  const positional = argv.slice(1)
    .filter((a, i) => !valued.has(a) && !valued.has(argv[i]) && a !== '--meets')
  const one = name => values(name)[0]
  return {
    command: argv[0], positional, one, all: values, flag: name => argv.includes(name),
  }
}

/** The merge reports waiting for the client, as one line. */
function waitingText(file) {
  const ids = reportsFor(normalizeBoard(JSON.parse(fs.readFileSync(file, 'utf8'))), {
    state: 'to_person',
  }).map(r => r.id)
  return ids.length === 0 ? 'No merge report waits for you.' : `waiting: ${ids.join(' ')}`
}

/**
 * Who acts: the bound seat (a hash, or `orchestration`); the person's name
 * (`client`) for a word they proved with the token; nobody when unbound.
 */
function actor(root, command, proven) {
  const team = process.env.DEVOPS_TEAM
  const seat = process.env.DEVOPS_SEAT
  if (!SEAT_WORDS.has(command)) return seat || (proven ? 'client' : undefined)
  if (team && !isTeamId(team)) throw new Error('DEVOPS_TEAM is not a team hash')
  const members = team ? readMembers(projectPath(root, path.join(TEAM_DIR, `${team}.json`)))
    : undefined
  return { seat, team, members }
}

/** Empty or flag-shaped text is not a risk reason. */
function riskText(present, value) {
  if (present && (value === undefined || String(value).startsWith('--'))) {
    throw new Error('a risk override needs a reason')
  }
  return value
}

/**
 * Runs one command line. `person` is true only when the caller verified the
 * person's token; the absence of DEVOPS_SEAT is never proof of the person.
 * The command line's own token counts only for an unbound caller (a bound
 * seat never proves the person) and is spent once, before the board is read.
 */
export function main(argv, { person = false } = {}) {
  const { command, positional, one, all, flag } = parse(argv)
  const known = [...Object.keys(PERSON_WORDS), 'pushed', 'waiting', 'merged', ...SEAT_WORDS]
  if (!known.includes(command)) return console.log(USAGE) ?? 2
  const root = path.resolve(one('--dest') ?? process.cwd())
  const proven = person || personProof(argv, root)
  const file = projectPath(root, BOARD_FILE)
  if (!fs.existsSync(file)) return console.log('There is no board yet.') ?? 0
  if (command === 'waiting') return console.log(waitingText(file)) ?? 0
  const base = one('--base')
  const proposal = one('--proposal')
  const riskValue = riskText(flag('--risk'), one('--risk'))
  const extra = {
    kind: one('--kind'), surface: one('--surface'), demoer: one('--demoer'), meets: flag('--meets'),
    override: one('--override'), alternative: one('--alternative'),
    proposal: proposal === undefined ? undefined : Number(proposal),
  }
  let done
  updateJson(file, emptyBoard(), current => {
    done = decide(normalizeBoard(current), {
      person: proven,
      command, ids: positional, words: positional.slice(1), goal: positional[0],
      goals: all('--goal'), reason: one('--reason'), risk: riskValue, tree: one('--tree'),
      who: actor(root, command, proven), extra,
      place: command === 'pushed' ? placeAt(root) : undefined, at: new Date().toISOString(),
      onBase: tree => base !== undefined && treesOn(root, base).has(tree),
    })
    return done.board
  }, UNFENCED)
  console.log([done.text, ...deleteSide(root, done.side ?? [], base)].join('\n'))
  return 0
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`devops-chain: ${error.message}`)
    process.exitCode = 2
  }
}
