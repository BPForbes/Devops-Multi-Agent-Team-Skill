<!-- docs-new: sprint dependency order (the build order of the timekeeping and sprint-meeting stories, kept by the BA) -->
# Dependency order: Timekeeping and sprint meetings, part 2

Kept by the BA and Orchestration. Source: the client's plan (Tab_1, "Build order",
"Decisions on the open questions") and the six stage briefs in
`devops-skill/thoughts/non-final/stage*-research.md`. The board holds the same
order as `depends_on` and `priority` on each goal. A sprint review gates each
stage: a stage starts when the stages it needs are accepted.

## Order

| Rank | Stage (goal) | Stories | Needs | Why |
| --- | --- | --- | --- | --- |
| 1 | 0 clock close-out (`goal-4a9c16`) | S-01 to S-04 | none | Everything reads the one `[day, tick]` clock. Done and signed; waits for the client's push-ok on `report-dc9da2`. |
| 2a | 1 confidence ranges (`goal-dfe861`) | S-15, S-16, S-17, S-18 | 0 | Pure confidence module (`erf`, `phi`, `pert`) and stored O, M, P. Needs the tick scale only. |
| 2b | 2 schedule (`goal-e61b16`) | S-05, S-06, S-07 (S-08 deferred) | 0 | Rule table and derived schedule. Does not need stage 1, so 1 and 2 can build side by side once stage 0 is accepted. |
| 3 | 3 meetings and capacity (`goal-0f26e0`) | S-09 to S-14 | 1, 2 | Capacity math and the planning commit chance use stage 1; the capacity slot and the BA and QA rule use stage 2's rule table. |
| 4 | 4 briefs, measure, fire (`goal-ca7a82`) | S-19 to S-23 | 1, 3 | Retro measures f and the spread from capacity records (stage 3) and range multipliers (stage 1). `estimateSliceBudgets` belongs here. |
| 5 | 5 comms and staffing (`goal-8e267c`) | S-24 to S-31 | 4 | Shared work charged once and staffing read what stages 1 to 4 add. Adds the `to` input on `thread_open`. |
| 6 | 6 work planning (`goal-3b92f0`) | S-32 to S-39 | 1, 5 | Roll-up uses the confidence module; issue notices to the BA use `thread_open` `to`. |

Within a stage the order of work is in its brief. Within stage 6: S-38 board
fields, S-39 strictness, S-37 criteria guard, S-34, S-36, S-32, S-33, then S-35.

## Items in the project the order points at

| Project item | Touched by stages | Depends on |
| --- | --- | --- |
| `scripts/devops-clock.mjs` | 0, 2, 3, 4, 5 | the shared `[day, tick]` clock, built first |
| `scripts/devops-budget.mjs`, `work_budget` | 1, 4 | the new `scripts/devops-confidence.mjs` (stage 1) |
| `scripts/devops-scrum.mjs` (meeting kinds, hold, planning) | 3, 4, 5, 6 | stage 2's rule table, stage 1's confidence module |
| `mcp/server.mjs` (`authorizeCall`, tool list) | 1, 3, 4, 5, 6 | one place for all gates; add tools there last in each stage |
| `scripts/devops-research.mjs` `SCRIPT_AREA` | every stage | each new script needs one entry or `devops-modules.test` fails |
| `docs/orchestrator-design.md` | every stage | one sentence per stage in the module list |

## Open inputs that block parts of the order

- The "PERT confidence" tab, `stories.mjs`, `optimize.mjs` and `budget39.mjs`
  are missing. Stage 1 `capacityFor`, `mvtPoint` and the known-value table, the
  stage 3 `commit` block and the stage 4 `meeting_brief` field names stay
  provisional until they arrive.
- None for the calendar change. Resolved by decision D1 (stage 3 brief): each
  sprint keeps the calendar it opened with, stored as `calendars` in
  `clock.json` (version 1 today, version 2 with the capacity meeting). Sprint 1
  stamps version 1, so its held tick 1 and tick 17 meetings stay matched, and
  later sprints take version 2. Build it first in stage 3 (step 0), with a
  fixture test. It also protects stage 2's meeting id change.

## What can start before its dependencies

Stage 3 steps that need neither the confidence module nor the rule table (D1,
the capacity math, the spin-up change, the gate table, the attendance tests)
may start while stages 1 and 2 are in review. The `commit` block (chance of
fitting) and the refinement split-or-spike flag wait for stage 1.
