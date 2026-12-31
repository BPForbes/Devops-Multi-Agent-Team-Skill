# Seat tokens and pointers

Team leads and the Business Analyst approve work, so they prove who they are
with a seat token. Every other seat proves itself with a seat code, a pointer
under its team lead. Orchestration has a token of its own. All of it is off
until the first token is issued.

## Turning them on

1. Orchestration calls `seat_token_issue`. It returns a token for
   `orchestration` and one for each team lead and Business Analyst.
2. Orchestration keeps its own token. Each other token goes into that seat's
   brief, and nowhere else.
3. `work_assign` returns a `seat_pointer` (`sp-...`) for the seat it assigns.
   That code goes into the seat's brief. For work assigned some other way,
   `seat_pointer_issue` gives one.
4. A call that changes anything passes `seat_token` or `seat_pointer`. On the
   command line it is `--seat-token`.

With tokens on:

- The server treats a change with no proof as coming from nobody. A typed seat
  ID no longer counts, on any host.
- A call acts as the seat it proves and no other.
- Coding work names the files or folders it changes, in `scope.files`.

In Claude Code the hooks add Orchestration's token to the main session's calls
once they have seen it issued, and:

- a teammate or subagent stays one seat for its whole run;
- its file edits, shell writes and commits are refused outside the files of the
  coding work it has accepted (coder, cleaner, ci or integrator);
- it cannot edit the board or other gate files.

`/devops token-off` turns tokens off. Only the person can type it.

## When a token or code ends

A token is reissued, not used up: it serves many calls until one of these
happens. Orchestration then calls `seat_token_issue` again.

| Event | What ends |
| --- | --- |
| A newer sprint opens | every lead and analyst token, seat code and pointer |
| The seat is fired, or no longer leads | that seat's token; issue gives one to the successor |
| The team's lead changes | the seat codes under the old lead |
| `seat_token_issue` with `seat` | that seat's old token |
| 35 days pass | that token; issue gives a new one |

Orchestration's token is not a seat's: only a new issue or its age ends it. If
it is lost, the person types `/devops token-issue orchestration`.

## Pointers

A pointer is a record on the board under a lead team.

**Seat pointer.** The proof of a seat that holds no token. The board keeps only
a hash of its code.

**Help pointer.** A team that finished all its own work helps another team and
keeps its own board. The lead of the work's team opens it with `pointer_open`
and decides the split: `work`, the helping `team`, its `seats` and the `share`
of that work item's budget. That lead may then assign those seats work, up to
the share. The pointer stops counting while the helping team has open work of
its own, and `pointer_close` ends it.

**Review pointer.** Assigning a `qa`, `reviewer` or `security` seat records one
automatically for that seat, goal and step. A judging seat acts in that step
only while its pointer is live.

## How tokens are signed

Each token is a JWT signed with Ed25519 and a key pair of its own. The board
keeps the public key; the private key is dropped as soon as the token is made.
Nothing on disk can make a token.

## The change log

Each board change made while tokens are on adds a signed record to
`devops-skill/thoughts/non-final/seat-changes.jsonl`: who, how they were known
(`token`, `pointer`, `bound` or `typed`), which tool or word, the goal, and the
hash of the board before and after. `seat_token_status` checks the chain and
reports a board changed outside the server and scripts, also after later
changes have been recorded. When the change was meant, the person types
`/devops token-accept`.

## What this does not stop

- A program run as the same OS user can read tokens and codes from session
  transcripts, and can read the log's key (`seat-key.json`) and so rewrite the
  log. Only an OS sandbox or a separate user stops that.
- The file, shell and commit rules are Claude Code hooks. Other hosts have the
  server's and scripts' checks, which cover identity, roles and the log.
- A program that writes files itself, such as a formatter, is not seen as it
  runs. Its changes outside the work are refused when the seat commits them.
- A teammate in its own terminal pane is a main session to its hooks. It still
  needs its token or code for the server.
