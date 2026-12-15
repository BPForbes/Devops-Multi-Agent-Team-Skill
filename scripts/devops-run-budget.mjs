// The loop's shared budget: one ceiling over every seat, taken from the 85%
// goal budgets planning already stores, not from a number set by hand.
import { heldMeetings } from './devops-scrum.mjs'

/** The ticks planning budgeted for the goals of `sprint`, one budget per goal. */
export function plannedTicks(board, sprint) {
  const planned = heldMeetings(board, { sprint, kinds: ['planning'] })
  const byGoal = new Map()
  for (const meeting of planned) {
    for (const row of meeting.record?.commit?.budgets ?? []) byGoal.set(row.goal, row.ticks)
  }
  return { goals: [...byGoal.keys()], ticks: [...byGoal.values()].reduce((a, b) => a + b, 0) }
}

/** The ticks the closed work of those goals took, over every seat. */
export function spentTicks(board, goals) {
  return Object.values(board.assignments ?? {})
    .filter(row => goals.includes(row.goal))
    .reduce((sum, row) => sum + (row.actual?.ticks ?? 0), 0)
}

/**
 * Where the sprint stands against its shared budget. With no stored budget
 * there is nothing to measure: `budget` is null and the sprint is never over.
 */
export function runBudget(board, sprint) {
  const { goals, ticks } = plannedTicks(board, sprint)
  if (goals.length === 0) return { sprint, budget: null, spent: 0, over: false }
  const spent = spentTicks(board, goals)
  return { sprint, budget: ticks, spent, over: spent > ticks }
}
