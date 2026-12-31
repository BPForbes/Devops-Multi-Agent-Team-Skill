# Goal board and sprints

**Contents**

- [Shape](#shape)
- [Goal states](#goal-states)
- [Independence](#independence)
- [Assigned work](#assigned-work)
- [Reads and writes](#reads-and-writes)
- [Threads and unread messages](#threads-and-unread-messages)
- [Inboxes and push](#inboxes-and-push)
- [Blame](#blame)
- [Threads](#threads)
- [Who reads and changes what](#who-reads-and-changes-what)
- [Idle seats](#idle-seats)
- [Staffing plan and report](#staffing-plan-and-report)
- [Identity](#identity)
- [Storage](#storage)

The goal board is where sprints and goals live. Any seat can read it.
Only the orchestration server writes it, through the `board_*` tools
(`mcp/server.mjs`). It is the team's shared view of the work, in the same
way a story board is for a product team.

Read this file. Do not paste it into agent prompts.

## Shape

- **Sprint**: a named batch of goals, `sprint-<6 hex>`. Opened with
  `board_create_sprint`. After the loop has started, that sprint is recorded
  on the loop so `loop_status.team` describes it. Goals are moved between
  sprints, and a goal is in one sprint at most.
- **Goal**: a goal hash from the goal memory file ([goal-hashes.md](goal-hashes.md)),
  with a title, a state and a history. It is put on the board with
  `board_add_goal` (into a sprint, or the backlog).
- **Handoff**: a payload sent through the server, shown on the board until
  it is done ([handoff-payloads.md](handoff-payloads.md)). A cross-team
  hand-off is also written to the receiving team's own board.

## Goal states

A goal moves one step at a time along:

`backlog` → `ready` → `in_progress` → `review` → `qa` → `security` → `done`

A goal may go to `blocked` from any state and return to the state it left.
A goal the BA denies for an unfixed reported bug goes back to `backlog`
(out of its sprint) until the bug is fixed. Work assignment is capped: work
that would take a seat past three open pieces (`OPEN_WORK_LIMIT`, assigned
or accepted) is `held` until the team's BA approves or declines it against
the client's objectives, or asks the client (`work_decide`,
`/devops load`). Held work is not in the seat's inbox. Real bug issues are
titled `#<number> <description>` and name their work item (`bug_filed`).
`board_move_goal` refuses a jump that skips a step. The step names match the
hand-off kinds, so the board tells a reader which hand-off is next.

## Independence

Another team judges an item, never a seat that was assigned it. The board
enforces this:

- A team that sends a `coder-to-review` or `research-to-coder` hand-off is
  recorded as an author of the goal.
- A seat judges the item when it is the receiving seat of `coder-to-review`,
  `review-to-qa` or `qa-to-security`, or the sending seat of a triage,
  send-back or `security-signoff`. Its team must not be an author team.
- Routing a judge checks the same rule, so a seat cannot be routed in from an
  authoring team.
- A seat that wrote the goal or was ever assigned coding or research on it,
  finished or released, never judges it. No exception below changes that.

**Same-team fallback.** When no other team has a seat for the job, a member of
the authoring team that was never assigned the goal may judge it. The server
decides this from the board at each `work_assign`, `handoff_send`,
`handoff_route` and duty loan; a claim that the other teams are unavailable
does nothing. Another team is available when the allocated judging team has a
live seat for the job, busy or not, or an idle seat of a team with its entire
work done may take it. The lead and a seat that judged the goal in another job
are not taken. The board records it in `exceptions` with `fallback: true`, the
goal, `job`, `judge` and why no other team was available.

When resources are low, Orchestration may allow one same-team review with
`board_allow_same_team`, which records a reason. The allowance covers only
that goal and that team, and only one review: the first seat of that
authoring team that judges the goal through it, by a hand-off or a
`work_assign`, in one job, on one item, uses it up (`used_at`, `used_by`,
`judge`, `job`, `item` on the exception). That seat may finish its review:
receive the work, pass it on or send it back. Another seat, another job
(QA cannot also be Security) or another item needs a second allowance,
and no seat may hand judging work to itself. An unrouted hand-off names
no seat yet, so it uses nothing until it is routed. It
does not change the authors.

## Assigned work

Orchestration, or a team's lead on that team, gives a seat a piece of work
on a goal with `work_assign`: the seat's job (coder, reviewer, qa, security,
...), its agent and team hash, and a description of what it has to do.
The server records `assigned_by` as Orchestration or the lead. The seat
sees its work with
`devops://work/<agent>`, accepts it with `work_accept`, and reports it done with
`work_complete`. Only the assigned seat can accept or complete its work, and
completing requires accepting first. Given a `scope` (modules, files or
symbols), `work_assign` also delivers the seat a context catalog from the mind
map ([context-catalogs.md](context-catalogs.md)). `agent` may be left out: the
team's seat in that job with the least open work gets it, and the reply names it.

A judging job (reviewer, qa, security) cannot go to a team that authored the
goal, under the same rule as hand-offs.

## Reads and writes

Reads are resources, the GET side: `devops://inbox/<agent>`,
`devops://work/<agent>`, `devops://threads/<goal>`, `devops://blame/<goal>`
and `devops://board`. Writes are tools, the POST side: `board_*`,
`handoff_*`, `work_*`, `thread_open`, `thread_reply`, `thread_mark_read`,
`thread_resolve`.

## Threads and unread messages

A thread's participants are its opener and the authors of the goal, plus
anyone who replies. A participant's inbox lists each open thread that has
messages it has not read. Replying marks the thread read for the replier;
`thread_mark_read` marks it read for anyone else.

## Inboxes and push

A seat's inbox is the resource `devops://inbox/<agent hash>`. It holds the
hand-offs addressed to the seat and its open work. A seat subscribes to its
inbox (`resources/subscribe`), and the server sends
`notifications/resources/updated` when the inbox changes, so the seat need not
poll. The server checks the board every two seconds for subscribed inboxes,
because each seat's server process reads the same board file. A subscription
is only for an inbox; other URIs are refused.

## Blame

Every send-back ([handoff-payloads.md](handoff-payloads.md)) carries a blame
tag: the author of the work it returns. The board keeps a ledger of these
(`devops://blame/<goal>`), and each send-back also adds a `sent_back` event to the
goal's history. The author is the seat that signed the virtual push, which
is the coder's agent hash (or the researcher's for a research send-back).
Blame records who wrote the work, not who was at fault: the ledger is for
spotting where rework comes from, and for routing the next item.

## Threads

A thread is a virtual PR conversation on a goal, or on one item of it: a
reviewer's question, or a QA finding that does not replicate. A thread has a
kind and the server stamps the writer's role on each message; who may write
is in [work-items.md](work-items.md). Only the seat that opened a thread
resolves it. Threads stay on the board and are not posted to GitHub.
`thread_open`, `thread_reply`, `thread_resolve` and `devops://threads/<goal>` manage them.
A reproduction between seats uses topic `repro` and the hand-off template in
[`commands/repro.md`](../../../commands/repro.md).

## Who reads and changes what

| Seat | Reads | Changes |
|------|-------|---------|
| Orchestration | the whole board | sprints, goal membership, goal states, routing |
| Researcher, Coder, Reviewer, QA, Security | `devops://board`, `devops://inbox/<agent>` | its own handoffs (`handoff_send`, `handoff_ack`, `handoff_close`) |

A seat never moves a goal on its own. It sends a handoff, and Orchestration
moves the goal when the hand-off says the step is done. The Done chain is
the one exception, as before for `goal_signoff`: each signer acts for
itself with merge-ok, merge-deny and done, typed (`/devops merge-ok GOAL`)
or through the tools (`goal_merge`, `goal_done`, `goal_signoff`,
`report_new_approach`), and the board checks who may sign which step
([scrum-meetings.md](scrum-meetings.md), Done). Typed words, the seat's
and the client's (`/devops push-ok REPORT...`, `merge-deny`), are written
through `scripts/devops-chain.mjs`, with the same board functions and
lock. Every signature item is a `chain.signature` envelope in the board's
`signatures`. A goal may list its open bug issues in the project's repo
(`bug_issues`); with QA's open triage hand-offs they are its reported
bugs, which the BA does not sign. A merge report's plan may list the
temporary virtual-git branches (`side`); `devops-chain.mjs merged` records
the merge of the real PR and deletes them. A server started with `DEVOPS_SEAT` and `DEVOPS_TEAM` acts only for
that seat under that team hash.

## Idle seats

A seat with no open work is lent temporary work in another role; the rules are
in [work-items.md](work-items.md), Idle seats. `seatRoles` keeps the primary,
current and temporary role.

**Finished teams help the busiest team.** A seat does its own team's work, and
a team has its entire work done before a seat of it helps another: no open work
row, and every goal it builds or judges is done (the lead's sign-off; the
client's signature comes later and is not waited for). A goal at review, QA or
Security still counts. Until then an idle seat stays home, though nothing there
fits it. A done team's seats are lent to the team with the most unfinished
goals per working seat,
so helpers spread out: if A already helps B, a finished C goes to D, not B.
Where two teams tie, the goal closest to done comes first. Each loan is
logged as `<team> joined <team>`. When that work ends, the next advance
lends the seats again, and the helpers keep merging until every goal is
done. A goal sent back to the seat's own team brings the seat home. Team and goal ids are
hex like every other id ([role-identity.md](role-identity.md)).

## Staffing plan and report

`staffing_plan` (Orchestration) stores who the board is staffed with: each
team with its lead and seats, and the shared seats. A seat has an agent
hash and one primary role. The team lead is one of the team's own seats
with `also: ["lead"]`, so the lead duty is carried by a working seat and an
agent is counted once. A plan that names an agent twice, a team without its
lead among its seats, or an unknown role is refused.

`staffing_report` is read-only and returns:

| Field | Holds |
|---|---|
| `plan.headcount`, `plan.have` | Agents in the plan and how many of them sit on the board |
| `plan.seats` | Seats per role in the plan |
| `plan.shortfall` | Roles with fewer live seats than the plan, with the count missing |
| `idle` | Seats with no open work |
| `unowned` | Work with no owner, per team, most first |
| `moves` | Where each idle seat would be lent: seat, goal and job |

A fired seat counts as filled only through a live replacement. The report
changes nothing: `duty_run` makes the moves, under the rules of Idle seats
above.

## Identity

The caller of a word is a bound seat (its agent hash, from `DEVOPS_SEAT`),
`orchestration`, or the person at the unbound terminal. The hook proves the
person: for a person word it issues a one-use token (valid 60 seconds),
appends `--person-token` to the command, and drops a typed `--as`, `--dest`
and token from anyone else. The script spends the token once. A role-checked
word refuses an unbound caller without it. A seat bound as `orchestration`
never proves the person; person words are typed at the unbound terminal.
Over MCP no token exists, so person-only words are not reachable there.
`/devops identity` prints the caller the script sees.

**Residuals.** These are guards, not a security boundary.

- A same-user shell can edit every file below and run any script. Real
  separation needs a separate OS user for the seats; that is the person's
  decision.
- The token proves the command was typed through the hook, not that a human
  typed it. The command line is readable by the same user, and any process of
  that user can run the token script's `issue`.
- A bound seat may not run the orchestrator, chain or token scripts directly
  or write `git config devops.*`: a text rule on Bash, friction only.
- The advisory deny for a bound seat's Write, Edit, NotebookEdit and Bash
  writes names these files: `.git/config`, `.git/info/exclude`, `.git/hooks/`,
  `.claude/settings*.json`, `.devops/standards.json`,
  `.devops/languages.local.json`, `.devops/catalogs.json`, `.devops/loop.json`,
  `.devops/autopilot.json`, `.devops/teams/`, `devops-skill/kit/`, and in
  `devops-skill/thoughts/non-final/` the `board.json`, `person-token.json`,
  `messages.json`, `recent-log.json`, `version.json`, `seat-key.json` and
  `seat-changes.jsonl`. A seat's own push JSON and its review, QA, security and
  side notes stay writable. A teammate or subagent is denied these writes even
  with no seat bound; no tool reads the seat key
  ([seat-tokens.md](seat-tokens.md)).
- The QA and Security notes the push gate reads (`qa-<id>.md` with
  "Publish gate: PASS", `security-<id>.md` with "Security: CLEAR") are not
  protected: a seat could write a forged note. What is enforced is `push-ok`,
  the chain signatures and the closure level, not those notes. Signing the
  notes with the token is the later fix.
- Unverified: that the host's hook child sees `DEVOPS_SEAT`, and the tool
  matcher and field names the guard reads. An unbound reading can also mean the
  hook cannot see the seat's environment; run `/devops identity` once inside a
  seat session to confirm.

Work-item rules (statuses, comments, hours, closure, idle seats) are in
[work-items.md](work-items.md); the table of who may run each word is in
[permissions.md](permissions.md).

## Storage

The board is one file, `devops-skill/thoughts/non-final/board.json`. It is
gitignored with the rest of `non-final/` and is never committed.
