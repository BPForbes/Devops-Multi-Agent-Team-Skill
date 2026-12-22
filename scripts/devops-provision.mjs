// What `setup` does after the files are in place: map the code, make the
// standing teams and their boards, record their budgets and name the tools
// that are missing. Each step is safe to run again; a failed one ends the run.
import fs from 'node:fs'
import path from 'node:path'
import { mindMapStatus, buildMindMap } from './devops-mindmap.mjs'
import { boardChange, readBoard, teamAction, teamFile } from './devops-orchestrate.mjs'
import { installLine, packageReport } from './devops-packages.mjs'
import {
  addStanding, checkBudget, codeParts, rankedParts, setBudgets, standingCarry,
} from './devops-project.mjs'
import {
  describeStep, detectLanguages, missingTools, profileIds, resolveDest,
} from './devops-setup.mjs'
import { LEAD_ROLE, openBoard } from './devops-teams.mjs'

const done = detail => ({ status: 'done', detail })
const already = detail => ({ status: 'already', detail })
const skipped = detail => ({ status: 'skipped', detail })

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function mapStep(run) {
  const { dest, roots, dryRun } = run
  const fresh = !mindMapStatus(dest, { roots }).stale
  run.map = buildMindMap(dest, { roots, save: !dryRun }).map
  const parts = count(codeParts(run.map).length, 'part')
  if (dryRun) return done(`would map ${parts}`)
  return fresh ? already(`${parts}, rebuilt`) : done(`mapped ${parts}`)
}

const membersOf = team => team.seats.map(({ agent, job }) => ({
  agent, roles: agent === team.lead ? [LEAD_ROLE, job] : [job],
}))

/** Opens a board for each standing team that has none, so a stopped run is repaired. */
function openMissing(dest, board) {
  for (const team of Object.values(standingCarry(board))) {
    if (fs.existsSync(teamFile(dest, team.team))) continue
    const opened = openBoard({ team: team.team, members: membersOf(team) })
    if (!opened.ok) throw new Error(`${team.team}: ${opened.reason}`)
    teamAction(dest, team.team, current => ({ board: current ?? opened.board }))
  }
}

const hasSprint = board => Object.keys(board.sprints).length > 0

/** The words naming the parts that no standing team covers, or nothing. */
function partsLeft({ map, board }) {
  const teams = standingCarry(board)
  const left = rankedParts(map).filter(part => teams[part] === undefined)
  return left.length === 0 ? '' : `; no team yet for ${left.join(', ')}`
}

function teamsStep(run) {
  const { dest, dryRun } = run
  const board = readBoard(dest)
  if (hasSprint(board)) return skipped('the project already has a sprint')
  const parts = codeParts(run.map)
  const planned = addStanding(board, { parts })
  run.board = planned.board
  if (dryRun) return done(`would make ${count(planned.added.length, 'team')}${partsLeft(run)}`)
  const { added } = boardChange(dest, current => addStanding(current, { parts }))
  run.board = readBoard(dest)
  openMissing(dest, run.board)
  const left = partsLeft(run)
  if (added.length === 0) return already(left === '' ? 'every part has its team' : `kept${left}`)
  return done(`made ${count(added.length, 'team')}: ${added.join(', ')}${left}`)
}

/** What the recorded budgets come to, in words. */
function budgetWords({ perSeat, teams }) {
  const points = Object.values(teams).reduce((a, b) => a + b, 0)
  if (points === 0) return `at most ${perSeat} points a seat a sprint`
  return `${Math.round(points * 10) / 10} points a sprint`
}

/** A ceiling given is recorded whether or not a sprint exists; else a sprint leaves it be. */
function budgetsStep(run) {
  const { dest, dryRun, budget } = run
  const board = run.board ?? readBoard(dest)
  if (budget === undefined && hasSprint(board)) {
    return skipped('the project already has a sprint; --budget N sets the ceiling')
  }
  const next = setBudgets(board, { perSeat: budget })
  const total = budgetWords(next.project.budgets)
  if (dryRun) return done(`would give ${total}`)
  if (JSON.stringify(board.project?.budgets) === JSON.stringify(next.project.budgets)) {
    return already(total)
  }
  boardChange(dest, current => ({ board: setBudgets(current, { perSeat: budget }) }))
  return done(total)
}

/** The languages in use that a kept profile does not list. */
function unlisted(dest, languages) {
  if (!fs.existsSync(path.join(dest, '.devops', 'project.md'))) return []
  const listed = new Set(profileIds(dest))
  return languages.filter(id => !listed.has(id))
}

function toolsStep({ dest, languages, check }) {
  const tools = missingTools(dest, { check, also: languages })
    .map(row => `${row.id}: ${row.install[0] ?? row.reason}`)
  const required = packageReport(dest).required.missing
    .map(id => `${id}: ${installLine(id) ?? 'install it'}`)
  const missing = [...tools, ...required]
  const absent = unlisted(dest, languages)
  const note = absent.length === 0 ? '' : `; not in .devops/project.md: ${absent.join(', ')}`
  return done(`${missing.length === 0 ? 'none missing' : `missing ${missing.join('; ')}`}${note}`)
}

const STEPS = Object.freeze({
  map: mapStep, teams: teamsStep, budgets: budgetsStep, tools: toolsStep,
})

/** Runs each step in turn and stops at the first that fails. */
export function provision(destInput, options = {}) {
  const { budget, dryRun = false, roots, check } = options
  checkBudget(budget)
  const dest = resolveDest(destInput, roots)
  const languages = options.languages ?? detectLanguages(dest).map(found => found.id)
  const run = { dest, roots, dryRun, budget, check, languages }
  const steps = []
  for (const [step, work] of Object.entries(STEPS)) {
    try {
      steps.push({ step, ...work(run) })
    } catch (error) {
      steps.push({ step, status: 'failed', detail: error.message })
      break
    }
  }
  return { dest: run.dest, dryRun, steps }
}

/** One line a step, for the terminal and the chat. */
export const describeProvision = report => report.steps.map(describeStep).join('\n')
