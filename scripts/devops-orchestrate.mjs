import fs from 'node:fs'
import path from 'node:path'

import {
  AUTOPILOT_FILE, allocateAutopilot, draftAutopilot, measureTask, remeasureAutopilot,
  steerAutopilot, teamPlan,
} from './devops-autopilot.mjs'
import {
  BOARD_FILE, OPEN_WORK_STATES, createSprint, emptyBoard, isFired, mintId, normalizeBoard,
  successorOf,
} from './devops-board.mjs'
import {
  CLOCK_CONFIG, CLOCK_FILE, JOINT, advance, clockView, closeItem, dueMeetings,
  earlyHoldRefusal, initialClock, itemView, join, leave, markHeld, meetingsOf, touch,
  normalizeClock, positionOf, report, setTurn, takesSeat, ticksForPoints, waive,
} from './devops-clock.mjs'
import { meetingBrief, weighBlockers } from './devops-brief.mjs'
import {
  budgetAdvice, capacitySeats, closedItems, isFinal, rangeMultipliers, stampActual,
} from './math-engine/index.mjs'
import { ACTIVITY_WORDS, GATE_REFUSE_WORDS } from './devops-meeting-gate.mjs'
import { budgetOf, reassignWork, setBudget, storeEstimate } from './devops-budget.mjs'
import { EFFORT_FILE } from './devops-effort.mjs'
import {
  CATALOG_FILE, catalogEnvelope, emptyLedger, entryFor, grant, sliceFor,
} from './devops-catalog.mjs'
import { writeDashboard } from './devops-dashboard.mjs'
import { batchItems, messagePolicy, MESSAGES_FILE } from './devops-messages.mjs'
import {
  LOOP_FILE, MAX_REPLANS, addReport, clientDecision, nextStep, pauseLoop, publicationReady,
  recordAllocation, redChecks, limitsOf, setLimits, signReport, sprintReport, stallStep,
  startLoop,
} from './devops-loop.mjs'
import {
  ensurePublication, publicationOf, pushScopeOf, setPublication, setPushScope, treeOf,
} from './devops-publication.mjs'
import {
  approveChain, chainGate, denyChain, signChain,
} from './devops-signatures.mjs'
import {
  addDocument, documentsView, passDocuments, requestDocuments,
} from './devops-documents.mjs'
import { closeFor, closureView, setClosure } from './devops-closure.mjs'
import { fireSeat, pendingFirings, takeFirings } from './devops-fire.mjs'
import { headsMissing, mainTrees, presenceStep, openUnblockedWork } from './devops-presence.mjs'
import { liveMoves, moveLine, recallLent, settleLends } from './devops-lend.mjs'
import { loopProgress } from './devops-progress.mjs'
import { unobservedHolders } from './devops-staffing.mjs'
import { concernsOf, setConcern } from './devops-concerns.mjs'
import { addWaiver } from './devops-gates.mjs'
import {
  dutyPlan, dutyView, idleSeats, lendIdle, lendSigner, mayJudge, mayJudgeAllowed,
  outsideRefusal, roleBalance, withFallback,
} from './devops-duty.mjs'
import { isAgentId, isGoalId } from './devops-ids.mjs'
import { buildMindMap, loadSaved, mindMapStatus } from './devops-mindmap.mjs'
import { researchReaders } from './devops-blocker-readers.mjs'
import {
  baAdvice, leadAdvice, recordAdvice, requestConsult,
} from './devops-advice.mjs'
import { consultStep, loadAdvisor } from './devops-advisor-config.mjs'
import { retryLimit } from './devops-config.mjs'
import { PASSING_FILE, emptyPassing, retryPass, sendPass } from './devops-passing.mjs'
import { RETRIES_FILE, clearRetries, countRetry, emptyRetries } from './devops-retries.mjs'
import {
  nextSolution, recordTry, researchBlocker, startTry, storeResearch,
} from './devops-blocker-research.mjs'
import { guard, needsPerson } from './devops-permissions.mjs'
import { analystFor, leadOf } from './devops-roster.mjs'
import { agendaOf, candidatesFor, commentOn, logHours } from './devops-scrum.mjs'
import { checkCheckpoint, committedWork, seatMove } from './devops-seat-move.mjs'
import { missingTools } from './devops-setup.mjs'
import { clientAnswersIdea } from './devops-ideas.mjs'
import { clientAnswersMessage } from './devops-client-route.mjs'
import { knownSeats } from './devops-seats.mjs'
import { statusOf } from './devops-status.mjs'
import {
  continuesEachSprint, sprintAsksAllowed, setStrictness, strictnessOf, strictnessView,
} from './devops-strictness.mjs'
import { TOKEN_FLAG, personProof, requireProof } from './devops-token.mjs'
import { whoami } from './devops-whoami.mjs'
import {
  need, now, projectPath, readJson, updateJson, UNFENCED, withLock, writeAtomic,
} from './devops-store.mjs'
import {
  decideOutcome, outcomeOf, readLog, recordLog, stuckCallers,
} from './devops-log.mjs'
import {
  BLOCKERS_FILE, blockersFor, clearBlocker, emptyBlockers, noteBlocker, openBlockerOn,
  teamBlockers,
  answerParked, markClientConcern, pairBlocker, parkBlocker, passBlocker, raisedOnGoal,
  raiseBlockers, sameDayRaise, seatsOn,
} from './devops-blockers.mjs'
import { askCount, askSprint } from './devops-client-asks.mjs'
import {
  PACKAGE_REQUESTS_FILE, clientOverride, emptyRequests, installPlan, installResult, leadDecision,
  pendingInstalls, requestPackage, scanPackage,
} from './devops-package-requests.mjs'
import { loadPackages } from './devops-packages.mjs'
import { migrateScriptsModule } from './devops-research.mjs'
import {
  bookingScope, dueFor, leadSeatsOf, memberSeatsOf, scheduleOf, showRow,
} from './devops-schedule-load.mjs'
import { keptWhileUnchanged } from './devops-schedule-cache.mjs'
import {
  bookMeeting, holdBooked, notesFor, recordForward, recordSkip,
} from './devops-schedule.mjs'
import { readMemberRows, readMembers, TEAM_DIR } from './devops-teams.mjs'
import {
  addVisionNote, answerDeadlock, escalateGoal, forwardDeadlock, openDeadlocks, raiseDeadlock,
  resolveDeadlock, reworkLimitOf, stalledGoals, teamOfGoal,
} from './devops-vision.mjs'
import { argOf, isMain } from './devops-main.mjs'
import { fenceFields } from './devops-untrusted.mjs'

export const mintFresh = prefix => mintId(prefix, {})

/** The file `rel` in the project at `dest`, refusing symbolic links. */
const fileOf = (dest, rel) => projectPath(dest, rel)

/** The parsed state file `rel`, or `fallback` before it exists. */
export function readState(dest, rel, fallback) {
  return readJson(fileOf(dest, rel), fallback)
}

/** One change to a state file under its lock. The dashboard is the caller's to refresh. */
function changeFile(dest, rel, fallback, change) {
  let result
  updateJson(fileOf(dest, rel), fallback, current => {
    const { value, ...rest } = change(current)
    result = rest
    return value
  }, UNFENCED)
  return result
}

/** One change to a state file under its lock, then the dashboard is rewritten. */
export function stateChange(dest, rel, fallback, change) {
  const result = changeFile(dest, rel, fallback, change)
  writeDashboard(dest)
  return result
}

export const readBoard = dest => normalizeBoard(readState(dest, BOARD_FILE, emptyBoard()))
/** The checkout the publication words read: `input.repo` when given. */
function repoOf(dest, input) {
  if (input.repo === undefined) return dest
  const real = realOrRefuse(input.repo)
  const inside = path.relative(realOrRefuse(dest), real)
  need(inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside),
    `--repo ${input.repo} is outside the project`)
  return real
}

/** The folder with every symlink resolved; a folder that cannot be resolved is refused. */
function realOrRefuse(dir) {
  try {
    return fs.realpathSync(path.resolve(dir))
  } catch {
    throw new Error(`${dir} cannot be resolved to a folder`)
  }
}

/** The tree HEAD points at, or undefined outside a repository. */
const treeNow = repo => {
  try {
    return treeOf(repo)
  } catch {
    return undefined
  }
}

/** The tree a publication word stands for: a given tree (the gate's read), else the checkout's HEAD. */
function publicationTree(dest, input, { given = false } = {}) {
  if (given && input.tree !== undefined) {
    need(/^[0-9a-f]{40}$/.test(input.tree), `--tree ${input.tree} is not a tree hash`)
    return input.tree
  }
  return treeOf(repoOf(dest, input))
}
export const boardChange = (dest, change) => stateChange(
  dest, BOARD_FILE, emptyBoard(), current => {
    const prior = sprintsBefore(current)
    const { board, ...rest } = change(normalizeBoard(current))
    stampSprints(dest, prior, board)
    return { value: board, ...rest }
  },
)

/**
 * Opens a sprint on the board. After the loop has started, the new sprint is
 * recorded on the loop so `loop_status.team` describes it (`teamPlan` reads
 * `loop.sprints.at(-1)`). Reuses `recordAllocation`; the loop file format stays.
 */
export function openSprint(dest, { name, weeks }) {
  const loop = readLoop(dest)
  const previous = loop?.sprints?.at(-1)
  const made = boardChange(dest, board => {
    const opened = createSprint(board, { name, weeks, at: now() })
    if (previous !== undefined && opened.board.allocations?.[previous] !== undefined
        && opened.board.allocations[opened.id] === undefined) {
      opened.board.allocations[opened.id] = structuredClone(opened.board.allocations[previous])
    }
    return opened
  })
  if (loop !== undefined && loop.state !== 'satisfied') {
    loopChange(dest, current => ({
      loop: recordAllocation(current, {
        sprint: made.id,
        carry: current.carry ?? {},
        scopes: {},
        deferred: current.deferred ?? [],
      }),
    }))
  }
  return { id: made.id }
}
export const readClock = dest => normalizeClock(readState(dest, CLOCK_FILE, initialClock()))
const clockChange = (dest, change) => stateChange(dest, CLOCK_FILE, initialClock(),
  current => change(normalizeClock(current)))
const storedClock = dest => {
  const stored = readState(dest, CLOCK_FILE, undefined)
  return stored === undefined ? undefined : normalizeClock(stored)
}

/** What a board change compares against: the allocated sprints and each sprint's status. */
const sprintsBefore = current => ({
  allocated: new Set(Object.keys(current?.allocations ?? {})),
  status: Object.fromEntries(Object.entries(current?.sprints ?? {})
    .map(([id, s]) => [id, s.status])),
})

/**
 * Binds the sprints a board change allocated or closed to virtual sprints. An
 * allocation belongs to the current virtual sprint at its first tick, else the
 * next, so a team allocated mid-sprint is not handed meetings already past. A
 * sprint closed now keeps its calendar until the clock leaves this virtual
 * sprint, so its held retro still passes. No clock file, no binding.
 */
function stampSprints(dest, prior, board) {
  const rows = Object.entries(board.sprints ?? {})
  const fresh = rows.filter(([id]) => !prior.allocated.has(id) && board.allocations?.[id])
  const closed = rows.filter(([id, s]) => s.status === 'closed' && prior.status[id] !== 'closed')
  const clock = fresh.length + closed.length > 0 ? storedClock(dest) : undefined
  if (clock === undefined) return
  const p = positionOf(clock.now)
  const first = p.day === 1 && p.tick === 1
  for (const [, row] of fresh) row.clock_sprint = first ? p.sprint : p.sprint + 1
  for (const [, row] of closed) row.clock_closed = p.sprint
}

/**
 * The teams the clock holds meetings for in virtual sprint `virtual`: every
 * allocated team of a sprint bound to this virtual sprint or an earlier one
 * (a sprint with no binding counts as now) that is open, or that closed in
 * this virtual sprint.
 */
export function clockTeams(board, virtual) {
  const live = Object.entries(board.sprints ?? {}).filter(([, s]) =>
    (s.status !== 'closed' || s.clock_closed === virtual) && (s.clock_sprint ?? virtual) <= virtual)
  const teams = live.flatMap(([id]) => (board.allocations?.[id]?.teams ?? []).map(t => t.team))
  return [...new Set(teams)].sort()
}

/** The seats with open work: the clock waits for each to finish the current tick. */
export function workingSeats(board) {
  const seats = Object.values(board.assignments ?? {})
    .filter(row => OPEN_WORK_STATES.has(row.state) && !isFired(board, row.agent))
    .map(row => row.agent)
  return [...new Set(seats)].sort()
}

/** The board's work at a rollover: the rows still open, and the ids closed. */
function boardWork(board) {
  const rows = Object.entries(board.assignments ?? {})
  return {
    open: rows.filter(([, row]) => OPEN_WORK_STATES.has(row.state))
      .map(([work, row]) => ({ work, seat: row.agent })),
    closed: rows.filter(([, row]) => row.state === 'done' || row.state === 'released')
      .map(([work]) => work),
  }
}

/**
 * The board, the clock's teams now and the working seats; `teamsOf` gives the
 * teams of any virtual sprint, for an advance that crosses a rollover.
 * `leads()` reads the team files for the seats a leads-only meeting takes;
 * `seating()` adds the `members` each team's other meetings take.
 */
const clockScope = dest => {
  const board = readBoard(dest)
  const virtual = positionOf(readClock(dest).now).sprint
  const teamsOf = sprint => clockTeams(board, sprint)
  const teams = teamsOf(virtual)
  const rowsOf = team => readMemberRows(teamFile(dest, team))
  const leads = () => leadSeatsOf(board, teams, { rowsOf })
  const seating = () => {
    const taken = { seats: knownSeats(dest, board).seats, leads: leads() }
    return { leads: taken.leads, members: memberSeatsOf(board, teams, taken) }
  }
  return { board, teams, teamsOf, working: workingSeats(board), leads, seating }
}

/** A booking's subject is one goal or one work item on the board. */
function checkSubject(board, { goal, work }) {
  need((goal === undefined) !== (work === undefined),
    'a booking is about one goal or one work item')
  if (goal !== undefined) {
    need(board.goals?.[goal] !== undefined, `goal is not on the board: ${goal}`)
  }
  if (work !== undefined) {
    need(board.assignments?.[work] !== undefined, `work is not on the board: ${work}`)
  }
}

/** The booking a schedule-book input describes. */
const bookingOf = input => ({
  kind: input.kind, day: input.day, tick: input.tick, ticks: input.ticks, users: input.users,
  helpers: input.helpers,
  teams: [input.team, ...(input.with ?? []).filter(team => team !== input.team)],
  subject: input.goal === undefined ? { work: input.work } : { goal: input.goal },
})

/** The schedule rows of `state` for the clock's teams now: who attends, who forwards. */
function scheduleRows(dest, state) {
  const { board, teams } = clockScope(dest)
  const rowsOf = team => readMemberRows(teamFile(dest, team))
  return scheduleOf(state, { board, teams, rowsOf })
}

/**
 * What schedule-due looks up: the clock and its schedule rows, the same
 * objects until a state file they came from changes (S-08), so the rows'
 * index is reused too.
 */
export const dueState = dest => keptWhileUnchanged(dest, rel => fileOf(dest, rel), read => {
  const board = normalizeBoard(read(BOARD_FILE) ?? emptyBoard())
  const clock = normalizeClock(read(CLOCK_FILE) ?? initialClock())
  const teams = clockTeams(board, positionOf(clock.now).sprint)
  const rowsOf = team => read(teamRel(team))?.members
  return { clock, rows: scheduleOf(clock, { board, teams, rowsOf }), notes: new Map() }
})

/** The notes forwarded to `seat`, found once per seat for one due state. */
function keptNotes({ clock, rows, notes }, seat) {
  if (!notes.has(seat)) notes.set(seat, notesFor(clock, rows, seat))
  return notes.get(seat)
}

/** The open board sprint `team` is allocated to (any open one for the joint review). */
function boardSprintOf(board, team) {
  const open = Object.entries(board.allocations ?? {})
    .filter(([id]) => board.sprints?.[id] !== undefined && board.sprints[id].status !== 'closed')
  const mine = open.find(([, a]) => team === JOINT || a.teams.some(t => t.team === team))
  return mine?.[0]
}

/** The items of concern a due meeting takes up (agendaOf), for its board sprint. */
function itemsOf(board, m) {
  const sprint = boardSprintOf(board, m.team)
  return sprint === undefined ? {} : agendaOf(board, { kind: m.kind, sprint, team: m.team })
}

/** The clock as clock_status shows it; `started` is false until a clock file exists. */
export function clockNow(dest) {
  const { board, teams, working } = clockScope(dest)
  const state = readClock(dest)
  const view = clockView(state, { teams, working })
  const rows = new Map(scheduleRows(dest, state).map(row => [row.id, showRow(row)]))
  const withUsers = list => list.map(m => ({ ...m, ...rows.get(m.id) }))
  const due = withUsers(view.due).map(m => ({ ...m, items: itemsOf(board, m) }))
  return {
    ...view, due, next: withUsers(view.next),
    started: storedClock(dest) !== undefined,
  }
}

/**
 * Marks `seat` active on the clock (S-23). Written only when the clock was
 * started here and the mark would move; the dashboard is left alone.
 */
export function clockTouch(dest, seat) {
  const stored = storedClock(dest)
  if (stored === undefined) return
  if (touch(stored, seat).agents[seat].active === stored.agents[seat]?.active) return
  changeFile(dest, CLOCK_FILE, initialClock(),
    current => ({ value: touch(normalizeClock(current), seat) }))
}

/** Records a seat's turn opening or closing (see setTurn), once a clock exists. */
export function clockTurn(dest, seat, turn) {
  if (storedClock(dest) === undefined) return
  clockChange(dest, current => ({ value: setTurn(current, seat, turn) }))
}

/**
 * Marks a seat active after a word that shows it is not idle. Only a seat
 * hash is marked, and the mark never fails the word it follows: the word's
 * own change is already written.
 */
function markActive(dest, caller) {
  if (!isAgentId(caller)) return
  try {
    clockTouch(dest, caller)
  } catch {
    // A clock that cannot take the mark leaves the word's result as it is.
  }
}

/**
 * Copies a closed clock item's actual ticks onto its work row (S-20). The
 * clock is read first and the board written after, so the two locks are
 * never held together. Safe to repeat: the first final close wins. Nothing
 * happens with no clock file or while the item is open.
 */
export function stampClosedWork(dest, work) {
  const clock = storedClock(dest)
  const item = clock?.items?.[work]
  if (item?.end === undefined) return
  if (isFinal(readBoard(dest).assignments?.[work]?.actual)) return
  boardChange(dest, board => {
    const goal = board.assignments?.[work]?.goal
    const goalSpans = Object.entries(clock.items)
      .filter(([id]) => board.assignments?.[id]?.goal === goal)
      .flatMap(([, other]) => other.spans ?? [])
    const view = { ...itemView(work, item), spans: item.spans }
    return { board: stampActual(board, { work, item: view, goalSpans }) }
  })
}

/**
 * S-20: completing work closes its clock item too, when it has recorded ticks,
 * then stamps the row. No clock file or no ticks: nothing is recorded.
 */
export function closeCompletedWork(dest, work) {
  if (storedClock(dest)?.items?.[work] !== undefined) {
    clockChange(dest, current => ({ value: closeItem(current, work) }))
  }
  stampClosedWork(dest, work)
}

/**
 * The refusal for new work while a clock meeting is due that takes `seat`
 * (a coder is not held by a leads-only capacity meeting, nor any seat by
 * another team's meeting; with no seat every due meeting counts). Undefined
 * when the clock was never started here (no clock file) or nothing is due.
 */
export function clockMeetingRefusal(dest, seat) {
  const stored = storedClock(dest)
  if (stored === undefined) return undefined
  const { teams, seating } = clockScope(dest)
  const { leads, members } = seating()
  const due = dueMeetings(stored, teams).filter(m => takesSeat(m, seat, leads, members))
  if (due.length === 0) return undefined
  return `a meeting is due (${due.map(m => m.id).join(', ')}): the team lead holds it with `
    + 'meeting_hold, or the person waives it with /devops clock-waive due REASON'
}

/**
 * The stored clock, or undefined when there is none or it cannot be read: the
 * clock step after a hold then fails on it and marks nothing.
 */
function readableClock(dest) {
  try {
    return storedClock(dest)
  } catch {
    return undefined
  }
}

/** The virtual day (from 0) the clock is in; undefined without a clock. */
export function virtualDayOf(dest) {
  const clock = readableClock(dest)
  return clock === undefined ? undefined : Math.floor(clock.now / CLOCK_CONFIG.ticksPerDay)
}

/**
 * S-09: why meeting_hold may not hold this board meeting yet (earlyHoldRefusal);
 * undefined when it may. A retry is judged by the attendees already on record.
 */
export function clockHoldRefusal(dest, meetingId, attendees) {
  const clock = readableClock(dest)
  if (clock === undefined) return undefined
  const { board, teams, working, seating } = clockScope(dest)
  const meeting = board.meetings?.[meetingId]
  if (meeting === undefined) return undefined
  return earlyHoldRefusal(clock, {
    teams, working, ...seating(), board: meetingId, kind: meeting.kind, team: meeting.team,
    on: meeting.virtual_day, attendees: meeting.state === 'held' ? meeting.attendees : attendees,
  })
}

/**
 * Marks the clock's meeting for a board meeting the lead just held; undefined
 * when none matched or the project has no clock file (none is created here).
 * A sprint its final retro just closed still counts (clockTeams), and marking
 * twice for one board meeting marks nothing new, so a retry is safe. The
 * clock stores the attendees by hash, only those on the roster (team files,
 * leads and the BA); a typed stranger is dropped.
 */
export function clockMeetingHeld(dest, meetingId) {
  if (storedClock(dest) === undefined) return undefined
  const { board, teams, leads } = clockScope(dest)
  const meeting = board.meetings?.[meetingId]
  if (meeting === undefined || meeting.state !== 'held') return undefined
  const roster = new Set([...knownSeats(dest, board).seats.map(seat => seat.agent),
    ...[...leads().values()].flatMap(seats => [...seats])])
  const attended = (meeting.attendees ?? [])
    .filter(seat => roster.has(seat) || seat === meeting.lead)
  return clockChange(dest, current => {
    const out = markHeld(current, {
      teams, kind: meeting.kind, team: meeting.team, by: meeting.lead, at: now(),
      board: meetingId, attended: meeting.attendees === undefined ? undefined : attended,
      on: meeting.virtual_day,
    })
    return { value: out.state, meeting: out.meeting }
  }).meeting
}

/**
 * The reason the team waits for the person, which holds the shared clock: the
 * loop is paused, or a deadlock is with the client. Undefined when nothing waits.
 */
export function personPause(dest) {
  const loop = readLoop(dest)
  const paused = loop?.state === 'running' && loop.pause != null
  if (paused) return `the loop is paused (${loop.pause.reason})`
  const asked = Object.values(readBoard(dest).deadlocks ?? {})
    .filter(d => d.state === 'with_client')
  return asked.length > 0 ? `${asked.length} deadlock question(s) for the client` : undefined
}

/** S-58: the client questions counted this sprint, against the limit. */
function clientAsks(dest) {
  const blockers = readState(dest, BLOCKERS_FILE, emptyBlockers())
  const records = { blockers, board: readBoard(dest), loop: readLoop(dest) }
  return askCount(records, sprintAsksAllowed(dest))
}

/** The brief note for a meeting the clock just marked held. */
export function meetingNote(dest, meetingId) {
  const meeting = readBoard(dest).meetings?.[meetingId]
  if (meeting === undefined) return undefined
  const team = meeting.team ? ` (${meeting.team})` : ''
  return `Meeting held: ${meeting.kind}${team}; ${clockNow(dest).text}.`
}

/** The working ticks a clock report names: `ticks`, or `points` at 8 ticks a point. */
function reportTicks(input) {
  if (input.points === undefined) return input.ticks ?? 0
  const ticks = ticksForPoints(input.points)
  need(Number.isInteger(ticks), `points convert at ${CLOCK_CONFIG.ticksPerPoint} ticks a point; `
    + 'give a multiple of 0.125')
  return ticks
}

export const readLedger = dest => readState(dest, CATALOG_FILE, emptyLedger())
export const readLoop = dest => readState(dest, LOOP_FILE, undefined)
export const readDraft = dest => readState(dest, AUTOPILOT_FILE, undefined)
export const readMessagePolicy = dest => messagePolicy(readState(dest, MESSAGES_FILE, {}))

export const loopChange = (dest, change) => stateChange(dest, LOOP_FILE, null, current => {
  const { loop, ...rest } = change(current)
  return { value: loop, ...rest }
})
export const draftChange = (dest, change) => stateChange(dest, AUTOPILOT_FILE, null, current => {
  const { draft, ...rest } = change(current)
  return { value: draft, ...rest }
})
export const ledgerChange = (dest, change) => stateChange(
  dest, CATALOG_FILE, emptyLedger(), current => {
    const tick = (current.tick ?? 0) + 1
    const { ledger, ...rest } = change(current, tick)
    return { value: { ...ledger, tick }, ...rest }
  },
)

/** A team's own board file. */
export const teamFile = (dest, team) => fileOf(dest, teamRel(team))

/** A team file's path inside the project. */
function teamRel(team) {
  need(/^team-[0-9a-f]{6}$/.test(team ?? ''), 'team must look like team-<hex>')
  return path.join(TEAM_DIR, `${team}.json`)
}

/** One team-board change: `change` returns { board, error }; an error is thrown. */
export function teamAction(dest, team, change) {
  let result
  updateJson(teamFile(dest, team), null, current => {
    const { board, ...rest } = change(current)
    result = rest
    return board
  }, UNFENCED)
  if (result.error !== undefined) throw new Error(result.error)
  return result
}

/** The project's mind map: the saved one, or one built now when none is saved. */
export function currentMap(dest, roots) {
  return loadSaved(dest) ?? buildMindMap(dest, { roots }).map
}

/** Whether the saved mind map is missing or behind the files: the draft and allocate gate. */
const mapStaleAt = (dest, roots) => mindMapStatus(dest, { roots }).stale

export const goalOf = (board, goal) => ({ id: goal, title: board.goals[goal]?.title ?? goal })

export function workRow(dest, work) {
  const row = readBoard(dest).assignments[work]
  if (row === undefined) throw new Error(`unknown work: ${work}`)
  return row
}

/** The files of a slice's modules, each with its hash in the map. */
export function filesWithHashes(map, slice) {
  return slice.entries
    .filter(entry => entry.detail === 'full')
    .flatMap(entry => (map.modules[entry.module]?.files ?? []).map(rel => ({
      path: rel, hash: map.files[rel]?.hash ?? null, module: entry.module,
    })))
}

/** Puts one catalog (batched as the setting says) in the seat's inbox; records what it holds. */
export function deliver(dest, roots, { work, row, slice }) {
  const goal = goalOf(readBoard(dest), row.goal)
  const policy = readMessagePolicy(dest)
  const files = filesWithHashes(currentMap(dest, roots), slice)
  return ledgerChange(dest, (ledger, tick) => {
    const envelopes = batchItems(slice.entries, policy).map(({ items, batch }) => catalogEnvelope({
      id: mintFresh('catalog'), tick, work, agent: row.agent, goal,
      slice: { ...slice, entries: items }, batch,
    }))
    let next = ledger
    for (const envelope of envelopes) {
      next = grant(next, { agent: row.agent, work, envelope, at: now() })
    }
    next = { ...next, works: { ...next.works, [work]: { ...next.works[work], files } } }
    return {
      ledger: next,
      catalog: envelopes.map(envelope => envelope.id),
      messages: envelopes.length,
      modules: slice.entries.map(entry => entry.module),
      files: files.length,
      unknown: slice.unknown,
    }
  })
}

/** Delivers each piece of allocated work its catalog from the mind map. */
export function deliverAllocated(dest, roots, given) {
  const map = currentMap(dest, roots)
  return given.map(({ work, scope }) => {
    const row = workRow(dest, work)
    const slice = sliceFor(map, { job: row.job, scope })
    return { work, ...deliver(dest, roots, { work, row, slice }) }
  })
}

/** Gives a seat one more module for its work, as a catalog of that module alone. */
export function deliverModule(dest, roots, { work, module }) {
  const row = workRow(dest, work)
  const entry = entryFor(currentMap(dest, roots), module, row.job, 0)
  return deliver(dest, roots, { work, row, slice: { job: row.job, unknown: [], entries: [entry] } })
}

/** The Business Analyst of the loop, or of the draft before it. */
/** The loop's Business Analyst, or the seat that replaced it once it was fired. */
export const analystOf = dest => {
  const ba = readLoop(dest)?.ba ?? readDraft(dest)?.ba
  return ba === undefined ? undefined : successorOf(readBoard(dest), ba)
}

/**
 * The seats a capacity meeting counts, read from the team files (knownSeats,
 * the only source of coder seats before planning): its team's seats with the
 * lead marked and the BA left out. Undefined for any other meeting.
 */
export function capacitySeatsFor(dest, meetingId) {
  const board = readBoard(dest)
  const meeting = board.meetings?.[meetingId]
  if (meeting?.kind !== 'capacity') return undefined
  return teamCapacitySeats(dest, board, meeting.team)
}

/** The seats `team`'s capacity counts, read from the team files; its lead is always one. */
function teamCapacitySeats(dest, board, team) {
  const ba = analystFor(board, team, { loopBa: analystOf(dest) })
  const lead = leadOf(board, team)
  const { seats } = knownSeats(dest, board)
  const counted = capacitySeats(seats, { team, lead, ba })
  return counted.some(seat => seat.agent === lead)
    ? counted : [{ agent: lead, role: 'lead' }, ...counted]
}

/** The brief kinds that read the team's seats: capacity, and daily for its fallback. */
const SEATED_BRIEFS = new Set(['capacity', 'daily'])

/**
 * The meeting a brief is for: a board meeting id, a clock meeting id (its
 * team's open sprint), or a kind and a team (the team's open sprint unless
 * one is named).
 */
function briefTarget(dest, board, { id, kind, team, sprint }) {
  const onBoard = id === undefined ? undefined : board.meetings?.[id]
  if (onBoard !== undefined) {
    return { kind: onBoard.kind, team: onBoard.team, sprint: onBoard.sprint }
  }
  const stored = id === undefined ? undefined : storedClock(dest)
  const row = stored && meetingsOf(stored, clockScope(dest).teams).find(m => m.id === id)
  need(id === undefined || row !== undefined, `unknown meeting: ${id}`)
  const where = row ?? { kind, team }
  const named = where.kind !== undefined && where.team !== undefined
  need(named, 'name a meeting id, or a kind and a team')
  const open = sprint ?? boardSprintOf(board, where.team)
  need(open !== undefined, `team ${where.team} has no open sprint`)
  return { kind: where.kind, team: where.team, sprint: open }
}

/** What a brief works with: the meeting it is for, its seats and the clock. */
/** The seat time the stop hook recorded; a damaged line is skipped. */
function effortRecords(dest) {
  const file = fileOf(dest, EFFORT_FILE)
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').split('\n').flatMap(line => {
    try {
      return [JSON.parse(line)]
    } catch {
      return []
    }
  }).filter(record => record !== null && typeof record === 'object')
}

function briefContext(dest, board, input) {
  const where = briefTarget(dest, board, input)
  const lead = SEATED_BRIEFS.has(where.kind) && leadOf(board, where.team) !== undefined
  const seats = lead ? teamCapacitySeats(dest, board, where.team) : undefined
  const clock = storedClock(dest)
  const position = clock === undefined ? undefined : positionOf(clock.now)
  const effort = where.kind === 'retro' ? effortRecords(dest) : undefined
  return { ...where, seats, position, onClock: clock?.items, effort }
}

/** The chance to finish a daily records as it is held; undefined for others. */
export function dailyChanceFor(dest, board, id) {
  if (board.meetings?.[id]?.kind !== 'daily') return undefined
  return meetingBrief(board, briefContext(dest, board, { id })).chance_to_finish
}

/** `mayJudge` bound to the seats registered on the project's team boards. */
export const judgeFor = dest => (board, id, goal, { exempt = false, team } = {}) => {
  const seats = knownSeats(dest, board).seats
  if (exempt) return mayJudgeAllowed(board, id, goal, { known: seats, team })
  return mayJudge(board, id, goal, seats)
}

/** `withFallback` bound to the seats registered on the project's team boards. */
export const fallbackFor = dest => (board, ask) =>
  withFallback(board, ask, knownSeats(dest, board).seats)

/** Refuses a new seat for a work row while that seat's own team is unfinished. */
function ownWorkFirst(dest, board, { work, agents }) {
  const row = board.assignments[work]
  const { seats: known } = knownSeats(dest, board)
  for (const seat of [agents].flat().filter(each => each !== row?.agent)) {
    const kept = outsideRefusal(board, { seat, team: row?.team, known })
    need(kept === undefined, kept)
  }
}

/** The seats with no open work and every seat, read from the board and team boards. */
function seatsNow(dest) {
  const board = readBoard(dest)
  const { seats } = knownSeats(dest, board)
  return { idle: idleSeats(board, seats), seats }
}

const STATE_FILES = { board: BOARD_FILE, clock: CLOCK_FILE, loop: LOOP_FILE }
const MTIME_SLACK_MS = 1000

/** Whether a state file was written at or after `since`; a coarse file time counts as after. */
function writtenSince(dest, rel, since) {
  const file = fileOf(dest, rel)
  if (!fs.existsSync(file)) return false
  const from = Date.parse(since)
  return Number.isNaN(from) || fs.statSync(file).mtimeMs >= from - MTIME_SLACK_MS
}

/** The state after an unclear run: the files written since it started, the clock and the tree. */
function stateSince(dest, repo, since) {
  const changed = Object.keys(STATE_FILES)
    .filter(name => writtenSince(dest, STATE_FILES[name], since))
  const { day, tick, sprint } = clockNow(dest)
  return { changed, clock: { sprint, day, tick }, tree: treeNow(repo) ?? null }
}

const CHECK_LEDGER = path.join('devops-skill', 'thoughts', 'non-final', 'check-ledger.md')

/** The checks failing now, from the monitor's ledger; none when there is no ledger. */
export function checksNow(repo) {
  const file = fileOf(repo, CHECK_LEDGER)
  return fs.existsSync(file) ? redChecks(fs.readFileSync(file, 'utf8')) : []
}

/** What the loop's next step weighs: seats, missing tools, red checks, a stop at sprint end. */
function stepContext(dest, repo = dest) {
  const continueEachSprint = continuesEachSprint(strictnessOf(repo, 'sprints'))
  return {
    ...seatsNow(dest), continueEachSprint, tools: missingTools(repo), checks: checksNow(repo),
    ...endContext(dest, repo),
  }
}

/**
 * What ending the loop needs read from state: the unblocked open work still
 * open, the teams below p_t = 1, the heads main lacks, and the tip,
 * date and `stale` flag of the local main it read (git read only, no fetch).
 */
function endContext(dest, repo) {
  if (readLoop(dest)?.state !== 'satisfied') return {}
  const { trees, ...main } = mainTrees(repo)
  const board = readBoard(dest)
  const blockers = readState(dest, BLOCKERS_FILE, emptyBlockers())
  const workOpen = openUnblockedWork(board, blockers)
  const teamsOpen = loopProgress(board).open
  return { workOpen, missingHeads: headsMissing(board, trees), teamsOpen, main }
}

function draftView(draft) {
  const { tasks, plan, ...rest } = draft
  const summary = tasks.map(({ id, title, owner, deferred, priority, measure }) => ({
    id, title, owner, deferred, priority, modules: measure.modules, risks: measure.risks,
  }))
  return { ...rest, tasks: summary, totals: plan?.totals ?? null, plan: plan ?? null }
}

/** The part of a drafted task the next draft takes as input. */
const taskInput = task => ({ ...task, scope: task.measure.scope })

function openTeamBoards(dest, boards) {
  for (const board of boards) {
    teamAction(dest, board.team, current => {
      if (current !== null) return { board: current, error: `${board.team} already has a board` }
      return { board }
    })
  }
}

/** Gives each carried team its seats for this sprint, keeping its items. */
function updateTeamMembers(dest, updates) {
  for (const { team, members } of updates) {
    teamAction(dest, team, current => ({
      board: current === null
        ? { team, members, items: [], refusals: [] }
        : { ...current, members },
    }))
  }
}

/** The firings Orchestration has not carried out; Orchestration reading them takes them. */
function takeFired(dest, input) {
  const pending = pendingFirings(readBoard(dest))
  if (input.caller !== 'orchestration' || pending.length === 0) return { pending }
  boardChange(dest, board => ({ board: takeFirings(board, now()) }))
  return { pending }
}

/** Puts the replacement in the fired seat's place on its team's board; a seat never listed is added. */
function replaceMember(dest, { seat, replacement, team, role }) {
  if (team === null || !fs.existsSync(teamFile(dest, team))) return
  teamAction(dest, team, current => {
    const members = current.members ?? []
    const listed = members.some(member => member.agent === seat)
    const next = listed ? members.map(member => (member.agent === seat
      ? { ...member, agent: replacement } : member))
      : [...members, { agent: replacement, roles: [role] }]
    return { board: { ...current, members: next } }
  })
}

/** A fired Business Analyst's replacement becomes the BA the loop and the draft name. */
function renameAnalyst(dest, { seat, replacement }) {
  const named = file => file?.ba === seat
  if (named(readLoop(dest))) loopChange(dest, loop => ({ loop: { ...loop, ba: replacement } }))
  if (named(readDraft(dest))) {
    draftChange(dest, draft => ({ draft: { ...draft, ba: replacement } }))
  }
}

const MAX_LOGGED_ERROR = 200
const boundedMessage = error => String(error.message ?? error).slice(0, MAX_LOGGED_ERROR)

/** The log's error text: a parser's quote of the input is never kept. */
const loggable = error => (error instanceof SyntaxError ? 'the input could not be parsed'
  : boundedMessage(error))

/** The publication branch, or the failure, so a git error does not stop allocation. */
function openPublication(repo, title) {
  try {
    return ensurePublication(repo, { title })
  } catch (error) {
    return { branch: null, created: false, reason: boundedMessage(error) }
  }
}

/** Writes the sprint the allocation just opened, while the loop lock is already held. */
function saveAllocation(dest, loopFile, { draft, loop, out, roots, repo, first }) {
  const publication = first ? openPublication(repo, draft.title) : undefined
  openTeamBoards(dest, out.teamBoards)
  updateTeamMembers(dest, out.teamUpdates)
  const catalogs = deliverAllocated(dest, roots, out.given)
  draftChange(dest, current => ({
    draft: { ...current, state: 'allocated', sprint: out.sprint, launch: out.launch, at: now() },
  }))
  const scopes = Object.fromEntries(out.given.map(({ goal, scope }) => [goal, scope]))
  const deferred = draft.tasks.filter(task => task.deferred).map(taskInput)
  const started = loop ?? startLoop({ ba: draft.ba, limit: draft.sprintLimit, at: now() })
  const next = recordAllocation(started, {
    sprint: out.sprint, carry: out.carry, scopes, deferred,
  })
  writeAtomic(loopFile, `${JSON.stringify(next, null, 2)}\n`)
  writeDashboard(dest)
  const { launch, overflow } = out
  const team = teamsEnabled() ? { team: teamPlanNow(dest) } : {}
  return {
    sprint: out.sprint, launch, overflow, catalogs: catalogs.length, publication, ...team,
  }
}

/** True when this session may start a team of teammates (16.33). */
export const teamsEnabled = () => process.env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS === '1'
  || process.env.DEVOPS_AGENT_TEAMS === '1'

/** Who to start for the loop's latest sprint: a team plan, or the subagent launch list. */
function teamPlanNow(dest) {
  const board = readBoard(dest)
  const { seats: known } = knownSeats(dest, board)
  return teamPlan(board, readLoop(dest), {
    known, enabled: teamsEnabled(), launch: readDraft(dest)?.launch,
  })
}

/** Moves state saved under the bare `scripts` module to the area ids and persists what changed. */
export function migrateLegacyState(dest, { loop, draft }) {
  const ledger = readLedger(dest)
  const moved = migrateScriptsModule({ ledger, loop, draft })
  const changed = (before, after) => JSON.stringify(before) !== JSON.stringify(after)
  if (changed(ledger, moved.ledger)) {
    ledgerChange(dest, current => ({ ledger: migrateScriptsModule({ ledger: current }).ledger }))
  }
  if (changed(draft, moved.draft)) draftChange(dest, () => ({ draft: moved.draft }))
  return moved
}

/** Allocates the saved draft as `by` (its Business Analyst), then records the sprint in the loop. */
function allocateDraft(dest, roots, by, repo = dest) {
  const loopFile = fileOf(dest, LOOP_FILE)
  return withLock(loopFile, () => {
    const saved = readDraft(dest)
    if (saved === undefined) throw new Error('no autopilot draft: autopilot_draft starts one')
    const moved = migrateLegacyState(dest, {
      loop: readJson(loopFile, undefined), draft: saved,
    })
    const { loop, report } = moved
    const draft = remeasureAutopilot(currentMap(dest, roots), moved.draft)
    if (draft !== moved.draft) draftChange(dest, () => ({ draft }))
    need(loop?.state !== 'satisfied', 'the client is satisfied; no new sprint is allocated')
    const versions = { node: process.versions.node, schema: '1' }
    const mapStale = mapStaleAt(dest, roots)
    const out = boardChange(dest, board => allocateAutopilot(board, draft, {
      by, at: now(), versions, carry: loop?.carry, mapStale, waivers: loop?.waivers,
    }))
    const result = saveAllocation(dest, loopFile, {
      draft, loop, out, roots, repo, first: loop === undefined,
    })
    return report.length === 0 ? result : { ...result, migrated: report }
  })
}

/** Files the report on a closed sprint into the loop, once. */
function reportSprint(dest, sprint) {
  const board = readBoard(dest)
  const loop = readLoop(dest)
  const inLoop = loop !== undefined && loop.state === 'running' && loop.sprints.includes(sprint)
  if (!inLoop || loop.reports[sprint] !== undefined) return undefined
  if (board.sprints[sprint]?.status !== 'closed') return undefined
  const report = sprintReport(board, { sprint, at: now(), checks: checksNow(dest) })
  loopChange(dest, current => ({ loop: addReport(current, report) }))
  return report
}

/** The recent-log line for each change a lending pass made, under the word that ran it. */
function logLending(dest, word, lines) {
  for (const line of lines) recordLog(dest, { word, caller: 'orchestration', ok: true, ...line })
}

/**
 * Settles finished loans, recalls seats their home team needs again and lends
 * the idle seats temporary work, in one board change. Each loan to another
 * team is a hand-off; `moves` are the subagents both teams end and start.
 */
function lendSeats(dest, { limit } = {}) {
  const out = changeFile(dest, BOARD_FILE, emptyBoard(), current => {
    const board = normalizeBoard(current)
    const { seats: known } = knownSeats(dest, board)
    const idle = idleSeats(board, known)
    const recall = recallLent(board, { at: now() })
    const { board: lent, ...done } = lendIdle(recall.board, { at: now(), known, limit })
    const { board: next, moves } = settleLends(board, lent, { at: now(), known })
    const back = recall.recalled.map(({ seat, home, goal }) => ({
      note: `seat ${seat} recalled to ${home}: it has work again (${goal})`,
    }))
    const log = [...back, ...done.log, ...moves.map(move => ({ note: moveLine(move) }))]
    return { value: next, idle, ...done, moves, log }
  })
  try {
    writeDashboard(dest)
  } catch (error) {
    return { ...out, dashboardError: error.message }
  }
  return out
}

/** Lends a seat free of `input.signer` (a goal) to its building team (16.37). */
function lendSignerTo(dest, input) {
  need(isGoalId(input.signer), `signer names a goal: ${input.signer}`)
  need(input.lend === undefined || isAgentId(input.lend), `not an agent hash: ${input.lend}`)
  const out = boardChange(dest, board => {
    const { seats: known } = knownSeats(dest, board)
    const lent = lendSigner(board, { goal: input.signer, seat: input.lend, at: now(), known })
    return { ...lent, ...settleLends(board, lent.board, { at: now(), known }) }
  })
  const note = `seat ${out.seat} lent to ${out.team} to sign ${input.signer}`
  logLending(dest, 'duty', [{ note }, ...out.moves.map(move => ({ note: moveLine(move) }))])
  const lent = { seat: out.seat, team: out.team, work: out.id, goal: input.signer }
  return { lent, moves: out.moves }
}

/** Raises the noted blockers that may not wait for the daily: a seat is free. */
export function raiseSameDay(dest) {
  const board = readBoard(dest)
  const idle = idleSeats(board, knownSeats(dest, board).seats)
  const out = blockersChange(dest, state => sameDayRaise(state, { board, idle, at: now() }))
  return out.raised.map(blocker => `raised ${blocker.id} the same day`)
}

/**
 * The seats judged live: those on a team file, the loop's BA, and the holders of plan seats
 * no team file can show (shared seats, teams with no file). Undefined when no file lists a
 * seat, and when no staffing plan is stored: only a plan has vacancies to judge.
 */
const liveSeats = (known, { board, loopBa }) => {
  if (known.length === 0 || board.staffing == null) return undefined
  const filed = new Set(known.flatMap(seat => seat.teams))
  const unseen = unobservedHolders(board, board.staffing, filed)
  return new Set([...known.map(seat => seat.agent), loopBa, ...unseen])
}

/** The file's text now, kept so a failed tick can put it back; null when absent. */
const snapshot = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null)

/** Puts every journalled file back as it was, the latest entry first. */
function restoreFiles(journal) {
  for (const { file, text } of [...journal].reverse()) {
    if (text === null) fs.rmSync(file, { force: true })
    else fs.writeFileSync(file, text)
  }
}

/** The files a fired or re-issued seat changes: its team file, the loop and the draft. */
const touchedFiles = (dest, rows) => [...new Set([
  ...rows.filter(row => row.team != null).map(row => teamFile(dest, row.team)),
  fileOf(dest, LOOP_FILE), fileOf(dest, AUTOPILOT_FILE),
])]

/**
 * Where each seat the tick fired or re-issued is written: the team file and the
 * BA's name. Every file is journalled before the first write, so the caller can
 * restore them all when any row, or the board commit after, fails.
 */
function recordSeats(dest, rows, journal) {
  for (const file of touchedFiles(dest, rows)) journal.push({ file, text: snapshot(file) })
  for (const row of rows) {
    const moved = { seat: row.seat, replacement: row.replacement, team: row.team, role: row.role }
    replaceMember(dest, moved)
    renameAnalyst(dest, moved)
  }
}

/** What a tick returns when it changed nothing because a write failed. */
const failedTick = error => ({
  fired: [], reissued: [], raised: [], skipped: [], moves: [], lends: [], idle: [], log: [],
  failed: boundedMessage(error),
})

/**
 * The presence tick (S-59): fires the seats past their lease, re-issues missing
 * seats, and gives idle seats work; the Business Analyst's log keeps the hashes.
 * The team files are written inside the board change and restored when any
 * write fails. A failed tick returns `failed` and leaves the board and the
 * files unchanged.
 */
export function presenceTick(dest, delayed = []) {
  const journal = []
  try {
    const out = boardChange(dest, board => presenceChange(dest, board, delayed, journal))
    logLending(dest, 'presence', out.log)
    return out
  } catch (error) {
    restoreFiles(journal)
    recordLog(dest, { word: 'presence', caller: 'orchestration', ok: false,
      error: boundedMessage(error) })
    return failedTick(error)
  }
}

/** One board change of the tick: the step, then the team files and the BA's name. */
function presenceChange(dest, board, delayed, journal) {
  const { seats: known } = knownSeats(dest, board)
  const loopBa = analystOf(dest)
  const live = liveSeats(known, { board, loopBa })
  const { board: stepped, ...done } = presenceStep(board, {
    plan: board.staffing, live, at: now(), known, loopBa, delayed,
  })
  const { board: next, moves: lends } = settleLends(board, stepped, { at: now(), known })
  recordSeats(dest, [...done.fired, ...done.reissued], journal)
  const log = [...done.log, ...lends.map(move => ({ note: moveLine(move) }))]
  return { board: next, ...done, lends, log }
}

/** The advance's lending: best effort. */
function keepSeatsBusy(dest) {
  try {
    const tick = readBoard(dest).staffing != null ? presenceTick(dest) : undefined
    const out = lendSeats(dest)
    const moves = [...(tick?.lends ?? []), ...out.moves]
    logLending(dest, 'loop-advance', out.log)
    if (out.dashboardError !== undefined) {
      recordLog(dest, {
        word: 'loop-advance', caller: 'orchestration', ok: false, error: out.dashboardError,
      })
    }
    const busy = { busy: [...out.log.map(line => line.note), ...raiseSameDay(dest)], moves }
    return out.dashboardError === undefined ? busy : { ...busy, busyError: out.dashboardError }
  } catch (error) {
    const failed = { word: 'loop-advance', caller: 'orchestration', ok: false }
    recordLog(dest, { ...failed, error: error.message })
    return { busy: [], busyError: error.message }
  }
}

const NO_LENDING = new Set(['none', 'paused'])
const HALTING_WAITS = new Set(['tools-missing', 'checks-red'])

/** The part of a presence tick the clock-advance result carries. */
const presenceView = ({ fired, raised, lends, failed }) => ({
  fired, raised, moves: lends, ...(failed === undefined ? {} : { presence_error: failed }),
})

/**
 * A seat refused the same way three times running is going in circles. Its
 * lead replans first; past the replan limit the loop pauses for the client.
 */
function stallOf(dest, loop) {
  if (loop.pause) return undefined
  const since = String(loop.stuckAfter ?? '')
  const [stuck] = stuckCallers(readLog(dest).filter(entry => String(entry.at) > since))
  if (stuck === undefined) return undefined
  const out = loopChange(dest, current => {
    const made = stallStep(current, stuck, now())
    return { loop: made.loop, action: made.action, replans: made.loop.replans ?? 0 }
  })
  if (out.action === 'paused') return { action: 'paused', reason: 'repeating', detail: stuck }
  const next = 'the lead gives the seat a new plan: rework_escalate, or reassign the work'
  return { action: 'replan', stuck, replans: out.replans, limit: MAX_REPLANS, next }
}

/** Moves the loop on: pauses it at the sprint limit or when nothing is left. */
function advanceLoop(dest, roots, repo = dest) {
  const first = readLoop(dest)
  need(first !== undefined, 'no sprint loop: it starts when the first sprint is allocated')
  reportSprint(dest, first.sprints.at(-1))
  const loop = readLoop(dest)
  const circling = stallOf(dest, loop)
  if (circling !== undefined) return circling
  const step = nextStep(loop, readBoard(dest), stepContext(dest, repo))
  if (step.action === 'pause') {
    loopChange(dest, current => ({ loop: pauseLoop(current, step.reason, step.detail) }))
    return { action: 'paused', reason: step.reason }
  }
  if (step.action !== 'draft') return step
  const weeks = readDraft(dest)?.weeks
  const draft = draftAutopilot(currentMap(dest, roots), {
    title: step.title, tasks: step.tasks, weeks, ba: loop.ba, mapStale: mapStaleAt(dest, roots),
    waivers: loop.waivers,
  })
  draftChange(dest, () => ({ draft: { ...draft, sprintLimit: loop.limit } }))
  if (draft.questions.length > 0) {
    return { action: 'steer', questions: draft.questions, ...draftView(draft) }
  }
  return { action: 'allocated', ...allocateDraft(dest, roots, loop.ba, repo) }
}

/** One advance: a steering draft with no question is allocated at once, else the loop's next step. */
function stepLoop(dest, roots, repo = dest) {
  const draft = readDraft(dest)
  const loop = readLoop(dest)
  const open = loop !== undefined
    && nextStep(loop, readBoard(dest), stepContext(dest, repo)).action === 'draft'
  if (draft?.state === 'steering' && draft.questions.length === 0 && open) {
    return { action: 'allocated', ...allocateDraft(dest, roots, draft.ba, repo) }
  }
  return advanceLoop(dest, roots, repo)
}

export const reportClosed = (dest, meeting) => {
  const sprint = readBoard(dest).meetings[meeting]?.sprint
  const loop = readLoop(dest)
  const inLoop = loop !== undefined && loop.state === 'running' && loop.sprints.includes(sprint)
  return inLoop ? reportSprint(dest, sprint) : undefined
}

const WORDS = {
  // The shared [day, tick] clock: the one source for the day and the sprint.
  clock({ dest }) {
    return clockNow(dest)
  },
  // Orchestration moves the clock as far as lockstep, meetings and the
  // person allow.
  'clock-advance'({ dest, input }) {
    const { board, teamsOf, working, seating } = clockScope(dest)
    const ticks = input.ticks ?? CLOCK_CONFIG.ticksPerDay
    const pause = personPause(dest)
    const seats = seating()
    const out = clockChange(dest, current => {
      const moved = advance(current, {
        teams: teamsOf, working, ticks, pause, ...seats, board: boardWork(board),
      })
      const { state, ...rest } = moved
      return { value: state, ...rest }
    })
    const view = clockNow(dest)
    const presence = out.delayed.length > 0 ? presenceTick(dest, out.delayed) : undefined
    const ba = out.delayed.length > 0 || out.carry.length > 0 ? analystOf(dest) : undefined
    return {
      moved: out.moved, stop: out.stop, clock: view.text, due: view.due,
      waiting_on: view.waiting_on,
      delayed: out.delayed, carry: out.carry, notes: out.notes, ...(ba === undefined ? {} : { ba }),
      ...(presence === undefined ? {} : presenceView(presence)),
    }
  },
  // A seat records its working ticks on its own work, or idle ticks.
  // No clock file: the project runs without one, and none is started here.
  'clock-report'({ dest, input }) {
    if (storedClock(dest) === undefined) return { skipped: 'no clock' }
    const { board, teams, seating } = clockScope(dest)
    const idle = input.idle === true
    if (!idle) {
      const row = board.assignments?.[input.work]
      need(row !== undefined, `unknown work item: ${input.work}`)
      need(row.agent === input.caller, `${input.work} is assigned to ${row.agent}, not to you`)
    }
    const ticks = reportTicks(input)
    const out = clockChange(dest, current => {
      const made = report(current, {
        seat: input.caller, work: input.work, ticks, done: input.done === true, idle, teams,
        ...seating(),
      })
      const { state, ...rest } = made
      return { value: state, ...rest }
    })
    if (out.item?.end !== undefined) stampClosedWork(dest, input.work)
    return { ...out, clock: clockNow(dest).text }
  },
  // The person waives a clock meeting, or every due one with "due".
  'clock-waive'({ dest, input }) {
    const { teams } = clockScope(dest)
    const out = clockChange(dest, current => {
      const { meeting, reason } = input
      const made = waive(current, { teams, meeting, reason, at: now() })
      return { value: made.state, waived: made.waived }
    })
    return { waived: out.waived, clock: clockNow(dest).text }
  },
  // The person sits in a meeting: the clock waits until they leave.
  'clock-join'({ dest, input }) {
    const { teams } = clockScope(dest)
    clockChange(dest, current => ({
      value: join(current, { teams, meeting: input.meeting, at: now() }).state,
    }))
    return { joined: input.meeting, clock: clockNow(dest).text }
  },
  // The brief for one meeting, read-only: nothing is stored or waits on it.
  'meeting-brief'({ dest, input }) {
    const board = readBoard(dest)
    const context = briefContext(dest, board, input)
    const brief = meetingBrief(board, context)
    if (context.kind !== 'daily') return brief
    const held = readState(dest, BLOCKERS_FILE, emptyBlockers())
    const open = teamBlockers(held, board, context.team)
    return { ...brief, open_blockers: weighBlockers(board, context, open) }
  },
  // The derived schedule of the sprint, read-only: nothing is stored for it.
  schedule({ dest }) {
    return { schedule: scheduleRows(dest, readClock(dest)).map(showRow) }
  },
  // What the seat attends now, the notes it still owes and those sent to it.
  'schedule-due'({ dest, input }) {
    const state = dueState(dest)
    const due = dueFor(state.rows, input.caller, state.clock.now)
    const notes = keptNotes(state, input.caller)
    // A copy: a caller cannot change the kept rows.
    return structuredClone({
      attend: due.attend.map(showRow), forward: due.forward.map(showRow),
      ...(notes.length === 0 ? {} : { notes }),
    })
  },
  // An attendee skips a meeting: stores the `skipped` fact.
  'schedule-skip'({ dest, input }) {
    need(storedClock(dest) !== undefined, 'no clock is running here')
    const out = clockChange(dest, current => {
      const { meeting, reason } = input
      const rows = scheduleRows(dest, current)
      const made = recordSkip(current, { rows, meeting, by: input.caller, reason, at: now() })
      return { value: made.state, meeting: made.meeting }
    })
    return { skipped: out.meeting }
  },
  // S-06: a lead or the BA books a meeting; it stops the clock when due.
  'schedule-book'({ dest, input }) {
    need(storedClock(dest) !== undefined, 'no clock is running here')
    const { board, teams } = clockScope(dest)
    checkSubject(board, input)
    const rowsOf = team => readMemberRows(teamFile(dest, team))
    const scope = bookingScope(board, teams, { rowsOf })
    const out = clockChange(dest, current => {
      const made = bookMeeting(current, {
        rows: scheduleRows(dest, current), booking: bookingOf(input), by: input.caller, at: now(),
        ...scope,
      })
      return { value: made.state, meeting: made.meeting }
    })
    return { booked: out.meeting }
  },
  // The booker or an attendee holds a booked meeting once it is due.
  'schedule-hold'({ dest, input }) {
    need(storedClock(dest) !== undefined, 'no clock is running here')
    const out = clockChange(dest, current => {
      const made = holdBooked(current, {
        rows: scheduleRows(dest, current), meeting: input.meeting, by: input.caller,
        attended: input.attended, at: now(),
      })
      return { value: made.state, meeting: made.meeting }
    })
    return { held: out.meeting }
  },
  // A lead forwards the notes a meeting owed: stores the `forwarded` fact.
  'schedule-forward'({ dest, input }) {
    need(storedClock(dest) !== undefined, 'no clock is running here')
    const out = clockChange(dest, current => {
      const rows = scheduleRows(dest, current)
      const { meeting, note } = input
      const made = recordForward(current, { rows, meeting, note, by: input.caller, at: now() })
      return { value: made.state, meeting: made.meeting }
    })
    return { forwarded: out.meeting }
  },
  'clock-leave'({ dest }) {
    clockChange(dest, current => ({ value: leave(current, { at: now() }).state }))
    return { left: true, clock: clockNow(dest).text }
  },
  draft({ dest, roots, input }) {
    const map = currentMap(dest, roots)
    const mapStale = mapStaleAt(dest, roots)
    const waivers = readLoop(dest)?.waivers
    return draftChange(dest, current => {
      if (current !== null && (current.state !== 'steering' || !input.replace)) {
        throw new Error(`a draft is already ${current.state}; pass replace while it is steering`)
      }
      const drafted = draftAutopilot(map, {
        title: input.title, tasks: input.tasks, weeks: input.weeks, ba: input.ba, mapStale,
        waivers,
      })
      const limit = input.sprintLimit === undefined ? {} : { sprintLimit: input.sprintLimit }
      const draft = { ...drafted, ...limit }
      return { draft, ...draftView(draft) }
    })
  },
  steer({ dest, roots, input }) {
    const map = currentMap(dest, roots)
    return draftChange(dest, current => {
      need(current !== null, 'no autopilot draft: autopilot_draft starts one')
      const rescope = {}
      for (const decision of (input.decisions ?? []).filter(d => d.scope !== undefined)) {
        const task = current.tasks.find(t => t.id === decision.task)
        if (task) rescope[task.id] = measureTask(map, { ...task, scope: decision.scope })
      }
      const decisions = (input.decisions ?? []).map(({ scope, ...rest }) => rest)
      const draft = steerAutopilot(current, {
        by: input.caller, decisions, caps: input.caps ?? {}, rescope,
      })
      return { draft, ...draftView(draft) }
    })
  },
  allocate({ dest, roots, input }) {
    const draft = readDraft(dest)
    need(draft !== undefined, 'no autopilot draft: autopilot_draft starts one')
    return allocateDraft(dest, roots, input.caller, repoOf(dest, input))
  },
  status({ dest, input }) {
    if (input.goal !== undefined) {
      const board = readBoard(dest)
      const held = readState(dest, BLOCKERS_FILE, emptyBlockers())
      const stopped = raisedOnGoal(held, board, input.goal)
        .map(b => ({ id: b.id, item: b.item, reason: b.reason }))
      return { goal: input.goal, status: statusOf(board, input.goal),
        ...(stopped.length > 0 ? { blockers: stopped } : {}) }
    }
    const draft = readDraft(dest)
    const view = draft === undefined ? { state: 'none' } : draftView(draft)
    const loop = readLoop(dest)
    const sprint = input.sprint ?? loop?.sprints.at(-1)
    const candidates = candidatesFor(readBoard(dest), {
      sprint, by: input.caller, loopBa: loop?.ba,
    })
    return candidates === undefined ? view : { ...view, sprint: sprint ?? null, candidates }
  },
  // Marking the publication branch is the person's; reading it is open.
  publication({ dest, input }) {
    const repo = repoOf(dest, input)
    if (input.branch !== undefined) return { branch: setPublication(repo, input.branch) }
    const loop = readLoop(dest)
    const board = readBoard(dest)
    const tree = input.tree === undefined
      ? treeNow(repo)
      : publicationTree(dest, input, { given: true })
    return {
      branch: publicationOf(repo) ?? null,
      ...publicationReady(loop, board, { checks: checksNow(repo) }),
      gate: tree === undefined
        ? null
        : chainGate(board, loop?.sprints.at(-1), tree),
      ...(tree === undefined ? { reason: 'not a git repository' } : {}),
    }
  },
  'push-scope'({ dest, input }) {
    const repo = repoOf(dest, input)
    if (input.scope !== undefined) return { scope: setPushScope(repo, input.scope) }
    return { scope: pushScopeOf(repo) }
  },
  'publish-sign'({ dest, input }) {
    const loop = readLoop(dest)
    need(loop !== undefined, 'no sprint loop yet: the first sprint starts it')
    const sprint = loop.sprints.at(-1)
    const tree = publicationTree(dest, input)
    boardChange(dest, board => ({
      board: signChain(board, {
        sprint, role: input.role, by: input.caller, tree, at: now(), ba: loop.ba,
        mayJudge: judgeFor(dest),
      }),
    }))
    return chainGate(readBoard(dest), sprint, tree)
  },
  // A role sends the work back: its signature and later ones go.
  'publish-deny'({ dest, input }) {
    const loop = readLoop(dest)
    need(loop !== undefined, 'no sprint loop yet: the first sprint starts it')
    const sprint = loop.sprints.at(-1)
    const tree = publicationTree(dest, input)
    boardChange(dest, board => ({
      board: denyChain(board, {
        sprint, role: input.role, by: input.caller, reason: input.reason, tree, at: now(),
        ba: loop.ba, mayJudge: judgeFor(dest),
      }),
    }))
    return chainGate(readBoard(dest), sprint, tree)
  },
  // The client's approval. A bound seat cannot record it (hook and script).
  'publish-approve'({ dest, input }) {
    const bound = process.env.DEVOPS_SEAT
    need(bound === undefined || bound === '',
      "publish-approve is the person's: type /devops publish-approve")
    const loop = readLoop(dest)
    need(loop !== undefined, 'no sprint loop yet: the first sprint starts it')
    const sprint = loop.sprints.at(-1)
    const tree = publicationTree(dest, input)
    boardChange(dest, board => ({ board: approveChain(board, { sprint, tree, at: now() }) }))
    return chainGate(readBoard(dest), sprint, tree)
  },
  comment({ dest, input }) {
    const out = boardChange(dest, board => commentOn(board, {
      goal: input.goal, thread: input.thread, kind: input.kind, role: input.granted,
      caller: input.caller, text: input.text, checkin: input.checkin, at: now(),
      resolve: input.resolve === true || undefined, to: input.to, needs: input.needs,
    }))
    return { thread: out.thread, message: out.message }
  },
  hours({ dest, input }) {
    const out = boardChange(dest, board => logHours(board, {
      work: input.work, agent: input.caller, hours: input.hours, points: input.points,
      note: input.note, at: now(),
    }))
    return { work: input.work, logged: out.logged, budget: out.budget, over: out.over }
  },
  budget({ dest, input }) {
    const out = boardChange(dest, board => {
      const next = setBudget(board, {
        ...input, by: input.caller, at: now(),
      })
      return { board: next, budget: budgetOf(next, input.work).budget }
    })
    return { work: input.work, budget: out.budget }
  },
  // A seat reports a work.estimate envelope; the engine reads the
  // stored points.
  estimate({ dest, input }) {
    const envelope = input.envelope ?? input
    const out = boardChange(dest, board => {
      const next = storeEstimate(board, envelope, { by: input.caller, at: now() })
      return { board: next, item: envelope.body?.item, points: envelope.body?.points }
    })
    return { item: out.item, points: out.points }
  },
  // Read-only: a suggested budget from a likely value and an optional range.
  'budget-suggest'({ dest, input }) {
    return budgetAdvice(input, rangeMultipliers(closedItems(readBoard(dest))))
  },
  // The stalled goals come from the board the change holds, inside the lock.
  reassign({ dest, input }) {
    const out = boardChange(dest, board => {
      if (input.caller !== 'client') ownWorkFirst(dest, board, input)
      return reassignWork(board, {
        work: input.work, agents: input.agents, by: input.caller, reason: input.reason,
        stalled: stalledGoals(board).map(stalled => stalled.goal), mayJudge: judgeFor(dest),
        at: now(),
      })
    })
    return { released: out.released, assigned: out.assigned }
  },
  // Showing strictness is open; setting it is the person's.
  // `all` sets every dimension.
  strictness({ dest, input }) {
    const role = input.role
    if (input.level === undefined) return strictnessView(repoOf(dest, input), role)
    return setStrictness(repoOf(dest, input), {
      dimension: input.dimension ?? 'all', level: input.level, role,
    })
  },
  // The Business Analyst's payload fires a seat that did not do what the
  // person said; its replacement takes its work. Without a seat, Orchestration
  // takes the firings it has not yet carried out.
  fire({ dest, input }) {
    if (input.seat === undefined) return takeFired(dest, input)
    const by = input.granted === 'client' ? 'client' : input.caller
    const out = boardChange(dest, board => fireSeat(board, {
      ...input, by, at: now(), known: knownSeats(dest, board).seats, loopBa: analystOf(dest),
    }))
    replaceMember(dest, out.fired)
    renameAnalyst(dest, out.fired)
    return { fired: out.fired, work: out.work, brief: out.brief }
  },
  // Showing the closure level is open; setting it is the person's.
  closure({ dest, input }) {
    if (input.level !== undefined) setClosure(dest, input.level)
    return closureView(dest)
  },
  concern({ dest, input }) {
    const { goal, kind, branch, commit, tree } = input
    boardChange(dest, board => ({
      board: setConcern(board, { goal, kind, branch, commit, tree, at: now() }),
    }))
    return { goal, concerns: concernsOf(readBoard(dest), goal) }
  },
  close({ dest, input }) {
    boardChange(dest, board => ({ board: closeFor(dest, board, {
      goal: input.goal, evidence: input.evidence, paths: input.paths, at: now(),
    }) }))
    const { closed } = readBoard(dest).goals[input.goal]
    const { by, level, evidence } = closed
    return { goal: input.goal, closed: true, by, level, evidence }
  },
  duty({ dest, input }) {
    if (input.signer !== undefined) return lendSignerTo(dest, input)
    if (input.assign !== true) {
      const board = readBoard(dest)
      const { seats: known, skipped: registry } = knownSeats(dest, board)
      return { plan: dutyPlan(board, undefined, { known }), assigned: [], registry,
        ...dutyView(board, known) }
    }
    const out = lendSeats(dest, { limit: Infinity })
    logLending(dest, 'duty', out.log)
    const { idle, assigned, returned, skipped, moves } = out
    return { idle, assigned, returned, skipped, moves }
  },
  // A BA seat is the person's to move; seatMove refuses Orchestration for one.
  'seat-move'({ dest, input }) {
    const checkpoint = checkCheckpoint(input.checkpoint, input.seat)
    const committed = committedWork(repoOf(dest, input), checkpoint)
    const by = input.granted === 'client' ? 'client' : input.caller
    const out = boardChange(dest, board => seatMove(board, {
      seat: input.seat, to: input.to, reason: input.reason, checkpoint, by, at: now(),
      known: knownSeats(dest, board).seats, loopBa: analystOf(dest),
    }))
    return { ...out, committed }
  },
  roles({ dest }) {
    const board = readBoard(dest)
    const { seats: known, skipped: registry } = knownSeats(dest, board)
    return { balance: roleBalance(board, { known }), registry }
  },
  // Read-only: reports the caller's identity and changes nothing.
  identity({ dest, input }) {
    return whoami({ ...process.env, DEVOPS_SEAT: input.caller ?? '' }, dest)
  },
  // The newest entries of the recent log, oldest first.
  log({ dest, input }) {
    return { entries: readLog(dest, { limit: input.limit }) }
  },
  // The person requests documents; only the BA writes or passes them.
  documents({ dest, input }) {
    if (input.request === true) {
      boardChange(dest, board => ({ board: requestDocuments(board, { by: 'person', at: now() }) }))
    }
    const board = readBoard(dest)
    return { request: board.documentRequest, documents: documentsView(board) }
  },
  'ba-document'({ dest, input }) {
    const loop = readLoop(dest)
    need(
      loop !== undefined && loop.ba === input.caller,
      'only the Business Analyst writes documents',
    )
    const sprint = loop.sprints.at(-1)
    const made = boardChange(dest, board => {
      const out = addDocument(board, {
        by: input.caller, kind: input.kind, title: input.title, body: input.body,
        meeting: input.meeting ?? null, sprint, at: now(), mint: mintFresh,
      })
      return { board: out.board, id: out.id }
    })
    return { id: made.id }
  },
  'ba-pass'({ dest, input }) {
    const loop = readLoop(dest)
    need(
      loop !== undefined && loop.ba === input.caller,
      'only the Business Analyst passes documents',
    )
    const out = boardChange(dest, board => {
      const passed = passDocuments(board, { by: input.caller, at: now() })
      return { board: passed.board, passed: passed.passed }
    })
    return { passed: out.passed }
  },
  'loop-status'({ dest, input }) {
    const loop = readLoop(dest)
    if (loop === undefined) return { state: 'none' }
    const { carry, scopes, ...shown } = loop
    const board = readBoard(dest)
    const next = nextStep(loop, board, stepContext(dest, repoOf(dest, input)))
    const progress = loopProgress(board)
    return {
      ...shown, next, progress, moves: liveMoves(board), team: teamPlanNow(dest),
      client_asks: clientAsks(dest),
    }
  },
  'loop-sign'({ dest, roots, input }) {
    loopChange(dest, loop => {
      need(loop !== null, 'no sprint loop yet')
      return {
        loop: signReport(loop, {
          sprint: input.sprint, by: input.caller, notes: input.notes,
          askClient: input.askClient, at: now(), checks: checksNow(repoOf(dest, input)),
        }),
      }
    })
    writeDashboard(dest)
    return { signed: input.sprint, next: advanceLoop(dest, roots, repoOf(dest, input)) }
  },
  // The client lifts one sprint gate for one team in one sprint (16.31).
  'sprint-waive'({ dest, input }) {
    const { team, sprint, gate, reason } = input
    const next = updateJson(fileOf(dest, LOOP_FILE), null, loop => {
      need(loop !== null, 'no sprint loop yet: it starts when the first sprint is allocated')
      return addWaiver(loop, { by: input.granted, team, sprint, gate, reason, at: now() })
    }, UNFENCED)
    return { waived: { sprint, team, ...next.waivers[sprint][team] } }
  },
  // Lends idle seats work after the step, unless the client is done.
  'loop-advance'({ dest, roots, input }) {
    const step = stepLoop(dest, roots, repoOf(dest, input))
    const halted = NO_LENDING.has(step.action) || HALTING_WAITS.has(step.reason)
      || readLoop(dest)?.state === 'satisfied'
    if (halted || readLoop(dest)?.pause != null) return { ...step, busy: [] }
    const lent = keepSeatsBusy(dest)
    return { ...step, ...(step.idle === undefined ? {} : { idle: seatsNow(dest).idle }), ...lent }
  },
  'deadlock-scan'({ dest }) {
    const reworkLimit = reworkLimitOf(readLoop(dest))
    return { reworkLimit, stalled: stalledGoals(readBoard(dest), { reworkLimit }) }
  },
  'rework-escalate'({ dest, input }) {
    const board = readBoard(dest)
    const lead = leadOf(board, teamOfGoal(board, input.goal))
    need(lead !== undefined && lead === input.caller,
      `only the lead of the goal's team (${lead ?? 'none'}) records its rework rungs`)
    const limit = reworkLimitOf(readLoop(dest))
    return boardChange(dest, current => ({
      board: escalateGoal(current, {
        goal: input.goal, rung: input.rung, by: input.caller, limit, note: input.note, at: now(),
      }),
      goal: input.goal, rung: input.rung,
    }))
  },
  'deadlock-raise'({ dest, input }) {
    const board = readBoard(dest)
    const team = teamOfGoal(board, input.goal)
    const lead = leadOf(board, team)
    need(lead !== undefined && lead === input.caller,
      `only the lead of the goal's team (${lead ?? 'none'}) raises a deadlock`)
    const limit = reworkLimitOf(readLoop(dest))
    return boardChange(dest, current => raiseDeadlock(current, {
      goal: input.goal, team, lead: input.caller, reason: input.reason, at: now(), mint: mintFresh,
      limit,
    }))
  },
  'deadlock-resolve'({ dest, input }) {
    const out = boardChange(dest, board => ({
      board: resolveDeadlock(board, {
        id: input.id, ba: input.caller, analyst: analystOf(dest), vision: input.vision,
        question: input.question, sprint: askSprint(readLoop(dest)), at: now(),
      }),
    }))
    writeDashboard(dest)
    return out
  },
  'deadlock-forward'({ dest, input }) {
    const board = readBoard(dest)
    const record = board.deadlocks?.[input.id]
    need(record !== undefined, `unknown deadlock: ${input.id}`)
    const lead = leadOf(board, record.team)
    const members = (readMembers(teamFile(dest, record.team)) ?? []).filter(m => m !== lead)
    return boardChange(dest, current => ({
      board: forwardDeadlock(current, {
        id: input.id, lead: input.caller, teamLead: lead, members: [...members, lead],
        meeting: input.meeting, at: now(),
      }),
    }))
  },
  'goal-vision'({ dest, input }) {
    return boardChange(dest, board => {
      const next = addVisionNote(board, {
        goal: input.goal, text: input.text, source: input.source, by: input.caller, at: now(),
      })
      return { board: next, goal: input.goal, notes: next.goals[input.goal].vision.length }
    })
  },
  open({ dest }) {
    return { deadlocks: openDeadlocks(readBoard(dest)).map(d => d.id) }
  },
  vision({ dest, input }) {
    return boardChange(dest, board => {
      const next = addVisionNote(board, {
        goal: input.goal, text: input.text, source: 'client', by: 'client', at: now(),
      })
      return { board: next, goal: input.goal, notes: next.goals[input.goal].vision.length }
    })
  },
  // The client's answer to what the BA asked: a deadlock, an idea or a message.
  answer({ dest, input }) {
    const given = { id: input.id, answer: input.text, at: now() }
    const kind = String(input.id).split('-')[0]
    const answers = { idea: clientAnswersIdea, msg: clientAnswersMessage }
    const apply = answers[kind] ?? answerDeadlock
    return boardChange(dest, board => ({ board: apply(board, given) }))
  },
  satisfied({ dest, input }) {
    return loopSignOff(dest, 'satisfied', input)
  },
  // The client's limits: how many sprints the loop runs, and how many
  // send-backs before the ladder.
  limits({ dest, input }) {
    const file = fileOf(dest, LOOP_FILE)
    if (input.sprints === undefined && input.rework === undefined) {
      const loop = readLoop(dest)
      need(loop !== undefined, 'no sprint loop yet: it starts when the first sprint is allocated')
      return limitsOf(loop)
    }
    const next = updateJson(file, null, loop => {
      need(loop !== null, 'no sprint loop yet: it starts when the first sprint is allocated')
      return setLimits(loop, { sprints: input.sprints, rework: input.rework })
    }, UNFENCED)
    writeDashboard(dest)
    return limitsOf(next)
  },
  // Read-only: what became of a word whose run gave no clear answer. The log
  // is read first; when it has no record, the board, the clock, the loop and
  // the tree are read and the decision comes from them.
  outcome({ dest, input }) {
    need(typeof input.word === 'string' && input.word !== '', 'outcome names the word')
    const since = input.since ?? ''
    const found = outcomeOf(readLog(dest), { word: input.word, since })
    const state = stateSince(dest, repoOf(dest, input), since)
    return { ...found, state, decision: decideOutcome(found, state.changed) }
  },
  'blocker-note'({ dest, input }) {
    const out = blockersChange(dest, state => noteBlocker(state, {
      item: input.work, by: input.caller, reason: input.reason, severe: input.severe === true,
      at: now(), mint: undefined,
    }))
    return { blocker: out.id, state: 'noted' }
  },
  'blocker-clear'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    const out = blockersChange(dest, state => clearBlocker(state, {
      id: open.id, how: input.how, at: now(),
    }))
    return out.removed ? { cleared: true } : { cleared: true, blocker: open.id }
  },
  // The lead raises the team's noted blockers at the daily.
  // Only these are mentioned, the costliest to other teams first.
  'blocker-raise'({ dest, input }) {
    const board = readBoard(dest)
    const rows = Object.entries(board.assignments ?? {})
    const goals = Object.keys(board.goals).filter(g => teamOfGoal(board, g) === input.team)
    const items = [...rows.filter(([, w]) => w.team === input.team).map(([id]) => id), ...goals]
    const { team, meeting } = input
    const context = boardSprintOf(board, team) === undefined
      ? undefined : briefContext(dest, board, { kind: 'daily', team })
    const { raised } = blockersChange(dest, state => raiseBlockers(state, {
      items, meeting, at: now(),
    }))
    return { team, raised: context ? weighBlockers(board, context, raised) : raised }
  },
  // The lead pairs two seats from those on a raised blocker's item.
  'blocker-pair'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    const board = readBoard(dest)
    blockersChange(dest, state => ({ state: pairBlocker(state, {
      id: open.id, seats: input.seats, board, at: now() }) }))
    return { blocker: open.id, pair: input.seats }
  },
  // A seat passes one SYN or ACK object in the exchange on its goal.
  'pass-send'({ dest, input }) {
    const board = readBoard(dest)
    const seats = seatsOn(board, input.work)
    const item = board.assignments?.[input.work]?.goal ?? input.work
    const object = { ...(input.ids ? { ids: input.ids } : {}),
      ...(input.ranges ? { ranges: input.ranges } : {}) }
    ruleChange(dest, PASSING_FILE, emptyPassing(), state => ({ state: sendPass(
      state, { item, by: input.caller, kind: input.kind, object, seats, at: now() }) }))
    return { item, kind: input.kind }
  },
  // An unanswered SYN is asked again within the retry limit, then reported.
  'pass-retry'({ dest, input }) {
    const limit = retryLimit(dest)
    const item = readBoard(dest).assignments?.[input.work]?.goal ?? input.work
    const out = ruleChange(dest, PASSING_FILE, emptyPassing(), state => retryPass(state, {
      item, limit, at: now() }))
    return { item, retry: out.retry, ...(out.report ? { report: out.report } : {}) }
  },
  // Read-only: the install commands for the approved packages, to be run in a
  // sandbox by the person. Nothing is run here.
  'package-plan'({ dest }) {
    const state = readState(dest, PACKAGE_REQUESTS_FILE, emptyRequests())
    const manifests = fs.readdirSync(dest)
    return { plan: installPlan(state, { manifests, listed: listedInstalls() }) }
  },
  // Counts a retry of a step; past the limit the loop stops and reports.
  retry({ dest, input }) {
    if (input.done === true) {
      ruleChange(dest, RETRIES_FILE, emptyRetries(), state => ({
        state: clearRetries(state, { step: input.step }) }))
      return { step: input.step, cleared: true }
    }
    const limit = retryLimit(dest)
    const out = ruleChange(dest, RETRIES_FILE, emptyRetries(), state => countRetry(state, {
      step: input.step, limit, at: now() }))
    if (out.allowed) return { step: input.step, attempt: out.attempt, limit, allowed: true }
    if (readLoop(dest) !== undefined) {
      loopChange(dest, current => ({ loop: pauseLoop(current, 'retry-limit') }))
    }
    return { step: input.step, allowed: false, stopped: true, report: out.report }
  },
  // One advisor consult per blocker: the brief by reference, plus the model.
  'blocker-consult'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    const board = readBoard(dest)
    const goal = board.assignments?.[open.item]?.goal ?? open.item
    const reviewer = Object.values(board.assignments ?? {}).some(row => row.goal === goal
      && row.agent === input.caller && row.job === 'reviewer')
    const stalled = stalledGoals(board).some(row => row.goal === goal)
    const { model, method } = loadAdvisor(dest)
    const out = blockersChange(dest, state => requestConsult(state, {
      id: open.id, by: input.caller, reviewer, stalled, model, at: now() }))
    const next = `consult the advisor yourself before you continue: ${consultStep(method, model)}. `
      + 'Give it this brief and ask for options Y1 to Yn, never a replacement solution; send '
      + 'them to Orchestration to store with blocker_advice'
    return { blocker: open.id, model, method, brief: out.brief, next }
  },
  // The lead signs or declines the options; unsigned advice changes nothing.
  'advice-sign'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    blockersChange(dest, state => ({ state: leadAdvice(state, {
      id: open.id, by: input.caller, decision: input.decision, at: now() }) }))
    return { blocker: open.id, decision: input.decision }
  },
  // The BA checks a signed option against the vision and the objective; the
  // board carries the check as a vision note.
  'advice-check'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    const out = blockersChange(dest, state => ({ state: baAdvice(state, {
      id: open.id, by: input.caller, option: input.option, fits: input.fits, note: input.note,
      at: now() }) }))
    const goal = readBoard(dest).assignments?.[input.work]?.goal
    if (input.fits && goal !== undefined) {
      boardChange(dest, board => ({ board: addVisionNote(board, { goal, source: 'ba',
        text: `Advice ${input.option} accepted for ${input.work}: ${input.note}`,
        by: input.caller, at: now() }) }))
    }
    return { blocker: open.id, option: input.option, usable: input.fits === true, ...out }
  },
  // Orchestration stores the advisor's options, unsigned, on the blocker.
  'blocker-advice'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    blockersChange(dest, state => ({ state: recordAdvice(state, {
      id: open.id, options: input.options, at: now() }) }))
    return { blocker: open.id, state: 'unsigned' }
  },
  // The BA marks a blocker as the client's; only such a blocker is parked.
  'blocker-concern'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    blockersChange(dest, state => ({ state: markClientConcern(state, {
      id: open.id, by: input.caller, ba: analystOf(dest), at: now() }) }))
    return { blocker: open.id, concerns_client: true }
  },
  // The BA parks a marked blocker for the client. Nothing else waits: no loop
  // pause is set, so the shared clock and the other goals keep moving.
  'blocker-park'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    const others = { board: readBoard(dest), loop: readLoop(dest) }
    const sprint = askSprint(others.loop)
    const allowed = sprintAsksAllowed(dest)
    blockersChange(dest, state => ({ state: parkBlocker(state, {
      id: open.id, sprint, question: input.question, allowed, others, at: now() }) }))
    writeDashboard(dest)
    return { blocker: open.id, state: 'parked', sprint }
  },
  // The client answers a parked blocker; it returns to the raised ones.
  'blocker-answer'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    blockersChange(dest, state => ({ state: answerParked(state, {
      id: open.id, answer: input.answer, at: now() }) }))
    writeDashboard(dest)
    return { blocker: open.id, state: 'raised' }
  },
  // A severe blocker reaches the lead the same day, outside a daily.
  'blocker-pass'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    blockersChange(dest, state => ({ state: passBlocker(state, { id: open.id, at: now() }) }))
    return { blocker: open.id, state: 'raised', passed: true }
  },
  // The temporary research on an open blocker: searched once, kept on it.
  'blocker-research'({ dest, input }) {
    const held = readState(dest, BLOCKERS_FILE, emptyBlockers())
    const open = openBlockerOn(held, input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    const research = researchBlocker(open, researchReaders(dest, readBoard(dest)))
    blockersChange(dest, state => ({ state: storeResearch(state, {
      id: open.id, research, at: now() }) }))
    return { blocker: open.id, sources: research.sources, solutions: research.solutions,
      none: research.none }
  },
  // One solution at a time: no result starts the next, a result ends it.
  'blocker-try'({ dest, input }) {
    const open = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    need(open !== undefined, `${input.work} has no open blocker`)
    if (input.result === undefined) {
      const out = blockersChange(dest, state => {
        const started = startTry(state, { id: open.id, at: now() })
        return { state: started.state, solution: started.solution }
      })
      return { blocker: open.id, trying: out.solution }
    }
    const { solution, result, note } = input
    blockersChange(dest, state => ({ state: recordTry(state, {
      id: open.id, solution, result, note, at: now() }) }))
    const after = openBlockerOn(readState(dest, BLOCKERS_FILE, emptyBlockers()), input.work)
    return { blocker: open.id, recorded: input.solution, next: nextSolution(after) ?? null }
  },
  blockers({ dest, input }) {
    const state = readState(dest, BLOCKERS_FILE, emptyBlockers())
    return { blockers: blockersFor(state, input.caller) }
  },
  'package-request'({ dest, input }) {
    const out = requestsChange(dest, state => requestPackage(state, {
      goal: input.goal, work: input.work, name: input.name, by: input.caller, why: input.why,
      at: now(), listed: maintainerListed(),
    }))
    if (out.request.state === 'approved') {
      return { request: out.id, state: 'approved',
        next: 'Maintainer-listed: package_plan prints its install line' }
    }
    return { request: out.id, state: 'requested', next: 'Security scans it (package_scan)' }
  },
  'package-scan'({ dest, input }) {
    const out = requestsChange(dest, state => scanPackage(state, {
      id: input.id, goal: input.goal, by: input.caller, verdict: input.verdict,
      notes: input.notes, at: now(),
    }))
    return { request: input.id, state: out.request.state }
  },
  'package-approve'({ dest, input }) {
    const out = requestsChange(dest, state => leadDecision(state, {
      id: input.id, goal: input.goal, by: input.caller, decision: input.decision,
      note: input.note, at: now(),
    }))
    return { request: input.id, state: out.request.state }
  },
  // The client allows a package that Security or the lead refused.
  'package-override'({ dest, input }) {
    const out = requestsChange(dest, state => clientOverride(state, {
      id: input.id, reason: input.reason, at: now(),
    }))
    return { request: input.id, state: out.request.state }
  },
  // Orchestration reports a background install; a failure is noted as a
  // blocker for the seat.
  'package-result'({ dest, input }) {
    const out = requestsChange(dest, state => installResult(state, {
      id: input.id, result: input.result, note: input.note, at: now(),
    }))
    const reply = { request: input.id, state: out.request.state }
    if (out.ping !== undefined) return { ...reply, ping: out.ping }
    if (out.blocker === undefined) return reply
    const noted = blockersChange(dest, state => (openBlockerOn(state, out.blocker.item)
      ? { state } : noteBlocker(state, { ...out.blocker, at: now() })))
    return { ...reply, blocker: noted.id ?? null, advice: out.blocker.reason }
  },
  packages({ dest }) {
    const state = readState(dest, PACKAGE_REQUESTS_FILE, emptyRequests())
    return { requests: Object.values(state.requests),
      toInstall: pendingInstalls(state).map(r => r.id) }
  },
  continue({ dest, input }) {
    return loopSignOff(dest, 'continue', input)
  },
  messages({ dest, input }) {
    const file = fileOf(dest, MESSAGES_FILE)
    const current = readJson(file, {})
    if (input.action === undefined || input.action === 'show') return messagePolicy(current)
    const modes = ['default', 'batches']
    need(modes.includes(input.action), 'messages is show, default or batches')
    const batchSize = input.size === undefined ? {} : { batchSize: input.size }
    const next = messagePolicy({ ...current, batching: input.action, ...batchSize })
    updateJson(file, null, () => next, UNFENCED)
    writeDashboard(dest)
    return next
  },
}

/** Changes a small state file with a pure rule that returns `{ state, ...extras }`. */
const ruleChange = (dest, rel, empty, change) => changeFile(dest, rel, empty, current => {
  const { state, ...rest } = change(current)
  return { value: state, ...rest }
})


const blockersChange = (dest, change) => ruleChange(dest, BLOCKERS_FILE, emptyBlockers(), change)
const requestsChange = (dest, change) => ruleChange(
  dest, PACKAGE_REQUESTS_FILE, emptyRequests(), change)

/** The required tools packages.json lists with an install line: approved on request. */
const maintainerListed = () => loadPackages()
  .filter(row => row.tier === 'required' && row.install !== undefined)
  .map(row => row.id)

/** The install lines packages.json gives each package it lists, by id; none for a row without. */
const listedInstalls = () => Object.fromEntries(loadPackages()
  .map(row => [row.id, row.install ?? {}]))

/** `limits sprints 20 rework 5`: either limit, or none to show them. */
function limitsInput(words) {
  const value = name => {
    const at = words.indexOf(name)
    if (at === -1) return undefined
    return words[at + 1] === 'none' ? null : Number(words[at + 1])
  }
  return { sprints: value('sprints'), rework: value('rework') }
}

/** The client's sign-off on the loop; `continue` may allow more sprints past the limit. */
function loopSignOff(dest, decision, input) {
  const checks = checksNow(repoOf(dest, input))
  const next = updateJson(fileOf(dest, LOOP_FILE), null, loop => {
    need(loop !== null, 'no sprint loop yet: it starts when the first sprint is allocated')
    const { note = '', more } = input
    return clientDecision(loop, { decision, note, more, checks, at: now() })
  }, UNFENCED)
  writeDashboard(dest)
  return { state: next.state, limit: next.limit }
}

/** Inputs of the publication, document and waiver words; undefined for any other word. */
function governanceInput(word, words) {
  const [first, ...rest] = words
  switch (word) {
    case 'publication': return { branch: first }
    case 'push-scope': return { scope: first }
    case 'publish-sign': return { role: first }
    case 'publish-deny': return { role: first, reason: rest.join(' ') }
    case 'publish-approve': return {}
    case 'documents': return { request: first === 'request' }
    case 'ba-document': {
      const split = words.indexOf('--')
      const head = split === -1 ? words : words.slice(0, split)
      const body = split === -1 ? '' : words.slice(split + 1).join(' ')
      return { kind: head[0], title: head.slice(1).join(' '), body }
    }
    case 'ba-pass': return {}
    case 'log': return { limit: first === undefined ? undefined : Number(first) }
    case 'sprint-waive': return { team: first, sprint: rest[0], gate: rest[1],
      reason: rest.slice(2).join(' ') }
    default: return undefined
  }
}

/** The flags each work-item word reads, and how many words each takes. */
const WORD_FLAGS = Object.freeze({
  comment: {
    '--kind': 1, '--thread': 1, '--status': 1, '--needs': 1, '--summary': Infinity,
    '--resolve': 0,
  },
  hours: { '--points': 1, '--note': Infinity },
  budget: { '--unit': 1, '--low': 1, '--likely': 1, '--high': 1, '--confidence': 1 },
  budgetSuggest: { '--unit': 1, '--low': 1, '--high': 1, '--confidence': 1 },
  concern: { '--tree': 1 },
  reassign: { '--reason': Infinity },
  duty: { '--assign': 0, '--signer': 1, '--lend': 1 },
  seatMove: { '--reason': Infinity },
  strictness: { '--role': 1 },
  fire: { '--reason': Infinity, '--kind': 1, '--order': Infinity, '--policy': Infinity },
})

/** `words` as { rest, flag, given }: the plain words, each flag's words joined (`flag(name)`. */
function splitFlags(words, known = {}) {
  const flags = {}
  const rest = []
  let open
  for (const word of words) {
    if (Object.hasOwn(known, word)) {
      flags[word] = []
      open = known[word] === 0 ? undefined : word
    } else if (open !== undefined) {
      flags[open].push(word)
      if (flags[open].length >= known[open]) open = undefined
    } else {
      rest.push(word)
    }
  }
  const flag = name => (Object.hasOwn(flags, name) ? flags[name].join(' ') : undefined)
  return { rest, flag, given: name => Object.hasOwn(flags, name) }
}

const numberOf = text => (text === undefined || text === '' ? undefined : Number(text))

/**
 * `comment [GOAL] [TEXT] [--kind K] [--thread T] [--resolve]
 * [--status S --needs N --summary TEXT]`.
 */
function commentInput(words) {
  const { rest, flag, given } = splitFlags(words, WORD_FLAGS.comment)
  const named = isGoalId(rest[0]) || flag('--thread') === undefined
  const text = (named ? rest.slice(1) : rest).join(' ') || undefined
  const checkin = ['--status', '--needs', '--summary'].some(name => flag(name) !== undefined)
    ? { status: flag('--status'), needs: flag('--needs'), summary: flag('--summary') }
    : undefined
  return {
    goal: named ? rest[0] : undefined, thread: flag('--thread'), kind: flag('--kind'), text,
    checkin, resolve: given('--resolve') || undefined,
  }
}

/** `hours WORK [HOURS] [--points N] [--note TEXT]`; a bare note after HOURS still counts. */
function hoursInput(words) {
  const { rest, flag } = splitFlags(words, WORD_FLAGS.hours)
  const [work, hours, ...note] = rest
  return {
    work, hours: numberOf(hours), points: numberOf(flag('--points')),
    note: flag('--note') ?? note.join(' '),
  }
}

/** `estimate` with a JSON `work.estimate` envelope, or `--input` already parsed by the caller. */
function estimateInput(words) {
  const text = words.join(' ').trim()
  if (text === '') return {}
  return { envelope: JSON.parse(text) }
}

/** `budget WORK AMOUNT [--unit points|hours] [--low N --likely N --high N --confidence P]`. */
function budgetInput(words) {
  const { rest, flag } = splitFlags(words, WORD_FLAGS.budget)
  return {
    work: rest[0], amount: Number(rest[1]), unit: flag('--unit') ?? rest[2],
    low: numberOf(flag('--low')), likely: numberOf(flag('--likely')),
    high: numberOf(flag('--high')), confidence: numberOf(flag('--confidence')),
  }
}

/** `budget-suggest LIKELY [--low N --high N --confidence P --unit points|hours]`. */
function budgetSuggestInput(words) {
  const { rest, flag } = splitFlags(words, WORD_FLAGS.budgetSuggest)
  return {
    likely: numberOf(rest[0]), low: numberOf(flag('--low')), high: numberOf(flag('--high')),
    confidence: numberOf(flag('--confidence')), unit: flag('--unit'),
  }
}

/** `concern GOAL found|fixed BRANCH COMMIT [--tree T]`. */
function concernInput(words) {
  const { rest, flag } = splitFlags(words, WORD_FLAGS.concern)
  const [goal, kind, branch, commit] = rest
  return { goal, kind, branch, commit, tree: flag('--tree') }
}

/** The typed form: `reassign WORK SEAT [SEAT] [--reason TEXT]`. */
function reassignInput(words) {
  const { rest, flag } = splitFlags(words, WORD_FLAGS.reassign)
  return { work: rest[0], agents: rest.slice(1), reason: flag('--reason') }
}

/** `duty [--assign] [--signer GOAL [--lend SEAT]]`; the bare word `assign` still assigns. */
function dutyInput(words) {
  const { rest, given, flag } = splitFlags(words, WORD_FLAGS.duty)
  const signer = flag('--signer')
  return {
    assign: given('--assign') || rest[0] === 'assign',
    ...(signer === undefined ? {} : { signer, lend: flag('--lend') }),
  }
}

/** `seat-move SEAT TEAM [REASON]`; the checkpoint comes with `--input FILE`. */
function seatMoveInput(words) {
  const { rest, flag } = splitFlags(words, WORD_FLAGS.seatMove)
  const reason = flag('--reason') ?? (rest.slice(2).join(' ') || undefined)
  return { seat: rest[0], to: rest[1], reason }
}

/** `strictness [DIMENSION|all] [LEVEL|default] [--role ROLE]`; a lone level sets every dimension. */
function strictnessInput(words) {
  const { rest, flag } = splitFlags(words, WORD_FLAGS.strictness)
  const role = flag('--role')
  if (rest.length === 1) return { dimension: 'all', level: rest[0], role }
  return { dimension: rest[0], level: rest[1], role }
}

/** `fire` alone lists the pending firings; `fire SEAT REASON [--kind K --order TEXT --policy TEXT]`. */
function fireInput(words) {
  const { rest, flag } = splitFlags(words, WORD_FLAGS.fire)
  const reason = flag('--reason') ?? (rest.slice(1).join(' ') || undefined)
  return {
    seat: rest[0], reason, kind: flag('--kind'), order: flag('--order'), policy: flag('--policy'),
  }
}

/** Inputs of the work-item words typed after /devops; undefined for any other word. */
function workItemInput(word, words) {
  switch (word) {
    case 'status': return { goal: words[0] }
    case 'comment': return commentInput(words)
    case 'hours': return hoursInput(words)
    case 'budget': return budgetInput(words)
    case 'estimate': return estimateInput(words)
    case 'budget-suggest': return budgetSuggestInput(words)
    case 'reassign': return reassignInput(words)
    case 'concern': return concernInput(words)
    case 'close': return { goal: words[0] }
    case 'closure': return { level: words[0] }
    case 'strictness': return strictnessInput(words)
    case 'fire': return fireInput(words)
    case 'duty': return dutyInput(words)
    case 'seat-move': return seatMoveInput(words)
    default: return undefined
  }
}

/** `meeting-brief ID`, or `meeting-brief KIND TEAM [SPRINT]`. */
function briefInput([first, team, sprint]) {
  if (team === undefined) return { id: first }
  return { kind: first, team, ...(sprint === undefined ? {} : { sprint }) }
}

/** A comma list typed as one word. */
const listOf = text => text.split(',').map(part => part.trim()).filter(Boolean)

const BOOK_KEYWORDS = Object.freeze(['with', 'helpers'])

/**
 * `schedule-book KIND TEAM DAY TICK SUBJECT USERS [TICKS] [with TEAMS] [helpers SEATS]`:
 * SUBJECT is a goal or work id, USERS, TEAMS and SEATS comma lists.
 */
function bookInput([kind, team, day, tick, subject, users, ...rest]) {
  const at = rest.indexOf('with')
  const helperAt = rest.indexOf('helpers')
  const ticks = rest[0] !== undefined && !BOOK_KEYWORDS.includes(rest[0]) ? Number(rest[0])
    : undefined
  const key = String(subject).startsWith('work-') ? 'work' : 'goal'
  return {
    kind, team, day: Number(day), tick: Number(tick), [key]: subject, users: listOf(users ?? ''),
    ...(ticks === undefined ? {} : { ticks }),
    ...(at < 0 ? {} : { with: listOf(rest[at + 1] ?? '') }),
    ...(helperAt < 0 ? {} : { helpers: listOf(rest[helperAt + 1] ?? '') }),
  }
}

/** The input a clock word takes from what is typed after it; undefined for other words. */
function clockInput(word, words) {
  const [first, ...rest] = words
  switch (word) {
    case 'clock-waive': return { meeting: first, reason: rest.join(' ') }
    case 'clock-join': return { meeting: first }
    case 'schedule-skip': return { meeting: first, reason: rest.join(' ') }
    case 'schedule-forward':
      return { meeting: first, ...(rest.length > 0 ? { note: rest.join(' ') } : {}) }
    case 'meeting-brief': return briefInput(words)
    case 'schedule-book': return bookInput(words)
    case 'schedule-hold':
      return { meeting: first, ...(rest[0] ? { attended: listOf(rest[0]) } : {}) }
    case 'clock-report': {
      const ticks = rest[0] === undefined ? undefined : Number(rest[0])
      return { work: first, ticks, done: words.includes('--done') }
    }
    case 'clock-advance': return first === undefined ? {} : { ticks: Number(first) }
    case 'limits': return limitsInput(words)
    case 'outcome': return { word: first, since: rest[0] }
    case 'package-override': return { id: first, reason: rest.join(' ') }
    case 'blocker-answer': return { work: first, answer: rest.join(' ') }
    default: return undefined
  }
}

/** The input a /devops word takes from what is typed after it. */
export function wordInput(word, words) {
  const governed = governanceInput(word, words) ?? workItemInput(word, words)
  if (governed !== undefined) return governed
  const [first, ...rest] = words
  switch (word) {
    case 'vision': return { goal: first, text: rest.join(' ') }
    case 'answer': return { id: first, text: rest.join(' ') }
    case 'satisfied': return { note: words.join(' ') }
    case 'continue': {
      const more = argOf(words, '--more')
      const note = words.filter((w, i) => w !== '--more' && words[i - 1] !== '--more').join(' ')
      return { note, more: more === undefined ? undefined : Number(more) }
    }
    case 'messages': {
      const size = rest[0] === undefined ? undefined : Number(rest[0])
      return { action: first, size }
    }
    case 'sign': return { sprint: first, notes: rest.join(' ') }
    case 'raise': return { goal: first, reason: rest.join(' ') }
    case 'resolve': {
      const at = rest.indexOf('--question')
      return at === -1
        ? { id: first, vision: rest.join(' ') }
        : { id: first, question: rest.slice(at + 1).join(' ') }
    }
    case 'forward': return { id: first, meeting: argOf(words, '--meeting') }
    case 'goal-vision': return { goal: first, source: rest[0], text: rest.slice(1).join(' ') }
    default: return clockInput(word, words) ?? {}
  }
}

export const WORD_NAMES = Object.freeze(Object.keys(WORDS))

const ALIASES = Object.freeze({
  advance: 'loop-advance', sign: 'loop-sign', raise: 'deadlock-raise',
  resolve: 'deadlock-resolve', forward: 'deadlock-forward', scan: 'deadlock-scan',
})

/** The WORDS key a typed word runs. */
export const wordOf = word => ALIASES[word] ?? word

/** Whether a typed word runs something. */
export const hasWord = word => WORDS[wordOf(word)] !== undefined

/** Who is acting. */
export function callerOf(as, bound) {
  const seat = bound === '' ? undefined : bound
  need(seat === undefined || as === undefined || as === seat,
    `this seat is bound to ${seat}; it cannot act as ${as}`)
  return seat ?? as
}

/** The JSON in `--input FILE`; a parse error says so without quoting the file's text. */
function readInput(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    throw new Error('--input is not valid JSON')
  }
}

const GLOBAL_OPTIONS = ['--dest', '--as', '--input', '--meeting', '--repo', '--tree']

/** The caller of a command line. */
function callerFor(argv, env, person) {
  const as = argOf(argv, '--as')
  need(person || env.DEVOPS_SEAT || as === undefined, 'a typed --as needs the person token')
  return callerOf(as, env.DEVOPS_SEAT)
}

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** The JSON object an `--input FILE` holds; anything else is refused. */
function inputFile(file) {
  const parsed = readInput(file)
  need(isPlainObject(parsed), `--input ${file} must hold a JSON object`)
  return parsed
}

/** The word, folder and input a command line asks for. */
export function inputFor(argv, env = process.env) {
  const [word, ...rest] = argv
  const stop = argv.indexOf('--')
  const options = stop === -1 ? argv : argv.slice(0, stop)
  const dest = argOf(options, '--dest')
  const usage = 'usage: devops-orchestrate WORD --dest DIR [--as AGENT] [--input FILE] [args]'
  need(word !== undefined && dest !== undefined, usage)
  const file = argOf(options, '--input')
  const head = stop === -1 ? rest : rest.slice(0, stop - 1)
  const body = stop === -1 ? [] : argv.slice(stop)
  const flags = [...GLOBAL_OPTIONS, TOKEN_FLAG]
  const kept = head.filter((w, i) => !flags.includes(w) && !flags.includes(head[i - 1]))
  const typed = [...kept, ...body]
  const input = file === undefined ? wordInput(word, typed) : inputFile(file)
  const person = !env.DEVOPS_SEAT && personProof(options, dest, process.env, body)
  input.caller = callerFor(options, env, person)
  requireProof(person || !needsPerson(word, input), word)
  const meeting = argOf(options, '--meeting')
  if (meeting !== undefined) input.meeting = meeting
  for (const key of ['repo', 'tree']) {
    const value = argOf(options, `--${key}`)
    if (value !== undefined) input[key] = value
  }
  return { word, dest, input, person }
}

/** `inputFor`, with a refusal (a forged `--as`, a missing token. */
function loggedInputFor(argv) {
  try {
    return inputFor(argv)
  } catch (error) {
    const dest = argOf(argv, '--dest')
    if (dest !== undefined && argv[0] !== undefined) {
      const claimed = argOf(argv, '--as') ?? process.env.DEVOPS_SEAT ?? null
      recordLog(dest, { word: argv[0], caller: claimed, ok: false, error: error.message })
    }
    throw error
  }
}

/** The command line: WORD, --dest DIR, then the word's arguments. */
function main(argv) {
  const { word, dest, input, person } = loggedInputFor(argv)
  const result = runWord(dest, word, input, { person })
  console.log(JSON.stringify(person ? result : fenceFields(result)))
  return 0
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(`devops-orchestrate: ${error.message}`)
    process.exitCode = 2
  }
}


/**
 * Runs one /devops word on the project at `dest`, logging the outcome. A word that records work waits while a meeting that
 * takes the caller is due (S-09, as authorizeCall does for the tools).
 */
export function runWord(dest, word, input = {}, { roots, person = false } = {}) {
  const run = WORDS[wordOf(word)]
  need(run !== undefined, `unknown /devops word: ${word}`)
  const caller = input.caller ?? null
  try {
    if (GATE_REFUSE_WORDS.includes(wordOf(word))) {
      const due = clockMeetingRefusal(dest, input.caller)
      need(due === undefined, `${wordOf(word)} waits: ${due}`)
    }
    const role = guard(readBoard(dest), wordOf(word), input, {
      person, loopBa: analystOf(dest), mayJudge: judgeFor(dest),
    })
    const result = run({ dest, roots, input: { ...input, granted: role } })
    if (ACTIVITY_WORDS.includes(wordOf(word))) markActive(dest, caller)
    recordLog(dest, { word, caller, ok: true })
    return result
  } catch (error) {
    recordLog(dest, { word, caller, ok: false, error: loggable(error) })
    throw error
  }
}
