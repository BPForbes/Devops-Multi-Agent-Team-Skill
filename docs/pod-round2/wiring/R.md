# Wiring for R (reverse word parity)

1. scripts/devops-orchestrate.mjs, after the `WORDS` table (any place after it):

       export const WORD_NAMES = Object.freeze(Object.keys(WORDS))

   (The test imports `WORD_NAMES`; without it the new tests fail to load.) Note `devops-words.test.mjs` is an
   untracked base file; R.patch is relative to the base file's current content, apply with `patch -p1` or copy it.

2. Today the new test `every word of the orchestrator is reachable...` FAILS for one word: `open`
   (WORDS.open returns open deadlocks). It is in no hook set and no MCP tool runs it. Orchestrator decision:
   add it to a hook set (read-only, so ORCHESTRATION_WORDS) or delete it. I did not add it to the MCP-only list,
   because that would hide an unreachable word.

3. New words from streams P, W1, W2, D (comment, hours, budget, reassign, status-words, concern, closure, close,
   duty) must each be in exactly one hook set in hooks/register.ts (stream S) or be added to MCP_ONLY in the test
   with a tool that runs them. The test also asserts every MCP_ONLY word has a `runWord(projectDir(args), 'WORD'`
   call in mcp/server.mjs, so a stale entry fails.

4. Hook sets read by the test: ORCHESTRATION_WORDS, PERSON_WORDS (existing regex, `const NAME = new Set([...])`),
   plus HUMAN_ONLY_WORDS and CHAIN_WORDS. Keep those four declarations in that exact form.
   MCP_ONLY today: `status` (the hook's own `status` is the skill status, not WORDS.status), `loop-status`,
   `goal-vision` (each has an MCP tool only).
