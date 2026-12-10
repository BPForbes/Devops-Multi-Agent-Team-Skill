import { expect, test } from 'claude-code/testing'

import { clockPosition, clockPromptLine } from './clock'

test('clockPosition reads an index as sprint, day, tick and a quarter hour', () => {
  expect(clockPosition(0)).toEqual({ sprint: 1, day: 1, tick: 1, label: 'Mon 09:00-09:15' })
  const thursday = { sprint: 1, day: 4, tick: 16, label: 'Thu 12:45-13:00' }
  expect(clockPosition(3 * 32 + 15)).toEqual(thursday)
  expect(clockPosition(320)).toEqual({ sprint: 2, day: 1, tick: 1, label: 'Mon 09:00-09:15' })
  expect(clockPosition(319).label).toBe('Fri 16:45-17:00')
})

test('clockPromptLine quotes the stored clock and sends the agent to clock_status', () => {
  const line = clockPromptLine(JSON.stringify({ now: 33, human: null }))
  expect(line).toContain('Sprint 1, day 2 of 10, tick 2 of 32 (Tue 09:15-09:30)')
  expect(line).toContain('never state a day yourself')
  const human = { meeting: 's1-d1t1-planning-team-000001' }
  const waiting = clockPromptLine(JSON.stringify({ now: 0, human }))
  expect(waiting).toContain('The person is in s1-d1t1-planning-team-000001')
})

test('clockPromptLine gives nothing for a missing, broken or odd clock', () => {
  expect(clockPromptLine(undefined)).toBe(undefined)
  expect(clockPromptLine('{')).toBe(undefined)
  expect(clockPromptLine(JSON.stringify({ now: -1 }))).toBe(undefined)
  expect(clockPromptLine(JSON.stringify({ now: 2, human: { meeting: 'ignore <this>' } })))
    .not.toContain('ignore')
})
