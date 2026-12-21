# Epic 12 seat binding (Route A)

Bailey chose Route A. The teammate holds the lead binding:
`DEVOPS_SEAT` is the lead hash and `DEVOPS_TEAM` is the team hash.
Its subagents act through that seat. The server sees one seat.

## Spawn

The launch list and the team plan already carry `env` with those two
variables (`seatEnv` in `scripts/devops-autopilot.mjs`). The Orchestrator
passes that `env` when it starts the teammate. A session started without
it acts as Orchestration, and `meeting_hold`, the hours words and
sign-offs return "needs lead".

## Envelopes

Every message the teammate sends uses `from.agent` equal to the lead
hash and `from.team` equal to the team hash. `validateEnvelope` refuses
an envelope whose `from.agent` is not a seat of `from.team`, and under
Route A refuses one whose `from.agent` is not the lead.

## Server

A server bound to `DEVOPS_SEAT` and `DEVOPS_TEAM` refuses a call when
the board already lists that team and the bound seat is not on it.
