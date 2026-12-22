# Project map: index, ranked map, symbols, boundaries

**Contents**

- [The index](#the-index)
- [The ranked map](#the-ranked-map)
- [Module boundaries](#module-boundaries)
- [Measuring](#measuring)

A seat should not read folders to find code. The project keeps a small **index** of its files,
symbols, references and modules; `project_map` turns it into a ranked map that fits a token
budget. Everything here is free and open source, needs no account or key, and runs on the
machine. Optional tools make the index more exact; without them a regex reader still works.

## The index

`.devops/index/index.json` is local: its folder carries a `.gitignore` of `*`, so nothing is
committed even in a shared-config or uninitialised project. It holds:

- **files**: path, module, language, size, content hash, the **method** that read it, the
  imports it declares and the names it uses.
- **symbols**: name, kind, file, line, scope, exported or not.
- **refs**: a file that uses a symbol defined in another file (with a count), or imports it.
- **modules**: files, languages, manifests, entry points and a one-line summary from the
  module's README.
- **folders**: a hash of each folder built from its children.

The schema is validated like `standards.json`: an unknown key or a bad value is an error, and
a stored index that fails validation is rebuilt.

### Which tool reads a file

In this order, per file; each file records its `method`, so the map states its own precision:

1. **SCIP**: an `index.scip` the project already produces, read by the `scip` program
   (`scip print --json`) when it is installed, and by a small built-in decoder otherwise (no
   server either way).
2. **Tree-sitter** (`web-tree-sitter` with `tree-sitter-wasms`): JS/TS, Python, Go, Rust,
   Java and C/C++ tag queries. Runs in a child process, only when both are installed.
3. **Universal Ctags** JSON, only when `ctags` is installed (run as an external program, never
   bundled).
4. **Regex**: line patterns. Always there; the least exact.

The optional tools are the *recommended* tier of `packages.json`: `devops-packages recommend`
(or the `packages_report` tool) says which are missing and the install line.

### Refreshing

A refresh re-reads only the files whose content hash changed and drops the symbols of deleted
files: `devops-index refresh [paths...]` (the package's `devops-index` command; from a checkout,
`node scripts/devops-index.mjs refresh [paths...]`), `project_map` (it refreshes first when the
index is stale), or automatically, once, after a successful `git commit` where an index already
exists (only the files the commit touched; a commit never builds a first index).
`devops-index refresh --full` rebuilds everything; do it after installing a better tool, since
unchanged files keep the method that read them. A file edited after `index.scip` was written is
read by the next tool down until SCIP is regenerated.

Limits: files over 200 KB, generated files (`@generated`, "DO NOT EDIT" in the first lines) and
minified files are listed but not read; at most 200 symbols and 300 used names per file;
at most 6000 files.

## The ranked map

`project_map` ranks the files with PageRank over the reference graph, personalized to the files,
topic or symbol you give (those files come first), and fits the top symbols of each file into
`map.maxTokens` of `standards.json` (default 1024). Output is the tree text, plus the Mermaid
module graph with `mermaid: true`.

- **Researcher**: puts the ranked map in the brief.
- **Coders and Reviewers**: call `project_map` with their files instead of reading folders.
- `symbol_find` says where a symbol is defined (and by which method) and which files use it.
  `reuse_search` asks it first and falls back to the text search, with the same output shape;
  `module_map` reads the index when it is fresh and walks otherwise.
- `project_digest` (optional) runs the local `gitingest` program on the files the map ranks
  first, or prints its install line. It never uses the gitingest.com site.

- `gitdiagram_read` (optional) reads a stored architecture diagram of a **public** GitHub
  repository from the hosted GitDiagram MCP (`https://gitdiagram.com/mcp`), or searches its
  library by name. Use it for a dependency or reference project, never for this project (its
  own map is `project_map`). Only the repository name or search text is sent; a private
  repository is never passed. It needs no key and nothing is installed.

## Module boundaries

`.devops/boundaries.json` holds the dependencies the person allows or forbids between modules,
in the style of dependency-cruiser `forbidden` rules. See *Module boundaries* in
[lint-rules.md](lint-rules.md). The lint gate blocks a change that adds a forbidden edge
(`forbidden-dependency`), and `boundaries_check` lists them. The person sets the rules or
approves a draft built from `module_map`; a seat never edits the file on its own.

With `engine: "dependency-cruiser"` (the `dependency-cruiser` package, recommended tier),
`boundaries_check` takes the edges from dependency-cruiser's own import resolver (tsconfig
paths, aliases, dynamic imports) and applies the same rules to them; without it the built-in
importer runs and the install line is returned. The lint gate always uses the built-in
importer, so it never depends on an optional install.

The built-in importer skips comments and string literals, so an import written in a comment
or an example string is not an edge. It reads JavaScript, TypeScript, Python (dotted names
such as `src.core.engine` resolve to the `src/core` module), C, C++, Rust, Go, Java, Kotlin,
Scala, C#, Terraform and `.csproj` references. `boundaries_check` returns `coverage`: files
past the 3000-file cap, files over 200 KB and languages whose imports it does not read are
listed under `coverage.skipped`, and such a run has scope `partial`, never `all`. With `base`,
it checks the working tree (committed, uncommitted and untracked changes) against the merge
base, and a `base` git cannot resolve is an error. A `boundaries.json` that does not validate
blocks the lint gate rather than skipping the check.

## Measuring

`node scripts/devops-measure.mjs` reports the tokens a seat reads to locate code on a project:
`module_map` plus `reuse_search`, against `project_map` plus `symbol_find`.
