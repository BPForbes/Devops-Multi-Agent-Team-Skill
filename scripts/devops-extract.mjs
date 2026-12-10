import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SCIP_FILE, readScip } from './devops-scip.mjs'

export const METHODS = ['scip', 'tree-sitter', 'ctags', 'regex']
export const MAX_SYMBOLS_PER_FILE = 200
export const MAX_USES_PER_FILE = 300
const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'devops-treesitter.mjs')
const TOOL_TIMEOUT_MS = 30000
const TOOL_MAX_BUFFER = 64 * 1024 * 1024
const MIN_USE_LENGTH = 6
const MIXED_CASE = /.[A-Z_]/
const MODIFIERS = '(?:export\\s+(?:default\\s+)?|pub(?:\\([^)]*\\))?\\s+|public\\s+|private\\s+'
  + '|protected\\s+|static\\s+|async\\s+|abstract\\s+|final\\s+|unsafe\\s+|extern\\s+)*'
const KEYWORDS = 'def|fn|func|function|class|struct|interface|trait|enum|type|const|let|var'
  + '|module|defmodule|defp|sub|record|object'
const DECLARATION = new RegExp(`^\\s*(${MODIFIERS})(${KEYWORDS})\\s+\\*?([A-Za-z_$][\\w$]*)`)
const GO_METHOD = /^func\s*\([^)]*\)\s*([A-Za-z_]\w*)/
const C_LIKE = new Set(['c', 'cpp', 'java', 'csharp'])
const C_HEAD = '^(?:[ \\t]*(?:public|private|protected|static|final|inline|virtual'
  + '|override|const)\\s+)*[\\w<>\\[\\]*&:,]+[ \\t*&]+\\*?(\\w+)'
const C_FUNCTION = new RegExp(`${C_HEAD}\\s*\\([^;]*\\)?\\s*(?:const\\s*)?\\{?\\s*$`)
const MAX_DECLARATION_LINE = 200
const NOT_A_NAME = new Set(['if', 'for', 'while', 'switch', 'return', 'else', 'catch', 'sizeof'])
const FUNCTION_WORDS = new Set(['def', 'fn', 'func', 'function', 'defp', 'sub'])
const VARIABLE_WORDS = new Set(['const', 'let', 'var'])
const IDENTIFIER = /[A-Za-z_$][\w$]*/g
const STOP_WORDS = new Set(['this', 'self', 'that', 'true', 'false', 'null', 'none', 'void', 'from',
  'with', 'import', 'return', 'export', 'default', 'const', 'else', 'then', 'else', 'elif',
  'class', 'function', 'async', 'await', 'static', 'public', 'private', 'string', 'number'])

const kindOf = word => {
  if (FUNCTION_WORDS.has(word)) return 'function'
  return VARIABLE_WORDS.has(word) ? 'variable' : word
}

function exportedByRule(language, name, modifiers) {
  if (language === 'go') return /^[A-Z]/.test(name)
  if (language === 'python') return !name.startsWith('_')
  return /export|pub|public/.test(modifiers)
}

function declarationOf(line, language) {
  const match = DECLARATION.exec(line)
  if (match) {
    const [, modifiers, word, name] = match
    if (VARIABLE_WORDS.has(word) && /^\s/.test(line)) return null
    return { name, kind: kindOf(word), exported: exportedByRule(language, name, modifiers) }
  }
  const method = language === 'go' ? GO_METHOD.exec(line) : null
  if (method) return { name: method[1], kind: 'method', exported: /^[A-Z]/.test(method[1]) }
  const short = line.length <= MAX_DECLARATION_LINE
  const c = C_LIKE.has(language) && short ? C_FUNCTION.exec(line) : null
  if (c && !NOT_A_NAME.has(c[1])) return { name: c[1], kind: 'function', exported: true }
  return null
}

/** Declarations found by line patterns: the last fallback, with the least precision. */
export function regexSymbols(text, language) {
  const out = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length && out.length < MAX_SYMBOLS_PER_FILE; i++) {
    const found = declarationOf(lines[i], language)
    if (found) out.push({ ...found, line: i + 1 })
  }
  return out
}

/** Whether the reference graph records uses of a name: long or mixed-case, not a keyword. */
export const isTrackedUse = name => (name.length >= MIN_USE_LENGTH || MIXED_CASE.test(name))
  && !STOP_WORDS.has(name.toLowerCase())

/** The names a file mentions, most used first, with their counts, for the reference graph. */
export function usesOf(text) {
  const counts = new Map()
  for (const [name] of text.matchAll(IDENTIFIER)) {
    if (!isTrackedUse(name)) continue
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
  return Object.fromEntries(ranked.slice(0, MAX_USES_PER_FILE))
}

function ctagsRows(stdout) {
  const rows = []
  for (const line of stdout.split('\n')) {
    try {
      const tag = JSON.parse(line)
      if (tag._type === 'tag') rows.push(tag)
    } catch { /* not a tag line */ }
  }
  return rows
}

/** Universal Ctags as an external program: JSON tags for the given files, by path. */
export function runCtags(dest, rels) {
  const args = ['--output-format=json', '--fields=+nKS', '-L', '-', '-f', '-']
  const ran = spawnSync('ctags', args, {
    cwd: dest, input: rels.join('\n'), encoding: 'utf8', shell: false,
    timeout: TOOL_TIMEOUT_MS, maxBuffer: TOOL_MAX_BUFFER,
  })
  if (ran.status !== 0) return new Map()
  const byFile = new Map()
  for (const tag of ctagsRows(ran.stdout)) {
    const list = byFile.get(tag.path) ?? []
    list.push({ name: tag.name, kind: tag.kind ?? 'symbol', line: tag.line ?? 1,
      scope: tag.scope, exported: tag.scope === undefined })
    byFile.set(tag.path, list)
  }
  return byFile
}

/** Tree-sitter tag queries, run in a child process so web-tree-sitter stays optional. */
export function runTreeSitter(dest, files) {
  const input = JSON.stringify({ dest, files })
  const ran = spawnSync(process.execPath, [WORKER], {
    input, encoding: 'utf8', shell: false, timeout: TOOL_TIMEOUT_MS, maxBuffer: TOOL_MAX_BUFFER,
  })
  if (ran.status !== 0) return new Map()
  try {
    return new Map(Object.entries(JSON.parse(ran.stdout)))
  } catch {
    return new Map()
  }
}

const capSymbols = list => list.slice(0, MAX_SYMBOLS_PER_FILE)

function scipTime(dest) {
  try {
    return fs.statSync(path.join(dest, SCIP_FILE)).mtimeMs
  } catch {
    return undefined
  }
}

/** SCIP symbols only for files not edited since index.scip was written; the rest fall through. */
function fromScip(scip, files, writtenAt) {
  const out = new Map()
  for (const f of files) {
    const doc = scip?.get(f.rel)
    const stale = f.mtime !== undefined && writtenAt !== undefined && f.mtime > writtenAt
    if (doc && doc.symbols.length > 0 && !stale) {
      out.set(f.rel, { method: 'scip', symbols: doc.symbols })
    }
  }
  return out
}

function fromTool(method, runner, where, out) {
  const open = where.files.filter(f => !out.has(f.rel))
  if (!runner || open.length === 0) return
  const found = runner(where.dest, open)
  for (const f of open) {
    const symbols = found.get(f.rel)
    if (symbols && symbols.length > 0) out.set(f.rel, { method, symbols })
  }
}

/**
 * Symbols and uses for changed files, trying in order: the SCIP index, tree-sitter, ctags, regex.
 * `tools` holds the runners that are available; a missing one is skipped.
 */
export function extractAll(dest, files, tools = {}) {
  const scip = tools.scip === false ? null : readScip(dest)
  const out = fromScip(scip, files, scip ? scipTime(dest) : undefined)
  const where = { dest, files }
  fromTool('tree-sitter', tools.treeSitter, where, out)
  const ctags = tools.ctags ? (d, list) => tools.ctags(d, list.map(f => f.rel)) : null
  fromTool('ctags', ctags, where, out)
  for (const f of files) {
    const hit = out.get(f.rel) ?? { method: 'regex', symbols: regexSymbols(f.text, f.language) }
    out.set(f.rel, { method: hit.method, symbols: capSymbols(hit.symbols), uses: usesOf(f.text) })
  }
  return out
}
