# Seat tokens and pointers

Team leads and the Business Analyst approve work, so they prove who they are
with a seat token. Every other seat acts through its work rows and, when it
helps another team or judges a goal, through a pointer. Tokens are off until
Orchestration issues the first one.

## Turning them on

1. Orchestration calls `seat_token_issue` once the teams are allocated. It
   returns one token for each team lead and Business Analyst.
2. Each token goes into that seat's brief, and nowhere else.
3. The seat passes it as `seat_token` on every server call that writes, or as
   `--seat-token` on the command line.

With tokens on:

- A lead's or analyst's seat ID counts only with its token. Typing the ID is
  refused.
- A teammate's or subagent's call is never taken as Orchestration. Without a
  token it passes its own seat ID as `as_seat`, and one loop stays one seat.
- A teammate or subagent changes code only while it holds accepted coding work
  (coder, cleaner, ci or integrator).

`/devops token-off` turns tokens off. Only the person can type it.

## When a token ends

A token is reissued, not used up: one token serves many calls until one of
these happens. Orchestration then calls `seat_token_issue` again.

| Event | What ends |
| --- | --- |
| A newer sprint opens | every token and pointer |
| The seat is fired, or no longer leads | that seat's token; issue gives one to the successor |
| `seat_token_issue` with `seat` | that seat's old token |
| 35 days pass | that token; issue gives a new one |

## Pointers

A pointer is a record on the board, not a secret. It names a lead team, and the
lead it points to is whoever leads that team now.

**Help pointer.** A team that finished all its own work helps another team and
keeps its own board. The lead of the work's team opens it with `pointer_open`
and decides the split: `work`, the helping `team`, its `seats` and the `share`
of that work item's budget. That lead may then assign those seats work, up to
the share. The pointer stops counting while the helping team has open work of
its own, and `pointer_close` ends it.

**Review pointer.** Assigning a `qa`, `reviewer` or `security` seat records one
automatically for that seat, goal and step. A judging seat acts in that step
only while its pointer is live.

## The change log

Each board change made while tokens are on adds a signed record to
`devops-skill/thoughts/non-final/seat-changes.jsonl`: who, how they were known
(`token`, `bound` or `typed`), which tool or word, the goal, and the hash of
the board before and after. `seat_token_status` checks the chain and reports a
board edited by hand, also after later changes have been recorded.

## What this does not stop

- A teammate's seat ID is its own claim until it has one; a pointer does not
  prove it. It cannot pose as a lead or analyst.
- The signing key is a file (`seat-key.json`). The hooks refuse to read or
  write it through the tools, but a program run as the same OS user can.
- The loop check and the direct-edit block are Claude Code hooks. Other hosts
  have the server's checks only.
- A shell command can change code; the code check covers the file tools.
