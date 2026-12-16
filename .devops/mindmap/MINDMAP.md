# Repository mind map

Generated 2026-12-16T02:37:07.005Z by `mindmap_build` (`devops-mindmap build --save`). Do not edit by hand.

271 code files, 85 docs, 14 modules, 3308 symbols, 8335 call links, 7 libraries.

**How to use it.** Read the overview below for a question about the project; read on for the detail. Ask `mindmap_query` (symbol, file, module, library, search) for exact definitions, signatures, callers, importers, tests and docs instead of reading files to find them. Run `mindmap_status` first: only the files it lists as changed need re-reading. Before writing a new function, look it up here and in **Possible duplicates**.

## devops-multi-agent-team: at a glance

A multi-agent DevOps workflow for Cursor and Claude Code: a skill, agents and commands, plus: A language setup file (`languages.json`, explained in `LANGUAGES.md`) that says what build, test, lint, sc

**Size:** 271 code files (javascript 251, typescript 19, shell 1), 85 docs, 14 modules, 3308 functions and types.
**Starts at:** `scripts/devops-setup.mjs`, `mcp/server.mjs`, `scripts/devops-research.mjs`, `scripts/devops-mindmap.mjs`, `scripts/devops-tags.mjs`, `scripts/devops-ghas.mjs`, `scripts/devops-comments.mjs`, `scripts/devops-stories.mjs`, `scripts/devops-cleanup.mjs`, `scripts/devops-lint.mjs`, `scripts/devops-config.mjs`, `scripts/devops-claude-settings.mjs`
**Run with:** `npm run check` (node scripts/check-languages.mjs); `npm run test` (node scripts/check-languages.mjs && node scripts/s); `npm run rules` (node scripts/sync-rules.mjs); `npm run agents` (node scripts/sync-agents.mjs)

**Parts of the code:**
- `scripts/board-state` (42 files): exports isSendBack, emptyBoard, clientSigned, isClosed, activeGoals; uses scripts/permissions-handoff, scripts/people, scripts/words-comms
- `scripts/words-comms` (40 files): exports requestConsult, recordAdvice, leadAdvice, baAdvice, usableAdvice; uses scripts/board-state, scripts/release, scripts/mindmap-research
- `scripts/permissions-handoff` (33 files): exports validateEnvelope, envelopeKinds, seatGaps, describeGaps, isWaived; uses scripts/shared-misc, scripts/board-state, scripts/planning
- `scripts/people` (24 files): exports seatTeam, mayJudge, mayJudgeAllowed, joinRefusal, idleSeats; uses scripts/board-state, scripts/planning, scripts/permissions-handoff
- `scripts/mindmap-research` (23 files): Pure rules: the server builds the map and persists the ledger.; uses scripts/shared-misc, scripts/setup-config, scripts/release
- `scripts/setup-config` (19 files): exports normalizeSkillName, readSettings, validateSettings, showSettings, setPluginEnabled; uses scripts/shared-misc, scripts/planning, scripts/acceptance-closure
- `hooks` (18 files): exports Doc, Section, sectionsOf, indexOf, findSection; uses types
- `scripts/planning` (16 files): exports streamPoints, checkResearch, groupStreams, planAllocation, parallelPlan; uses scripts/board-state, scripts/shared-misc, scripts/people
- `scripts/acceptance-closure` (15 files): A fixed-size ring buffer: a push over capacity overwrites the oldest.; uses scripts/board-state, scripts/release, scripts/mindmap-research
- `scripts` (14 files): Run a process as the plugin copy runs: `ajv` cannot be resolved.; uses scripts/setup-config, scripts/shared-misc, scripts/acceptance-closure
- `scripts/release` (14 files): Pure rules: no file access.; uses scripts/words-comms, scripts/board-state, scripts/mindmap-research
- `mcp` (7 files): exports memoryTools, afterHandoff, structured, outputSchemaOf, outputProblem; uses scripts/permissions-handoff, scripts/acceptance-closure, scripts

**Docs to read first:**
- `README.md`: devops-multi-agent-team
- `skills/devops-multi-agent-team/references/client-and-agile.md`: Client (human) and Agile authority: Read this file. Do not paste it into agent prompts.
- `skills/devops-multi-agent-team/references/role-identity.md`: Role identity, questions, and handoffs: Every DevOps role reads this file and department-pods.md. Do not paste either into an agent prompt.
- `skills/devops-multi-agent-team/references/project-memory.md`: Project memory: The team keeps a small dataset about the project and corrects it from feedback. It lives under `.dev
- `skills/devops-multi-agent-team/references/department-pods.md`: Department pods: A department is a subject matter named by a function word, never a letter, and never an agent. Agent
- `skills/devops-multi-agent-team/references/formal-check.md`: Formal check with Lean 4 (optional): Lean 4 turns a claim about pure code ("these two functions give the same result", "this invariant al
- Docs by folder: skills/ 51, agents/ 13, commands/ 11, rules/ 4, (root) 3, docs/ 1, mcp/ 1, templates/ 1

**Most depended-on files:** `scripts/devops-board.mjs` (77), `scripts/devops-test-tmp.mjs` (56), `scripts/devops-main.mjs` (33), `scripts/devops-ids.mjs` (31), `scripts/devops-store.mjs` (28)
**Main libraries:** ajv (2 files), claude-code (2 files), ajv-formats (1 files), 
  +  (1 files)
**Watch out:** 125 name(s) defined in more than one file (filled, need, opt, git); 5 imported package(s) not in a manifest (standard library or missing).

_Mind map of 2026-12-16T02:37:07.005Z. Details: `.devops/mindmap/MINDMAP.md`; exact lookups: `mindmap_query` (symbol, file, module, library, search)._


## Tree

The mind map is a tree (project > module > file > class > function, and doc > section) with cross links (imports, calls, documents, tests, uses). `mindmap_tree` opens any node with its documentation, notes and links.

```mermaid
mindmap
  root((devops-multi-agent-team))
    hooks
      brief.ts
      clock.ts
      forge.ts
      gitgate.ts
      guard.ts
      memory.ts
    types
      index.d.ts
    mcp
      memory-tools.mjs
      output-shapes.mjs
      server.mjs
    scripts/permissions-handoff
      devops-envelopes.mjs
      devops-gates.mjs
      devops-handoff.mjs
      devops-meeting-gate.mjs
      devops-memory-index.mjs
      devops-memory-log.mjs
    scripts/acceptance-closure
      devops-acceptance-fixture.mjs
      devops-cleanup.mjs
      devops-closure.mjs
      devops-ring.mjs
    scripts
      check-languages.mjs
      no-ajv-hooks.mjs
      no-ajv-register.mjs
      install.sh
      mcp-smoke.mjs
      mcp-stdio-client.mjs
    scripts/board-state
      devops-board.mjs
      devops-brief.mjs
      devops-calibration.mjs
      devops-capacity.mjs
      devops-chain.mjs
      devops-clock-line.mjs
    scripts/planning
      devops-allocation.mjs
      devops-assign.mjs
      devops-autopilot.mjs
      devops-goals.mjs
      devops-loop.mjs
      devops-orchestrate.mjs
    scripts/setup-config
      devops-claude-settings.mjs
      devops-config.mjs
      devops-ghas.mjs
      devops-lint-rules.mjs
      devops-lint.mjs
      devops-packages.mjs
    scripts/words-comms
      devops-advice.mjs
      devops-blocker-readers.mjs
      devops-blocker-research.mjs
      devops-blockers.mjs
      devops-budget.mjs
      devops-client-route.mjs
    scripts/shared-misc
      devops-main.mjs
      devops-test-tmp.mjs
      devops-token.mjs
    scripts/mindmap-research
      devops-boundaries.mjs
      devops-catalog.mjs
      devops-extract.mjs
      devops-gitdiagram.mjs
      devops-imports.mjs
      devops-index-schema.mjs
    scripts/release
      devops-dashboard.mjs
      devops-digest.mjs
      devops-documents.mjs
      devops-markdown.mjs
      devops-minutes.mjs
      devops-publication.mjs
    scripts/people
      devops-duty.mjs
      devops-fire.mjs
      devops-identity.mjs
      devops-productivity.mjs
      devops-roles.mjs
      devops-roster.mjs
```

### Code tree with documentation

Each line: name or signature, kind, lines, then what its doc comment, docstring, README or note says. Private helpers without documentation are left out; `mindmap_tree` on a file lists all of them.

- devops-multi-agent-team [project] — A multi-agent DevOps workflow for Cursor and Claude Code: a skill, agents and commands, plus: A language setup file (`languages.json`, explained in `LANGUAGES.md`) that says what build, test, lint, sc
  - hooks [module]
    - brief.ts [file] — Serves the skill in pieces: an index, one section, or one role's brief, so the model reads the part it needs instead of SKILL.md and every reference whole.
      - export type Doc = { file: string; text: string } [type] L6-6
      - export type Section = { file: string; heading: string; body: string } [type] L7-7
      - export function sectionsOf(doc: Doc): Section[] { [function] L27-40 — A Markdown file cut at its `##` and `###` headings; text before the first one is the intro.
      - export function indexOf(docs: Doc[]): string { [function] L45-54 — One line per file: its size and its section headings.
      - export function findSection(docs: Doc[], topic: string, part = 1): string { [function] L73-91 — The section that best matches `topic`, read in parts of at most MAX_SECTION_CHARS. `part` (1-based) picks the part; when more parts follow, the notice names the call that returns the next one.
      - function partsOf(body: string): string[] { [function] L97-108 — The body cut into parts of at most MAX_SECTION_CHARS. A cut goes at the last line break in the second half of the window, so a part keeps whole lines; otherwise it goes at the limit.
      - function declaredRole(doc: Doc): string | undefined { [function] L111-113 — The `role:` id a seat file's frontmatter declares (generated from roles/roles.json).
      - export function roleBrief(docs: Doc[], role: string): string { [function] L116-128 — The seat file for a role id (`qa`) or file stem (`quality-engineer`), read once.
    - clock.ts [file] — The session clock line. The text comes from the plugin script below, which prints what clock_status shows, so the hook holds no clock logic of its own.
      - export function clockPromptLine(out: string | undefined, ok: boolean): string | undefined { [function] L11-15 — The script's printout as a session line; undefined when empty, failed or not plain text.
    - forge.ts [file]
      - function braces(word: string, budget = { left: MAX_BRACES }): string[] | undefined { [function] L34-48 — Expands one word's braces; each visit spends one, undefined when spent.
      - function globOf(pattern: string): RegExp { [function] L51-62 — A shell glob as a regular expression over one path segment.
      - function scriptNamed( [function] L65-66 — The script a word names or could name (a glob, a brace set, a path); undefined when none or unclassifiable.
      - const optionsOf = (args: string[]): string[] => { [function] L83-86 — The words after the script, up to a `--` body.
      - const baseOf = (word: string | undefined): string => (word ?? '').split('/').pop() ?? '' [function] L92-92 — A word's program name: its last path segment.
      - function mentions(text: string): boolean { [function] L98-102 — True when a word, or a piece of a program text it holds, names or could name a devops script.
      - function headOf(simple: Simple): { at: number; name: string } { [function] L108-111 — What a simple command runs: its first word past leading assignments.
      - function nodeProblem(cmd: Cmd): string | undefined { [function] L114-122 — The refusal for a node command that runs text, reads its program from stdin or is unreadable.
      - function copyRunProblem(cmd: Cmd, orchestrate: ReadonlySet<string>): string | undefined { [function] L125-131 — A person's word handed to any script the interpreter runs: a copy of the orchestrator keeps its words.
      - function canonicalProblem(simple: Simple, orchestrate: ReadonlySet<string>): string | undefined { [function] L138-158 — The refusal when a node command naming a devops script is not the canonical form.
      - function simpleProblem(simple: Simple, orchestrate: ReadonlySet<string>): string | undefined { [function] L161-166 — The refusal for a simple command on a line that names a devops script, or undefined.
      - function allowListProblem(command: string, orchestrate: ReadonlySet<string>): string | undefined { [function] L169-181 — The allow-list: on a line that names a devops script, only the canonical command runs it.
      - ... 14 more
    - gitgate.ts [file]
      - export type MergeOf = { branch?: string; noop: boolean; deferred: boolean; strategy: boolean } [type] L4-4 — What one `git merge` brings in and how it commits.
      - export function mergeOf(call: GitCall): MergeOf { [function] L11-21 — What one `git merge` call brings in: the one non-option word after `merge`.
      - export const mergeCalls = (reading: Reading): GitCall[] => reading.calls [function] L24-24 — The merge calls of a reading, in order.
      - export const isMerge = (command: string, aliases?: ReadonlyMap<string, string>): boolean => [function] L28-30 — True when the command runs `git merge`, however it is wrapped, quoted or spelled.
      - export function checkoutTargets(command: string): string[] { [function] L32-36 — The branches a command checks out or switches to, so a merge after one can be told apart.
      - export type Mover = { verb: string; targets: string[]; harmless: boolean } [type] L39-39 — A git command that moves a branch without the merge gate seeing the tree.
      - const refspecTargets = (args: string[]): string[] => positional(args) [function] L47-47 — The branch names a fetch or push refspec writes (`src:dst` gives dst).
      - const localRemote = (args: string[]): boolean => LOCAL_REMOTE.test(positional(args)[0] ?? '') [function] L52-52 — True when a push names this repository, not a configured remote.
      - const resetHarmless = (args: string[]): boolean => !has(args, ...RESET_MODES) [function] L57-57 — True for a git reset that only unstages, so it cannot move a branch.
      - function branchTargets(args: string[]): string[] { [function] L62-71 — The branches `git branch` forces, moves, copies or deletes.
      - function resetBranch(call: GitCall): string[] { [function] L74-78 — `checkout -B` and `switch -C` reset the branch they name.
      - export function moverOf(call: GitCall): Mover | undefined { [function] L81-102 — The call as a branch mover, or undefined when it is not one.
      - ... 9 more
    - guard.ts [file]
      - const blankQuotes = (command: string): string => [function] L12-14 — Quoted text is data: a commit message that says "git push" publishes nothing.
      - const unquoted = (command: string): string => command.replace(/[\\'"]/g, '') [function] L29-29 — The text with quote marks and backslashes removed, so `git "pu"sh` and `p\ush` read as push.
      - export const namesPush = (text: string): boolean => PUSH_WORD.test(unquoted(text)) [function] L34-34 — True when the text names a push (an alias body, a command), however it is quoted.
      - export function isSingleCommand(command: string): boolean { [function] L55-57 — True when the text is one plain command: no chain, pipe, subshell, here-doc that expands.
      - export function isReadOnlyChain(command: string): boolean { [function] L74-85 — A chain (`&&`, `||`, `;`, `|`, `&`) whose every part only reads.
      - function hiddenPushProblem(command: string): string | undefined { [function] L88-99 — The reason a git command could hide a push from the check, or undefined.
      - function pushAction(command: string): Action | undefined { [function] L102-113 — The push this command makes, if any: the allowed form, or a push with the reason it is refused.
      - export function isSideBranch(name: string, publication: string | undefined): boolean { [function] L119-121 — A side branch: a `side/` name other than the publication branch.
      - export function pushTarget(command: string): string | undefined { [function] L124-128 — The branch an allowed push names (`HEAD:<branch>`); undefined for a bare `HEAD`, the current branch.
      - function ghApiOptions(args: string[]): { options: [string, string][]; path: string } { [function] L147-166 — gh api's options as [name, value] pairs, short ones by letter, and its first positional word.
      - function parseGhApi(args: string[]): GhApiCall { [function] L171-181 — A `gh api` call's methods, whether it sends fields, its path, and whether it names a host.
      - function isGhApiWrite(api: GhApiCall): boolean { [function] L184-186 — A `gh api` call writes unless every method it names is GET; with none.
      - ... 27 more
    - memory.ts [file] — Pure helpers for the memory words and records. The hook runs scripts/devops-memory.mjs.
      - export function overrideArgs(words: string[]): string[] | undefined { [function] L16-30 — The script arguments of a typed override: flags as typed, free words become the reason.
      - export function memoryCommand(words: string[]): string[] | undefined { [function] L33-38 — The command a typed `/devops memory` runs: a read, or the person's forget.
      - export function lintRows(findings: Finding[]): string { [function] L41-45 — The findings of a refused commit as the JSON `record-lint` takes.
      - export function overrideText(out: string | undefined): string { [function] L58-63 — What the person is told after an override: where it was recorded and what the seats do.
      - export function flagNote(out: string | undefined): string { [function] L66-70 — A note for the person when reported false positives reached the threshold, else empty.
    - modes.ts [file]
      - export type SkillMode = { [type] L4-8 — A /devops skill mode with an optional --mode and trailing input.
      - export function skillWords(): string[] { [function] L293-295
      - export function isGateWord(word: string): boolean { [function] L297-299
      - export function isSkillWord(word: string): boolean { [function] L301-303
      - export function takeModeFlag( [function] L306-308 — Pull --mode NAME from args; returns the remaining text.
      - export function parseSkillMode(word: string, rest: string): SkillMode | undefined { [function] L322-327 — Map a first word (or alias) onto a skill mode with optional --mode.
      - export function interpretSkillIntent(args: string): SkillMode | undefined { [function] L330-363 — Free-form phrases that mean a skill mode without the canonical word first.
      - function skillHelpLines(): string[] { [function] L434-440 — Skill-mode lines for the help catalog.
      - export function helpCatalog(mode: string): string { [function] L443-469 — Catalog text for /devops help [--mode all|gates|skills|stage]; also the chat fallback (mode all).
      - export function orchestrationCard(skill: SkillMode): string { [function] L472-492 — Build the skill-mode card: mode, tools, behavior, and input.
      - export function scriptArgsFor(skill: SkillMode): string[] | undefined { [function] L495-502 — CLI argv for a skill mode that can shell out (mind-map / clean / question).
      - export function scriptNameFor(skill: SkillMode): string | undefined { [function] L539-543
    - orchestrate.ts [file]
      - async function skillDocs($: EngineInterface): Promise<Doc[]> { [function] L55-61 — The skill's Markdown, read once per load of the mod.
      - async function memoryBrief($: EngineInterface, role: string): Promise<string> { [function] L66-79 — What project memory adds to a seat's brief: recent repeat findings, the person's overrides.
      - export async function briefFor( [function] L82-84 — The answer to devops_brief: a role's brief, one section, or the index.
      - export function standardsSummary(value: Standards): string { [function] L102-109 — One line of the limits in effect, so no config_get call is needed to know them.
      - export async function readStandards($: EngineInterface, root: string): Promise<string | undefined> { [function] L112-124 — The project's standards, summed up, or undefined when the project has none or they do not load.
      - export type CardState = { [type] L126-132
      - export function card(state: CardState): string { [function] L135-157 — The short session section that replaces reading the skill to learn how to work here.
      - export async function setupClaude($: EngineInterface, flags: string[]): Promise<string> { [function] L194-206 — The plugin-mode install: only the project's own files, through the plugin's setup script.
    - register.ts [file]
      - async function skillActive($: EngineInterface): Promise<boolean> { [function] L61-63 — The skill is on unless the person typed `/devops off` / `disable`.
      - async function runClaudeSettings( [function] L66-68 — Run devops-claude-settings.mjs against the session root; returns its printout.
      - function reportIds(rest: string): { ids: string[]; words: string[] } { [function] L105-109 — The merge report ids named in typed words, and the words left over.
      - function riskOverride(words: string[]): { risk?: string; goals: string[]; error?: string } { [function] L112-137 — `--risk REASON` and `--goal` hashes in the words left after report ids.
      - async function grantPush( [function] L148-150 — The person's approval of the current tree: grants one push (PUSH_KEY).
      - type Implied = { [type] L177-180 — What a chat "push" stands for at the project's strictness (scripts/devops-strictness.mjs).
      - const impliedSection = (note: string) => ({ [function] L186-190 — The outcome of the person's chat "push", shown once to the model.
      - async function impliedSteps($: EngineInterface): Promise<Implied> { [function] L198-208 — The steps a chat "push" implies, read from the checkout's strictness settings.
      - async function waitingIds($: EngineInterface): Promise<string[]> { [function] L211-214 — The merge reports waiting for the person, as the chain lists them.
      - async function chatPush($: EngineInterface): Promise<string> { [function] L221-231 — The person's chat "push" with its prerequisites: the waiting merge reports approved (with a risk override when the strictness allows one), the branch the push needs allowed, then the grant. At prereqs 100 it implies nothing.
      - const refused = (text: string): { deny: string } => [function] L238-238 — A refusal that ends with the stop note once: the person decides, no other route is tried.
      - async function impliedVerdictDenial( [function] L242-243 — The refusal for a missing verdict a chat "push" may not pass over at this strictness.
      - ... 67 more
    - shell.ts [file] — A small shell reader for the hook: it splits a command line into simple commands, resolves quotes.
      - export type Simple = { [type] L9-12 — One simple command as the shell sees its words.
      - class Lexer { [class] L21-155 — Reads a command line into simple commands; see `tokenize`.
      - export function tokenize(text: string): Simple[] { [function] L158-161 — The simple commands of a line, in order, each with its words (quotes resolved).
      - export type Cmd = { [type] L164-170 — One command that runs: its program, arguments, assignments and what the text hid.
      - const baseOf = (word: string): string => (word.split('/').pop() ?? '').replace(/\.exe$/, '') [function] L200-200 — A word's program name: its last path segment, without `.exe`.
      - function skipWrapper(words: string[], at: number): number { [function] L206-220 — The index of the command a wrapper runs, or -1 when `words[at]` is no wrapper.
      - function shellCode(args: string[]): string | undefined { [function] L223-231 — The program's text when it is run as `sh -c TEXT`, or undefined.
      - function findCommands(args: string[], depth: number): Cmd[] { [function] L234-243 — The commands a `find -exec …` runs, up to its `;` or `+`.
      - function nested(code: string, depth: number): Cmd[] { [function] L251-255 — The commands inside a program text: another reading, one level deeper.
      - function commandAt(simple: Simple, at: number, env: string[], depth: number): Cmd[] { [function] L258-272 — The command at `words[at]` and, for a shell or eval, the commands in its text.
      - function unwrap(simple: Simple, depth: number): Cmd[] { [function] L275-292 — The command one simple command runs, past keywords, assignments and wrappers.
      - export function commands(text: string): Cmd[] { [function] L307-309 — Every command a line runs, looking through wrappers, `sh -c`, eval and find -exec.
      - ... 6 more
    - untrusted.ts [file] — Fences text that a seat or the repo wrote as untrusted data.
      - export function plainText(text: unknown): string { [function] L14-16 — The text without escapes, control characters or invisible direction marks.
      - export function cleanUntrusted(text: unknown, max: number = MAX_UNTRUSTED_CHARS): string { [function] L19-22 — The text cleaned, cut to `max` characters and with the closing fence broken.
      - export function untrusted( [function] L28-29 — The text as a fenced block marked untrusted, naming its source and, when known, its writer.
      - function fenceJson(value: unknown, key: string | undefined): unknown { [function] L42-55 — One JSON value with every string fenced except an id, a hash or a time; keys are kept plain.
      - export function fencedOutput(out: string): string { [function] L58-64 — What a word printed, made safe to show a model: JSON keeps its shape with its strings fenced.
  - types [module]
    - index.d.ts [file]
      - export type Found = { id: string; name: string; layers: string[]; evidence: string[] } [type] L1-1
  - mcp [module]
    - memory-tools.mjs [file] — The memory_* MCP tools: read and add feedback, read learned entries, record an override.
      - const pick = (args, keys) => Object.fromEntries(keys.filter(k => args[k] !== undefined) [function] L18-18 — The fields of a feedback or override call that go into the entry as they are.
      - export function memoryTools({ dest, projectDir, seatCaller }) { [function] L22-110 — The four tools; `projectDir` resolves the folder and `seatCaller` names who is calling.
      - export function afterHandoff(dir, payload) { [function] L113-121 — After a handoff is sent: its verdict goes in the feedback log and its files are re-indexed.
    - output-shapes.mjs [file] — S-48: the result format of each MCP tool. For a tool whose result is an object, the keys it returns and the kind of each: `scalar` (a string, a number or a boolean), `object`, `array`, or `any` where a key holds more than one kind. A key may be absent or null.
      - export function structured(value) { [function] L357-361 — The result as an object: a list, a text or a bare value is wrapped under one key.
      - export function outputSchemaOf(name) { [function] L364-370 — The JSON Schema a tool's structured result follows.
      - export function outputProblem(name, value) { [function] L375-383 — The first key of a result that breaks the tool's format, as a sentence, or undefined.
    - server.mjs [file]
      - const capReply = (text = '') => { [function] L105-109 — Cuts long text to the reply limit and says where the rest is.
      - const hostOf = caller => (BOUND_SEAT !== undefined && BOUND_SEAT === caller [function] L140-140 — The host of the seat `caller`: this client's host when the server is bound to that seat, else undefined (an unbound server's host is not the signer's).
      - const seatCaller = () => BOUND_SEAT ?? 'orchestration' [function] L144-144 — Who a new tool acts as: its bound seat, else Orchestration. A typed caller is never read.
      - const claimed = args => ({ ...args, caller: claimedCaller(args) }) [function] L154-154 — The arguments with the caller an older word runs as (a claim on an unbound server).
      - function onlyOrchestration(what) { [function] L157-161 — Refuses a bound seat other than Orchestration itself; an unbound server is Orchestration.
      - const runAsSeat = (args, word) => orch.runWord( [function] L186-187 — Runs a work-item word as the server's seat; the schema has no caller to type.
      - function clockFor(args) { [function] L193-200 — The project's clock for a trigger's context, or undefined when there is no project or clock.
      - function titledThread({ board, thread }, { topic, item }) { [function] L216-222 — The thread `commentOn` opened, with the topic and item the caller named.
      - function errorText(message) { [function] L298-300 — An error message as fenced data: it can echo what the caller typed or what the board holds.
      - function refuseForeignSeat(message) { [function] L303-319 — Refuses a tool call that names another seat. Returns true when it refused.
      - const listOf = (maxItems, properties) => ({ [function] L350-352 — A JSON schema for a list of objects that each name a file.
      - const text = value => ({ [function] L359-364 — A tool result: the JSON as text and as structuredContent. A list, a text or a bare value is wrapped under one key there, so the content is an object.
      - ... 35 more
  - scripts/permissions-handoff [module]
    - devops-envelopes.mjs [file]
      - export function validateEnvelope(envelope) { [function] L21-26 — Returns { ok, errors }. Unknown kinds, unknown versions and bad ids are refused.
      - export function envelopeKinds() { [function] L29-41 — The envelope kinds the schema accepts, from its own definitions.
    - devops-gates.mjs [file] — The sprint gates (orchestrator-design.md 16.31): pure rules, no file access.
      - function rolesHeld(row, teams, seats, ba) { [function] L22-28 — The roles held for one building team: by its seats, its judges' seats and the BA.
      - export function seatGaps(teams, seats, { ba } = {}) { [function] L34-41 — The required roles no seat covers, for each allocated team that builds goals: `teams` are allocation rows, `seats` are { teams, roles }.
      - export const describeGaps = gaps => gaps [function] L44-44 — One line naming each team and the roles it lacks.
      - export function isWaived(waivers, { sprint, teams, gate }) { [function] L48-52 — True when the client waived `gate` for `sprint` and one of `teams` (ids or names).
      - export const waiverHint = (team, sprint, gate) => [function] L55-57 — The end of a gate's refusal: the word the client types to waive it.
      - function checkWaiver(loop, { by, team, sprint, gate, reason }) { [function] L59-68 — Refuses a waiver naming no known sprint, no team, no gate or no reason.
      - export function addWaiver(loop, { by, team, sprint, gate, reason, at }) { [function] L71-78 — The client's waiver of `gate` for one team in one sprint: the risk record's shape.
      - export function bindNextWaivers(waivers = {}, sprint, carry = {}) { [function] L81-87 — Moves the next sprint's waivers onto `sprint`, keyed by the team hashes in `carry`.
    - devops-handoff.mjs [file] — Pure functions, no file access.
      - function ruleFor(kind) { [function] L37-39 — The rule for a kind, or undefined; inherited keys such as `constructor` are not kinds.
      - export function makeHandoff(kind, fields) { [function] L65-88 — Shared fields every payload carries, in the order the spec lists them.
      - function isTimestamp(value) { [function] L93-95 — True for an ISO UTC timestamp, such as 2026-11-23T10:00:00Z.
      - function judgeTeamErrors(payload, rule, allowSameTeam) { [function] L102-109 — A judging hand-off names a receiving team.
      - export function isBlame(value) { [function] L111-114
      - function reviewErrors(review) { [function] L127-146 — The review request's fields: what the judge needs to decide on the item without rescanning.
      - function methodErrors(method, reviewCommand) { [function] L152-159 — The method error for the calling host's review command: undefined when the host is unknown, '' when the host has none.
      - function securityReviewErrors(payload, reviewCommand) { [function] L162-175 — A sign-off, clear or blocked, names the review that produced it: the command, date, item and findings.
      - export function validateHandoff(payload, { allowSameTeam = false, reviewCommand } = {}) { [function] L196-226 — Validates a payload; `reviewCommand` is the calling host's (hostReviewCommand).
    - devops-meeting-gate.mjs [file] — S-09: log, then attend. While a meeting that takes the calling seat is due, the tools that record new work are refused. One table, default-deny: a write tool missing from it is refused too, and a test holds every write tool of the server to one of the two lists.
      - export const isActivity = tool => ACTIVE.has(tool.name) [function] L71-71 — True when a call of `tool` counts as activity of the calling seat.
      - export function waitsForMeeting(tool) { [function] L84-88 — True when `tool` must wait for a due meeting: a tool that records work, or any write tool the table does not name (default-deny). Read-only tools record nothing and always pass.
    - devops-memory-index.mjs [file] — The one seam between project memory and the project index. The index is scripts/devops-index.mjs. It may not exist yet, or may fail; memory then goes on without it.
      - const loadIndex = () => import('./devops-index.mjs') [function] L6-6 — Loads the index module; the import is dynamic, so a missing file is an error caught here.
      - async function indexModule(load) { [function] L9-15 — The index module from `load`, or undefined when it is absent or does not load.
      - async function hasIndex(index, dest) { [function] L18-25 — Whether the project has a stored index; a module that cannot say is taken at its word.
      - export async function reindexPaths(dest, paths, load = loadIndex) { [function] L31-41 — Re-indexes the touched paths of an index that already exists; { indexed: false } when there is none, so a commit never builds a first index.
      - export async function moduleOfFile(dest, file, load = loadIndex) { [function] L44-54 — The module an indexed file belongs to, or undefined when the index cannot say.
    - devops-memory-log.mjs [file] — Project memory: the feedback log, learned entries, rejected approaches and what seats read of them.
      - const clip = (value, max) => plainText(value).replace(/\s+/g, ' ').trim().slice(0, max) [function] L78-78 — A line of one text field: no control characters, one line, cut to `max`.
      - function cleaned(input, schema) { [function] L81-89 — The record with every string cut to its field's limit and empty fields dropped.
      - function shapeProblem(schema, record, label) { [function] L92-99 — The first problem a record has against its schema, or undefined.
      - export function feedbackProblem(entry) { [function] L102-114 — The first problem of a feedback entry, or undefined.
      - export function falsePositiveFlags(entries, min) { [function] L117-131 — The false-positive flags a log's reports raise, one per rule at or over the threshold.
      - export function recordFeedback(dest, input) { [function] L134-143 — Records one feedback entry, the one write path. Returns the entry and any flag it raised.
      - export function listFeedback(dest, { source, rule, file, limit = LIST_LIMIT } = {}) { [function] L146-150 — The feedback entries, newest first, narrowed by source, rule or file.
      - export const caseKey = value => clip(value, TEXT.short).toLowerCase() [function] L153-153 — A case's key: lower case, one line, so the same case is found again.
      - export function rejectApproach(dest, { case: caseText, approach, reason, who }) { [function] L156-164 — Stores an approach the person rejected, keyed by the case it was proposed for.
      - export function rejectedFor(dest, caseText) { [function] L167-170 — The approaches rejected for a case (all of them when no case is named).
      - export const isRejected = (dest, caseText, approach) => rejectedFor(dest, caseText) [function] L173-173 — Whether this approach was already rejected for this case.
      - export function recordOverride(dest, input) { [function] L180-190 — The person's override of a seat's verdict, recorded with the reason. `attested` is true only when the person's own typed word proved it; a seat reporting the override records false.
      - ... 13 more
    - devops-memory-store.mjs [file] — Project memory files: append-only JSON Lines under .devops/memory/. A log that reaches its size cap is rotated.
      - export function memorySettings(dest) { [function] L26-32 — The memory settings in force: the project's standards over the defaults, never a throw.
      - export function memoryExcludes(dest, shareConfig) { [function] L35-37 — The exclude entries the memory folder needs: none when `.devops/` is already local.
      - export function memoryPath(dest, name) { [function] L40-42 — The path of a memory file, refusing a symbolic link anywhere on the way.
      - function rotate(dest, name) { [function] L47-52 — Moves the full log to its first rotated name, pushing older copies down and dropping the last.
      - export function appendRecord(dest, name, record, { maxBytes = DEFAULT_SETTINGS.maxBytes } = {}) { [function] L55-63 — Appends one record as a line; a log past `maxBytes` is rotated first.
      - function linesOf(file) { [function] L66-75 — The records of one file, oldest first; a line that is not JSON is skipped.
      - export function readRecords(dest, name) { [function] L78-84 — Every record of a log, the rotated copies first, so the oldest come first.
      - export function rewriteRecords(dest, name, change) { [function] L87-96 — Replaces a log with the records `change` returns for its current ones.
    - devops-memory.mjs [file] — The project's feedback log and learned entries, from the command line.
      - const seatOf = () => process.env.DEVOPS_SEAT || 'orchestration' [function] L36-36 — The seat this process acts as, or Orchestration.
      - function fieldsOf(argv) { [function] L39-46 — The feedback fields the command line names.
      - function headFacts(dest, argv) { [function] L49-57 — The HEAD commit's hash, subject and changed files, read in `--repo` when it is named.
      - async function learn(dest, argv) { [function] L60-69 — The learned entry for HEAD, with the module the index knows for its first file.
      - function touch(dest, argv) { [function] L72-75 — Re-indexes the files named, or those of HEAD.
      - function recordLint(dest, argv) { [function] L78-94 — One declined lint entry per finding of a refused commit; the flags they raised.
      - function forget(dest, argv) { [function] L97-100 — Removes a learned entry: the person's word, proved by the hook's token.
      - function override(dest, argv) { [function] L103-108 — The person's override: it is attested only by the token the hook issued.
      - const briefOf = argv => ({ role: argOf(argv, '--role'), area: argOf(argv, '--area') }) [function] L111-111 — The role and area a brief is for.
      - function run(command, dest, argv) { [function] L114-134 — The command's result, or a promise of it.
    - devops-permissions-doc.mjs [file]
      - function formOf(verb) { [function] L84-90 — How a word's setting form reads: which input field turns `word` into `word.set`.
      - export function renderTable() { [function] L105-120 — The reference page, as Markdown, from the table.
      - export function syncPermissionsDoc({ write = false, root = ROOT } = {}) { [function] L123-130 — True when the committed page differs from the table; writes the page when `write`.
    - devops-permissions.mjs [file] — The one permission table. Every write path is checked against it.
      - export function verbOf(name, input = {}) { [function] L178-188 — The verb a word or tool runs with this input (`closure` shows, `closure.set` sets.
      - export function actorOf(caller, { person = false } = {}) { [function] L193-198 — Classifies a caller as a seat, Orchestration, the verified client or unbound.
      - function placeOf(board, ctx) { [function] L204-210 — What the verb's context names: the work row, the goal and the team.
      - function judgesGoal(board, { id, role, team }, goal, mayJudge) { [function] L218-224 — Whether `id` may judge `goal` in `role`: it acts in that role now and not on loan.
      - export function holdsRole(board, by, role, { ba, mayJudge, goals } = {}) { [function] L233-251 — Whether `by` holds `role` for the publication chain, by the same rules as `rolesFor`.
      - function researches(board, id) { [function] L254-258 — A researcher: acting in that job now and not on loan, or holding open research work.
      - function sends(board, id, ctx) { [function] L261-268 — Whether `id` may send a hand-off of the job `ctx.job` from team `ctx.fromTeam` on `ctx.goal`.
      - function isParty(board, id, handoff) { [function] L271-274 — Whether `id` is the sender or the addressee of hand-off `handoff`.
      - export function rolesFor(board, actor, ctx = {}) { [function] L277-298 — The roles `actor` holds in this context, from the board and never from typed text.
      - export function checkRow(verb, roles, entry = VERBS[verb]) { [function] L303-313 — Whether a caller holding `roles` may run `verb` by the table alone: some listed role is held.
      - export function authorize(verb, caller, board, ctx = {}) { [function] L316-325 — The one decision. A fired seat is refused everything, reads included.
      - export function assertAllowed(verb, caller, board, ctx) { [function] L328-332 — `authorize`, thrown as an Error with the reason.
      - ... 6 more
    - devops-review-fixture.mjs [file] — A valid review request's fields for tests.
      - export const securityReviewOf = item => ({ [function] L12-14 — A security review record for `item`, as the Security seat attaches it to its sign-off.
    - devops-signatures.mjs [file]
      - const cacheOf = (record) => LruCache.from( [function] L13-14 — The sprint's signatures as an LRU cache, most recent first.
      - function saved(board, sprint, cache, denials) { [function] L19-26 — Stores the cache back on the board: signatures most recent first, the denials kept.
      - const signedTree = (cache, by, tree) => CHAIN.some(role => { [function] L31-34 — Whether `by` already signed another role on `tree`: a seat signs once per tree.
      - export function chainGate(board, sprint, tree) { [function] L37-44 — Where the chain stands for `tree`: complete, or the next role it waits for.
      - function sprintGoals(board, sprint) { [function] L47-50 — Goals filed on `sprint`: a judging role is checked against these, not older sprints.
      - export function signChain(board, { sprint, role, by, tree, at, ba, mayJudge }) { [function] L53-68 — Records the signature of `role` on `tree`.
      - export function approveChain(board, { sprint, tree, at }) { [function] L71-79 — The client's approval: the person's signature on the chain's last step.
      - export function denyChain(board, { sprint, role, by, reason, tree, at, ba, mayJudge }) { [function] L82-93 — A role denies the work on `tree`: its signature and every later one on that tree are removed.
    - ... 3 more
  - scripts/acceptance-closure [module] — A fixed-size ring buffer: a push over capacity overwrites the oldest.
    - devops-acceptance-fixture.mjs [file]
      - function seatIdle(board, mint) { [function] L76-84 — The idle seat has finished one researcher piece for another team, so it has a team.
      - function seatJudges(board, mint) { [function] L91-101 — A judge holds its role on a goal only through a work row on it.
      - export function makeProject() { [function] L116-134 — A fresh project folder; returns { dest, work } with work ids by name (main, second, other).
      - export const call = (dest, word, caller, input = {}) => runWord(dest, word, { ...input, caller }) [function] L137-137 — Runs a word as `caller` (undefined is the unbound person at a terminal).
      - export function hookKeyEnv(dest) { [function] L145-152 — Registers the test hook key for `dest` (once) and returns the env that carries it.
      - export function personCall(dest, word, input = {}) { [function] L155-168 — Runs a word as the person, the way the hook does: the real command line with a fresh person token.
      - export function refuses(run, reason = DENIAL) { [function] L184-196 — Asserts the call is refused for a reason of its own.
      - export function patchGoal(dest, goal, patch) { [function] L199-204 — Edits one goal on the stored board (for states the public words reach only late).
      - export function reachBaFinal(dest, goal, kind = 'feature') { [function] L210-213 — The goal as the Done chain leaves it at the BA's final signature (devops-closure reads it).
      - export function clientSigns(dest, goal) { [function] L216-220 — The client's push-ok on the goal's merge report, through `devops-chain approve`.
      - export function sideFix(dest, files) { [function] L226-239 — A side branch with one commit that touches `files`; returns the place for `concern`.
      - export function handoffIds(goal) { [function] L256-259 — The hand-off ids of one goal's review, QA and Security records (GOAL keeps 1 to 3).
      - ... 11 more
    - devops-cleanup.mjs [file]
      - function thresholdsIn(lower) { [function] L71-80 — Limits a statement names ("split functions over 40 lines"), within a sane range.
      - function scopeIn(statement, lower, dest) { [function] L83-94 — Paths a statement names that exist, split into the scope and the ones it says to leave alone.
      - function sentencesIn(statement) { [function] L97-103 — The statement's sentences: the constraints it sets and the ones nothing understood.
      - export function parseStatement(text, destInput, roots) { [function] L105-124
      - export const bareCode = (line, markers) => stripRegexLiterals(stripLineComment(line, markers)) [function] L238-238 — A line with its strings, regex literals and trailing comment removed: only the code is left.
      - export function scanProject(destInput, options = {}) { [function] L357-473 — `readFile(rel)` reads a file from a snapshot (the index, a commit) instead of the working tree; then `paths` are the files to scan, even ones the working tree no longer has.
      - export function snapshot(destInput, name, current, { save = false } = {}) { [function] L522-540 — Save a scan summary, or compare the current one with a saved one. Snapshots live in the (git-ignored) thought folder.
    - devops-closure.mjs [file]
      - export function closureOf(dest) { [function] L48-50 — The closure level; a missing or unknown value is `all`.
      - export function setClosure(dest, level) { [function] L53-55 — Sets the closure level. Only the person's word reaches this (wiring/W2.md).
      - export function closureView(dest) { [function] L58-60 — The level and the ladder, as the `closure` word shows them.
      - function profileText(dest) { [function] L63-77 — The profile's text: undefined when there is none, EVERYTHING's refusal.
      - export function profileSensitive(dest) { [function] L80-87 — The patterns the project profile adds on its "Sensitive paths" line (each in backticks.
      - function boundedWork(source) { [function] L92-99 — True when a pattern cannot backtrack for long on a path.
      - function markBusy(scan) { [function] L102-104 — Marks the group being scanned as holding a quantifier or an alternation.
      - function scanChar(scan, source, at) { [function] L107-119 — Scans one pattern character; returns the next index to read, or -1 for an unbounded shape.
      - function normalPath(candidate) { [function] L151-158 — A repo-relative path in normal form, or a refusal: no absolute, `..`, `./`, `//` or backslash.
      - function serverBase(dest, goal, fixed) { [function] L161-166 — The server's own base, never a claim.
      - export function baseCommitOf(dest) { [function] L169-180 — The goal's starting commit to record on first accept: the publication tip, else the remote base.
      - export function derivedPaths(dest, row, supplied) { [function] L183-197 — The paths a policy close rests on, from git.
      - ... 17 more
    - devops-ring.mjs [file] — A fixed-size ring buffer: a push over capacity overwrites the oldest.
      - export class RingBuffer { [class] L4-43
        - push(entry) { [method] L18-28 — Adds an entry as the newest; returns the entry it overwrote, if any.
        - toArray() { [method] L31-35 — The entries, oldest first.
  - scripts [module] — Run a process as the plugin copy runs: `ajv` cannot be resolved.
    - check-languages.mjs [file]
    - no-ajv-hooks.mjs [file]
      - export async function resolve(specifier, context, next) { [function] L2-5 — A resolve hook that fails for ajv, as if node_modules were not installed.
    - no-ajv-register.mjs [file] — Run a process as the plugin copy runs: `ajv` cannot be resolved.
    - install.sh [file]
    - mcp-smoke.mjs [file]
      - function installPackage() { [function] L53-63 — The package as npm would publish it, installed into its own prefix, as a person downloads it.
      - async function projectInstall(bin) { [function] L87-100 — Path 1: `devops-setup init` from the installed package, then the project's own copy of the server.
      - async function chatInstall(bin) { [function] L103-122 — Path 2: setup through chat with the installed package's server, as an assistant calls it.
      - function pluginInstall(bin) { [function] L125-136 — Path 3: the plugin supplies skill and server; the project gets .devops/ and the teams flag.
      - function trustedHome(dir) { [function] L145-150 — A throwaway home whose only record is that `dir` is trusted. A CLI that starts no server in a folder nobody has trusted (a CI runner's, say) then starts the plugin's, which is what the check is for.
      - function pluginChecks(dir) { [function] L153-167 — The plugin as the CLI loads it: manifest checks, the mod's tests, and the server it starts.
    - mcp-stdio-client.mjs [file]
      - function rpcChannel(child, replyTimeoutMs) { [function] L9-35 — Newline-delimited JSON-RPC over a child's stdio: requests by id, replies matched back.
      - export function stopChild(child, killGraceMs = KILL_GRACE_MS) { [function] L38-45 — Stop a server: SIGTERM, then SIGKILL if it has not exited within the grace period.
      - export async function mcpClient(command, args, env, options = {}) { [function] L48-69 — A minimal MCP client for one server process: initialize, then call tools by name.
    - sync-agents.mjs [file]
      - function roleList(ids) { [function] L23-27 — `a`, `a` and `b`, or `a`, `b` and `c`; `none` for an empty list.
      - export function feedbackLine(role) { [function] L30-33 — The Feedback line every host's file carries, from the registry routes.
      - export function agentBody(role, root = ROOT) { [function] L42-49 — A role's instructions: the hand-written text of agents/<name>.md below the frontmatter, with the generated Feedback line put in (after the opening paragraph when the file has none yet).
      - function yamlFolded(key, text) { [function] L52-61 — `text` as a YAML folded block under `key`, wrapped at WRAP columns.
      - export function renderClaudeAgent(role, body) { [function] L66-75 — The `agents/<name>.md` file, in the plugin and in a project's .claude folder.
      - export function renderCursorAgent(role, body) { [function] L78-84 — The Cursor subagent file: .cursor/agents/<name>.md.
      - export function tomlString(text, { multiline = false } = {}) { [function] L89-93 — A TOML basic string; with `multiline`, newlines stay as written.
      - export function tomlMultiline(text) { [function] L100-104 — A multi-line TOML string: a literal string (no escapes) when the text allows one, else a basic string, since a literal string cannot hold `'''`, a trailing quote or control characters.
      - export function renderCodexAgent(role, body) { [function] L107-115 — The Codex subagent file: .codex/agents/<name>.toml.
      - export function roleTable() { [function] L118-121 — The role table in commands/create-subagent.md, between its markers.
      - export function generatedFiles(root = ROOT) { [function] L131-137 — Each generated file in the package, relative to `root`, with the text it must hold.
      - export function unmatchedAgents(root = ROOT) { [function] L140-151 — Files in agents/ with no registry role, and registry roles with no file there.
      - ... 1 more
    - sync-rules.mjs [file]
      - export function renderRule({ rule, title, reference, also }, root = ROOT) { [function] L26-31 — The rule file as generated from its reference.
      - export function syncRules({ write = false, root = ROOT } = {}) { [function] L34-43 — Rule files that differ from what their reference generates; writes them when `write`.
  - scripts/board-state [module]
    - devops-board.mjs [file]
      - export const isSendBack = h => SEND_BACKS.has(h.payload.kind) || h.state === LEAD_SENT_BACK [function] L35-35 — True for a send-back hand-off, or a review request its lead sent back.
      - export function emptyBoard() { [function] L45-61
      - export const clientSigned = row => row.signoffs?.at(-1)?.step === 'client' [function] L64-64 — True when the client's sign-off is the goal's last signature.
      - export const isClosed = row => clientSigned(row) || row.closed?.by === 'client' [function] L67-67 — Closed only by the client: a policy close still waits on the client's push-ok.
      - export function activeGoals(board) { [function] L70-73 — The goals a board view lists: archived and closed goals stay on the board but are hidden.
      - export function normalizeBoard(board) { [function] L76-83 — A board saved before blame and threads existed still loads with empty ones.
      - function setSeatRole(board, agent, patch) { [function] L91-96 — The seat's role record: `primary` is the first job it was given, `current` the job it acts in now.
      - export function roleView(board) { [function] L99-106 — Every seat that has held work, with its primary and current role, what it is doing.
      - export function mintId(prefix, existing, mint) { [function] L111-121
      - export function need(condition, message) { [function] L123-125
      - export function createSprint(board, { name, at, mint, weeks = 1 }) { [function] L134-145 — Opens a sprint on the calendar with a capacity meeting before planning (a sprint opened before that has no `calendar` and plans without one). Returns { id, board }.
      - const listsGoal = (allocation, goal) => allocation.teams [function] L149-149 — True when `allocation` lists `goal`, built or judged there.
      - ... 82 more
    - devops-brief.mjs [file] — Read-only meeting briefs (S-19): the numbers a lead walks in with, one shape per meeting kind. Pure: the board is passed in and nothing is written.
      - const heldRecord = (board, { sprint, team }, kind) => [function] L15-15 — The record of the team's first held meeting of `kind` in the sprint, if any.
      - function capacityPreview(board, { sprint, team }, seats) { [function] L19-31 — What the capacity record would hold for `seats` today; null with no seats.
      - function candidates(board, { sprint, team }, multipliers) { [function] L34-46 — The team's goals of the sprint not yet done, each with a suggested budget when sized.
      - const openGoals = (board, { sprint, team }) => [function] L49-49 — The team's open goals of the sprint.
      - const overBudgetOf = (board, team) => Object.entries(board.assignments) [function] L54-54 — The team's open work that is over its budget.
      - export function meetingBrief(given, { kind, sprint, team, seats }) { [function] L87-96 — The brief for a meeting of `kind` held by `team` in `sprint`: the items of concern (agendaOf) and the figures that kind works with. `seats` are the team's capacity seats, for the capacity preview.
    - devops-calibration.mjs [file] — Pure measurement of closed work (stage 4): each closed item's actual ticks beside its estimate, and the figures a retro measures from them. No file access; the board is passed in.
      - export function estimateOf(row) { [function] L42-53 — A work row's estimate in points: low, likely and high. An hours budget is converted at 2 hours a point. A budget stored with no range (an old call) takes its amount as likely with the cold-start range, marked `cold`. Null when the row has no budget.
      - export function stampActual(board, { work, item, goalSpans = [] }) { [function] L61-71 — Stores a closed clock item's actual ticks on its work row, beside the estimate in force. The board is what the retro and the briefs read, and the clock file can be absent, so the board keeps its own copy. The first close wins: a second call changes nothing.
      - function scoreOf(actual) { [function] L74-82 — TE, sigma, z, the actual over likely ratio and the spread of one closed item.
      - export function closedItems(board) { [function] L89-99 — The closed items: work rows that carry `actual`, oldest first, each with its estimate and z-score when it had a budget. Only the newest MAX_CLOSED are returned.
      - function closeOrder(a, b) { [function] L102-106 — Orders two stamped actuals by the clock position where each closed.
      - export const unmeasuredCount = board => Object.values(board.assignments ?? {}) [function] L109-109 — Done work rows that cannot be measured: no actual ticks, or no estimate.
      - export function percentile(values, p) { [function] L114-121 — The value at fraction `p` of `values` by linear interpolation (R-7).
      - function capacityOf(board, sprint, team) { [function] L131-134 — The record of the capacity meeting `team` held in `sprint`, if any.
      - function focusSprints(board, team, current) { [function] L137-142 — The sprints `team` can measure f on: closed ones, and `current` (its retro runs).
      - function sized(board, sprint, team) { [function] L145-150 — True when every goal `team` finished in `sprint` has points: its delivery can be counted.
      - export function focusFactor(board, { team, sprint }) { [function] L159-168 — The focus factor f of `team`: delivered points over raw points R, the mean of its last three sprints with a capacity record (one is enough). The plan text divides by capacity points, which already hold f; raw points are used.
      - export function capacitySpread(board, { team, capacity }) { [function] L176-181 — The capacity spread sigma_C of `team`: the sample deviation of its last three velocities, else the placeholder share of `capacity` (null when no capacity is known). Velocities count closed sprints only, so a sprint whose retro is running joins at the next one.
      - ... 6 more
    - devops-capacity.mjs [file] — Pure sprint capacity maths (stage 3). No file access; the board is passed in.
      - export function seatTicks(role, config = CLOCK_CONFIG) { [function] L27-33 — Working ticks of one role in a sprint: the sprint's ticks less the meetings the role sits in, read off one team's calendar (client numbers: lead 268, coder 272, since a coder keeps working through the leads-only capacity).
      - export function rawPoints(seats, config = CLOCK_CONFIG) { [function] L36-39 — R: the team's raw points, the sum of its seats' working ticks over ticks per point.
      - export function deliveredPoints(board, sprint, team) { [function] L45-51 — Points of the team's goals that were done in the sprint. A goal returned to the backlog and finished in a later sprint counts there, not here.
      - function sampleSd(values, mean) { [function] L54-58 — Sample (n-1) standard deviation; 0 for fewer than two values.
      - export function velocityOf(board, team) { [function] L61-69 — Mean and sd of delivered points over the last three closed sprints; null before that.
      - export const planAgainst = (capacity, velocityMean) => [function] L75-77 — Plan against the smaller of capacity and mean velocity; capacity alone before velocity.
      - export function capacityRecord({ seats, focus = PLACEHOLDER_FOCUS, velocity = null, shared = [] }) { [function] L85-101 — The record the capacity meeting stores: R beside C. `focus` is the focus factor with its label ({ value, source }); sigma_C is the deviation of the last three velocities once they exist, else the placeholder share of C.
      - const zScore = (slack, sigma) => { [function] L104-107 — Slack over spread; with no spread any slack at all (even 0) fits for sure.
      - export function commitChance({ capacity, sigmaC, items, rho = 0 }) { [function] L114-129 — Chance the planned items fit: Pr = phi((C - sum TE) / sqrt(sum sigma^2 + sigma_C^2)). Each item is { low, likely, high } in points. Below the target it is stored with `below_confidence`, not refused (stage 3 default).
      - export function capacitySeats(seats, { team, lead, ba }) { [function] L140-144
      - export function sharedGoals(board, sprint, team) { [function] L151-159 — R7: the goals `team` shares with another team of the sprint's allocation, each with the teams it is shared with. A shared goal counts in each sharing team's capacity and plan.
      - export function planningCommit(board, { capacity, goals, estimates = [], multipliers, rho }) { [function] L168-189 — The commit block Sprint Planning stores: the chance the chosen goals fit the capacity record's plan points.
      - ... 4 more
    - devops-chain.mjs [file]
      - function denyReports(board, { ids, reason, at }) { [function] L69-80 — The client denies the named merge reports, or all waiting when none is named.
      - function seatActor(who) { [function] L83-86 — `who.seat` for a seat word; `who` itself when DEVOPS_SEAT is that hash.
      - function statedRisk(risk) { [function] L89-94 — The client's risk reason, or undefined when they did not pass one.
      - export function decide(board, options) { [function] L97-122 — Applies one decision to the board.
      - function seatWord(board, { command, goal, reason, who, extra = {}, at }) { [function] L125-137 — A seat's own Done-chain step: merge-ok, merge-deny, done, or a lead's raise.
      - function merged(board, { ids, who, at, onBase }) { [function] L140-149 — Records the merge of the real PR for pushed reports.
      - function treesOn(root, base) { [function] L154-158 — The trees of the commits on `base`.
      - function remoteTip(git, remote, name) { [function] L163-172 — The tip SHA of `name` on `remote`, '' when absent, undefined when it cannot be asked.
      - const isCleanRef = name => !name.includes('..') && !/(?:\.lock|[./])$/.test(name) [function] L175-175 — Whether `name` is a ref git accepts: no `..`, no `.lock` ending, no trailing dot or slash.
      - function mergedInto(git, name, into) { [function] L178-186 — Whether the tip of `name` is already on `into`; false when git cannot tell.
      - function keepReason(git, name, into) { [function] L189-192 — The reason a branch stays, or undefined when it may go (merged, with a clean ref name).
      - function deleteSideRef(git, name, into) { [function] L195-212 — Deletes a `side/` branch locally and on origin (only a tip already merged); one line about it.
      - ... 6 more
    - devops-clock-line.mjs [file]
      - export function clockLineOf(dest) { [function] L6-9 — The line for the project at `dest`, or undefined before the clock starts.
    - devops-clock-sprint-steps.mjs [file] — Test helper: steps one sprint of the pure clock, recording each due meeting.
      - export function stepSprint(state, teams) { [function] L34-53 — Steps until the next sprint opens. Returns the meetings in the order they came due, the ids the view and dueMeetings gave, and the end state.
      - export function expectedOrder(teams) { [function] L56-68 — The meetings of one sprint (calendar version 2) in order; the review is joint.
    - devops-clock.mjs [file] — The shared [day, tick] clock and its meeting calendar. Pure rules over a state object; the caller persists the state under the store lock.
      - export function compareClock(a, b) { [function] L57-59 — Orders two [day, tick] clocks: negative, zero or positive like a subtraction.
      - export function advanceClock([day, tick], ticks = 1, config = CLOCK_CONFIG) { [function] L62-70 — Moves a [day, tick] clock forward by `ticks`; `newSprints` counts the sprints it starts.
      - export const ticksForPoints = (points, config = CLOCK_CONFIG) => points * config.ticksPerPoint [function] L73-73 — Story points as ticks of working time: one point is 8 ticks.
      - export const pointsForTicks = (ticks, config = CLOCK_CONFIG) => ticks / config.ticksPerPoint [function] L76-76 — Working ticks as story points.
      - export function calendarLabel([day, tick], config = CLOCK_CONFIG) { [function] L82-87 — "Thu 12:45-13:00" for a [day, tick], or null when the day is longer than 24 hours.
      - export function canAdvance(clock, agents) { [function] L93-95 — The shared clock may move on only when every seat with work has finished the current tick. agents: [{ id, idle?, doneThrough: [day, tick] }].
      - export function positionOf(index, config = CLOCK_CONFIG) { [function] L98-104 — The sprint (from 1), day and tick of an absolute tick index (from 0).
      - export function indexOf({ sprint, day, tick }, config = CLOCK_CONFIG) { [function] L107-109 — The absolute tick index of a sprint, day and tick.
      - export function initialClock() { [function] L112-117 — A fresh clock at sprint 1, day 1, tick 1.
      - function legacyCalendars(state) { [function] L126-130 — A clock.json from before calendar versions: once its sprint has started (a tick passed or a meeting was held or waived), that sprint keeps the old calendar so its held ids still match. Later sprints get the new one.
      - function calendarsOf(state) { [function] L137-141 — `calendars` of a stored clock: sprint -> known version, with the current sprint stamped (the newest version when it has none), so the next write keeps it on the calendar it opened with. Anything else fails closed.
      - function checkHeld(held) { [function] L160-169 — Refuses a stored `held` that is not meeting -> fact, or a fact whose `attended` is not a list of seat hashes: a hand-edited clock.json fails closed instead of seating a stranger.
      - ... 37 more
    - devops-concerns.mjs [file]
      - function checkedPlace(where) { [function] L12-19 — A place with a validated branch (absent on a detached HEAD), a commit and an optional tree.
      - export function placeOf({ branch, commit, tree }) { [function] L22-24 — `{ branch, commit, tree }` for a call site, or undefined when it has no commit to record.
      - export function writeConcern(target, kind, where, { at, by = 'orchestration' }) { [function] L27-36 — Sets `kind` on the goal row to `where` (branch, commit.
      - export function setConcern(board, { goal, kind, at, by, ...where }) { [function] L39-45 — The `concern` word's board change: writes one set on the goal. Returns the board.
      - export function concernsOf(board, goal) { [function] L48-52 — The goal's found and fixed sets with the audit log; `{}` when none was written.
    - devops-effort.mjs [file] — Measured seat effort: active time and tokens between two points of a session transcript. These figures only calibrate: virtual time comes from story points on the clock (devops-clock.mjs), never from them.
      - export function parseTranscript(text) { [function] L34-49 — The transcript's entries with a time: { ms, id, usage }. Lines that are not JSON, or carry no timestamp, are skipped. Fields read: `timestamp`, `message.id` and `message.usage` of each JSONL line.
      - export function tokensBetween(entries, from, to) { [function] L54-66 — The four token counts in a window; a streamed reply (one message id) counts once.
      - export function activeMsBetween(entries, from, to, cap = GAP_CAP_MS) { [function] L69-74 — Active milliseconds in a window: the gaps between entries, each capped at GAP_CAP_MS.
      - export function effortBetween(entries, from, to) { [function] L77-83 — One effort record for a window.
      - export const humanMinutesFromPoints = points => points * POINT_MINUTES [function] L86-86 — Human-equivalent minutes for story points: 120 a point.
      - export function observedRatio(humanMinutes, agentMs) { [function] L89-92 — Human minutes per seat minute; undefined when the seat spent no measured time.
      - export function updateRatio(previous, observed) { [function] L97-101 — The rolling ratio moved toward an observation, smoothed and clamped.
      - export const virtualMinutes = (agentMs, ratio) => (agentMs / MINUTE_MS) * ratio [function] L104-104 — Seat time as human-equivalent minutes at `ratio`.
      - function parsedLine(line) { [function] L116-122 — One effort line as an object; a damaged line reads as undefined and is skipped.
      - function lastStop(file, session) { [function] L125-130 — The end of the last record this session wrote to `file`, in ms; undefined when none.
      - export function hookRecord(input, { since, seat } = {}) { [function] L137-149 — The effort record for a Stop or SubagentStop hook input: tokens and active time since the session's last record (or its first entry) up to its newest transcript entry. Undefined when the transcript has nothing new.
      - const destOf = (input, env = process.env) => input.cwd ?? env.CLAUDE_PROJECT_DIR ?? process.cwd() [function] L152-152 — The project a hook input is for.
      - ... 3 more
    - devops-ids.mjs [file]
      - function mintFor(prefix) { [function] L22-24 — A minter for `<prefix>-<six hex>` ids.
      - function idCheck(re) { [function] L27-29 — A checker for ids matching `re`; non-strings are never ids.
      - export function isJob(value) { [function] L41-43
      - export function teamsOf(record) { [function] L46-53 — All team hashes on a record: current `team` plus `teams` history.
      - function authorProblem(judge, judgeTeams, author) { [function] L56-70 — Refuse a judge that authored the work or shares any authoring pod.
      - export function independenceOk(judge, authors) { [function] L72-89
      - export function freeAgents(registry, { want, initial, freeOnly = true } = {}) { [function] L92-95 — Idle agents, optionally filtered by initial_job.
      - export function agentsOnJob(registry, job) { [function] L106-111 — Agents already on a job (for need-more-X comparisons).
      - export function itemRecord({ item, kind, notes, authors = [], team, path }) { [function] L114-126 — Shared item record; notes is required prose.
    - devops-items.mjs [file] — Pure rules: every refusal goes to the caller's onRefuse.
      - export function allowedActors(from, to) { [function] L50-52 — The actors allowed to make one move; empty when the move is not in the table.
      - export function transition(item, to, actor, onRefuse = () => {}) { [function] L63-79 — Moves an item to `to` if `actor` may make that move. Returns { ok: true, item } or { ok: false, reason }. A refusal is passed to onRefuse.
      - export function securitySignOff(item, { agent, role }) { [function] L85-91 — Records security's sign-off on an item in security review. Only a security member may sign off, and only in in_security. Returns { ok, item | reason }.
      - export function checkIntake(body) { [function] L94-111 — Checks a work item before it joins the board. Returns { ok, errors }.
      - export function admit(body) { [function] L114-126 — Turns an accepted work item into a queued board item. Returns { ok, item | errors }.
      - export function goalState(items) { [function] L129-133 — A goal is done when all its items are done, empty with no items, else active.
    - ... 9 more
  - scripts/planning [module]
    - devops-allocation.mjs [file] — Pure functions.
      - export function streamPoints(stream) { [function] L36-48 — A stream's points from what the research measured, with the reason for each.
      - export function checkResearch(research) { [function] L51-64 — Refuses research the plan cannot use: no streams, a repeated name, a bad risk or dependency.
      - export function groupStreams(streams) { [function] L67-79 — Streams that depend on each other, directly or through others, grouped for one team each.
      - function authorSeats(group) { [function] L82-101 — The research and coding seats one team needs for its streams, each with its reason.
      - function judgeSeats(group, authors) { [function] L104-119 — The judging seats for one team's streams, each with its reason.
      - export function planAllocation(research) { [function] L129-149 — Plans teams and seats from allocation research: { task, streams: [{ name, files, modules, languages, risks, unknowns, newSurface, dependsOn }] }. Each group of dependent streams gets one authoring team.
      - function finalCheck(authoring, job) { [function] L160-173 — The final QA (Q1) or Security (S1) seats for every team's work. Both are given on the combined tree, which every authoring team wrote, so each comes from its own team that authored nothing, and QA hands over to Security across a team boundary, as every judging hand-off must.
      - export function parallelPlan() { [function] L189-205 — What runs at the same time, and the verdicts that stay in order on one tree.
      - function checkSpinUp(plan, { goals, teams }) { [function] L208-220 — Refuses a spin-up whose streams have no goal hash or whose teams have no team hash and lead.
      - function allocationRecord(plan, { goals, teams }) { [function] L223-241 — What the board keeps of a plan: each team's hash and lead, the goals it builds and judges.
      - const hostHint = () => `<your host: ${reviewHosts().join(', ')}>` [function] L260-260 — The DEVOPS_HOST placeholder: the hosts the registry knows.
      - export function setupPayload({ team, lead }, versions = {}) { [function] L267-284 — One team's `seat.setup` payload, addressed to its lead: the recommended settings for the lead and for each member, the versions of the systems involved, and the setup steps. The receiving seat does the setup.
      - ... 1 more
    - devops-assign.mjs [file] — Pure rules. Persistence is the caller's job (devops-store.mjs).
      - export function loadOf(seat, assignments) { [function] L10-16 — A seat's active load: how many tasks it holds and their points.
      - export function eligible(seat, item, assignments) { [function] L19-24 — True when the seat is active, does this job, and has room for the item.
      - export function pickSeat(item, seats, assignments, exclude = []) { [function] L27-33 — The least-loaded eligible seat not in `exclude`; ties go to the lower id.
      - export function assignPrimary({ item, seats, assignments, tick, onRefuse }) { [function] L50-57 — Gives a queued item its primary seat and moves it to assigned (server move). Returns { ok, item, assignment } or { ok: false, reason }.
      - export function assignSecondary({ item, seats, assignments }) { [function] L60-66 — Adds a secondary seat to an item that already has one active holder.
    - devops-autopilot.mjs [file] — Pure rules: the server reads the map and persists the draft and the board.
      - const namesModule = (lower, named, id) => (id.includes('/') [function] L61-61 — A nested module (`scripts/planning`) is named only by its full id, so a bare word such as `board` does not scope it; a top-level module is named by its name.
      - function scopeFromText(map, text) { [function] L69-78 — What a task's wording names in the map: files by their base name, modules by their name (or full id when nested), and exported symbols by their name.
      - function scopeFiles(map, scope, modules) { [function] L81-88 — The files a scope reaches: named files, the files of named symbols, or its modules' files.
      - function mostTouched(map, files, modules) { [function] L99-102 — The module a task changes most, by its files there; the suggestion when it spans several.
      - function scopeWithAreas(map, scope) { [function] L108-114 — The bare `scripts` scope named every devops script before the split. It now stands for every script area in the map, so an older draft still reaches them.
      - export function measureTask(map, task) { [function] L122-142 — Measures one task against the map: its scope (given, or matched from its wording), files, modules, languages and risks. A task in one module is owned by that module's team; one that spans several waits for the Business Analyst to choose.
      - export function openQuestions(draft) { [function] L145-156 — The questions the Business Analyst answers before seats are allocated.
      - function streamsOf(draft) { [function] L159-176 — The allocation research for the plan: one stream a task, grouped by its owning module.
      - const moduleOfTeam = (draft, team) => draft.tasks [function] L179-179 — The module an authoring team of the plan works on.
      - function capTeam(plan, draft) { [function] L183-195 — Applies the Business Analyst's coder cap for a module: review seats follow the coders.
      - export function planDraft(draft) { [function] L203-209 — The plan for the draft: planAllocation over one stream per task, so each module's tasks share one authoring team, with one coder per task up to the cap, review seats from another team, and final QA and Security on teams that author nothing. Undefined while no task has an owner.
      - function checkMap(mapStale, { teams, waivers }) { [function] L216-223 — Refuses to measure or allocate from a mind map that mindMapStatus calls stale, unless the client waived it for the next sprint for every team: `teams` holds each team's names (hash, module or plan name).
      - ... 27 more
    - devops-goals.mjs [file] — Pure functions over a plain object: callers read and write the JSON file.
      - export function normalizeGoalText(text) { [function] L8-10 — Same goal text: trimmed, whitespace collapsed, case ignored.
      - export function emptyMemory() { [function] L12-14
      - export function findGoalByText(memory, text) { [function] L17-21 — The hash of a goal already in memory with the same text, or undefined.
      - export function goalTrailers(message) { [function] L24-28 — Every `Goal: goal-<hex>` trailer in a commit message, without repeats.
      - export function addGoal(memory, { [function] L49-77 — Adds a goal, or reuses the hash of a goal with the same text. Returns { hash, reused, memory } and never changes the input.
      - export function assignGoal(memory, { hash, team, judgedBy = [], at, event = 'assigned' }) { [function] L80-90 — Gives a known goal to a pod and records it in history. Returns a new memory.
      - export function supersedeGoal(memory, { hash, text, metric, team, judgedBy, at, mint }) { [function] L96-113 — Gives a changed goal a new hash (or the hash of a goal with the new text) and points the old hash at it. Returns { hash, reused, memory }.
    - devops-loop.mjs [file] — The sprint loop rules: pure functions, persisted by the words.
      - export function startLoop({ ba, limit = null, reworkLimit = REWORK_LIMIT, at }) { [function] L24-32 — A new loop, started when the first sprint is allocated. With no `limit` it runs until the requested work is done; a limit is the client's own cap.
      - export function recordAllocation(loop, { sprint, carry, scopes, deferred }) { [function] L35-40 — Records an allocated sprint: its teams carry over to the next one.
      - export function sprintReport(board, { sprint, at, checks = [] }) { [function] L48-65 — The Orchestrator's report on a closed sprint: the goals done and the ones the client approved.
      - export function addReport(loop, report) { [function] L68-71 — Adds the report of a sprint that just closed.
      - export function signReport(loop, { sprint, by, notes, askClient, at }) { [function] L76-86 — The Business Analyst signs the sprint report: its view of how the vision was carried out.
      - export function clientDecision(loop, { decision, note, more, at }) { [function] L89-103 — The client signs off on the latest report: `satisfied` ends the loop; `continue` lifts a pause.
      - const acceptedOverruns = loop => (loop.pause?.reason === 'budget' [function] L106-106 — The sprints whose overrun the client has accepted, with this pause's when it is one.
      - function raisedLimit(loop, extra, named) { [function] L110-114 — The limit after a `continue`: no limit stays none unless the client names more sprints.
      - export function nextTasks(board, loop) { [function] L117-128 — Backlog goals with no sprint, plus tasks the loop deferred.
      - function openSeatGaps(loop, board, sprint, seats) { [function] L131-135 — The open sprint's building teams lacking a required seat among `seats`, unless waived.
      - function stalled(loop) { [function] L138-143 — The latest signed reports finished no goal, and the client has not answered since.
      - export function nextStep(loop, board, context = {}) { [function] L154-178 — What the loop does next: nothing once the client is satisfied. It runs on its own until the requested work is done, and pauses whenever it needs the person: a question, a limit they set, a stall, or, when `continueEachSprint` (high `sprints` strictness), the end of every sprint.
      - ... 6 more
    - devops-orchestrate.mjs [file]
      - export const mintFresh = prefix => mintId(prefix, {}) [function] L102-102
      - const fileOf = (dest, rel) => projectPath(dest, rel) [function] L105-105 — The file `rel` in the project at `dest`, refusing symbolic links.
      - export function readState(dest, rel, fallback) { [function] L108-110 — The parsed state file `rel`, or `fallback` before it exists.
      - function changeFile(dest, rel, fallback, change) { [function] L113-121 — One change to a state file under its lock. The dashboard is the caller's to refresh.
      - export function stateChange(dest, rel, fallback, change) { [function] L124-128 — One change to a state file under its lock, then the dashboard is rewritten.
      - export const readBoard = dest => normalizeBoard(readState(dest, BOARD_FILE, emptyBoard())) [function] L130-130
      - function repoOf(dest, input) { [function] L132-139 — The checkout the publication words read: `input.repo` when given.
      - function realOrRefuse(dir) { [function] L142-148 — The folder with every symlink resolved; a folder that cannot be resolved is refused.
      - const treeNow = repo => { [function] L151-157 — The tree HEAD points at, or undefined outside a repository.
      - function publicationTree(dest, input, { given = false } = {}) { [function] L160-166 — The tree a publication word stands for: a given tree (the gate's read), else the checkout's HEAD.
      - export const boardChange = (dest, change) => stateChange( [function] L167-173
      - export const readClock = dest => normalizeClock(readState(dest, CLOCK_FILE, initialClock())) [function] L175-175
      - ... 113 more
    - devops-scrum.mjs [file] — Pure functions over the board.
      - export function timebox(kind, weeks) { [function] L54-56 — The most minutes a meeting of `kind` may take in a sprint of `weeks` weeks.
      - function openSprintGoals(next, sprint) { [function] L68-74 — The sprint's goals not yet done, every team's: those in the sprint, and the goals of an allocated team that has not held its Sprint Planning (16.36).
      - function checkSprintDone(next, sprint, refusal) { [function] L77-81 — Refuses the Sprint Review or a Retrospective while any goal of the sprint is open.
      - const firstHeld = (next, sprint, kind, team) => [function] L84-85 — The first held meeting of `kind` in the sprint, of `team` when one is named.
      - const needsCapacity = (board, sprint) => [function] L88-90 — True when the sprint opened on the calendar that puts capacity before planning.
      - function checkCapacity(has, kind, { board, sprint, team, waivers }) { [function] L96-106 — Refuses the capacity meeting out of order (once, before planning) and planning without it on a sprint that needs one, unless the client waived the team's `meetings` gate.
      - function checkOrder(kinds, kind, { board, sprint, team, waivers } = {}) { [function] L113-129 — Refuses a meeting out of order: capacity, then planning; one joint review per sprint, once every goal is done; the retro last. Dailies and refinement wait on no other team (16.36).
      - function unaccounted(next, sprint, review) { [function] L132-136 — The allocated teams the joint Sprint Review records as neither attending nor excused.
      - function checkClosing(next, { sprint, team }, waivers) { [function] L139-154 — Refuses a team's retrospective, which closes its sprint, out of order (16.31).
      - function allocatedTeams(next, sprint) { [function] L157-161 — Every team the sprint's allocation names, authoring and judging, with its lead.
      - function openSprint(next, sprint) { [function] L164-167 — Refuses a sprint that does not exist or is closed.
      - export function scheduleMeeting(board, { sprint, team, kind, lead, at, mint }) { [function] L170-182 — Puts a meeting on the board for one allocated team in one sprint.
      - ... 130 more
  - scripts/setup-config [module]
    - devops-claude-settings.mjs [file] — Read/merge/write `.claude/settings.json` (enabledPlugins, skillOverrides) and `.claude/settings.local.json` (env).
      - export function normalizeSkillName(raw) { [function] L39-51 — Map `cleanup`, `devops-cleanup`, or `plugin:cleanup` to the skill folder name.
      - export function readSettings(dest, rel = SETTINGS_REL) { [function] L54-65 — Parse a settings file (default `.claude/settings.json`), or `{}` when it is missing.
      - export function validateSettings(settings) { [function] L94-105 — Structural checks for enabledPlugins, skillOverrides and env.
      - export function showSettings(destInput, { roots } = {}) { [function] L121-140 — Snapshot of this plugin's enable flag and skill overrides.
      - export function setPluginEnabled(destInput, { enabled, apply = false, roots } = {}) { [function] L146-166 — Set `enabledPlugins[PLUGIN_ID]` to true (enable) or false (disable). Keeps every other key in the file. Plans unless `apply`.
      - export function setSkillOverride(destInput, { [function] L172-197 — Set `skillOverrides[NAME]` to on|off (or another allowed state). Keys are bare skill names. Plans unless `apply`.
      - export function setEnv(destInput, { name, value, apply = false, roots } = {}) { [function] L203-212 — Set `env[name]` in `.claude/settings.local.json`, keeping every other key. Never touches `.claude/settings.json`. Plans unless `apply`.
    - devops-config.mjs [file]
      - export function parsePath(text) { [function] L31-39 — A dotted setting path as keys; `\.` is a dot inside a key, as in `mccabe.max-complexity`.
      - export function parseValue(value) { [function] L42-49 — A command-line value: JSON when it parses (numbers, booleans, lists, objects), else the text.
      - function sourceOf(project, keys, language) { [function] L70-78 — Where a value comes from, in the order `standardsFor` applies them: a language's own setting (project, then package) wins over the general one (project, then package).
      - export function getSetting(destInput, { path: dotted, language, roots } = {}) { [function] L81-90 — The settings in effect, or one of them; with `language`, `defaults` shows that language's values.
      - function holderFor(project, effective, keys) { [function] L96-108 — The group that holds the last key, created in the project file as needed. Lists are replaced whole when files merge, so a path into a list copies the list in effect before changing it.
      - function prune(project, keys) { [function] L131-138 — Drop groups an unset left empty, so the file keeps only what the project changed.
      - export function changeSetting(destInput, { op, path: dotted, value, apply = false, roots } = {}) { [function] L159-180 — Change one setting in the project's .devops/standards.json: `set`, `unset` (back to the default), `add` or `remove` (a list item). Plans unless `apply`; never writes a file the validator rejects.
      - export function advisorModel(destInput, { roots } = {}) { [function] L232-234 — The model the one advisor consult uses: the project's setting, Opus by default.
      - export function retryLimit(destInput, { roots } = {}) { [function] L237-239 — How many times a step is retried before the loop stops and reports.
    - devops-ghas.mjs [file]
      - export function ghasPlan(destInput, { branch = 'main', apply = false, force = false, roots } = {}) { [function] L213-250
    - devops-lint-rules.mjs [file] — Every lint rule: its category and how to fix a finding. The comment audit, the size checks, the unused-symbol check and the pattern rules below all report under these ids, and standards.json `lint.rules` can turn one off.
      - const anyOf = (flags, ...patterns) => new RegExp(patterns.map(p => p.source).join('|'), flags) [function] L86-86 — One pattern that matches any of the given patterns; `flags` apply to the whole.
    - devops-lint.mjs [file]
      - function globToRegExp(glob) { [function] L80-87 — A path glob (`*` within a segment, `**` across segments) as a regular expression.
      - function leveled(base, level) { [function] L90-95 — A finding at `level` 'blocking' or 'non-blocking', with its rule's category and fix.
      - function importedNames(text) { [function] L100-101 — Names imported with `import { a, b as c } from` (JS) or `from x import a, b as c` (Python).
      - function constantName(text, languageId) { [function] L110-114 — The constant a line defines, if it defines one: `MAX_SIZE = 7`, `#define N 7`, `const int Max = 7`.
      - const isPublicName = (name, languageId) => languageId === 'go' && /^[A-Z]/.test(name) [function] L117-117 — Go exports by capital letter, not by keyword.
      - function snapshotArgs({ base, head = 'HEAD', staged }) { [function] L131-134 — Where to search: the index, the range's head commit, or the working tree with untracked files.
      - function mentions(dest, name, snapshot) { [function] L137-143 — How often `name` appears in the code of the audited snapshot (docs left out).
      - function magicNumbers({ file, rows, languageId, markers }, magic) { [function] L160-174 — Numbers used directly in code. A line that defines a named constant, an import or a directive is skipped.
      - function candidateFindings(c, added) { [function] L193-201 — The size findings one cleanup candidate gives, or none when the change does not touch it.
      - function sizeFindings(dest, addedByFile, { roots, snapshot }) { [function] L204-212 — Size rules from the cleanup scan, kept where the function touches an added line.
      - export function lintCommands(destInput, { roots } = {}) { [function] L221-228 — The open-source linter commands for this project's languages; Coders run them in the sandbox.
      - function toolFindings(commands, push) { [function] L231-241 — Checks the Push JSON `lint.tools`: every linter command ran, and each exited 0.
      - ... 4 more
    - devops-packages.mjs [file]
      - export function packageProblems(data) { [function] L63-74 — Problems with a packages file; unknown keys are errors, as in standards.json.
      - export function loadPackages() { [function] L77-82 — The shipped packages.json, checked; throws with every problem named.
      - export function moduleDir(name, dest) { [function] L85-94 — The folder of an installed npm module, found under dest or this package; null if absent.
      - export function detectOne(row, dest) { [function] L104-108 — Whether one package is present, using the setup script's own tool check.
      - export function isInstalled(id, dest = process.cwd()) { [function] L111-114 — Whether the package with this id is installed; false for an id that is not listed.
      - export function detectPackages(dest = process.cwd()) { [function] L117-119 — Each package with `installed` true or false.
      - export function packageReport(dest = process.cwd()) { [function] L122-129 — Per tier, the packages installed and missing (by id).
      - export function installLine(id) { [function] L132-135 — The first install line of the package with this id, or undefined.
      - export function recommendations(dest = process.cwd()) { [function] L138-145 — Missing recommended packages, each with its install line and what it unlocks.
      - export function requiredProblems(feature, dest = process.cwd()) { [function] L148-152 — The missing required packages a feature needs, each with why and how to install.
      - function main(argv) { [function] L172-180 — The command line: `report` or `recommend`, as text or --json.
    - devops-schema-lite.mjs [file]
      - function kindProblem(schema, value, where) { [function] L11-14 — The first problem with `value` against the type of `schema`, or undefined.
      - function sizeProblem(schema, value, where) { [function] L17-25 — The first size problem of a string or array, or undefined.
      - function valueProblem(schema, value, where) { [function] L28-40 — The first enum, pattern or minimum problem, which only a strict check looks for.
      - function keyProblem(schema, value, where) { [function] L43-51 — The first problem with an object's keys, or undefined.
      - function problemOf(schema, value, where, checks) { [function] L57-76 — The first problem anywhere under `value` by the given checks, or undefined.
      - export function checkShape(schema, args, tool, { strict = false } = {}) { [function] L82-85 — Throws, naming the tool and the first problem, when `args` break the schema's limits. `strict` also checks enum, pattern and minimum; tool input stays lenient on those.
    - devops-setup.mjs [file]
      - export function loadLanguages(dest) { [function] L29-38 — The project's .devops/languages.json if installed, else the package's; .devops/languages.local.json is merged over it by id.
      - export function loadServices(dest) { [function] L40-43
      - export function parseVerify(text) { [function] L53-59 — Argv for a `tool --version` style check, or null for anything else: paths, shell syntax and other flags are never run.
      - function commentOptionProblems({ interface: interfaces, extensions, checks }) { [function] L69-82 — Problems with the optional comment settings: interface extensions, audit-only names, checks.
      - export function validateLanguage(lang, ctx, { partial = false } = {}) { [function] L85-123 — `partial` is for an override of a known id: only the fields given are checked.
      - export function validateService(svc, ctx) { [function] L125-146
      - export function walk(root) { [function] L148-173
      - export function detectLanguages(dest, config = loadLanguages(dest), found = walk(dest)) { [function] L204-206
      - export function detectServices(dest, services = loadServices(dest), found = walk(dest)) { [function] L209-211 — API-only services have no files to find and are never auto-detected.
      - export function resolveDest(dest, roots) { [function] L214-227 — Rejects `/` and the home directory itself as too broad to be a project.
      - export const lexists = p => { try { fs.lstatSync(p); return true } catch { return false } } [function] L229-229
      - export function assertInside(root, target) { [function] L232-238 — Checks the real location, so a symlink cannot lead a write out of `root`.
      - ... 48 more
    - devops-standards.mjs [file]
      - export function deepMerge(base, override) { [function] L55-63 — Recursive merge: plain objects merge key by key, everything else is replaced by the override.
      - function checkShape(value, shape, where, mode = 'partial') { [function] L81-87 — Problems with `value` against `shape`. `mode` 'complete' also requires every key of the shape.
      - function linterProblems(linter, where, partial) { [function] L101-112 — Problems with one linter entry: a tool name, an optional command, config file and options. In the project file (`partial`) an entry may change only some keys of the default one, so `tool` is optional.
      - function lintProblems(lint) { [function] L124-136 — Problems with the `lint` section: rule levels for known rule ids, and exclude globs.
      - function lintersProblems(linters, { languageIds, partial }) { [function] L141-150 — Problems with the `linters` section: language ids (or `all`) and each entry, alone or in a list.
      - function densityOrder(comments, where) { [function] L168-172 — A block limit below its warning limit, which would block before it warns.
      - export function validateStandards(standards, { languageIds = [], partial = false } = {}) { [function] L175-191 — Problems with a standards object. `partial` is true for the project file, which may set only some keys.
      - export const packageStandards = () => readJson(path.join(PACKAGE_ROOT, 'standards.json')) [function] L219-219 — The package's standards.json: the defaults every project starts from.
      - export function loadStandards(dest) { [function] L221-232
      - export function standardsFor(standards, languageId) { [function] L235-237 — The settings that apply to one language: the defaults with that language's overrides on top.
      - export function cleanupLimits(standards, languageId, thresholds = {}) { [function] L240-253 — The limits the cleanup scan uses, under the names it has always used. `thresholds` (from a brief or a call) win.
      - export function commentLimits(standards, languageId, { isInterface = false } = {}) { [function] L256-267 — The limits the comment audit uses for one language. An interface file takes the relaxed `interface` comment limits.
      - ... 1 more
  - scripts/words-comms [module]
    - devops-advice.mjs [file] — One advisor consult per blocker, as a last resort. The advisor is read-only and gets a brief by reference: ids and results, never the work itself. It returns options Y1 to Yn, never a replacement solution.
      - function mayConsult(blocker, { by, reviewer, stalled }) { [function] L20-22 — True for a seat in the pair, or a seat judging a goal that is stuck.
      - export function requestConsult(state, { id, by, reviewer = false, stalled = false, model, at }) { [function] L29-44 — The consult comes only after the pair looked and found nothing: research ran, nothing it found worked. A second consult is refused. The brief names ids and results, by reference.
      - export function recordAdvice(state, { id, options, at }) { [function] L57-64 — The advisor's options, Y1 to Yn, stored on the blocker. Unsigned until S-56 signs them.
      - export function leadAdvice(state, { id, by, decision, at }) { [function] L80-85 — The lead signs the options or declines them; a declined set changes nothing.
      - export function baAdvice(state, { id, by, option, fits, note, at }) { [function] L91-100 — The BA checks a lead-signed option against the client's vision and the board objective. Only an option that fits makes the advice usable.
      - export const usableAdvice = blocker => (blocker.advice?.state === 'signed' [function] L103-103 — The chosen option once both have signed; unsigned advice yields nothing.
    - devops-blocker-readers.mjs [file] — The readers the blocker research searches with: one per place, over what is on disk. Each takes the blocker's reason and returns short snippets.
      - export const researchReaders = (dest, board) => ({ [function] L22-34 — The four readers, keyed by the place they search.
    - devops-blocker-research.mjs [file] — The temporary research on a blocker: search the mind map, the documents, the client's wishes and the board, then try the finds one at a time. Pure rules; the words persist them and supply the readers.
      - export function researchBlocker(blocker, readers) { [function] L20-34 — Asks each reader for what matches the blocker's reason. A reader takes the text and returns snippets. The solutions are the distinct snippets, capped, each tagged with where it came from; none found is an empty list.
      - export function storeResearch(state, { id, research, at }) { [function] L47-53 — Stores what the research found on the blocker; a second run replaces an untried list only.
      - export function nextSolution(blocker) { [function] L56-60 — The solution to try next, or undefined when one is running or all are tried.
      - export function startTry(state, { id, at }) { [function] L63-71 — One solution at a time, in order: the next untried one starts.
      - export function recordTry(state, { id, solution, result, note, at }) { [function] L74-82 — The result of the solution being tried is stored; the next one may then start.
    - devops-blockers.mjs [file] — Blockers: noted first, raised at the next daily, and removed without a trace when they clear before they are raised. Pure rules; the words persist them.
      - export const emptyBlockers = () => ({ blockers: {} }) [function] L10-10
      - export const openBlockerOn = (state, item) => Object.values(state.blockers) [function] L16-16 — The open blocker on `item`, if any.
      - export function noteBlocker(state, { item, by, reason, severe = false, at, mint }) { [function] L22-31 — A seat notes a blocker on its item. It is not mentioned until it is raised.
      - export function clearBlocker(state, { id, how, at }) { [function] L37-47 — The work is unblocked. A blocker that was never raised is removed entirely, so nobody hears of it; a raised one is kept as cleared, with how.
      - export function raiseBlockers(state, { items, meeting, at }) { [function] L50-58 — Raises every noted blocker on `items` at a daily: these are the ones the team hears.
      - export function blockersFor(state, caller) { [function] L61-65 — What a caller may see: raised and parked blockers, plus its own noted ones.
      - export const raisedOnGoal = (state, board, goal) => Object.values(state.blockers) [function] L68-68 — The raised blockers that stop work on `goal`: on the goal itself or on one of its assignments.
      - export function seatsOn(board, item) { [function] L73-77 — Every seat with work on the goal of `item`: these are the seats on that item.
      - export function pairBlocker(state, { id, seats, board, at }) { [function] L80-87 — The lead pairs two seats from those on a raised blocker's item.
      - export function passBlocker(state, { id, at }) { [function] L90-96 — A severe blocker is passed to the lead before the day ends, not held for the daily.
      - export function markClientConcern(state, { id, by, ba, at }) { [function] L99-105 — The Business Analyst marks a blocker as one that concerns the client.
      - export function parkBlocker(state, { id, sprint, question, allowed, at }) { [function] L114-123 — Only a blocker marked as the client's is parked for the client, and the asks in a sprint stop at `allowed`. Nothing else waits: parking holds no clock.
      - ... 5 more
    - devops-budget.mjs [file]
      - function hundredths(value, { what, max }) { [function] L21-27 — `value` (above zero, at most `max`) in hundredths, so sums are exact integers.
      - function rangeFields({ low, likely, high, confidence }, multipliers) { [function] L41-54 — The range stored beside `amount`; an old call (no range fields) stores none. A cold start uses `multipliers`, measured from the board's closed items.
      - function goalPoints(board, work, unit) { [function] L57-60 — M when the caller gives none: the points of the row's goal, for a budget in points.
      - export function setBudget(board, args) { [function] L66-78 — Sets a work row's budget: `amount` in `unit`. M (likely) is the caller's, else the goal's points; O and P are `low` and `high`, else the cold start.
      - function logAmounts({ hours, points }) { [function] L81-89 — A log entry's amounts: hours in (0, MAX_LOG_HOURS], points in (0, MAX_LOG_POINTS].
      - function unitOf(row) { [function] L92-97 — The unit a row counts in: its budget's, or with no budget the unit of its first log entry.
      - export function logWork(board, { work, agent, hours, points, note, at }) { [function] L100-115 — The assigned seat appends one entry to its work's log. The log is never edited.
      - const centsIn = (row, unit) => (row.log ?? []) [function] L118-118 — The exact sum of a row's log in one unit, in hundredths.
      - export function budgetOf(board, work) { [function] L122-131 — What a work row has logged in its unit (see unitOf) against its budget; the sums are exact.
      - export const overBudget = (board, work) => budgetOf(board, work).over [function] L133-133
      - function checkSeats(agents) { [function] L136-141 — A reassignment lists its seats: a non-empty set of distinct hashes.
      - function checkNewcomer(board, row, agent, mayJudge) { [function] L144-153 — A newcomer judges only if the duty check allows it; any other job, only if it never judged the goal.
      - ... 3 more
    - devops-client-route.mjs [file] — The client's messages go through the BA (S-27): Orchestration forwards one, the BA looks in the sprint documents, then asks the team leads, then asks the client. The notes are updated with the answer. Pure rules.
      - export function forwardToAnalyst(board, { text, goal = null, ba, at, mint }) { [function] L16-29 — Orchestration forwards the client's message to the BA; `goal` ties it to a goal.
      - function updateNotes(board, record, at) { [function] L43-52 — The notes after an answer: a BA document, and a vision note when the message names a goal.
      - export function analystStep(board, { id, by, source, found = false, answer, note, question, at }) { [function] L85-96 — One step of the BA's lookup. `docs` and `leads` either answer the message (`found` with the `answer`) or are marked checked; `client` asks the client, and only after both were checked.
      - export function clientAnswersMessage(board, { id, answer, at }) { [function] L99-105 — The client's answer to the BA's question: it closes the message and updates the notes.
      - export function messagesView(board) { [function] L108-112 — The client's messages, the ones the BA still works and the ones waiting for the client.
    - devops-comments.mjs [file]
      - const isDocFile = (file, syntaxFor) => DOC_EXTENSION.test(file) [function] L76-76 — Prose files, and files in a docs folder that are not code (an example script stays code).
      - export function syntaxTable(dest) { [function] L175-186 — For a file name, the comment syntax of its language: markers, block pairs and checks.
      - function* diffLines(diffText) { [function] L194-209 — Each diff line as a header or a hunk body line. The hunk header's line counts mark where the body ends, so an added `++ i` (shown as `+++ i`) is not taken for a file header.
      - export function parseAdded(diffText) { [function] L212-224 — The lines a unified diff adds, with their file and new line number.
      - export function newFiles(diffText) { [function] L227-238 — Files a unified diff creates (old side /dev/null).
      - function extract(rows, syntax) { [function] L315-322 — The comments in a run of added rows, the code rows, and the comments just above each one.
      - const pairKey = (file, syntax) => `${dirOf(file)}${stemOf(file, syntax)}` [function] L434-434 — A source file and its interface file share a directory and a stem, whatever the language.
      - function hasSafetyAbove(readFile, file, line) { [function] L449-454 — A `// SAFETY:` comment above an unsafe line the diff does not touch is not in the diff (-U0), so read the audited file: the nearest non-blank line above must be the SAFETY comment.
      - function languageChecks({ items, codeRows: rows, syntax, file }, readFile) { [function] L494-498 — Checks a language's standard style guide makes on comments; `syntax.checks` lists them.
      - const isBlockContinuation = trimmed => trimmed === '*' [function] L504-504 — Without the file, a row that starts with `*` is taken as a continuation only when it is `*` alone or `*` then prose: no `=`, `;` or `++`/`--`. Go statements such as `* out++` are code.
      - const interiorFor = (file, syntax, readFile) => (readFile [function] L508-508 — The block-comment lines of a file as the audit reads it, or null when there is no reader.
      - export function blockInterior(text, syntax) { [function] L517-538 — comment does not hide its closer, and a `/*` inside a string or after `//` does not open one.
      - ... 9 more
    - devops-confidence.mjs [file]
      - export function erf(x) { [function] L31-35 — The error function.
      - export const phi = z => HALF * (1 + erf(z / Math.SQRT2)) [function] L38-38 — The standard normal distribution function.
      - export function zOf(p) { [function] L41-50 — The z at which phi(z) = `p`, for `p` between 0 and 1; found by bisection on phi.
      - export const pert = (low, likely, high) => ({ [function] L53-56 — Expected time and spread of an item: low (O), likely (M), high (P).
      - export function budgetAt({ low, likely, high }, confidence) { [function] L59-62 — The budget that suffices with probability `confidence`: TE + z * sigma.
      - export const checkPositive = (value, what) => [function] L65-67 — `value` is a number above zero.
      - export function checkRange({ low, likely, high }) { [function] L69-77 — The refusals for a low, likely, high triple; high and low come together.
      - export function rangeOf({ low, likely, high }, multipliers = COLD) { [function] L89-97 — The range given, or the cold-start range around `likely` with `cold: true`. `multipliers` ({ low, high }) are the measured ones once enough items have closed, else the placeholders.
      - const ticksOf = (amount, unit) => Math.ceil( [function] L102-104 — Whole ticks, rounded up, for `amount` of `unit`.
      - const pointsOf = (amount, unit) => (unit === 'hours' [function] L108-108 — The same amount as story points, rounded up to hundredths.
      - export function suggest(args, multipliers) { [function] L112-121 — A suggested budget for a likely value, with the cold start when no range is given.
      - export const density = z => Math.exp(-z * z / 2) / Math.sqrt(TWO_PI) [function] L132-132 — Bell-curve height at z.
      - ... 14 more
    - devops-dictionary.mjs [file] — The business dictionary: team lingo, and the part of the MCP each phrase starts.
      - export function lookupPhrase(text) { [function] L208-215 — The entries whose phrases `text` contains (whole phrases, any case), with the phrase heard.
      - export function triggersFor(text, { seat, item, clock } = {}) { [function] L221-226 — What a phrase starts, with the context its tool is called with: the phrase heard, the seat that said it, the item it was said about and the clock.
      - export function dictionaryTable() { [function] L229-231 — The dictionary as a markdown table: the text of `references/business-dictionary.md`.
    - devops-formal.mjs [file]
      - export function stripLean(text) { [function] L21-42
      - export function scanLeanText(text) { [function] L44-51
      - export function formalCheck(destInput, { paths, push, roots } = {}) { [function] L77-100
    - devops-help.mjs [file] — Pure rules, no file access.
      - export function nextStep({ step, teamSize, askerIsLead }) { [function] L22-29 — The next ladder step after `step`, skipping steps that cannot apply.
      - export function openRequest({ item, seat, step, question, onlineQuery, prior }) { [function] L35-50 — Opens a HelpRequest. Every request carries an online query. After the item's third request the seat is escalated to the manager instead.
      - export function closeAnswer({ request, text, author, verifier, verdict, evidence, tree, tick }) { [function] L62-80 — Closes an answer. The verifier must not be the author, the verdict is PASS or BLOCKED, and the evidence is exactly one kind. Returns { ok, answer | errors }.
      - export function usable(answer, currentTree) { [function] L83-85 — An answer is relied on only if it PASSed on the tree now checked out.
      - export function routeQuestion({ fromRole, route }) { [function] L88-93 — Only the server routes a question to a human; a seat may not.
    - devops-ideas.mjs [file] — A better idea is signed off before anyone changes course (S-26): the team lead, then the BA, then the client through the BA. Pure rules.
      - export function raiseIdea(board, { goal, by, text, at, mint }) { [function] L19-30 — A seat raises a better idea on a goal. Nothing on the goal changes: the approved objective goes on while the idea is weighed.
      - export function leadDecides(board, { id, by, decision, note = '', at }) { [function] L43-49 — The team lead forwards the idea to the BA, or declines it with a reason.
      - export function ideaBrief(board, id) { [function] L52-59 — What the BA reads before deciding: the idea, the goal's vision notes and the BA's documents.
      - export function analystDecides(board, { id, by, decision, basis, question, at }) { [function] L68-81 — The BA decides after checking its records and the product vision: `basis` says what in them the decision rests on. An approval updates the vision. With `ask-client` the client is asked, and answers through the BA.
      - export function clientAnswersIdea(board, { id, answer, at }) { [function] L87-99 — The client's answer to the BA's question, starting with yes or no. A yes becomes the client's vision note on the goal.
      - export function ideasView(board) { [function] L102-109 — The ideas on the board, and the open ones by whose turn it is.
    - ... 8 more
  - scripts/shared-misc [module] — The person token: issued by the hook, spent once for the word and arguments.
    - devops-main.mjs [file]
      - export function argOf(argv, name) { [function] L5-8 — The value after `name` in argv, or undefined.
      - export function isMain(metaUrl) { [function] L14-21 — Whether the module at `metaUrl` is the program node was started with. npm links a package's bins (global installs, npx) as symlinks, so both sides are compared as real paths.
    - devops-test-tmp.mjs [file]
      - export function removeTempDirs() { [function] L8-10 — Removes every folder tempDir made in this process.
      - export function tempDir(prefix, { real = false } = {}) { [function] L18-22 — A fresh folder under the system temp folder, removed when the process exits. `real` resolves symlinks in the returned path.
    - devops-token.mjs [file] — The person token: issued by the hook, spent once for the word and arguments.
      - export function argsHash(args) { [function] L23-26 — A hash of a word's arguments: the stable JSON of the argument list.
      - function alive(pid) { [function] L35-42 — True when the process `pid` is running.
      - function registerRefusal(held, seen) { [function] L45-53 — The refusal for a registration, or undefined.
      - const sameKey = (held, seen, hash) => seen !== null && seen.check === checkOf(hash) [function] L59-59 — True when `hash` is the key the tombstone recorded: the caller holds the registered key, so a reloaded hook that keeps its key may register again, even over a vanished key file.
      - export function registerHookKey(dest, key, { pid = process.ppid } = {}) { [function] L63-85 — Registers the hook's session key (only its hash is kept.
      - export function resetHookKey(dest, { tty = false, env = process.env } = {}) { [function] L92-99 — Frees the hook-key slot so the next hook can register. A bound seat is refused, and so is any run without a terminal, which is what a seat's shell tool has. The live token is voided with the key.
      - function hookKeyOk(dest, key) { [function] L102-110 — True when `key` is the registered hook key and the tombstone agrees with the key file.
      - function writeOwnerOnly(file, text) { [function] L113-129 — Writes the file owner-only from the first byte: a 0600 temp file, then a rename.
      - function changeRecord(file, change) { [function] L132-135 — Reads the token record under the lock and stores what `change` returns, owner-only.
      - export function issueToken(dest, options = {}) { [function] L138-149 — Mints a token for the person's next word and stores its hash; any earlier one is void.
      - const argsMatch = (bound, args) => (bound ?? null) === null [function] L152-152 — True when the token was issued for no argument list, or for exactly these `args`.
      - export function consumeToken(dest, token, { now, word = null, args = null } = {}) { [function] L156-171 — True and the token is spent when `token` is the live one issued for `word` (and for `args`.
      - ... 2 more
  - scripts/mindmap-research [module] — Pure rules: the server builds the map and persists the ledger.
    - devops-boundaries.mjs [file]
      - export function boundaryProblems(data) { [function] L60-69 — Problems with a boundaries file; unknown keys are errors, as in standards.json.
      - export function loadBoundaries(dest) { [function] L72-83 — The project's .devops/boundaries.json, validated; null when there is none.
      - export function violationsOf(edges, rules) { [function] L103-117 — The edges that break a forbidden rule, or that match no allowed rule when there are any.
      - export function edgesOfText(rel, text, language, names) { [function] L120-132 — The module-to-module edges one file's text declares, resolved against `names`, by line.
      - export function newViolations(dest, files, { read, readBase }) { [function] L149-160 — The violations among the edges a change adds. `files` lists the changed code files; `read` and `readBase` return a file's text now and before (null when it did not exist).
      - export function mergeBase(dest, base, head = 'HEAD') { [function] L163-167 — The commit `base` and `head` share; a failed lookup is an error, not an empty change.
      - export function baseReader(dest, base, head = 'HEAD') { [function] L173-179 — A reader of files as they were before the change; null where the file did not exist. A range reads the merge base of `base` and `head` (the same baseline as `base...head`), else HEAD.
      - export function codeFiles(dest, names) { [function] L193-199 — The names that are code files, with their language.
      - function changedNames(dest, base) { [function] L211-216 — The files the working tree changes since the merge base with `base`: committed, uncommitted and untracked, the same snapshot the tree reader reads.
      - export function depcruiseEdges(dest, rels) { [function] L232-250 — The module-to-module edges dependency-cruiser resolves for `rels` (its own resolver follows aliases, tsconfig paths and dynamic imports); null when the program is not installed or fails.
      - function selectFiles(dest, base) { [function] L278-293 — The code files to check and what was left out: files past the cap, files too large to read and languages whose imports are not read. `complete` is true only when nothing was left out.
      - export function checkBoundaries(destInput, { base, roots, engine = 'builtin' } = {}) { [function] L305-324 — Every edge in the working tree that breaks the rules, or only the new ones against `base`.
    - devops-catalog.mjs [file] — Pure rules: the server builds the map and persists the ledger.
      - export function catalogIndex(map) { [function] L22-26 — The catalog index: module name to record hash, for quick lookup.
      - export function moduleByHash(map, hash) { [function] L29-31 — The module whose record has this hash in the map, or undefined.
      - export function resolveScope(map, { modules = [], files = [], symbols = [] } = {}) { [function] L42-56 — The modules a piece of work touches: named modules, the modules of named files, and the modules that declare named symbols. Names the map does not know are returned in `unknown`, so the caller can say so.
      - export function traverse(map, start, depth = DEFAULT_DEPTH) { [function] L67-76 — The modules within `depth` dependency steps of the start modules, either way along dependsOn and usedBy, with each one's distance from the start.
      - function recordOf(map, name) { [function] L118-129 — The record every entry carries: what the module is and its hash.
      - export function entryFor(map, name, job, distance = 0) { [function] L135-139 — One catalog entry. A module the work names gets the full shape for the job; a neighbour gets the record only, as a reference.
      - export function sliceFor(map, { job, scope, depth = DEFAULT_DEPTH }) { [function] L142-147 — The slice of the map for one piece of work: the entries a seat in `job` needs.
      - export const emptyLedger = () => ({ [function] L150-152 — The empty ledger: holdings and notices by seat, scope by work, requests, finished items.
      - export function grant(ledger, { agent, work, envelope, at }) { [function] L160-173 — Records a delivered slice: the seat now holds each entry at its hash, the work keeps the modules it may use, and the envelope waits in the inbox.
      - export function staleHolders(ledger, module, hash, except) { [function] L176-182 — The seats that hold `module` at a hash other than `hash`, besides `except`.
      - export function updateEnvelope({ id, tick, module, oldHash, newHash, by, goal }) { [function] L185-191 — A context.update envelope: the module changed, and its new entry can be pulled.
      - export function catalogEnvelope({ id, tick, work, agent, goal, slice, batch }) { [function] L194-200 — A context.catalog envelope: the slice of the map for one piece of work.
      - ... 10 more
    - devops-extract.mjs [file]
      - export function regexSymbols(text, language) { [function] L61-69 — Declarations found by line patterns: the last fallback, with the least precision.
      - export const isTrackedUse = name => (name.length >= MIN_USE_LENGTH || MIXED_CASE.test(name)) [function] L72-72 — Whether the reference graph records uses of a name: long or mixed-case, not a keyword.
      - export function usesOf(text) { [function] L76-84 — The names a file mentions, most used first, with their counts, for the reference graph.
      - export function runCtags(dest, rels) { [function] L98-113 — Universal Ctags as an external program: JSON tags for the given files, by path.
      - export function runTreeSitter(dest, files) { [function] L116-127 — Tree-sitter tag queries, run in a child process so web-tree-sitter stays optional.
      - function fromScip(scip, files, writtenAt) { [function] L140-150 — SCIP symbols only for files not edited since index.scip was written; the rest fall through.
      - export function extractAll(dest, files, tools = {}) { [function] L166-178 — Symbols and uses for changed files, trying in order: the SCIP index, tree-sitter, ctags, regex. `tools` holds the runners that are available; a missing one is skipped.
    - devops-gitdiagram.mjs [file]
      - export function repositoryName(input) { [function] L12-19 — The "owner/repo" of a public GitHub repository given as owner/repo or a github.com URL.
      - export async function gitdiagram({ repository, search } = {}, doFetch = fetch) { [function] L47-67 — A stored architecture diagram of a public GitHub repository, read from the hosted GitDiagram MCP (get_repository_diagram), or a search of its library by name. Only the repository name or search text leaves this machine; private code is never sent.
    - devops-imports.mjs [file]
      - export function scanCode(text, syntax) { [function] L56-77 — The text with comments blanked (newlines kept, so offsets and lines stay put) and the spans of its string literals, so an import written in a comment or an example string is not read.
      - export function importSites(rel, text, language) { [function] L189-205 — The imports a file declares, each with the line that declares it: relative paths, includes, package names and module segments. Comments and string literals are skipped.
      - export const importsOf = (rel, text, language) => [function] L208-208 — The imports a file declares, without their lines.
    - devops-index-schema.mjs [file]
      - export function indexProblems(index) { [function] L74-86 — Problems with an index; unknown keys are errors, as in standards.json.
    - devops-index.mjs [file]
      - export const emptyIndex = () => ({ [function] L29-31
      - export function readIndex(destInput) { [function] L38-50 — The stored index, validated; null when there is none, an error when it is invalid.
      - export function freshIndex(destInput) { [function] L71-83 — The stored index only if every file is still there with the size and time it had.
      - export function symbolFind(index, name) { [function] L96-110 — Where a symbol is defined and which files use it, from the index.
      - export function refreshIndex(destInput, options = {}) { [function] L336-352 — Re-reads only the changed files (or only `paths` when given), drops deleted files and their symbols, rewrites `.devops/index/index.json` and returns what was done.
      - export function refreshCommit(destInput) { [function] L360-366 — Re-reads the files the last commit touched, but only where an index already exists. NUL separators keep non-ASCII names unquoted; `-m` lists a merge's changes against each parent.
    - devops-measure.mjs [file]
      - function trackedEntries(dest) { [function] L30-36 — The tracked entries, each with whether it is a submodule (a gitlink) rather than a file.
      - function plainCopy(dest) { [function] L55-64 — A copy of the tracked files, so the "before" run sees no index. A checked-out submodule is copied whole (without its .git), as the "after" run reads it in place; the copy is removed if making it fails.
      - export function measure(dest, tasks = DEFAULT_TASKS) { [function] L79-91 — Tokens a seat reads per task: module_map plus reuse_search, against project_map plus symbol_find.
    - devops-mindmap.mjs [file]
      - export function loadText(dest) { [function] L65-90 — The mind map's wording: mindmap-text.json from the package, with the project's .devops/mindmap/text.json laid over it key by key. Nothing the mind map says is written in the code.
      - export function moduleHash(map, name) { [function] L99-102 — A module's record hash in the map: built from its files' content hashes, so it changes when any file of the module changes and only then.
      - export function cleanDoc(raw, T = loadText()) { [function] L174-182 — The first paragraph of a comment, without markers or @tags, cut to whole sentences.
      - function docAbove(lines, index, language, T) { [function] L191-209 — The documentation comment that ends right above line `index`, skipping decorators and attributes.
      - function docstringAfter(lines, index, T) { [function] L214-220 — A docstring as the first statement of the block whose header starts at line `index` (Python and friends).
      - export function fileDocOf(text, language, symbols = [], T = loadText()) { [function] L236-255 — What a file says about itself: a module docstring, a `// Package` comment, or a header comment not tied to the first declaration.
      - export function symbolsOf(text, language, T = loadText()) { [function] L257-288
      - function endOf(lines, start, language, indent) { [function] L294-318 — Last line of the declaration starting at index `start`: by indentation, `end` keywords or brace balance.
      - function rawImports(rel, text, language) { [function] L326-367 — Raw import statements: relative specs to resolve to files, and bare names (libraries or local packages).
      - function libraryKey(spec, language, declared, local, localTopNames) { [function] L428-458 — Maps a bare import to a library key, or `null` when it is the standard library or the project itself.
      - function enclosing(symbols, line) { [function] L509-513 — The innermost function or method whose line range contains `line`.
      - function definitionsOf(files, T) { [function] L523-534 — The definitions index: each name worth linking to, with where it is defined.
      - ... 30 more
    - devops-project-map.mjs [file]
      - export function ensureIndex(dest, { refresh = true, tools } = {}) { [function] L28-34 — The fresh index, or one refreshed first (changed files only). With `refresh` false, the stored index as it is, stale or not; null when there is none.
      - export function projectMap(destInput, query = {}, roots) { [function] L118-134 — The ranked, budgeted map for files, a topic or a symbol, in tree text and Mermaid form.
      - export function findSymbol(destInput, name, roots) { [function] L137-140 — symbolFind for a project folder, refreshing the index first when it is stale.
      - export function projectDigest(destInput, query = {}, roots) { [function] L161-176 — A plain-text digest of the ranked files, made by the local gitingest program when it is installed; otherwise the install line. Nothing is sent anywhere.
    - devops-rank.mjs [file]
      - function adjacency(files, refs) { [function] L7-16 — Weighted links in both directions: what a file uses counts fully, who uses it half.
      - export function pageRank(files, refs, focus = new Set()) { [function] L39-50 — PageRank over the file graph; `focus` (a Set of files) personalizes where the walk restarts.
      - export function rankedFiles(files, refs, focus = new Set()) { [function] L53-59 — Files in display order: the focus files first, then the rest by rank, ties by path.
    - devops-research.mjs [file]
      - export function extensionTable(dest) { [function] L257-261
      - export const languageOf = (rel, table) => { [function] L263-268
      - export function moduleOf(rel) { [function] L270-278
      - export function migrateScriptsModule({ ledger, loop, draft }) { [function] L358-364 — Moves state written under the bare `scripts` module to the area ids. A file that is not a devops script stays in `scripts`, so only entries that moved are rewritten.
      - export const safeId = id => 'm_' + id.replace(/[^A-Za-z0-9]/g, '_') [function] L366-366
      - export const safeLabel = text => text.replace(/["\[\]()]/g, '') [function] L367-367
      - export function encodeImport(imp) { [function] L372-377 — One import as a tagged string, the form the index stores.
      - export const isManifest = name => MANIFESTS.has(name) || /\.(csproj|fsproj|sln)$/.test(name) [function] L386-386 — Whether a file name is a build or package manifest.
      - function dottedModule(value, ids) { [function] L434-441 — The longest leading part of a dotted name (src.core.engine) that is a module id (src/core).
      - export function targetModule(code, names) { [function] L444-454 — The module an encoded import points at, or undefined when it names none of the modules.
      - export function moduleNames(idList) { [function] L457-463 — Module ids by the lower-case name an import may use for them; `ids` holds every id.
      - export function moduleMap(destInput, roots) { [function] L514-519 — The modules and the imports between them, from the fresh index when there is one.
      - ... 3 more
    - ... 2 more
  - ... 2 more

### Docs to code

Which doc sections describe which functions and files.

- `LANGUAGES.md`
  - Language setup (L1): `scripts/devops-setup.mjs`, `mcp/server.mjs`
  - Changing or adding a language (L347): `scripts/devops-mindmap.mjs#lineComment`
- `README.md`
  - What is in it (L38): `scripts/sync-agents.mjs`, `mcp/server.mjs`, `scripts/devops-setup.mjs`, `scripts/devops-ids.mjs`, `scripts/devops-mindmap.mjs`
  - Install through chat (MCP) (L88): `mcp/server.mjs`, `mcp/output-shapes.mjs`
  - Packages: default, required, recommended (`packages.json`) (L264): `scripts/devops-packages.mjs#requiredProblems`
  - Rules built into the workflow (L340): `scripts/devops-formal.mjs`
  - The mod (L408): `hooks/register.ts`, `hooks/orchestrate.ts`, `hooks/brief.ts`
  - Develop (L475): `scripts/devops-setup.test.mjs`, `mcp/server.test.mjs`
- `agents/devops-coder.md`
  - While you write (L65): `hooks/shell.ts#comment`, `scripts/devops-orchestrate.mjs#comment`
- `docs/orchestrator-design.md`
  - Orchestrator and management layer: design (L2): `scripts/devops-scrum.mjs`
  - 5.2 Standup (every tick) (L276): `scripts/devops-meetings.mjs#finishedSince`, `scripts/devops-meetings.mjs#namesId`
  - 16.8 Seat profile (Q11) (L780): `scripts/devops-clock.mjs#report`
  - 16.13 Round 4 decisions (L817): `scripts/devops-confidence.mjs`
  - 16.19 Enforcement notes for the hooks and the scripts (L930): `hooks/shell.ts`
  - 16.24 Role discovery and authority (L1101): `scripts/devops-roles.mjs`, `scripts/devops-ids.mjs`, `scripts/devops-permissions.mjs#holdsRole`, `scripts/devops-permissions.mjs`
- `rules/comments.md`
  - Comments and documentation (L1): `hooks/shell.ts#comment`, `scripts/devops-orchestrate.mjs#comment`
- `skills/devops-multi-agent-team/SKILL.md`
  - Step 0: read the project profile (L45): `scripts/devops-ids.mjs`
  - Specialist agents (L443): `scripts/devops-permissions.mjs`
- `skills/devops-multi-agent-team/references/autopilot.md`
  - Autopilot: allocate the first sprint from a list of tasks (L1): `scripts/devops-autopilot.mjs`
- `skills/devops-multi-agent-team/references/board.md`
  - Goal board and sprints (L1): `mcp/server.mjs`
  - Who reads and changes what (L124): `scripts/devops-chain.mjs`
  - Staffing plan and report (L166): `scripts/devops-staffing.mjs#headcount`, `scripts/devops-staffing.mjs#shortfall`
- `skills/devops-multi-agent-team/references/client-and-agile.md`
  - Team lead brief (L146): `scripts/devops-vision.mjs#stalledGoals`, `scripts/devops-budget.mjs#budgetOf`, `scripts/devops-budget.mjs#setBudget`, `scripts/devops-scrum.mjs#overrunCheckIn`
  - Lifecycle (one table) (L161): `scripts/devops-clock.mjs#statusOf`, `scripts/devops-status.mjs#statusOf`
- `skills/devops-multi-agent-team/references/comment-standards.md`
  - Summary (L10): `hooks/shell.ts#comment`, `scripts/devops-orchestrate.mjs#comment`
  - 0c. When a comment is inserted, how it is formatted, and when it moves to docs (L155): `hooks/shell.ts#comment`, `scripts/devops-orchestrate.mjs#comment`
  - 5. Formatting (L335): `hooks/shell.ts#comment`, `scripts/devops-orchestrate.mjs#comment`
- `skills/devops-multi-agent-team/references/context-catalogs.md`
  - Context catalogs: the part of the mind map a seat needs (L1): `scripts/devops-catalog.mjs`, `scripts/devops-catalog.mjs#release`, `scripts/devops-store.mjs#release`
- `skills/devops-multi-agent-team/references/dashboard.md`
  - The dashboard (L1): `scripts/devops-dashboard.mjs`
- `skills/devops-multi-agent-team/references/deadlock.md`
  - Deadlocks and the client's vision (L1): `scripts/devops-vision.mjs`
- `skills/devops-multi-agent-team/references/goal-hashes.md`
  - Goal hash (L11): `scripts/devops-ids.mjs`
- `skills/devops-multi-agent-team/references/handoff-payloads.md`
  - Transport: the orchestration server (L38): `mcp/server.mjs`
  - Triage resend (L115): `scripts/devops-handoff.mjs`, `scripts/devops-handoff.mjs#validateHandoff`
  - Checks (L141): `scripts/devops-handoff.mjs#makeHandoff`, `scripts/devops-handoff.mjs`, `scripts/devops-handoff.mjs#validateHandoff`
- `skills/devops-multi-agent-team/references/messages.md`
  - Batched messages to agents (L1): `scripts/devops-messages.mjs`
- `skills/devops-multi-agent-team/references/mind-map.md`
  - Documentation in the map (L78): `hooks/shell.ts#add`
- `skills/devops-multi-agent-team/references/permissions.md`
  - Who may run what (L5): `scripts/devops-permissions.mjs`
  - Chain words (devops-chain) (L158): `scripts/devops-chain.mjs#merged`, `scripts/devops-acceptance-fixture.mjs#pushed`
  - MCP tools that do not run a word (L174): `scripts/devops-comments.mjs#judge`
- `skills/devops-multi-agent-team/references/project-memory.md`
  - Project memory (L1): `scripts/devops-memory-index.mjs`
  - The files (L10): `scripts/devops-memory-log.mjs#recordFeedback`
- `skills/devops-multi-agent-team/references/role-identity.md`
  - Identity hashes (team, agent, jobs, items) (L39): `scripts/devops-ids.mjs`
  - 0. Every id is a hex (L46): `scripts/devops-ids.mjs`
- `skills/devops-multi-agent-team/references/scrum-meetings.md`
  - The shared clock: when meetings come due (L47): `scripts/devops-confidence.mjs#capacityFor`, `scripts/devops-confidence.mjs`
  - Bug flow: from the Daily Scrum to the board (L233): `scripts/devops-clock.mjs#report`
  - Sprint Review (joint, all teams) (L297): `scripts/devops-scrum.mjs#teamSchedule`
  - Done: the sign-off chain; client decides last (L356): `scripts/devops-chain.mjs`, `scripts/devops-scrum.mjs#recordSignature`, `scripts/devops-autopilot.mjs#openQuestions`
- `skills/devops-multi-agent-team/references/sprint-loop.md`
  - The sprint loop: sprints until the requested work is done (L1): `scripts/devops-loop.mjs`
- `skills/devops-multi-agent-team/references/virtual-git.md`
  - Lifecycle (L26): `scripts/devops-publication.mjs#sideBranchName`
- `skills/devops-multi-agent-team/references/work-items.md`
  - Work items: statuses, comments, hours, closure (L1): `scripts/devops-orchestrate.mjs#runWord`
  - Found in and fixed in (L136): `scripts/devops-orchestrate.mjs#log`
  - Closure (L147): `scripts/devops-orchestrate.mjs#closure`
  - Moving a seat to another team (L214): `scripts/devops-duty.mjs#joinRefusal`

## Module graph

```mermaid
graph TD
  m_scripts_board_state["scripts/board-state<br/>42 files — javascript"]
  m_scripts_words_comms["scripts/words-comms<br/>40 files — javascript"]
  m_scripts_permissions_handoff["scripts/permissions-handoff<br/>33 files — javascript"]
  m_scripts_people["scripts/people<br/>24 files — javascript"]
  m_scripts_mindmap_research["scripts/mindmap-research<br/>23 files — javascript"]
  m_scripts_setup_config["scripts/setup-config<br/>19 files — javascript"]
  m_hooks["hooks<br/>18 files — typescript"]
  m_scripts_planning["scripts/planning<br/>16 files — javascript"]
  m_scripts_acceptance_closure["scripts/acceptance-closure<br/>15 files — javascript"]
  m_scripts["scripts<br/>14 files — javascript, shell"]
  m_scripts_release["scripts/release<br/>14 files — javascript"]
  m_mcp["mcp<br/>7 files — javascript"]
  m_scripts_shared_misc["scripts/shared-misc<br/>5 files — javascript"]
  m_types["types<br/>1 files — typescript"]
  m_scripts_board_state -->|13| m_scripts_planning
  m_scripts_board_state -->|11| m_scripts_shared_misc
  m_scripts_board_state -->|7| m_scripts_permissions_handoff
  m_scripts_board_state -->|7| m_scripts_words_comms
  m_scripts_board_state -->|6| m_scripts_people
  m_scripts_board_state -->|5| m_scripts_acceptance_closure
  m_scripts_board_state -->|3| m_scripts_release
  m_scripts_words_comms -->|24| m_scripts_board_state
  m_scripts_words_comms -->|8| m_scripts_shared_misc
  m_scripts_words_comms -->|7| m_scripts_planning
  m_scripts_words_comms -->|6| m_scripts_release
  m_scripts_words_comms -->|6| m_scripts_setup_config
  m_scripts_words_comms -->|1| m_scripts_mindmap_research
  m_scripts_words_comms -->|1| m_scripts_permissions_handoff
  m_scripts_words_comms -->|1| m_scripts_acceptance_closure
  m_scripts_permissions_handoff -->|29| m_scripts_board_state
  m_scripts_permissions_handoff -->|15| m_scripts_shared_misc
  m_scripts_permissions_handoff -->|11| m_scripts_people
  m_scripts_permissions_handoff -->|10| m_scripts_planning
  m_scripts_permissions_handoff -->|3| m_scripts_setup_config
  m_scripts_permissions_handoff -->|3| m_scripts_release
  m_scripts_permissions_handoff -->|1| m_scripts_mindmap_research
  m_scripts_permissions_handoff -->|1| m_scripts_words_comms
  m_scripts_people -->|25| m_scripts_board_state
  m_scripts_people -->|7| m_scripts_permissions_handoff
  m_scripts_people -->|7| m_scripts_shared_misc
  m_scripts_people -->|6| m_scripts_planning
  m_scripts_people -->|4| m_scripts_release
  m_scripts_people -->|3| m_scripts_acceptance_closure
  m_scripts_people -->|2| m_scripts_words_comms
  m_scripts_people -->|1| m_scripts_setup_config
  m_scripts_mindmap_research -->|18| m_scripts_setup_config
  m_scripts_mindmap_research -->|13| m_scripts_shared_misc
  m_scripts_mindmap_research -->|3| m_scripts_release
  m_scripts_mindmap_research -->|2| m_scripts_planning
  m_scripts_mindmap_research -->|1| m_scripts_permissions_handoff
  m_scripts_setup_config -->|15| m_scripts_shared_misc
  m_scripts_setup_config -->|2| m_scripts_words_comms
  m_scripts_setup_config -->|1| m_scripts_planning
  m_scripts_setup_config -->|1| m_scripts_acceptance_closure
  m_scripts_setup_config -->|1| m_scripts_mindmap_research
  m_scripts_setup_config -->|1| m_scripts_release
  m_scripts_setup_config -->|1| m_scripts_permissions_handoff
  m_scripts_setup_config -->|1| m_scripts_people
  m_hooks -->|1| m_types
  m_scripts_planning -->|33| m_scripts_board_state
  m_scripts_planning -->|18| m_scripts_words_comms
  m_scripts_planning -->|16| m_scripts_people
  m_scripts_planning -->|15| m_scripts_permissions_handoff
  m_scripts_planning -->|7| m_scripts_mindmap_research
  m_scripts_planning -->|6| m_scripts_shared_misc
  m_scripts_planning -->|4| m_scripts_release
  m_scripts_planning -->|2| m_scripts_acceptance_closure
  m_scripts_acceptance_closure -->|10| m_scripts_board_state
  m_scripts_acceptance_closure -->|6| m_scripts_planning
  m_scripts_acceptance_closure -->|5| m_scripts_shared_misc
  m_scripts_acceptance_closure -->|4| m_scripts_release
  m_scripts_acceptance_closure -->|3| m_scripts_mindmap_research
  m_scripts_acceptance_closure -->|2| m_scripts_people
  m_scripts_acceptance_closure -->|2| m_scripts_words_comms
  m_scripts_acceptance_closure -->|2| m_scripts_setup_config
  m_scripts -->|6| m_scripts_shared_misc
  m_scripts -->|2| m_scripts_setup_config
  m_scripts -->|2| m_scripts_planning
  m_scripts -->|2| m_scripts_people
  m_scripts -->|1| m_scripts_acceptance_closure
  m_scripts -->|1| m_scripts_board_state
  m_scripts -->|1| m_scripts_permissions_handoff
  m_scripts_release -->|13| m_scripts_board_state
  m_scripts_release -->|6| m_scripts_shared_misc
  m_scripts_release -->|5| m_scripts_planning
  m_scripts_release -->|4| m_scripts_words_comms
  m_scripts_release -->|4| m_scripts_people
  m_scripts_release -->|1| m_scripts_mindmap_research
  m_scripts_release -->|1| m_scripts_setup_config
  m_mcp -->|15| m_scripts_permissions_handoff
  m_mcp -->|10| m_scripts_board_state
  m_mcp -->|8| m_scripts_words_comms
  m_mcp -->|6| m_scripts_acceptance_closure
  m_mcp -->|6| m_scripts_planning
  m_mcp -->|6| m_scripts_setup_config
  m_mcp -->|6| m_scripts_mindmap_research
  m_mcp -->|5| m_scripts_people
  m_scripts_shared_misc -->|2| m_scripts_board_state
  m_scripts_shared_misc -->|1| m_scripts_permissions_handoff
```

## Modules

| Module | Files | Languages | Depends on | Used by | Libraries | Key exports |
|---|---|---|---|---|---|---|
| `scripts/board-state` | 42 | javascript 42 | scripts/planning, scripts/shared-misc, scripts/permissions-handoff, scripts/words-comms, scripts/people | scripts/planning, scripts/permissions-handoff, scripts/people, scripts/words-comms, scripts/release | — | isSendBack, emptyBoard, clientSigned, isClosed, activeGoals, normalizeBoard |
| `scripts/words-comms` | 40 | javascript 40 | scripts/board-state, scripts/shared-misc, scripts/planning, scripts/release, scripts/setup-config | scripts/planning, mcp, scripts/board-state, scripts/release, scripts/acceptance-closure | — | requestConsult, recordAdvice, leadAdvice, baAdvice, usableAdvice, researchReaders |
| `scripts/permissions-handoff` | 33 | javascript 33 | scripts/board-state, scripts/shared-misc, scripts/people, scripts/planning, scripts/setup-config | mcp, scripts/planning, scripts/board-state, scripts/people, scripts/acceptance-closure | ajv, ajv-formats | validateEnvelope, envelopeKinds, seatGaps, describeGaps, isWaived, waiverHint |
| `scripts/people` | 24 | javascript 24 | scripts/board-state, scripts/permissions-handoff, scripts/shared-misc, scripts/planning, scripts/release | scripts/planning, scripts/permissions-handoff, scripts/board-state, mcp, scripts/release | — | seatTeam, mayJudge, mayJudgeAllowed, joinRefusal, idleSeats, roleOf |
| `scripts/mindmap-research` | 23 | javascript 23 | scripts/setup-config, scripts/shared-misc, scripts/release, scripts/planning, scripts/permissions-handoff | scripts/planning, mcp, scripts/acceptance-closure, scripts/words-comms, scripts/release | ${next}, lodash | boundaryProblems, loadBoundaries, violationsOf, edgesOfText, newViolations, mergeBase |
| `scripts/setup-config` | 19 | javascript 19 | scripts/shared-misc, scripts/words-comms, scripts/planning, scripts/acceptance-closure, scripts/mindmap-research | scripts/mindmap-research, mcp, scripts/words-comms, scripts/permissions-handoff, scripts | — | normalizeSkillName, readSettings, validateSettings, showSettings, setPluginEnabled, setSkillOverride |
| `hooks` | 18 | typescript 18 | types | scripts/permissions-handoff, scripts/people | 
  + ,  scripts, claude-code | Doc, Section, sectionsOf, indexOf, findSection, roleBrief |
| `scripts/planning` | 16 | javascript 16 | scripts/board-state, scripts/words-comms, scripts/people, scripts/permissions-handoff, scripts/mindmap-research | scripts/board-state, scripts/permissions-handoff, scripts/words-comms, mcp, scripts/acceptance-closure | — | streamPoints, checkResearch, groupStreams, planAllocation, parallelPlan, setupPayload |
| `scripts/acceptance-closure` | 15 | javascript 15 | scripts/board-state, scripts/planning, scripts/shared-misc, scripts/release, scripts/mindmap-research | mcp, scripts/board-state, scripts/people, scripts/planning, scripts/setup-config | — | makeProject, call, hookKeyEnv, personCall, refuses, patchGoal |
| `scripts` | 14 | javascript 13, shell 1 | scripts/shared-misc, scripts/setup-config, scripts/planning, scripts/people, scripts/acceptance-closure | mcp, scripts/people, scripts/setup-config | — | resolve, stopChild, mcpClient, feedbackLine, agentBody, renderClaudeAgent |
| `scripts/release` | 14 | javascript 14 | scripts/board-state, scripts/shared-misc, scripts/planning, scripts/words-comms, scripts/people | scripts/words-comms, scripts/acceptance-closure, scripts/people, scripts/planning, mcp | — | renderDashboard, writeDashboard, shouldInterrupt, interruptMessage, buildDigest, digestDue |
| `mcp` | 7 | javascript 7 | scripts/permissions-handoff, scripts/board-state, scripts/words-comms, scripts/acceptance-closure, scripts/planning | — | ajv | memoryTools, afterHandoff, structured, outputSchemaOf, outputProblem, serve |
| `scripts/shared-misc` | 5 | javascript 5 | scripts/board-state, scripts/permissions-handoff | scripts/permissions-handoff, scripts/setup-config, scripts/mindmap-research, scripts/board-state, scripts/words-comms | — | argOf, isMain, removeTempDirs, tempDir, argsHash, registerHookKey |
| `types` | 1 | typescript 1 | — | hooks | — | Found |

## Documentation

| Doc | Title | What it says |
|---|---|---|
| `LANGUAGES.md` | Language setup | This is the language setup file for the DevOps multi-agent team skill and the Claude mod. The skill itself is language-n |
| `README.md` | devops-multi-agent-team | A multi-agent DevOps workflow for Cursor and Claude Code: a skill, agents and commands, plus: A language setup file (`la |
| `SERVICES.md` | Services setup | `services.json` is the data file for supporting systems, the way `languages.json` is for languages. It describes contain |
| `agents/devops-business-analyst.md` | devops-business-analyst | Business Analyst for the DevOps multi-agent team. Tracks the client's (human's) objectives against delivery, evaluates c |
| `agents/devops-ci-engineer.md` | devops-ci-engineer | CI specialist (Buildkite, GitHub Actions, or the CI the profile names). Diagnoses failed builds, reads job logs, and pro |
| `agents/devops-cleaner.md` | devops-cleaner | Cleanup specialist. Carries out a cleanup plan one small, behavior-preserving step at a time in its own detached worktre |
| `agents/devops-coder.md` | devops-coder | Implementation specialist. Works in its own detached git worktree, follows the comment and documentation standards, exte |
| `agents/devops-communicator.md` | devops-communicator | Mainframe video handoff specialist. Creates short shareable recap videos of DevOps multi-agent outcomes. |
| `agents/devops-integrator.md` | devops-integrator | Composio integration specialist. Connects external apps for DevOps notifications. Use only when the user wants external  |
| `agents/devops-quality-engineer.md` | devops-quality-engineer | QA publish-gate owner. Records PASS/BLOCKED on the default path; the client (human) authorizes every push (references/cl |
| `agents/devops-researcher.md` | devops-researcher | Documentation and research specialist. Inventories repo docs and fetches online media to ground architecture and reviewe |
| `agents/devops-reviewer.md` | devops-reviewer | Pre-QA code reviewers. Review local diffs like a PR. Satisfied does not authorize a push; the client (human) authorizes  |
| `agents/devops-security-engineer.md` | devops-security-engineer | Security-review specialist. Runs the static analysis, dependency and secret scans the project profile lists per language |
| `agents/devops-team-lead.md` | devops-team-lead | Manager seat for one DevOps team. Aligns the team's work to the client's goals, supports planning and execution, removes |
| `agents/devops-ticket-lead.md` | devops-ticket-lead | Linear/GitHub ticket specialist. Maps DevOps findings to issue acceptance criteria. Use when coordinating work against a |
| `agents/devops-verifier.md` | devops-verifier | Browser verification specialist. Smokes critical UI paths after DevOps changes using whatever browser MCP the host has ( |
| `commands/allocate.md` | allocate | Orchestrator assigns goals to pods (team hashes) and to each agent on the team. |
| `commands/cleanup.md` | cleanup | Clean up code from a plain-English statement - reduce comments, replace duplicated code with calls, split large function |
| `commands/code-review.md` | code-review | Look at the change; do not edit. Write findings to devops-skill/thoughts/non-final/. Primary owner is QA. |
| `commands/config.md` | config | Show or change the project standards in .devops/standards.json - line lengths, function limits, magic numbers, lint rule |
| `commands/create-subagent.md` | create-subagent | Spawn a DevOps role asynchronously from ../agents/. Do not poll background subagents. |
| `commands/goal.md` | goal | Do until you achieve X. Persist the objective and keep looping until it is met. |
| `commands/question.md` | question | Answer a project question from the mind map (MCP mindmap_*), without spawning the DevOps team. |
| `commands/repro.md` | repro | Reproduce a failure with exact commands before declaring a cause. Notes stay in devops-skill/thoughts/non-final/. |
| `commands/stage.md` | stage | Trigger one DevOps CI/CD pod, or the full loop until Security Clear and QA PASS, then notify the human for push. |
| `commands/story.md` | story | Create, link, check and review stories (OLD and NEW change proposals tied together in a catalog). Research organizes, Co |
| `commands/triage.md` | triage | QA opens or updates a triage item for a bug or discovery during command execution. |
| `docs/orchestrator-design.md` | Orchestrator and management layer: design | Status: design, partly built. Built in this stack: the store (phase 2), work items (phase 4, with the item's job from ph |
| `mcp/setup-script.md` | — | SETUP SCRIPT. Run it when the user asks to install, set up or add the DevOps team to a project. Call the tools yourself; |
| `rules/clean-code.md` | Clean code | - Names reveal intent: precise, searchable, no misleading words, no noise words (Info, Data, Manager, Util, Helper), no  |
| `rules/comments.md` | Comments and documentation | - Never add a comment because code was added. If the code is self-explanatory, add none. The default for a change is no  |
| `rules/project-mindmap.md` | Project mind map first | When `.devops/mindmap/` exists, use it before reading the tree, in plain chat as much as in a DevOps team run. |
| `rules/reuse-before-implement.md` | Reuse before you implement | Before writing any new function, module, service or driver, research the project in depth: do existing code, helpers, in |
| `skills/devops-cleanup/SKILL.md` | devops-cleanup | Behavior-preserving code cleanup driven by a plain-English statement: reduce comments, replace duplicated code with call |
| `skills/devops-cleanup/references/cleanup-rules.md` | Cleanup rules | These apply to every step of a cleanup. A step that cannot follow them is not done; stop and say why. |
| `skills/devops-multi-agent-team/SKILL.md` | devops-multi-agent-team | Orchestrates a DevOps + Platform Engineering multi-agent loop: plan, research (docs/ + online media), implement in per-C |
| `skills/devops-multi-agent-team/references/agent-commands.md` | Agent commands | Accept as `/name` or plain wording. Copies live in `commands/` (plugin) or `.cursor/commands/` / `.claude/commands/` (in |
| `skills/devops-multi-agent-team/references/agent-communication.md` | Agent communication paths | How seats talk to each other and to the person, and what each path costs on the shared clock. Names are hashes (`agent-x |
| `skills/devops-multi-agent-team/references/allocation-research.md` | Allocation research and the sprint board | Read this file. Do not paste it into agent prompts. |
| `skills/devops-multi-agent-team/references/autopilot.md` | Autopilot: allocate the first sprint from a list of tasks | Read this file. Do not paste it into seat prompts. |
| `skills/devops-multi-agent-team/references/board.md` | Goal board and sprints | The goal board is where sprints and goals live. Any seat can read it. Only the orchestration server writes it, through t |
| `skills/devops-multi-agent-team/references/business-dictionary.md` | The business dictionary | Read this file. Do not paste it into seat prompts. |
| `skills/devops-multi-agent-team/references/clean-code-topics.md` | Clean-code topics: how to deal with each | A topic-by-topic guide that extends clean-code.md and oop-principles.md. The topic list follows the lesson titles of the |
| `skills/devops-multi-agent-team/references/clean-code.md` | Clean code | The standard for all code the team writes or changes, and the basis of the cleanup skill. It is a floor, not a ceiling:  |
| `skills/devops-multi-agent-team/references/client-and-agile.md` | Client (human) and Agile authority | Read this file. Do not paste it into agent prompts. |
| `skills/devops-multi-agent-team/references/comment-standards.md` | Comment and documentation standards | Coders follow this on every change. Reviewers enforce it as strictly as it goes: every violation is a blocking finding ( |
| `skills/devops-multi-agent-team/references/context-catalogs.md` | Context catalogs: the part of the mind map a seat needs | A seat does not carry the whole mind map. When Orchestration assigns work with a scope, the server cuts the slice of the |
| `skills/devops-multi-agent-team/references/dashboard.md` | The dashboard | Read this file. Do not paste it into seat prompts. |
| `skills/devops-multi-agent-team/references/deadlock.md` | Deadlocks and the client's vision | Read this file. Do not paste it into seat prompts. |
| `skills/devops-multi-agent-team/references/department-pods.md` | Department pods | A department is a subject matter named by a function word, never a letter, and never an agent. Agents are told apart by  |
| `skills/devops-multi-agent-team/references/devops-loop.md` | DevOps development loop — detailed checklists | Use with the orchestrator loop. Persist `/goal`, review threads, and `/repro` notes under `devops-skill/thoughts/non-fin |
| `skills/devops-multi-agent-team/references/formal-check.md` | Formal check with Lean 4 (optional) | Lean 4 turns a claim about pure code ("these two functions give the same result", "this invariant always holds", "this c |
| `skills/devops-multi-agent-team/references/github-advanced-security.md` | GitHub Advanced Security through the plugin | GitHub Advanced Security (GHAS) is code scanning, secret scanning with push protection, Dependabot alerts and updates, d |
| `skills/devops-multi-agent-team/references/goal-hashes.md` | Goal hashes and pod assignment | A goal is one unit of work the loop is trying to finish. Every goal gets a goal hash, every seat working on a goal carri |
| `skills/devops-multi-agent-team/references/handoff-payloads.md` | Handoff payloads | Every hand-off between seats is a JSON payload sent through Orchestration. Orchestration is only the medium: it checks t |
| `skills/devops-multi-agent-team/references/lint-rules.md` | Lint gate | The lint gate is the first check a Reviewer runs. One blocking finding is a hard DENY: the review stops, and the whole l |
| `skills/devops-multi-agent-team/references/messages.md` | Batched messages to agents | Read this file. Do not paste it into seat prompts. |
| `skills/devops-multi-agent-team/references/mind-map.md` | Repository mind map | The mind map is a shared picture of the repository: how the documentation is organised, how modules depend on each other |
| `skills/devops-multi-agent-team/references/monitoring.md` | Monitoring failed checks and auto-correcting | A failing check is work to do, not noise. This page says how failures are noticed, how the team corrects them without ch |
| `skills/devops-multi-agent-team/references/oop-principles.md` | Single purpose, closed for modification, substitutable children | Three rules for functions and class hierarchies. They sit under clean-code.md and are checked by Reviewers and by the cl |

25 more docs; query a file to see which docs cover it.

## Most imported files

| File | Imported by | Symbols |
|---|---|---|
| `scripts/devops-board.mjs` | 77 | isSendBack, emptyBoard, clientSigned, isClosed, activeGoals, normalizeBoard, roleView, mintId |
| `scripts/devops-test-tmp.mjs` | 56 | removeTempDirs, tempDir |
| `scripts/devops-main.mjs` | 33 | argOf, isMain |
| `scripts/devops-ids.mjs` | 31 | isJob, teamsOf, independenceOk, freeAgents, agentsOnJob, itemRecord |
| `scripts/devops-store.mjs` | 28 | projectPath, writeAtomic, readJson, guardPath, withLock, need, now, withFence |
| `scripts/devops-orchestrate.mjs` | 26 | mintFresh, readState, stateChange, readBoard, boardChange, readClock, clockTeams, workingSeats |
| `scripts/devops-setup.mjs` | 24 | loadLanguages, loadServices, parseVerify, validateLanguage, validateService, walk, detectLanguages, detectServices |
| `scripts/devops-scrum.mjs` | 20 | timebox, scheduleMeeting, clientFields, clientDesires, demoCandidates, candidatesFor, holdMeeting, heldMeetings |
| `scripts/devops-duty.mjs` | 19 | seatTeam, mayJudge, mayJudgeAllowed, joinRefusal, idleSeats, roleOf, temporaryWork, lendSigner |
| `scripts/devops-acceptance-fixture.mjs` | 18 | makeProject, call, hookKeyEnv, personCall, refuses, patchGoal, reachBaFinal, clientSigns |
| `scripts/devops-clock.mjs` | 18 | compareClock, advanceClock, ticksForPoints, pointsForTicks, calendarLabel, canAdvance, positionOf, indexOf |
| `scripts/devops-roles.mjs` | 17 | leadBriefLine, loadRegistry, agentNameOf, registryRoles, registryError, hostReviewCommand, reviewHosts, hostOfClient |
| `scripts/devops-permissions.mjs` | 16 | verbOf, actorOf, holdsRole, rolesFor, checkRow, authorize, assertAllowed, contextOf |
| `scripts/devops-publication.mjs` | 13 | localValues, refArg, isBranchName, publicationOf, setPublication, firstPublicationName, ensurePublication, hasCommit |
| `scripts/devops-loop.mjs` | 13 | startLoop, recordAllocation, sprintReport, addReport, signReport, clientDecision, nextTasks, nextStep |

## Most called functions

| Function | Calls |
|---|---|
| `scripts/devops-ring.mjs#push` | 629 |
| `scripts/devops-board.mjs#need` | 622 |
| `scripts/devops-lru.mjs#has` | 372 |
| `scripts/devops-clock.mjs#join` | 270 |
| `scripts/devops-lru.mjs#entries` | 237 |
| `scripts/devops-acceptance-fixture.mjs#makeProject` | 231 |
| `scripts/devops-store.mjs#need` | 173 |
| `scripts/devops-permissions.mjs#row` | 155 |
| `scripts/devops-orchestrate.mjs#readBoard` | 152 |
| `scripts/devops-scrum.test.mjs#meet` | 151 |
| `scripts/devops-acceptance-fixture.mjs#refuses` | 137 |
| `scripts/devops-store.mjs#now` | 134 |
| `scripts/devops-orchestrate.mjs#runWord` | 130 |
| `scripts/devops-board.mjs#normalizeBoard` | 120 |
| `hooks/register.test.ts#engine` | 118 |

## Libraries

| Library | Declared in | Used by files | Note |
|---|---|---|---|
| `claude-code` | — | 9 | not in a manifest (standard library, or missing) |
| `ajv` | package.json | 2 |  |
| `ajv-formats` | package.json | 1 |  |
| ` scripts` | — | 1 | not in a manifest (standard library, or missing) |
| `
  + ` | — | 1 | not in a manifest (standard library, or missing) |
| `${next}` | — | 1 | not in a manifest (standard library, or missing) |
| `lodash` | — | 1 | not in a manifest (standard library, or missing) |

## Possible duplicates

The same name is defined in more than one file. Check before adding another; extend one instead.

- `filled`: scripts/devops-advice.mjs:9, scripts/devops-blockers.mjs:12, scripts/devops-budget.mjs:18, scripts/devops-client-route.mjs:12, scripts/devops-closure.mjs:199
- `need`: scripts/check-languages.mjs:13, scripts/devops-autopilot.mjs:47, scripts/devops-board.mjs:123, scripts/devops-catalog.mjs:16, scripts/devops-seats.mjs:50
- `opt`: scripts/devops-cleanup.mjs:545, scripts/devops-ghas.mjs:255, scripts/devops-mindmap.mjs:1443, scripts/devops-stories.mjs:305, scripts/devops-tags.mjs:227
- `git`: scripts/devops-acceptance-fixture.mjs:222, scripts/devops-publication.mjs:15, scripts/devops-tags.mjs:28, scripts/devops-whoami.mjs:38
- `has`: hooks/gitgate.ts:43, scripts/devops-closure.mjs:261, scripts/devops-lru.mjs:18, scripts/devops-status.mjs:28
- `isObject`: scripts/devops-boundaries.mjs:23, scripts/devops-index-schema.mjs:12, scripts/devops-packages.mjs:16, scripts/devops-standards.mjs:48
- `isText`: scripts/devops-handoff.mjs:122, scripts/devops-index-schema.mjs:13, scripts/devops-packages.mjs:17, scripts/devops-standards.mjs:50
- `keyOf`: scripts/devops-autopilot.mjs:542, scripts/devops-boundaries.mjs:134, scripts/devops-store.mjs:210, scripts/devops-strictness.mjs:88
- `listOf`: mcp/server.mjs:350, scripts/devops-autopilot.mjs:582, scripts/devops-orchestrate.mjs:1928, scripts/devops-seat-move.mjs:33
- `placeOf`: scripts/devops-concerns.mjs:22, scripts/devops-fire.mjs:40, scripts/devops-permissions.mjs:204, scripts/devops-seat-move.mjs:106
- `blank`: hooks/shell.ts:18, scripts/devops-help.mjs:19, scripts/devops-imports.mjs:37
- `dirOf`: mcp/server.mjs:376, scripts/devops-comments.mjs:431, scripts/devops-tags.mjs:79
- `fileOf`: scripts/devops-log.mjs:11, scripts/devops-orchestrate.mjs:105, scripts/devops-token.mjs:27
- `nextStep`: scripts/devops-help.mjs:22, scripts/devops-loop.mjs:154, scripts/devops-scrum.mjs:907
- `readJson`: scripts/devops-roles.mjs:36, scripts/devops-standards.mjs:200, scripts/devops-store.mjs:34
- `rowOf`: scripts/devops-permissions-doc.mjs:92, scripts/devops-story-board.mjs:285, scripts/devops-teams.mjs:26
- `step`: hooks/shell.ts:39, scripts/devops-ideas.mjs:32, scripts/devops-rank.mjs:24
- `symbolsOf`: scripts/devops-catalog.mjs:81, scripts/devops-mindmap.mjs:257, scripts/devops-treesitter.mjs:90
- `text`: hooks/orchestrate.ts:63, mcp/server.mjs:359, scripts/devops-memory-log.mjs:34
- `unknown`: scripts/devops-boundaries.mjs:24, scripts/devops-index-schema.mjs:19, scripts/devops-packages.mjs:18
- `workRow`: mcp/server.mjs:401, scripts/devops-budget.mjs:29, scripts/devops-orchestrate.mjs:467
- `addGoal`: scripts/devops-board.mjs:165, scripts/devops-goals.mjs:49
- `agentFiles`: scripts/devops-roles.mjs:200, scripts/devops-setup.mjs:671
- `allocatedTeams`: scripts/devops-scrum.mjs:157, scripts/devops-seats.mjs:33
- `anyOf`: scripts/devops-comments.mjs:14, scripts/devops-lint-rules.mjs:86

## Limits

Heuristic (regular expressions, no compiler): dynamic imports, reflection, macros, overloads and same-named methods on different types are not told apart. A call is linked only when the callee is in the same file, a file it imports, or defined once in the project. Read the file before relying on a link for a change.
