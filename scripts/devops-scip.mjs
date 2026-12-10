import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { isInstalled } from './devops-packages.mjs'

export const SCIP_FILE = 'index.scip'
const WIRE_VARINT = 0
const WIRE_FIXED64 = 1
const WIRE_BYTES = 2
const WIRE_FIXED32 = 5
const FIELD_SHIFT = 3
const WIRE_MASK = 7
const VARINT_MORE = 0x80
const VARINT_DATA = 0x7f
const FIXED64_BYTES = 8
const FIXED32_BYTES = 4
const DEFINITION_ROLE = 1
const INDEX_DOCUMENTS = 2
const DOC_PATH = 1
const DOC_OCCURRENCES = 2
const OCC_RANGE = 1
const OCC_SYMBOL = 2
const OCC_ROLES = 3
const MAX_SCIP_BYTES = 256 * 1024 * 1024

function readVarint(buf, start) {
  let value = 0
  let scale = 1
  let pos = start
  while (pos < buf.length) {
    const byte = buf[pos]
    pos += 1
    value += (byte & VARINT_DATA) * scale
    if ((byte & VARINT_MORE) === 0) return [value, pos]
    scale *= VARINT_MORE
  }
  throw new Error('index.scip ends inside a number')
}

function skipFixed(buf, pos, wire) {
  const size = wire === WIRE_FIXED64 ? FIXED64_BYTES : FIXED32_BYTES
  if (pos + size > buf.length) throw new Error('index.scip ends inside a field')
  return pos + size
}

function readField(buf, start) {
  const [tag, afterTag] = readVarint(buf, start)
  const num = Math.floor(tag / (1 << FIELD_SHIFT))
  const wire = tag & WIRE_MASK
  if (wire === WIRE_VARINT) {
    const [value, next] = readVarint(buf, afterTag)
    return { num, wire, value, next }
  }
  if (wire === WIRE_BYTES) {
    const [size, from] = readVarint(buf, afterTag)
    if (from + size > buf.length) throw new Error('index.scip ends inside a field')
    return { num, wire, value: buf.subarray(from, from + size), next: from + size }
  }
  if (wire === WIRE_FIXED64 || wire === WIRE_FIXED32) {
    return { num, wire, value: 0, next: skipFixed(buf, afterTag, wire) }
  }
  throw new Error(`index.scip has an unknown field type ${wire}`)
}

function* fieldsOf(buf) {
  let pos = 0
  while (pos < buf.length) {
    const field = readField(buf, pos)
    pos = field.next
    yield field
  }
}

function packedNumbers(buf) {
  const out = []
  let pos = 0
  while (pos < buf.length) {
    const [value, next] = readVarint(buf, pos)
    out.push(value)
    pos = next
  }
  return out
}

function occurrenceOf(buf) {
  const occ = { range: [], symbol: '', roles: 0 }
  for (const f of fieldsOf(buf)) {
    if (f.num === OCC_RANGE && f.wire === WIRE_BYTES) occ.range.push(...packedNumbers(f.value))
    else if (f.num === OCC_RANGE) occ.range.push(f.value)
    else if (f.num === OCC_SYMBOL) occ.symbol = f.value.toString('utf8')
    else if (f.num === OCC_ROLES) occ.roles = f.value
  }
  return occ
}

const LOCAL_SYMBOL = /^local /
const callable = descriptor => (descriptor.endsWith(').') ? 'function' : 'variable')
const TRAILING = /(\(\)\.|#|\.|:|!)$/

/** The plain name and kind of a SCIP symbol string, or null for a local variable. */
export function symbolParts(symbol) {
  if (symbol === '' || LOCAL_SYMBOL.test(symbol)) return null
  const descriptor = symbol.split(' ').pop()
  const kind = descriptor.endsWith('#') ? 'type' : callable(descriptor)
  const bare = descriptor.replace(TRAILING, '').replace(/`/g, '')
  const name = bare.split(/[/#.]/).pop().replace(/\(.*$/, '')
  return name === '' ? null : { name, kind }
}

function addOccurrence(doc, occ) {
  const parts = symbolParts(occ.symbol)
  if (parts === null) return
  if ((occ.roles & DEFINITION_ROLE) === 0) doc.uses[parts.name] = (doc.uses[parts.name] ?? 0) + 1
  else doc.symbols.push({ ...parts, line: (occ.range[0] ?? 0) + 1, exported: true })
}

function documentOf(buf) {
  const doc = { rel: '', symbols: [], uses: {} }
  for (const f of fieldsOf(buf)) {
    if (f.num === DOC_PATH) doc.rel = f.value.toString('utf8')
    if (f.num === DOC_OCCURRENCES) addOccurrence(doc, occurrenceOf(f.value))
  }
  return doc
}

/** The documents of a SCIP index as a Map from relative path to symbols and uses. */
export function parseScip(buf) {
  const docs = new Map()
  for (const f of fieldsOf(buf)) {
    if (f.num !== INDEX_DOCUMENTS || f.wire !== WIRE_BYTES) continue
    const doc = documentOf(f.value)
    if (doc.rel !== '') docs.set(doc.rel, { symbols: doc.symbols, uses: doc.uses })
  }
  return docs
}

const SCIP_PRINT_TIMEOUT_MS = 120000

function documentOfJson(d) {
  const doc = { rel: d.relative_path ?? d.relativePath ?? '', symbols: [], uses: {} }
  for (const o of d.occurrences ?? []) {
    addOccurrence(doc, { symbol: o.symbol ?? '', roles: o.symbol_roles ?? o.symbolRoles ?? 0,
      range: o.range ?? [] })
  }
  return doc
}

function documentsOfJson(index) {
  const docs = new Map()
  for (const d of index.documents ?? []) {
    const doc = documentOfJson(d)
    if (doc.rel !== '') docs.set(doc.rel, { symbols: doc.symbols, uses: doc.uses })
  }
  return docs
}

/**
 * The documents of an index.scip as read by the scip program (`scip print --json`), the
 * reference reader; null when the program fails or prints something else.
 */
function readScipWithCli(file) {
  const ran = spawnSync('scip', ['print', '--json', file], {
    encoding: 'utf8', shell: false, timeout: SCIP_PRINT_TIMEOUT_MS, maxBuffer: MAX_SCIP_BYTES,
  })
  if (ran.status !== 0) return null
  try {
    return documentsOfJson(JSON.parse(ran.stdout))
  } catch {
    return null
  }
}

/**
 * The project's index.scip as a Map, or null when it is absent, too big or unreadable. The scip
 * program reads it when installed; the built-in reader is the fallback.
 */
export function readScip(dest) {
  const file = path.join(dest, SCIP_FILE)
  try {
    if (fs.statSync(file).size > MAX_SCIP_BYTES) return null
    const viaCli = isInstalled('scip', dest) ? readScipWithCli(file) : null
    return viaCli ?? parseScip(fs.readFileSync(file))
  } catch {
    return null
  }
}
