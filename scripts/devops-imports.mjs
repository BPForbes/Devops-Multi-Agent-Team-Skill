import path from 'node:path'

const C_STYLE = { line: ['//'], block: [['/*', '*/']], quotes: ['"', "'"] }
const SYNTAX = {
  javascript: { ...C_STYLE, quotes: ['"', "'", '`'] },
  typescript: { ...C_STYLE, quotes: ['"', "'", '`'] },
  c: C_STYLE,
  cpp: C_STYLE,
  java: C_STYLE,
  kotlin: C_STYLE,
  scala: C_STYLE,
  csharp: C_STYLE,
  go: { ...C_STYLE, quotes: ['"', "'", '`'] },
  rust: { ...C_STYLE, quotes: ['"'] },
  python: { line: ['#'], block: [], quotes: ['"""', "'''", '"', "'"] },
  terraform: { line: ['#', '//'], block: [['/*', '*/']], quotes: ['"'] },
  xml: { line: [], block: [['<!--', '-->']], quotes: [] },
}

/** The languages whose imports the extractor reads; boundary checks report the others. */
export const IMPORT_LANGUAGES = new Set(Object.keys(SYNTAX).filter(id => id !== 'xml'))

const MULTILINE = new Set(['`', '"""', "'''"])

function stringEnd(text, from, quote) {
  for (let j = from; j < text.length; j++) {
    if (text[j] === '\\') {
      j += 1
      continue
    }
    if (text.startsWith(quote, j)) return j + quote.length
    if (text[j] === '\n' && !MULTILINE.has(quote)) return j
  }
  return text.length
}

function blank(chars, from, to) {
  for (let k = from; k < to; k++) if (chars[k] !== '\n') chars[k] = ' '
}

function commentEnd(text, at, syntax) {
  if (syntax.line.some(mark => text.startsWith(mark, at))) {
    const newline = text.indexOf('\n', at)
    return newline < 0 ? text.length : newline
  }
  const block = syntax.block.find(([open]) => text.startsWith(open, at))
  if (!block) return undefined
  const close = text.indexOf(block[1], at + block[0].length)
  return close < 0 ? text.length : close + block[1].length
}

/**
 * The text with comments blanked (newlines kept, so offsets and lines stay put) and the spans of
 * its string literals, so an import written in a comment or an example string is not read.
 */
export function scanCode(text, syntax) {
  const chars = [...text]
  const strings = []
  let at = 0
  while (at < text.length) {
    const quote = syntax.quotes.find(q => text.startsWith(q, at))
    if (quote) {
      const end = stringEnd(text, at + quote.length, quote)
      strings.push([at, end])
      at = end
      continue
    }
    const end = commentEnd(text, at, syntax)
    if (end === undefined) {
      at += 1
      continue
    }
    blank(chars, at, end)
    at = end
  }
  return { code: chars.join(''), strings }
}

function inside(spans, offset) {
  let low = 0
  let high = spans.length - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const [start, end] = spans[mid]
    if (offset < start) high = mid - 1
    else if (offset >= end) low = mid + 1
    else return true
  }
  return false
}

function lineFinder(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1)
  return offset => {
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (starts[mid] <= offset) low = mid
      else high = mid - 1
    }
    return low + 1
  }
}

const JS_IMPORT = /(?:\bfrom\s+|\brequire\(\s*|\bimport\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]*)['"]/g
const PY_RELATIVE = /^[ \t]*from[ \t]+(\.+)([\w.]*)[ \t]+import\b/gm
const PY_FROM = /^[ \t]*from[ \t]+([A-Za-z_][\w.]*)[ \t]+import\b/gm
const PY_NAME = '[A-Za-z_][\\w.]*(?:[ \\t]+as[ \\t]+\\w+)?'
const PY_NAMES = `${PY_NAME}(?:[ \\t]*,[ \\t]*${PY_NAME})*`
const PY_IMPORT = new RegExp(`^[ \\t]*import[ \\t]+(${PY_NAMES})`, 'gm')
const C_INCLUDE = /^[ \t]*#[ \t]*include[ \t]+"([^"]+)"/gm
const RUST_USE = /^[ \t]*(?:pub[ \t]+)?(?:use|extern[ \t]+crate)[ \t]+([A-Za-z_]\w*)/gm
const GO_SINGLE = /\bimport[ \t]+(?:[\w.]+[ \t]+)?"([\w./-]+\/[\w./-]+)"/g
const GO_BLOCK = /\bimport[ \t]*\(([^)]*)\)/g
const GO_PATH = /"([\w./-]+\/[\w./-]+)"/g
const JVM_IMPORT = /^[ \t]*import[ \t]+(?:static[ \t]+)?([A-Za-z_][\w.]*)/gm
const CS_ALIAS = String.raw`(?:\w+[ \t]*=[ \t]*)?`
const CS_USING = new RegExp(
  String.raw`^[ \t]*using[ \t]+(?:static[ \t]+)?${CS_ALIAS}([A-Za-z_][\w.]*)[ \t]*;`, 'gm')
const TF_SOURCE = /\bsource\s*=\s*"(\.{1,2}\/[^"]+)"/g
const PROJECT_REFERENCE = /<ProjectReference\s+Include="([^"]+)"/g

function pythonSites(ctx) {
  const { dir, matches, add, push } = ctx
  for (const m of matches(PY_RELATIVE)) {
    const up = '../'.repeat(m[1].length - 1)
    add(path.posix.normalize(path.posix.join(dir, up, m[2].replace(/\./g, '/'))), m)
  }
  for (const m of matches(PY_FROM)) push({ name: m[1] }, m)
  for (const m of matches(PY_IMPORT)) {
    for (const part of m[1].split(',')) push({ name: part.trim().split(/\s+/)[0] }, m)
  }
}

function goSites({ matches, push }) {
  for (const m of matches(GO_SINGLE)) push({ segments: m[1].split('/') }, m)
  for (const block of matches(GO_BLOCK)) {
    const start = block.index + block[0].indexOf('(') + 1
    for (const m of block[1].matchAll(GO_PATH)) {
      push({ segments: m[1].split('/') }, { index: start + m.index })
    }
  }
}

const SITE_READERS = {
  javascript: ({ matches, add, relative }) => {
    for (const m of matches(JS_IMPORT)) add(relative(m[1]), m)
  },
  python: pythonSites,
  c: ({ matches, add, relative, push }) => {
    for (const m of matches(C_INCLUDE)) {
      add(relative(m[1]), m)
      push({ rootRelative: m[1] }, m)
    }
  },
  rust: ({ matches, push }) => {
    for (const m of matches(RUST_USE)) push({ name: m[1] }, m)
  },
  go: goSites,
  java: ({ matches, push }) => {
    for (const m of matches(JVM_IMPORT)) push({ segments: m[1].split('.') }, m)
  },
  csharp: ({ matches, push }) => {
    for (const m of matches(CS_USING)) push({ segments: m[1].split('.') }, m)
  },
  terraform: ({ matches, add, relative }) => {
    for (const m of matches(TF_SOURCE)) add(relative(m[1]), m)
  },
  csproj: ({ matches, add, relative }) => {
    for (const m of matches(PROJECT_REFERENCE)) {
      add(path.posix.dirname(relative(m[1].replace(/\\/g, '/'))), m)
    }
  },
}
const READER_OF = { typescript: 'javascript', cpp: 'c', kotlin: 'java', scala: 'java' }

function readerFor(rel, language) {
  if (rel.endsWith('.csproj')) return { reader: SITE_READERS.csproj, syntax: SYNTAX.xml }
  const reader = SITE_READERS[READER_OF[language] ?? language]
  return reader && { reader, syntax: SYNTAX[language] }
}

/**
 * The imports a file declares, each with the line that declares it: relative paths, includes,
 * package names and module segments. Comments and string literals are skipped.
 */
export function importSites(rel, text, language) {
  const found = readerFor(rel, language)
  if (!found) return []
  const { code, strings } = scanCode(text, found.syntax)
  const lineOf = lineFinder(text)
  const dir = path.posix.dirname(rel)
  const out = []
  const push = (imp, m) => out.push({ imp, line: lineOf(m.index) })
  const ctx = {
    dir, push,
    relative: spec => path.posix.normalize(path.posix.join(dir, spec)),
    add: (target, m) => { if (target && !target.startsWith('..')) push(target, m) },
    matches: pattern => [...code.matchAll(pattern)].filter(m => !inside(strings, m.index)),
  }
  found.reader(ctx)
  return out.sort((a, b) => a.line - b.line)
}

/** The imports a file declares, without their lines. */
export const importsOf = (rel, text, language) =>
  importSites(rel, text, language).map(site => site.imp)
