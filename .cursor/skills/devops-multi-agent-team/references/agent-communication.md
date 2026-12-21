# Agent communication paths

How seats talk to each other and to the person, and what each path costs on
the shared clock. Names are hashes (`agent-xxxxxx`, `team-xxxxxx`,
`goal-xxxxxx`, `work-xxxxxx`); the words below are the tools that carry them.

## Threads (virtual PR threads on a goal)

A thread is opened on a goal, optionally on one of its items, with a `kind`
and a first message. Replies and resolution stay on the thread. A thread
costs no clock ticks and is never a meeting.

| Kind | Who may write it (role) |
| --- | --- |
| discussion | assignee, lead, BA, QA, reviewer, security, orchestration, client |
| checkin | assignee, lead, BA, QA, orchestration, client |
| bug | assignee, lead, QA, client |
| repro | assignee, lead, QA, reviewer, client |
| review | lead, QA, reviewer, security, client |

Tools: `thread_open`, `thread_reply`, `thread_resolve` (and `work_comment`).

**Circle back.** A seat that has read the docs and needs feedback or quick
research opens a `discussion` thread to another seat with `to` (the seat's
hash). That seat joins the thread as a participant. The thread records the
exchange; the schedule does not change and no ticks are spent.

A seat that does not know whom to ask gives `needs` (a job such as
`researcher` or `reviewer`) in place of `to`. Orchestration then routes the
circle back: it picks the seat acting in that job that holds the least open
work, never the asker and never a fired seat, and the thread records
`routed` with the job asked for. With no such seat the call is refused and
asks for `to`. Orchestration's own `comment` word takes `to` and `needs`
the same way.

## Hand-offs (work moves between seats)

`handoff_send` carries a payload from one role to the next (for example a
coder's work to review). `handoff_route` sends it on, `handoff_ack`
accepts it, `handoff_lead_decide` lets the lead decide, and `handoff_close`
closes it. A hand-off names the seat, team and goal by hash.

## Reports and the person

`report_prepare` and `report_forward` pass a finished report up to the
client through the BA. `messages` is the person's own channel: only the
person sets it. The client's sign-off is `publish-approve`, and only the
person runs it.

## A better idea (change proposals)

A seat that sees a better way than the approved one does not just build it.

1. `idea_raise` (the seat, with `goal`, `text` and, to size
   its spike, `estimate`): the idea gets a 6-hex id
   (`idea-…`) and goes to the team lead.
2. `idea_lead_decide` (the team lead): `forward` sends it to the BA,
   `decline` ends it with a note.
3. `idea_ba_decide` (the BA): `ideas_list` with the idea id returns the
   goal's vision notes and the sprint documents to check first. `basis`
   says what the decision rests on. `approve` adds a vision note to the
   goal, `decline` ends it, and `ask-client` (with `question`) asks the
   client.
4. The client answers with `/devops answer IDEA yes` or `no` (with a
   reason after it). Yes updates the vision the same way.

Each step refuses the wrong seat and the wrong order, and changes nothing
when it refuses.

## Client messages

A message from the client goes to the BA, never straight to a team.

1. `client_message` (Orchestration, with `text` and optionally `goal`):
   the message gets a 6-hex id (`msg-…`) and waits for the BA.
2. `client_message_step` (the BA) checks the sources in a fixed order:
   `docs` (the sprint documents), then `leads` (the team leads), then
   `client`. A source cannot be skipped. With `found` and `answer` the
   message is answered. `client` needs `question`.
3. The client answers with `/devops answer MESSAGE text`.

An answer writes a BA document and, when the message names a goal, a
vision note on it, so the same question is found in `docs` next time.
`client_messages` lists what the BA still works and what waits for the
client.

## Meetings

Meetings are not messages: they are scheduled by the rule table, and held by
the lead with `meeting_hold`. A meeting takes ticks and the clock waits on it
(see `scrum-meetings.md`). A circle back never replaces a meeting.

## Activity on the clock

Logging or finishing work, comments, threads and hand-offs mark a seat
active. A seat held on the clock for 3 ticks with no activity for as long
is listed for firing (see `scrum-meetings.md`, Idle seats).
