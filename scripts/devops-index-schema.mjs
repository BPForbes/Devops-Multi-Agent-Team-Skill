import { METHODS } from './devops-extract.mjs'

const TOP_KEYS = ['schemaVersion', 'files', 'symbols', 'refs', 'modules', 'folders']
const FILE_KEYS = [
  'language', 'module', 'size', 'mtime', 'hash', 'method', 'imports', 'uses', 'skip',
]
const SYMBOL_KEYS = ['name', 'kind', 'file', 'line', 'scope', 'exported']
const REF_KEYS = ['from', 'to', 'symbol', 'count']
const MODULE_KEYS = ['files', 'languages', 'manifests', 'entryPoints', 'summary']
const SKIPS = ['generated', 'minified', 'too-large']

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const isText = v => typeof v === 'string' && v !== ''
const isCount = v => Number.isInteger(v) && v >= 0
const isLine = v => Number.isInteger(v) && v >= 1
const isTextList = v => Array.isArray(v) && v.every(isText)
const isCountMap = v => isObject(v) && Object.values(v).every(isCount)

const unknown = (value, known, where) => Object.keys(value)
  .filter(key => !known.includes(key)).map(key => `${where}.${key} is not a known key`)

function check(value, where, rules) {
  return Object.entries(rules).flatMap(([key, [ok, message, required]]) => {
    if (value[key] === undefined) return required ? [`${where}.${key} is missing`] : []
    return ok(value[key]) ? [] : [`${where}.${key} ${message}`]
  })
}

const FILE_RULES = {
  module: [isText, 'must be a module id', true],
  size: [isCount, 'must be a whole number', true],
  mtime: [v => typeof v === 'number' && v >= 0, 'must be a number', true],
  language: [isText, 'must be a language id'],
  hash: [isText, 'must be a hash'],
  method: [v => METHODS.includes(v), `must be one of ${METHODS.join(', ')}`],
  imports: [isTextList, 'must be a list of imports'],
  uses: [isCountMap, 'must map names to counts'],
  skip: [v => SKIPS.includes(v), `must be one of ${SKIPS.join(', ')}`],
}
const SYMBOL_RULES = {
  name: [isText, 'must be a name', true], kind: [isText, 'must be a kind', true],
  file: [isText, 'must be a path', true], line: [isLine, 'must be a line number', true],
  exported: [v => typeof v === 'boolean', 'must be true or false', true],
  scope: [isText, 'must be a name'],
}
const REF_RULES = {
  from: [isText, 'must be a path', true], to: [isText, 'must be a path', true],
  count: [isLine, 'must be a whole number above 0', true], symbol: [isText, 'must be a name'],
}
const MODULE_RULES = {
  files: [isCount, 'must be a whole number', true],
  languages: [isCountMap, 'must map languages to counts', true],
  manifests: [isTextList, 'must be a list of file names', true],
  entryPoints: [isTextList, 'must be a list of paths', true],
  summary: [isText, 'must be text'],
}

function rowProblems(row, where, keys, rules) {
  if (!isObject(row)) return [`${where} must be an object`]
  return [...unknown(row, keys, where), ...check(row, where, rules)]
}

function mapProblems(map, where, keys, rules) {
  if (!isObject(map)) return [`${where} must be an object`]
  return Object.entries(map).flatMap(([id, row]) => rowProblems(row, `${where}.${id}`, keys, rules))
}

function listProblems(list, where, keys, rules) {
  if (!Array.isArray(list)) return [`${where} must be a list`]
  return list.flatMap((row, i) => rowProblems(row, `${where}[${i}]`, keys, rules))
}

/** Problems with an index; unknown keys are errors, as in standards.json. */
export function indexProblems(index) {
  if (!isObject(index)) return ['index must be an object']
  const folders = isObject(index.folders) && Object.values(index.folders).every(isText)
  return [
    ...unknown(index, TOP_KEYS, 'index'),
    ...(index.schemaVersion === 1 ? [] : ['schemaVersion must be 1']),
    ...mapProblems(index.files, 'files', FILE_KEYS, FILE_RULES),
    ...listProblems(index.symbols, 'symbols', SYMBOL_KEYS, SYMBOL_RULES),
    ...listProblems(index.refs, 'refs', REF_KEYS, REF_RULES),
    ...mapProblems(index.modules, 'modules', MODULE_KEYS, MODULE_RULES),
    ...(folders ? [] : ['folders must map paths to hashes']),
  ]
}
