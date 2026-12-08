import { expect, test } from 'claude-code/testing'

import { flagNote, lintRows, memoryCommand, overrideArgs, overrideText } from './memory'

test('free words after /devops override become the reason; flags are kept as typed', () => {
  expect(overrideArgs(['ship', 'it', '--case', 'retry', '--of', 'qa'])).toEqual([
    '--case', 'retry', '--of', 'qa', '--reason', 'ship it',
  ])
  expect(overrideArgs(['--reason', 'because', '--approach', 'sleep'])).toEqual([
    '--reason', 'because', '--approach', 'sleep',
  ])
  expect(overrideArgs([])).toBeUndefined()
  expect(overrideArgs(['--case', 'retry'])).toBeUndefined()
})

test('/devops memory runs a read, or the person\'s forget, and nothing else', () => {
  expect(memoryCommand([])).toEqual(['list', '--limit', '20'])
  expect(memoryCommand(['flags'])).toEqual(['flags', '--limit', '20'])
  expect(memoryCommand(['forget', 'ln-0a0a0a0a'])).toEqual(['forget', 'ln-0a0a0a0a'])
  expect(memoryCommand(['forget'])).toBeUndefined()
  expect(memoryCommand(['rm', '-rf'])).toBeUndefined()
})

test('lint findings are cut to ten rows and carry the rule, file and text', () => {
  const findings = Array.from({ length: 14 }, (_, i) => ({
    file: `f${i}.ts`, rule: 'long-line', remark: 'too long',
  }))
  const rows = JSON.parse(lintRows(findings)) as { file: string }[]
  expect(rows.length).toBe(10)
  expect(rows[0]).toEqual({ rule: 'long-line', file: 'f0.ts', finding: 'too long' })
})

test('what the person is told: the override id, and the flags a rule raised', () => {
  expect(overrideText('{"entry":{"id":"fb-0a0a0a0a"}}')).toContain('fb-0a0a0a0a')
  expect(overrideText('boom')).toBe('boom')
  expect(flagNote('{"recorded":1,"flags":[{"text":"lint rule x has 3 reported false positives"}]}'))
    .toContain('For the person: lint rule x has 3 reported false positives')
  expect(flagNote('{"recorded":1,"flags":[]}')).toBe('')
  expect(flagNote('not json')).toBe('')
})
