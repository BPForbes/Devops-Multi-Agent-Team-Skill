# BA-compat: do old saved files still load?

Role: temporary Researcher, read-only. Landed patches at the time of writing: only BA.patch and BA2.patch (docs). Every
field below comes from decisions.md D1-D10 and Addendum B, so all code columns say "not yet landed"; the verdicts are
predictions from how the current readers behave and must be re-checked against the landed patches.

## How old files are read today (verified)
- Board: scripts/devops-orchestrate.mjs `readBoard` = `normalizeBoard(readState(dest, BOARD_FILE, emptyBoard()))`, also
  devops-dashboard.mjs and devops-chain.mjs (line ~230, ~259) call `normalizeBoard`. `normalizeBoard`
  (devops-board.mjs:51) is a SHALLOW merge: `{ ...defaults, ...board }`. It fills missing TOP-LEVEL keys only. It does
  nothing for nested rows (goal, assignment, thread, seatRoles entry). `emptyBoard` has `version: 1` and a smaller key
  set than `normalizeBoard` (no seatRoles, publications, documents); a loaded old board is never version-checked.
- Team boards `.devops/teams/*.json`: only `readMembers` (devops-teams.mjs:14) reads `members[].agent`, and `rolesFrom`
  already accepts the old single `role` as well as `roles[]`. Precedent for legacy-tolerant reads. UNVERIFIED: whether other
  code (devops-assign, hooks) reads other keys of that file.
- Loop file `.devops/loop.json`: `readLoop` = `readState(dest, LOOP_FILE, undefined)`; no normalizer, absent file is
  `undefined`. `startLoop` sets the whole shape.
- Catalog ledger: devops-catalog.mjs `normalize = { ...emptyLedger(), ...ledger }` (top-level merge, same pattern).
- `readJson` (devops-store.mjs) returns the fallback only on ENOENT; any other parse error throws (an old file is not
  silently replaced).

## New fields and old-file behaviour
| Field / file | Stream | Old file without it | Verdict |
|---|---|---|---|
| assignment row `budget {unit, amount}` | W1 | board.mjs `assignments[id]` rows have none (devops-board.mjs ~504). Reader must treat missing as "no budget" so over-budget is false (my S14) | loads if the reader defaults; breaks (TypeError) if it does `row.budget.amount` |
| assignment row `log[]` | W1 | missing | needs `?? []` in the sum and in append; shallow normalizeBoard will not supply it |
| `goal.concerns {found, fixed, log}` | W2 | goals have none | loads if `statusOf`/`concern` default `{}`; `log` ring must be created on first write |
| `goal.closed {by, level, evidence, at}` | W2 | absent means not closed. Old goals already client-signed (`signoffs.at(-1).step === 'client'`, devops-loop.mjs sprintReport) have NO `closed` record | semantic gap: they are signed but "not closed". Needs `statusOf` to treat a client sign-off as closed too, or a one-time backfill |
| thread `kind`, server `role` on messages, `item` optional | W1 | old threads have `item` and no `kind`/`role`. `openThread` today requires an item (devops-board.mjs:381) | old threads load; readers must default kind to `discussion` and role to unknown. Relaxing `item` is additive |
| seatRoles `temporary` field | D/P | `setSeatRole` (devops-board.mjs:69) writes `primary`, `history`, current; old entries have no `temporary` | loads if default is none. `roleView` reads `role.history.length`, which old entries have, so no break |
| git config `devops.closure` | W2/S | not a file; missing or unknown = `all` (D4) | safe by decision |
| person token file (devops-token.mjs) | S | no old file | not applicable; an old project simply has no token, so a person-only word is refused until one is created: BEHAVIOUR change to announce |
| `board.version` | none planned | stays 1 | recommend no bump; see below |
| team board / loop / ledger | none | no new field named in decisions.md | no change; not yet landed means unconfirmed |
| `concern` words write nothing new to loop or ledger | | | unchanged |

## Migration
- No file migration is required IF every reader defaults the missing nested field. The risk is not parse failure but
  `undefined` property access, because `normalizeBoard` does not reach nested rows.
- Recommendation (reuse, not a new function pair): extend `normalizeBoard` once, or give each reader one accessor
  (`budgetOf`, `logOf`) in the module that owns the field. Do not scatter `?? []`.
- Needed decision: the closed-vs-client-signed gap above (D3). Cheapest: `statusOf` returns `closed` when the last
  sign-off step is `client`; no backfill, no migration.
- New code writes new fields; an OLD plugin version reading a NEW board ignores unknown keys (spread), so downgrade also
  loads. UNVERIFIED for schemas: docs/schemas/* and `devops-envelopes.mjs` validate envelopes with ajv; if a board
  `chain.signature` or thread envelope schema has `additionalProperties:false`, new thread fields could fail validation.
  Check docs/schemas before wiring.

## package.json `files` vs new modules
`files` lists scripts one by one (package.json 30-80), not a folder, and scripts/package-files.test.mjs fails if a module
reachable from a `bin` is missing. New modules named in decisions.md and NOT yet in `files`:
scripts/devops-permissions.mjs (P), devops-status.mjs (W1), devops-concerns.mjs (W2), devops-closure.mjs (W2),
devops-token.mjs (S), devops-duty.mjs (D). Test files are not packaged today (no `*.test.mjs` entry), so the new
tests and devops-acceptance-*.test.mjs need no entry. `devops-ring.mjs` (used by concerns.log) and `devops-lru.mjs` are
already listed. hooks and docs/references are covered by `hooks`, `skills`. Orchestrator must add the six entries
(note `devops-store.mjs`, `devops-items.mjs`, `devops-teams.mjs` are already duplicated in the list; harmless but tidy it).
`docs/` is only packaged as `docs/schemas`, so docs/orchestrator-design.md (my note) is repo-only, not shipped.

## Status
Landed code: none. Re-run this check when P, W1, W2, S, D patches appear: grep each for `row.budget`, `.log`, `.concerns`,
`.closed`, `.kind` reads without a default, and run the existing board test fixtures with an OLD board JSON (a fixture
saved before the change) through `readBoard` and each new word.

## Schema check (added in round 2, task 1)
Read: docs/schemas/envelopes.schema.json (one file) and the MCP inputSchemas in mcp/server.mjs. All verified by reading.

Key fact: `validateEnvelope` (scripts/devops-envelopes.mjs:24) is called only from tests (devops-allocation.test.mjs:5,
devops-catalog.test.mjs:12) and its own module. No production write path validates the board, threads, goals or
assignments against this schema. So the schema's `additionalProperties:false` does not reject the new BOARD fields. The
schema describes seat messages (envelopes), not board.json rows. No schema for board rows exists.

| New field | Schema or tool that could reject it | Verdict |
|---|---|---|
| thread `kind`, message `role`, optional `item` | mcp/server.mjs:1125 `thread_open` inputSchema: properties = dest, goal, item, topic, agent, team, body; `required` includes `item` (1139); `additionalProperties:false` (1140). `thread_reply` at 1145: no `kind`, same closure | REJECTS. A `kind` argument is refused, and `item` cannot be omitted. If the `comment` word is its own tool/word it needs no change here; if it reuses `thread_open`, change: add `kind` enum (discussion, checkin, bug, repro, review), drop `item` from `required`, keep `role` OUT of the schema (server-stamped, must never be an input) |
| assignment `budget`, `log` | `work_assign` (mcp/server.mjs:1645-1670): additionalProperties:false (1690). No tool takes budget/log; they arrive through the new words `budget`/`hours` | Not rejected: they are written server-side. Needs new MCP tools `budget`, `hours`, `reassign` with their own inputSchema (orchestrator/shared file). Do not add budget to `work_assign` unless the lead sets it at assignment (D1 says lead/orchestration only) |
| goal `concerns`, `closed` | `board_add_goal` (1037-1049) closed, but these fields are written by orchestration words, not by that tool | Not rejected. New tools for `concern`, `close`, `closure` required |
| seat `temporary` | no tool writes seatRoles directly (set by `setSeatRole`, devops-board.mjs:69); envelope schema `SeatProfile.role` enum is `primary, secondary, temp` (schema ~1487-1497), `job` enum includes `idle` (line ~151) | Not rejected for board.json. The envelope schema already has a `temp` role value, which is the same idea: reuse the word `temp`/`temporary` consistently (decide one spelling; D10 says `temporary`) |
| policy close recorded as a signature | `Signature` envelope (schema ~1787-1860): `signer` enum is agentHash, `client`, `orchestration` (1807-1818); body `step` enum is peer, lead, ba, ba_final, client, scan, report (line ~1836); body `additionalProperties:false` | REJECTS if the policy close (`closed.by = 'policy'`) is recorded as a chain.signature. Either do not write it as a signature (keep it only in `goal.closed`), or add `close` to `step` and `policy`/`orchestration` as signer. Recommend: not a signature; the client signature stays the only `client` step |
| hours entry `{at, by, hours, points, note}` | none | Not rejected |
| `status` derived words | none; `goal.state` enum (GOAL_STATES, devops-board.mjs:23) is not changed because status is derived (D5) | Not rejected |

What must change if the person wants schema coverage: nothing for the board. Changes only for the MCP surface: the new tools
need inputSchemas (shared file mcp/server.mjs, Orchestrator), thread_open/thread_reply need `kind`/optional `item` only if
they are reused. Also `docs/schemas` is packaged (package.json `files` has `docs/schemas`), so a schema edit ships.
