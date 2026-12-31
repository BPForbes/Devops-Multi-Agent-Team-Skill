---
name: create-subagent
description: Spawn a DevOps role asynchronously from ../agents/. Do not poll background subagents.
---

# /create-subagent

Also: `create a subagent`, `spawn`, the host's subagent tool (Cursor `Task`, Claude Code `Agent`).

Spawn specialized roles. They run **asynchronously in pods**, not a linear queue.

1. Use the host's subagent tool with the matching agent: `../agents/devops-*.md`
   (Claude Code and Cursor, which load them as a plugin; agent teams are on after
   setup in Claude Code) or `.codex/agents/*.toml` (Codex). All are generated from `roles/roles.json`;
   the table below is too (`node scripts/sync-agents.mjs`).
2. Subagents run in the background (Claude Code's default; Cursor reads
   `is_background: true`). Launch the seats of a pod that have work now in
   one turn, so they run side by side. A teammate's own subagents run in
   the foreground, so a teammate leaves `run_in_background` out.
3. Do not poll a background subagent. Continue other work or end the turn; the completion notification is enough.
4. The Orchestrator synthesizes, and the **client's (human's)** order
   outranks it like every other seat ([client-and-agile.md](../skills/devops-multi-agent-team/references/client-and-agile.md)).
   Subagents do not push or open PRs. Default path: every change except
   review-bot feedback exceptions gets Security's SOC 2 review, then QA
   PASS; only the **client** authorizes a push (`push-ok`). Seat
   verdicts do not authorize a push. Do not push, publish, open or
   update a pull request, merge, or otherwise submit code until the
   client authorizes it (default path also wants QA PASS).
5. Subagents accept any `/` command, `/devops` skill modes (`question`,
   `mind-map`, `stage`, `review`, `repro`, …), or the same words
   (`/goal`, `/code-review`, `/repro`, `/buildkite-*`, `/sonar-*`, …).
6. Give every spawned seat a **team hash**, **agent hash**, **initial
   job** and **current job** (minted by the Orchestrator, see
   `role-identity.md` Identity hashes; run
   `node scripts/devops-ids.mjs mint team` and
   `node scripts/devops-ids.mjs mint agent`) and put all four in the
   spawn description. Resume standing seats; do not mint a new agent
   hash for them.
7. Working Markdown goes in `devops-skill/thoughts/non-final/` while open.

<!-- roles:begin -->
| Role | Agent file |
|------|------------|
| Researcher | `devops-researcher.md` |
| Coder | `devops-coder.md` |
| Reviewer | `devops-reviewer.md` |
| Security Engineer | `devops-security-engineer.md` |
| QA | `devops-quality-engineer.md` |
| CI Engineer | `devops-ci-engineer.md` |
| Verifier | `devops-verifier.md` |
| Integrator | `devops-integrator.md` |
| Communicator | `devops-communicator.md` |
| Cleaner | `devops-cleaner.md` |
| Ticket Lead | `devops-ticket-lead.md` |
| Business Analyst | `devops-business-analyst.md` |
<!-- roles:end -->

Catalog: `../skills/devops-multi-agent-team/references/agent-commands.md`.
