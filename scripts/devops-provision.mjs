// What `setup` does after the files are in place: map the code, make the
// standing teams and their boards, record their budgets and name the tools
// that are missing. Each step is safe to run again; a failed one ends the run.
import fs from 'node:fs'
import { mindMapStatus, buildMindMap } from './devops-mindmap.mjs'
import { boardChange, readBoard, teamAction, teamFile } from './devops-orchestrate.mjs'
import { installLine, packageReport } from './devops-packages.mjs'
import {
  addStanding, checkBudget, codeParts, setBudgets, standingCarry,
} from './devops-project.mjs'
import { describeStep, missingTools, resolveDest } from './devops-setup.mjs'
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

function teamsStep(run) {
  const { dest, dryRun } = run
  const board = readBoard(dest)
  if (hasSprint(board)) return skipped('the project already has a sprint')
  const parts = codeParts(run.map)
  const planned = addStanding(board, { parts })
  run.board = planned.board
  if (dryRun) return done(`would make ${count(planned.added.length, 'team')}`)
  const { added } = boardChange(dest, current => addStanding(current, { parts }))
  run.board = readBoard(dest)
  openMissing(dest, run.board)
  if (added.length === 0) return already('every part has its team')
  return done(`made ${count(added.length, 'team')}: ${added.join(', ')}`)
}

function budgetsStep(run) {
  const { dest, dryRun, budget } = run
  if (run.board === undefined) return skipped('no standing teams')
  const next = setBudgets(run.board, { perSeat: budget })
  const points = Object.values(next.project.budgets.teams).reduce((a, b) => a + b, 0)
  const total = `${Math.round(points * 10) / 10} points a sprint`
  if (dryRun) return done(`would give ${total}`)
  const same = JSON.stringify(run.board.project.budgets) === JSON.stringify(next.project.budgets)
  if (same) return already(total)
  boardChange(dest, current => ({ board: setBudgets(current, { perSeat: budget }) }))
  return done(total)
}

function toolsStep({ dest }) {
  const languages = missingTools(dest).map(row => `${row.id}: ${row.install[0] ?? row.reason}`)
  const required = packageReport(dest).required.missing
    .map(id => `${id}: ${installLine(id) ?? 'install it'}`)
  const missing = [...languages, ...required]
  return done(missing.length === 0 ? 'none missing' : `missing ${missing.join('; ')}`)
}

const STEPS = Object.freeze({
  map: mapStep, teams: teamsStep, budgets: budgetsStep, tools: toolsStep,
})

/** Runs each step in turn and stops at the first that fails. */
export function provision(destInput, { budget, dryRun = false, roots } = {}) {
  checkBudget(budget)
  const run = { dest: resolveDest(destInput, roots), roots, dryRun, budget }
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
