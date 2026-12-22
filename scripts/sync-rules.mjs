#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMain } from './devops-main.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REFERENCES = 'skills/devops-multi-agent-team/references'
/** A reference longer than this many lines lists its sections under its title. */
const CONTENTS_OVER = 100
const CONTENTS = /^\*\*Contents\*\*\n\n(?:- .*\n)+\n/m
const TITLE = /^# .+\n\n/m
const FENCED = /^```[\s\S]*?^```/gm
const SECTION = /^## (.+)$/gm
/** Each installed rule file and the reference whose summary block it is generated from. */
export const RULE_SOURCES = [
  {
    rule: 'clean-code', title: 'Clean code', reference: 'clean-code.md', also: 'oop-principles.md',
  },
  { rule: 'comments', title: 'Comments and documentation', reference: 'comment-standards.md' },
]

function summaryOf(text, rule) {
  const begin = `<!-- rules:begin ${rule} -->`
  const start = text.indexOf(begin)
  const end = text.indexOf('<!-- rules:end -->', start)
  if (start === -1 || end === -1) throw new Error(`no ${begin} block`)
  return text.slice(start + begin.length, end).trim()
}

/** The rule file as generated from its reference. */
export function renderRule({ rule, title, reference, also }, root = ROOT) {
  const text = fs.readFileSync(path.join(root, REFERENCES, reference), 'utf8')
  const files = [reference, also].filter(Boolean).map(f => `\`references/${f}\``).join(' and ')
  const pointer = `Full standard: ${files} in the devops-multi-agent-team skill.`
  return `# ${title}\n\n${summaryOf(text, rule)}\n\n${pointer}\n`
}

/** The files whose text is not the wanted one; writes them when `write`. */
function outOfDate(wanted, { write, root }) {
  return wanted.filter(({ rel, text }) => {
    const file = path.join(root, rel)
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    if (current === text) return false
    if (write) fs.writeFileSync(file, text)
    return true
  }).map(({ rel }) => rel)
}

/** Rule files that differ from what their reference generates; writes them when `write`. */
export function syncRules({ write = false, root = ROOT } = {}) {
  const rules = RULE_SOURCES.map(source => ({
    rel: `rules/${source.rule}.md`, text: renderRule(source, root),
  }))
  return outOfDate(rules, { write, root })
}

/** The anchor GitHub gives a heading. */
const anchorOf = heading => heading.toLowerCase()
  .replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-')

/** A long reference with its `##` sections listed under the title; a short one without a list. */
export function withContents(text) {
  const bare = text.replace(CONTENTS, '')
  if (bare.trimEnd().split('\n').length <= CONTENTS_OVER) return bare
  const sections = [...bare.replace(FENCED, '').matchAll(SECTION)]
    .map(([, heading]) => `- [${heading}](#${anchorOf(heading)})`)
  return bare.replace(TITLE, title => `${title}**Contents**\n\n${sections.join('\n')}\n\n`)
}

/** References whose contents list does not match their sections; writes them when `write`. */
export function syncContents({ write = false, root = ROOT } = {}) {
  const pages = fs.globSync('skills/*/references/*.md', { cwd: root }).sort()
    .map(rel => ({ rel, text: withContents(fs.readFileSync(path.join(root, rel), 'utf8')) }))
  return outOfDate(pages, { write, root })
}

if (isMain(import.meta.url)) {
  const check = process.argv.includes('--check')
  const changed = [...syncRules({ write: !check }), ...syncContents({ write: !check })]
  if (check && changed.length > 0) {
    console.error(`out of date (run npm run rules): ${changed.join(', ')}`)
    process.exitCode = 1
  } else {
    const synced = 'rules and contents lists are in sync'
    console.log(changed.length > 0 ? `wrote ${changed.join(', ')}` : synced)
  }
}
