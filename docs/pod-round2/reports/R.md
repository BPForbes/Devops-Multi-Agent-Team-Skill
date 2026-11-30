# Stream R report: UNVERIFIED items settled (round 1 -> verified)

All read-only against /home/user/Devops-Multi-Agent-Team-Skill.

1. Can the hook (hooks/*.ts) import .mjs? Nothing in hooks/ imports a script. register.ts imports only `claude-code`
   types, `../types`, `./guard`, `./modes`, `./orchestrate` (all .ts). Every script is run through
   `runPluginScript` as a child process (register.ts:wordRun, loadAnswer). Whether the TS runtime COULD import
   .mjs is untested and not needed: treat the hook as unable to call scripts' functions. Consequence: any role
   or word table in scripts/ is not visible to the hook; hook word sets stay hand-kept copies.
2. What the word-parity test asserts: scripts/devops-words.test.mjs reads `ORCHESTRATION_WORDS` and `PERSON_WORDS`
   from hooks/register.ts by regex and asserts each is known to the orchestrator (`hasWord`, orchestrate.mjs:623).
   One direction only. It does NOT check `HUMAN_ONLY_WORDS` or `CHAIN_WORDS`, nor that every WORDS entry is
   classified in some hook set, nor who may run a word. A new word added to WORDS but to no hook set is
   unreachable from `/devops` yet passes the test; a hook-set typo fails only if not in WORDS. Someone should add the
   reverse check (every WORDS entry is in exactly one hook class or listed as MCP-only). devops-log-words.test.mjs
   only checks that `runWord` logs ok/failure; it is not parity.
3. Does `board_move_goal` refuse a bound seat? No. mcp/server.mjs:1063: schema has only `dest, goal, state`
   (`additionalProperties: false`, no `caller`), and `run` calls `moveGoal` with no identity check. Unlike eight
   other tools it has no `if (BOUND_SEAT) throw`, and `refuseForeignSeat` (server.mjs:154) never fires because
   there is no `caller`/`agent` arg. Any bound seat can move any goal (not to `done` if the goal was ever
   allocated: board.mjs:moveGoal guard). Needs a decision: orchestration-only, or add `caller` + role check.
4. Are devops-meetings.mjs, devops-assign.mjs, devops-ticks.mjs loaded anywhere? Not by the live paths. Importers:
   devops-assign.mjs imports devops-ticks.mjs and devops-items.mjs; devops-sprint.mjs imports devops-ticks.mjs;
   nothing in orchestrate.mjs, mcp/server.mjs, hooks/ or any WORDS entry imports devops-assign, devops-meetings,
   devops-sprint or devops-ticks. They are imported only by their own tests and devops-sprint-e2e.test.mjs, and
   listed in package.json `files` (lines ~90-93) so they ship. They are an orphan cluster (the older
   items/lease/tick design). Do not build on their `seat`/`lease` model for D10; the live model is board.assignments +
   seatRoles. Worth a decision to retire or wire them; not in scope here.

Also noted while reading: board.mjs:assignWork's independence check is team-only (see R-duty-rules.md); this is a
gap against role-identity.md. Not changed (read-only).
