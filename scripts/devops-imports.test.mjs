import assert from 'node:assert/strict'
import test from 'node:test'

import { importSites, importsOf } from './devops-imports.mjs'

const JS = [
  '// import gone from "./comment.js"',
  'const note = "import gone from \'./string.js\'"',
  'import kept from "./kept.js"',
  'export * from "../up.js"',
  'const later = require("./required.js")',
].join('\n')

test('imports in comments and string literals are skipped, and each site keeps its line', () => {
  assert.deepEqual(importSites('src/a.js', JS, 'javascript'), [
    { imp: 'src/kept.js', line: 3 }, { imp: 'up.js', line: 4 },
    { imp: 'src/required.js', line: 5 }])
  assert.deepEqual(importsOf('src/a.js', JS, 'javascript'),
    ['src/kept.js', 'up.js', 'src/required.js'])
})

test('Python imports keep their dotted path, and relative ones resolve from the file', () => {
  const text = 'from ..core import engine\nfrom a.b.c import d\nimport a.b, c as d\n# import x\n'
  assert.deepEqual(importsOf('src/ui/page.py', text, 'python'),
    ['src/core', { name: 'a.b.c' }, { name: 'a.b' }, { name: 'c' }])
})

test('Go blocks, JVM and C# imports give module segments', () => {
  const go = 'import (\n  "fmt"\n  "example.com/x/core"\n)\nimport "example.com/y/ui"\n'
  assert.deepEqual(importSites('main.go', go, 'go'), [
    { imp: { segments: ['example.com', 'x', 'core'] }, line: 3 },
    { imp: { segments: ['example.com', 'y', 'ui'] }, line: 5 }])
  assert.deepEqual(importsOf('A.java', 'import static com.acme.Util.trim;\n', 'java'),
    [{ segments: ['com', 'acme', 'Util', 'trim'] }])
  assert.deepEqual(importsOf('a.kt', 'import com.acme.core.Engine\n', 'kotlin'),
    [{ segments: ['com', 'acme', 'core', 'Engine'] }])
  assert.deepEqual(importsOf('a.cs', 'using Acme.Core;\nusing (var x = y) {}\n', 'csharp'),
    [{ segments: ['Acme', 'Core'] }])
})

test('includes, Rust uses, Terraform sources and project references', () => {
  assert.deepEqual(importsOf('a.c', '#include "core/e.h"\n#include <stdio.h>\n', 'c'),
    ['core/e.h', { rootRelative: 'core/e.h' }])
  assert.deepEqual(importsOf('a.rs', 'use crate::core;\npub use engine::run;\n', 'rust'),
    [{ name: 'crate' }, { name: 'engine' }])
  const tf = '# source = "../old"\nmodule "x" {\n  source = "../modules/net"\n}\n'
  assert.deepEqual(importSites('env/main.tf', tf, 'terraform'), [{ imp: 'modules/net', line: 3 }])
  const proj = '<!-- <ProjectReference Include="..\\Old\\Old.csproj" /> -->\n'
    + '<ProjectReference Include="..\\Core\\Core.csproj" />'
  assert.deepEqual(importsOf('app/App.csproj', proj, 'xml'), ['Core'])
})

test('a language with no reader has no imports', () => {
  assert.deepEqual(importsOf('a.swift', 'import Core\n', 'swift'), [])
})
