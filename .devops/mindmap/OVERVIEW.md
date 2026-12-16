# devops-multi-agent-team: at a glance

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
