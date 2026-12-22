# Project setup (part 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `setup` leaves a project with a map, standing teams with leads and boards, and starting budgets, and the first sprint reuses those teams.

**Architecture:** A pure module decides the standing teams and records them under `board.project`; a second module does the I/O (map, board, team files, tool report) and is called by the three setup entry points. Allocation reads `board.project.teams` as carried teams.

**Tech Stack:** Node 26 ESM, `node:test`, the existing board, mind map and capacity scripts.

**Spec:** `docs/superpowers/specs/2026-12-22-project-setup-design.md`, sections 1 and 2.

## Global Constraints

- Node 26, no new packages.
- `setup` calls no model and installs no software.
- Everything written stays out of git unless `--share-config`.
- The board changes only through `boardChange`; team files only through `teamAction`.
- At most five authoring teams. A rerun replaces no team, seat or budget.
- Code at most 100 columns, comments 80, functions 30 lines, 4 parameters
  (`node scripts/devops-lint.mjs check --base origin/claude/seat-tokens --head HEAD`).
- A new script is listed in `package.json` `files` and in the area map of
  `scripts/devops-research.mjs`.

## Review Focus

- A project with no code files: one team, and its first task needs no owner question.
- A rerun after a sprint exists: map rebuilt, teams untouched, reason given.
- `--budget` that is zero, negative or not a number: refused before anything is written.
- A map with more than five parts: five largest, the others get none.
- `--dry-run` on a new project: nothing under `.devops/` or `devops-skill/`.

---

### Task 1: Standing teams (pure)

**Files:** Create `scripts/devops-project.mjs`; test `scripts/devops-project.test.mjs`.

**Interfaces, produces:**
- `MAX_STANDING = 5`
- `codeParts(map) -> string[]`: module names with code files, most files first, then by name; at most 5. `[]` map gives `['project']`.
- `addStanding(board, { parts, mintTeam, mintAgent }) -> { board, added: string[] }`: keys are part names plus `R1`, `Q1`, `S1`; each `board.project.teams[key] = { team, lead, seats: [{ agent, job }], module }` (module `null` for the three judges). An authoring team has `coder` (lead) and `researcher`. Sets `board.project.ba` once. Existing keys are kept; authoring keys never exceed 5.
- `standingCarry(board) -> object`: `board.project?.teams ?? {}`.
- `standingTeamIds(board) -> string[]`.
- `setBudgets(board, { perSeat }) -> board`: `perSeat` undefined keeps the stored one; `board.project.budgets = { perSeat: number|null, teams: { [teamId]: points } }`, points = `capacityRecord({ seats }).capacity_points`, or `min(it, perSeat * seats.length)`; lead role `lead`, others `coder`. A `perSeat` that is not a number above 0 throws.

- [ ] Write tests: `adds a team per part with a lead and researcher, and R1 Q1 S1`; `keeps what is there on a second call` (deepStrictEqual of teams); `five parts at most`; `no modules means one team named project`; `budget is the capacity figure, or the per-seat ceiling` (one lead + one researcher: `0.8 * (268 + 272) / 8 = 54`; `perSeat: 10` gives 20); `refuses a bad budget` for `0`, `-1`, `NaN`.
- [ ] Run `node --test scripts/devops-project.test.mjs`; expect failure: module not found.
- [ ] Implement.
- [ ] Run it again; expect all pass. Commit.

### Task 2: Provision and the setup command

**Files:** Create `scripts/devops-provision.mjs`, `scripts/devops-provision.test.mjs`; modify `scripts/devops-setup.mjs` (`setupCommand`, `parseArgs`, HELP, `printConnection`), `scripts/devops-seats.mjs` (`allocatedTeams` includes `standingTeamIds`), `package.json`, `scripts/devops-research.mjs`.

**Interfaces, consumes:** Task 1. **Produces:** `provision(dest, { budget, dryRun, roots }) -> { steps: [{ step, status, detail }] }`, steps `map`, `teams`, `budgets`, `tools`; status `done`, `already`, `skipped`, `failed`. A failed step ends the list. `describeProvision(report) -> string`.

- map: `buildMindMap(dest, { roots, save: true })`.
- teams: skipped with `the project already has a sprint` when `board.sprints` is not empty; else `addStanding` inside `boardChange`, then `teamAction` opens a board for each new team (`openBoard`, lead roles `['manager', job]`).
- budgets: `setBudgets`; detail `N teams, P points a sprint`.
- tools: `missingTools(dest)` plus `packageReport(dest).required.missing` with `installLine`.
- `setup` passes detected language ids when `--lang auto`; `--budget N` is parsed; `--dry-run` writes nothing and prints `would`.

- [ ] Tests (on `tmpDir` projects): `setup leaves a map, teams with boards and budgets`; `second run changes no team`; `a project with no code gets one team`; `a dry run writes nothing`; `a sprint skips the teams step`; `standing seats are known before any sprint` (`knownSeats` returns them, none skipped); CLI `setup claude --dry-run` output contains `would` and not `Installed:`.
- [ ] Run; expect failure. Implement. Run; expect pass. Commit.

### Task 3: The first sprint reuses the standing teams

**Files:** Modify `scripts/devops-autopilot.mjs` (`allocateAutopilot`, `launchList`, `measureTask`, `draftAutopilot`), `scripts/devops-orchestrate.mjs` (`allocateDraft`, draft words); test `scripts/devops-standing.test.mjs`.

**Interfaces, consumes:** `standingCarry(board)`.

- `allocateDraft` passes `carry: { ...loop?.carry, ...standingCarry(board) }`; a team file that exists is updated, not reopened.
- `allocateAutopilot` writes each used standing key's new seats back to `board.project.teams`, and never lists an unused standing team's seats in `launch.retired`.
- With no module in the map, `measureTask` gives `modules: ['project']`, `owner: 'project'`, so there is no question.
- `autopilot_draft` takes `ba` from `board.project.ba` when none is given.

- [ ] Tests: `allocation keeps the standing team hash and lead`; `an unused standing team is not retired`; `a second sprint still finds it`; `a no-code project asks no scope question`; `draft without ba uses the project's`.
- [ ] Run; expect failure. Implement. Run; expect pass. Commit.

### Task 4: The planning ceiling

**Files:** Modify `scripts/math-engine/capacity.mjs` (`capacityRecord` takes `ceiling`), `scripts/math-engine/calibration.mjs`; test in `scripts/devops-project.test.mjs`.

- `capacityRecord({ ..., ceiling })`: `plan_points = min(planAgainst(...), ceiling * seats.length)`, `plan_against: 'budget'` when the ceiling is the smaller. Calibration passes `board.project?.budgets?.perSeat ?? undefined`.

- [ ] Tests: `a budget ceiling lowers plan_points`; `no ceiling leaves the record as before`.
- [ ] Run; expect failure. Implement. Run; expect pass. Commit.

### Task 5: The other entry points and the docs

**Files:** Modify `hooks/orchestrate.ts` (`setupHost` runs `setup <host>`, with `--plugin` for claude; report shows the steps; `--budget` allowed), `hooks/modes.ts` help, `mcp/server.mjs` (`install_devops_team` runs `provision` when `apply`, result key `project`), `mcp/parameter-docs.mjs`, `mcp/setup-script.md`, `README.md`, `skills/devops-multi-agent-team/references/autopilot.md`; tests in `hooks/register.test.ts` and `mcp/server.test.mjs`.

- [ ] Tests: `/devops setup claude runs setup --plugin`; `install_devops_team with apply creates the teams`, and without apply creates none.
- [ ] Run; expect failure. Implement. Run; expect pass. Commit.

### Task 6: Prove it

- [ ] Full suite on Node 26, `claude plugin validate`, `claude plugin test`, `node scripts/mcp-smoke.mjs --with-claude`, the lint gate.
- [ ] A live headless Claude Code run: `setup claude` on a scratch project, then `autopilot_draft` and `autopilot_allocate`; the standing lead keeps its hash.
- [ ] One review of the branch by a fresh agent; fix what is real.
- [ ] Push `claude/setup-interview`, open the pull request on `claude/seat-tokens`.
