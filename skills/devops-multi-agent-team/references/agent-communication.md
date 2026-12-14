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
exchange; the schedule does not change and no ticks are spent. The
orchestrator does not yet route circle backs; the asking seat names the
recipient.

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

## Meetings

Meetings are not messages: they are scheduled by the rule table, and held by
the lead with `meeting_hold`. A meeting takes ticks and the clock waits on it
(see `scrum-meetings.md`). A circle back never replaces a meeting.

## Activity on the clock

Logging or finishing work, comments, threads and hand-offs mark a seat
active. A seat held on the clock for 3 ticks with no activity for as long
is listed for firing (see `scrum-meetings.md`, Idle seats).
