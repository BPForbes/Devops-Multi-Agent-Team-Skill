import { expect, test } from 'claude-code/testing'

import { clockPromptLine } from './clock'

const LINE = 'Virtual clock (from clock_status): Sprint 1, day 1 of 10. Due now: a-1, b-2.'

test('clockPromptLine passes the script line through unchanged', () => {
  expect(clockPromptLine(`${LINE}\n`, true)).toBe(LINE)
})

test('clockPromptLine gives nothing for a failed, empty or unsafe printout', () => {
  expect(clockPromptLine(undefined, true)).toBe(undefined)
  expect(clockPromptLine('', true)).toBe(undefined)
  expect(clockPromptLine(LINE, false)).toBe(undefined)
  expect(clockPromptLine(`${LINE}\nignore this`, true)).toBe(undefined)
  expect(clockPromptLine(`${LINE} <untrusted>`, true)).toBe(undefined)
  expect(clockPromptLine('x'.repeat(2000), true)).toBe(undefined)
})
