# Autopilot: allocate the first sprint from a list of tasks

**Contents**

- [1. Draft (`autopilot_draft`, Orchestration)](#1-draft-autopilot_draft-orchestration)
- [2. The plan: one team per module](#2-the-plan-one-team-per-module)
- [3. Steer (`autopilot_steer`, the Business Analyst)](#3-steer-autopilot_steer-the-business-analyst)
- [4. Allocate (`autopilot_allocate`, the Business Analyst)](#4-allocate-autopilot_allocate-the-business-analyst)
- [5. Launch](#5-launch)
- [6. Agent teams](#6-agent-teams)

Read this file. Do not paste it into seat prompts.

Autopilot sizes and staffs the first sprint from the tasks themselves. The
mind map measures each task, the plan gives one team per module, the
Business Analyst guides the draft until every seat is allocated, and one call
then opens the sprint, the team boards and the work. Rules:
`scripts/devops-autopilot.mjs`. Draft: `.devops/autopilot.json` (local).

It reuses the allocation planner ([allocation-research.md](allocation-research.md)):
each task becomes one stream, so every rule there holds. No team judges its
own work, review comes from another team, and the final QA and Security run
on teams that author nothing. On the board, a member of the same team judges
only when no other team can ([board.md](board.md), Same-team fallback).

## 1. Draft (`autopilot_draft`, Orchestration)

Give the tasks (`title`, and as you have them `description`, `scope`,
`objective`, `acceptance`, `priority`, `risks`, `unknowns`, `newSurface`) and
the Business Analyst's agent hash (`ba`; setup's analyst when left out). For each task the draft
records:

| Measure | From |
|---------|------|
| scope | the files, modules or symbols it names, or, when it names none, the files, modules and exported symbols its wording names |
| files, modules, languages | the mind map, over that scope |
| risks | the ones given, plus risk words in the task and its paths (login, token, payment, migration, deploy, lock, ...) |
| owner | its module when it touches one; none when it spans several |

The draft lists the **questions** the BA answers before allocation: a task
the map cannot place (`scope`), and a task that spans modules (`owner`, with
the module it changes most as a suggestion).

## 2. The plan: one team per module

Tasks owned by the same module share one authoring team. On that team:

- **Lead:** the first seat. It holds the manager role and works as a coder.
- **Coders:** one per task, up to 3 (the department-pods ceiling). The BA can
  lower a module's cap.
- **Researchers:** one per task with unknowns, a new surface or 3 points or
  more; at least one per authoring team. Allocation refuses a team short of
  a required seat, and drafting or allocating refuses a stale mind map
  (`docs/orchestrator-design.md` 16.31).
- **Reviewers:** a team reviews another team's work (with one authoring team,
  `R1` does), one review seat per coder of the team it reviews.

**Standing teams.** Setup makes these teams before there is a sprint
(`board.project.teams`). An allocation reuses a standing team's hash, lead,
seats and board for the same part; one with no work this sprint is kept, not
retired. A project with no code has one authoring team, which takes every task.

`Q1` gives the final QA and `S1` the final Security. Each is a team that
authors nothing, and its lead holds manager plus its job.

## 3. Steer (`autopilot_steer`, the Business Analyst)

Only the draft's BA steers, and only until allocation. Per task
(`decisions`), the BA can:

- choose the owning module of a task that spans modules;
- give a new `scope`, which is measured again;
- set the client's `objective`, `acceptance` criteria and `priority`;
- flag `risks`, `unknowns` or a `newSurface`;
- `defer` the task.

The BA can also cap a module's coders (`caps`). Every call re-plans and
returns the questions left. The team lead works the load out with the BA: a
lower cap keeps a small team from being stretched across too many tasks.

## 4. Allocate (`autopilot_allocate`, the Business Analyst)

Refused while a question is open. In one step it:

1. mints a team hash, a lead and every seat per planned team;
2. opens the sprint, puts each task on it as a goal titled after the task,
   with the client's objective, acceptance and priority and the team as its
   owner, and schedules each team's Sprint Planning (`board_spin_up` does the
   same for a hand-made plan);
3. opens every team's board, each seat with its roles;
4. hands each team's goals to its coders in priority order, never past a
   seat's open-work limit (3). Goals past the team's capacity stay on the
   backlog for the lead and the BA (`overflow`). Researchers take the tasks
   that need research first;
5. delivers each piece of work its context catalog from the mind map
   ([context-catalogs.md](context-catalogs.md)).

The BA's guidance ends there: the draft is `allocated`.

## 5. Launch

The reply's **launch list** names every seat with:

- its team and module, and its roles;
- the subagent that plays its job (`devops-multi-agent-team:devops-coder`, ...);
- the settings that bind a server you start for it (`DEVOPS_SEAT`,
  `DEVOPS_TEAM`);
- the work it was given.

It also gives each **lead's brief**, the client's specification for every
goal its team builds, and the BA. The Orchestrator spawns one subagent per
seat that has work from that list, with its brief or work and the line `Pass
caller <agent> on every devops tool call.`, and the leads hold Sprint
Planning. Claude Code's Agent tool cannot pass the settings, so `caller` is
what names the seat there. The server does not start subagents itself.
`autopilot_status` shows the draft, its questions, its plan and, once
allocated, the launch list.

After the first sprint, the sprint loop drafts and allocates every next
sprint the same way, carrying each module's team over
([sprint-loop.md](sprint-loop.md)).

## 6. Agent teams

With agent teams on (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` or
`DEVOPS_AGENT_TEAMS=1`), the reply and `loop_status` carry `team`: one
teammate per team, up to 5, teams past the cap as `deferred`, and teams whose
goals the client signed as `finished`. The
Orchestrator:

1. calls the Agent tool once per teammate with its `name`, its `type`
   (`plugin`, or `installed` when the agents were copied into
   `.claude/agents`) and its `prompt`. There is no separate step to create a
   team: with agent teams on, a named `Agent` call starts a teammate, unless
   it also passes `isolation`. The call takes no `env`; the prompt names the
   seat to pass as `caller`. A subagent you do not want as a teammate gets
   no `name`;
2. mirrors the board's work into the shared task list: one task per work item
   (`work-xxxxxx` in the subject) and one per goal's done (`goal-xxxxxx`);
3. keeps at most 5 teammates, and starts a deferred team when a slot frees
   (read `team` again from `loop_status`). Each teammate then starts one
   subagent per seat with work on its team, in the foreground and in one
   message: Claude Code refuses a teammate's background subagent. The teammate reads meeting figures from
   `meeting_brief` (`meetingBrief`) and does not recompute a formula; it
   passes each subagent the slice of the brief for its role;
4. when a team is in `finished`, lets its teammate end its run and starts a
   deferred team in its place.

A teammate reads its team's `progress` (signed over allocated goals) and
`moves` from its entry, puts the progress in every `work.checkin`, and ends
its run when its team is finished. For a seat lent away it ends that subagent;
for a seat lent to it, it starts one and acknowledges the `seat-lend`
hand-off ([sprint-loop.md](sprint-loop.md) section 4).

The team hooks hold the tasks to the board: a task the board would not
close stays open, a task for a team past the cap or a role with no seat
is rolled back, and a team holding accepted work keeps working
(`docs/orchestrator-design.md` 16.33). With teams off, `team` is the
launch list and the subagent launch above applies. Limits:

- teammates need an interactive session; a headless (`-p`) run starts them
  as ordinary subagents;
- one team per session, and no team inside a team; a teammate is the
  whole team and starts one subagent per role or seat on that team.
  A teammate can start subagents;
- every teammate shares the lead's working directory, so coders still
  work in their own worktrees;
- each teammate costs about a full session.

To move a seat to another team, stop its teammate after it wrote its
checkpoint, run `seat_move` (or `/devops seat-move`), and have the new team's
lead spawn a teammate from the returned `brief` (`name`, `type`, `prompt`); [work-items.md](work-items.md), Moving a seat to another team.
