#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { moduleDir } from './devops-packages.mjs'

const GRAMMAR_PACKAGE = 'tree-sitter-wasms'
const PARSER_PACKAGE = 'web-tree-sitter'
const NAME = '@name'
const JS_TAGS = `
(function_declaration name: (identifier) @name) @definition.function
(class_declaration name: (identifier) @name) @definition.class
(method_definition name: (property_identifier) @name) @definition.method
(variable_declarator name: (identifier) @name
  value: [(arrow_function) (function_expression)]) @definition.function`
const TS_TAGS = `
(function_declaration name: (identifier) @name) @definition.function
(class_declaration name: (type_identifier) @name) @definition.class
(interface_declaration name: (type_identifier) @name) @definition.interface
(type_alias_declaration name: (type_identifier) @name) @definition.type
(enum_declaration name: (identifier) @name) @definition.enum
(method_definition name: (property_identifier) @name) @definition.method
(variable_declarator name: (identifier) @name
  value: [(arrow_function) (function_expression)]) @definition.function`
const C_TAGS = `
(function_definition declarator: (function_declarator declarator: (identifier) @name))
  @definition.function
(struct_specifier name: (type_identifier) @name body: (_)) @definition.struct
(enum_specifier name: (type_identifier) @name body: (_)) @definition.enum`
const CPP_TAGS = `${C_TAGS}
(class_specifier name: (type_identifier) @name body: (_)) @definition.class
(function_definition declarator: (function_declarator
  declarator: (field_identifier) @name)) @definition.method`
const GRAMMARS = {
  javascript: { wasm: 'javascript', tags: JS_TAGS },
  typescript: { wasm: 'typescript', tags: TS_TAGS },
  tsx: { wasm: 'tsx', tags: TS_TAGS },
  python: { wasm: 'python', tags: `
(class_definition name: (identifier) @name) @definition.class
(function_definition name: (identifier) @name) @definition.function` },
  go: { wasm: 'go', tags: `
(function_declaration name: (identifier) @name) @definition.function
(method_declaration name: (field_identifier) @name) @definition.method
(type_spec name: (type_identifier) @name) @definition.type` },
  rust: { wasm: 'rust', tags: `
(function_item name: (identifier) @name) @definition.function
(struct_item name: (type_identifier) @name) @definition.struct
(enum_item name: (type_identifier) @name) @definition.enum
(trait_item name: (type_identifier) @name) @definition.trait
(mod_item name: (identifier) @name) @definition.module` },
  java: { wasm: 'java', tags: `
(class_declaration name: (identifier) @name) @definition.class
(interface_declaration name: (identifier) @name) @definition.interface
(enum_declaration name: (identifier) @name) @definition.enum
(method_declaration name: (identifier) @name) @definition.method` },
  c: { wasm: 'c', tags: C_TAGS },
  cpp: { wasm: 'cpp', tags: CPP_TAGS },
}
const EXTENSION_GRAMMAR = { '.tsx': 'tsx', '.ts': 'typescript', '.mts': 'typescript' }
const SCOPE_TYPES = /class|struct|interface|trait|impl|module/

function grammarOf(file) {
  const byExtension = EXTENSION_GRAMMAR[path.extname(file.rel)]
  return GRAMMARS[byExtension ?? file.language]
}

function scopeOf(node) {
  for (let up = node.parent; up; up = up.parent) {
    if (!SCOPE_TYPES.test(up.type)) continue
    const scope = up.childForFieldName('name')?.text
    if (scope !== undefined) return scope
  }
  return undefined
}

const UNEXPORTED_UNLESS_STATED = new Set(['variable_declarator', 'method_definition'])

function exportedOf(def, name) {
  if (def.parent?.type === 'export_statement') return true
  if (def.type === 'variable_declarator') return def.parent?.parent?.type === 'export_statement'
  if (UNEXPORTED_UNLESS_STATED.has(def.type)) return false
  if (def.type.endsWith('_item') || def.type.endsWith('_declaration')) {
    const head = def.text.slice(0, def.text.indexOf('\n') + 1 || def.text.length)
    if (/\b(pub|public|export)\b/.test(head)) return true
    return /^[A-Z]/.test(name) && def.type !== 'class_declaration'
  }
  return !name.startsWith('_')
}

function symbolsOf(query, root) {
  const out = []
  for (const match of query.matches(root)) {
    const name = match.captures.find(c => `@${c.name}` === NAME)?.node
    const def = match.captures.find(c => c.name.startsWith('definition.'))
    if (!name || !def) continue
    out.push({ name: name.text, kind: def.name.slice('definition.'.length),
      line: name.startPosition.row + 1, scope: scopeOf(def.node),
      exported: exportedOf(def.node, name.text) })
  }
  return out
}

async function loadParser(dest) {
  const dir = moduleDir(PARSER_PACKAGE, dest)
  const wasms = moduleDir(GRAMMAR_PACKAGE, dest)
  if (!dir || !wasms) throw new Error('web-tree-sitter or tree-sitter-wasms is not installed')
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  const entry = manifest.exports?.['.']?.import ?? manifest.module ?? manifest.main
  const lib = await import(pathToFileURL(path.join(dir, entry)).href)
  await lib.Parser.init()
  return { lib, wasms: path.join(wasms, 'out') }
}

async function grammarTools(lib, wasms, loaded, grammar) {
  if (!loaded.has(grammar)) {
    const language = await lib.Language.load(path.join(wasms, `tree-sitter-${grammar.wasm}.wasm`))
    const parser = new lib.Parser()
    parser.setLanguage(language)
    loaded.set(grammar, { parser, query: new lib.Query(language, grammar.tags) })
  }
  return loaded.get(grammar)
}

function fileSymbols({ parser, query }, text) {
  const tree = parser.parse(text)
  try {
    return symbolsOf(query, tree.rootNode)
  } finally {
    tree.delete?.()
  }
}

/** One file that fails loses only its own symbols; it falls through to ctags or regex. */
async function run({ dest, files }) {
  const { lib, wasms } = await loadParser(dest)
  const loaded = new Map()
  const results = {}
  for (const file of files) {
    const grammar = grammarOf(file)
    if (!grammar) continue
    try {
      results[file.rel] = fileSymbols(await grammarTools(lib, wasms, loaded, grammar), file.text)
    } catch (error) {
      console.error(`devops-treesitter: ${file.rel}: ${error.message}`)
    }
  }
  for (const { parser } of loaded.values()) parser.delete?.()
  return results
}

const chunks = []
process.stdin.on('data', chunk => chunks.push(chunk))
process.stdin.on('end', () => {
  run(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    .then(results => process.stdout.write(JSON.stringify(results)))
    .catch(error => {
      console.error(`devops-treesitter: ${error.message}`)
      process.exitCode = 1
    })
})
