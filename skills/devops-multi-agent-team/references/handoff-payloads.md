# Handoff payloads

**Contents**

- [Cross-team hand-off](#cross-team-hand-off)
- [Same-team rule](#same-team-rule)
- [Handoff policy: the receiving team answers](#handoff-policy-the-receiving-team-answers)
- [Transport: the orchestration server](#transport-the-orchestration-server)
- [Kinds](#kinds)
- [Fields](#fields)
- [Lending a seat](#lending-a-seat)
- [Triage resend](#triage-resend)
- [Other hand-offs](#other-hand-offs)
- [Checks](#checks)

Every hand-off between seats is a **JSON payload** sent through
**Orchestration**. Orchestration is only the medium: it checks the
payload, routes it to the receiving seat, and records it. No seat
talks to another seat directly for a hand-off. The payload is the
record of who asked for what, for which goal, and which pod.

Read this file. Do not paste it into agent prompts.

## Cross-team hand-off

A hand-off whose `from.team` and `to.team` differ reuses an existing
kind. It is written to the receiving team's board (`team_item_add` path),
never as a private message. Chargeable ticks stay on the receiving team.
The sender's chance of finishing counts the receiver's TE and sigma as
one more item (`commitChance`). Orchestration only routes; it does not
assign inside the receiving team.

## Same-team rule

An item is judged by a team that did not author it, and a judging hand-off must
name a different team from its sender. The board refuses a judge from an
authoring team, with two exceptions ([board.md](board.md), Independence):

- the server's fallback: no other team has a seat for the job, and the named
  member was never assigned the goal. Name that seat in `to`; the server checks
  the board and records why. It takes no flag, and `reason` does not decide it;
- one Orchestration allowance for that goal and that team, recorded with a
  reason. Use it only when resources are low.

## Handoff policy: the receiving team answers

A hand-off is a request from one team to another. The client's order
(2026-12-10): the client is never asked to move a hand-off along; only a push
needs the client.

1. Each seat acts through its own seat agent. Orchestration routes and records;
   it never calls a tool as another seat.
2. The sending team clears its request first. A member who did not write the
   goal approves it (`handoff_lead_decide`); the author never approves its own.
3. The receiving team's lead then approves or denies. A denial is a send-back
   with a one-line reason and a blame tag; the author fixes and resends.
4. The chain runs on, each step as soon as the one before is recorded:
   `coder-to-review`, `review-to-qa`, `qa-to-security`, `security-signoff`,
   then the Done chain.
5. If the seat holding a request is idle, Orchestration spawns it and hands it
   the request.
6. Only an action the permission layer blocks goes to the person.

## Transport: the orchestration server

Seats do not message each other, and do not write handoff files for
each other. Every hand-off goes through the orchestration server, which
is an MCP server (`mcp/server.mjs`). Its tools are the only writers of the
goal board ([board.md](board.md)):

| Tool | Who calls it | What it does |
|------|--------------|--------------|
| `handoff_send` | the sending seat (`caller` = its agent hash) | checks the payload with the validator and records it on the board |
| `handoff_lead_decide` | the sending team's lead (a member when the lead wrote the goal) | approves an unrouted `coder-to-review`, or sends it back to the coder with a reason |
| `handoff_route` | Orchestration | picks the receiving seat and its team for an unrouted hand-off; a review request needs its lead's approval first |
| `devops://inbox/<agent>` (resource) | the receiving seat | reads its hand-offs, work and unread threads |
| `handoff_ack` | the addressee | acknowledges a handoff it has read; returns a `handoff.ack` envelope whose `in_reply_to` is the hand-off id |
| `handoff_close` | the addressee | marks the handoff done once its work is finished |

The payload is the request body (the DTO). Its tool `inputSchema` is the
same shape the validator checks, so a malformed payload is refused before it
is recorded. A handoff's state moves `unrouted` (triage, no seat yet) or
`sent`, then `acked`, then `done`. Only the sending seat can send, and only
the addressee can acknowledge or close.

## Kinds

| `kind` | From (signs) | To | Pod rule |
|--------|--------------|----|----------|
| `triage` | QA | Coder who picks it up | the Coder's pod differs from QA's pod; send-back |
| `review-send-back` | Reviewer | Coder | the pods differ; send-back |
| `security-send-back` | Security | Coder | the pods differ; send-back |
| `research-send-back` | Coder | Researcher | same pod; send-back |
| `research-to-coder` | Researcher | Coder | same pod (research joins its Coder) |
| `coder-to-review` | Coder | Reviewer | the reviewer's pod differs |
| `review-to-qa` | Reviewer | QA | QA's pod differs |
| `qa-to-security` | QA | Security | Security's pod differs |
| `security-signoff` | Security | BA | `result` is `clear` or `blocked` |
| `ba-signoff` | BA | Orchestration | pass; carries artifacts |
| `ba-send-back` | BA | Coder | the pods differ; send-back |
| `human-signoff` | Human | Orchestration | pass; the signature stays `chain.signature` |
| `human-send-back` | Human | Coder | send-back |
| `seat-lend` | Orchestration | the receiving team's lead | the teams differ; moves a seat, never an item |

A `qa-to-security` item arrives on the Security team's board already
`in_security` (also on a resend after a send-back), so a team of Security seats
alone can sign it off. Every other hand-off arrives `queued`.

Only a seat holding the sending job may file a kind with `handoff_send`: a
work row for that job on the goal in `from.team` (research, coder, reviewer,
QA, security), or being the Business Analyst (`ba-signoff`, `ba-send-back`).
Seats do not file the human kinds or `seat-lend`.

## Fields

Every payload has these fields, in this order:

```json
{
  "kind": "triage",
  "item": "item-3c9e41",
  "goal": "goal-7f0a12",
  "signed_by": "agent-0c0c0c",
  "from": { "job": "qa", "agent": "agent-0c0c0c", "team": "team-4d5e6f" },
  "to": { "job": "coder", "agent": "", "team": "team-1a2b3c" },
  "reason": "The lint gate still fails on the new branch",
  "blame": { "agent": "agent-0a0a0a", "team": "team-1a2b3c" },
  "created": "2026-11-20T10:00:00Z"
}
```

- `kind`: one of the kinds above.
- `item`: the item hash (`item-<6 hex>`).
- `goal`: the goal hash (`goal-<6 hex>`) the item serves
  ([goal-hashes.md](goal-hashes.md)).
- `signed_by`: the sending seat's agent hash. It must equal `from.agent`.
  For a triage this is the QA seat's hash.
- `from`: the sending job, agent hash and team hash.
- `to`: the receiving job, plus its agent hash and team hash. The agent
  hash is **empty** until the receiving seat is chosen. A triage
  usually goes out with `to.agent` empty, because the Coder who picks
  it up is not known yet; Orchestration fills it in and records it.
- `reason`: one line saying why the item came back. **Required on every
  send-back**, and on every cross-team hand-off (`from.team` differs from
  `to.team`). Empty elsewhere. A named `to.team` that is not on the plan
  is refused.
- `blame`: the author the work goes back to, `{ "agent": "agent-…", "team": "team-…" }`.
  **Required on every send-back**, `null` elsewhere. It is the agent hash of the
  coder (or researcher) whose signed virtual push the work came from
  ([virtual-git.md](virtual-git.md)).
- `created`: UTC timestamp.
- `result` (only `security-signoff`): `clear` or `blocked`.
- `lend` (only `seat-lend`): `{ "seat", "role", "job", "work" }`: the seat, its
  own role, the job it takes on the receiving team and the loan's work row.
- `tree` (optional): the git tree the sender reviewed (`git rev-parse HEAD^{tree}` of the side
  branch), 40 or 64 hex digits. A closure by policy needs it on the review, QA and security hand-offs
  and equal to the tree the person's push covered; without it the person closes.

## Lending a seat

`loop_advance`, `duty_run` and `clock_advance` file a `seat-lend` for every
loan to another team; no seat sends one. `signed_by` and `from.agent` are
`orchestration`, `from.team` lends and `to.team` receives. The receiving lead
acknowledges it with `handoff_ack`. No check on the item reads it: it is not a
review, QA, research, BA or human step. When the loan ends or the seat is
recalled, Orchestration closes it.

## Triage resend

1. QA finds the item is blocked, sent back or not right, and writes the
   triage payload with a one-line `reason`, signed with QA's agent
   hash, and the goal and team hashes filled in. `to.agent` is empty.
2. QA sends the payload to Orchestration. That message is QA's notice
   that a triage has been made and needs to be fulfilled.
3. Orchestration checks the payload (`scripts/devops-handoff.mjs`,
   `validateHandoff`), chooses the Coder who picks the item up, writes
   that agent hash into `to.agent`, and routes the payload to that Coder.
4. The Coder's rewrite and Push JSON follow the normal rules
   ([push-json.md](push-json.md)). The Researcher of the department
   joins that Coder at once ([department-pods.md](department-pods.md)).

## Other hand-offs

The same shape carries each hand-off in the loop. Orchestration checks
it, routes it, and records it on the board and in the goal memory file
([board.md](board.md), [goal-hashes.md](goal-hashes.md)):

- research → coder: `research-to-coder`, when a brief is ready;
- coder → review: `coder-to-review`, with the Push JSON;
- review → QA: `review-to-qa`, once the review is Satisfied;
- QA → security: `qa-to-security`, once QA records PASS;
- security sign-off: `security-signoff`, with `clear` or `blocked`.

## Checks

`scripts/devops-handoff.mjs` provides `makeHandoff(kind, fields)` and
`validateHandoff(payload)`. Validation refuses a bad item, goal, agent or
team hash, a `signed_by` that is not the sender, a reason missing from a
triage, a receiving team equal to the sending team on a judging
hand-off, and a sign-off other than `clear` or `blocked`.
