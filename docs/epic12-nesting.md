# Epic 12 nesting decision

A teammate can start subagents. Bailey confirmed this on 2026-12-16, and
the same decision stands for this build: no live host spike is required.

## What "no nested teams" means

`autopilot.md` keeps one team per session. A team inside a team is still
out of scope. That limit does not stop a teammate from starting one
subagent per role or seat on its own team.

A teammate is the whole team. Its members are those subagents. Each
subagent carries one role's responsibilities. The lead is one of those
seats and counts once.

## Limits

- A headless (`-p`) run does not start teammates; it starts ordinary
  subagents.
- Every teammate shares the lead's working directory, so coders still
  work in their own worktrees.
- Each teammate costs about a full session.
- The fallback of one teammate per role is not used.

## Evidence

The decision is Bailey's 2026-12-16 position, recorded on Epic 12
(#128) and S-64 (#130). This run records that decision and rewords
`autopilot.md`. It does not run a live host probe.
