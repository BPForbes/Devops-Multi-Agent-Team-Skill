# W1-docs: the BA's docs checked against the code (comments, check-ins, hours, budget, reassign, status)

Read in wt/INT2: references/work-items.md, board.md (Threads, Threads and unread messages, Identity), README.md row 190,
SKILL.md "Work items, check-ins and closure", and the MCP schemas for `work_*`. Compared with scripts/devops-board.mjs,
devops-budget.mjs, devops-scrum.mjs (`commentOn`, `logHours`), devops-status.mjs. Concerns, closure and duty are not mine and
were not checked. Everything not listed below is correct (kinds table, caps 10000/500/24/1000/100000/500, check-in
vocabulary, status table, who runs `hours` and `budget`, derived over budget, "no budget means never over").

## work-items.md

1. Line 22, `reassign` row. WRONG: `reason` is optional (Addendum B). Replace the row with:
   `| `reassign` | `work`, `agents`, `reason?` | the lead of the work's team, only when the row is assigned or accepted and over budget, or its goal is stalled |`

2. Line 38, status. Precise but incomplete. Replace with:
   `| `backlog`, `ready` | `open`; `triaged` when the goal has `kind: bug` and is in `backlog` (a bug goal in `ready` is `open`) |`

3. Lines 42 and 45. Add after line 46: "`status` of a goal whose state the board does not know is refused (`unknown state`),
   and `done` shows `human-signoff` only while the merge report is `to_person`; a report the client denied shows
   `ba-review` again. `status` without a goal is the old autopilot draft view." (The word `status` serves both.)

4. Lines 52-62, kinds table. Add a sentence after line 62: "The role is the one the permission guard returns:
   QA, reviewer and security hold their role only with a judging work row on the goal and a passing duty check
   (`mayJudge`); a seat with only an open coding row writes as an assignee. The person (`client`) and orchestration
   speak under their own names; the message's `role` is `client` or `orch`."

5. Line 64, "A reply uses the thread's kind." Replace with: "A reply uses the thread's kind unless it names another
   kind the role may write. A message of kind `checkin`, a reply in a check-in thread included, carries the body
   below; to answer a check-in in plain words, reply with `kind: discussion`."

6. Lines 64-67, check-in body. Replace the second sentence onward with: "A `checkin` carries `{ status, needs,
   summary }` and nothing else (extra keys are refused): `status` is `ok`, `blocked`, `failed` or `done`; `needs` is
   `none`, `seat`, `manager`, `orchestrator` or `human`; `summary` is required, and the text defaults to it. Text must
   be a string of at most 10000 characters; control characters other than newline and tab are removed, and the thread
   title is one line of at most 60 characters. A comment opens a thread that reaches the team lead, the BA and the
   goal's open assignees (it shows as unread for them, not for its author)."

7. Line 73-75, budget. Add: "A row's unit is its budget's unit; the budget's unit cannot be changed while the log
   holds entries in the other unit."

8. Lines 77-79, log entry. Replace with: "A log entry carries exactly one of `hours` (above 0, at most 24) or `points`
   (above 0, at most 1000), each with at most two decimals, and a note that is a string of at most 500 characters (a
   longer note is refused). The log is append-only, holds at most 500 entries per row, and a seat logs only its own
   assigned or accepted work."

9. Lines 81-82. WRONG (this is the old behavior). Replace both sentences with: "A row counts in one unit: its
   budget's, or with no budget the unit of its first log entry. An entry in the other unit is refused ("counts in
   hours; log hours"), so an overrun cannot be skipped by logging in the wrong unit. `logged` is the exact sum in
   that unit (integer hundredths; 0.1 + 0.2 is 0.3), and `0` with `unit: null` before any entry. Over budget is
   derived: strictly more than the budget on a row that is still assigned or accepted; a row with no budget, or one
   that is finished, released or held, is never over budget."

10. Line 83. Replace with: "When a log entry leaves an open row over budget and the row has no open check-in
    thread, Orchestration opens one on the goal, pinned to that work row, with `needs: manager` and the summary
    `over budget: <seat> logged <n> <unit> of <budget>`; it reaches the lead, the BA and the assignees. Only the seat
    that opened a thread resolves it (`resolveThread`), so this thread is resolved by Orchestration, not by the lead;
    until it is, further overruns on that row open nothing. A derived list of over-budget rows for the lead is
    `budgetPings`."

11. Lines 85-89, reassign. Replace the paragraph with: "`reassign` needs the work row to be assigned or accepted and
    over budget, or its goal stalled; `reason` is optional (it defaults to `over budget` or `stalled`). `agents` is the
    full set that holds the row afterwards: the current seat is released unless it is listed, each other seat gets a
    new row on the same goal, job and team, with no budget and an empty log. `released` is the list of released work
    ids (empty when the seat keeps the row); `assigned` the new ids. A seat listed twice, a list that is not agent
    hashes, a held or finished row, and a newcomer already at the open-work limit (3) are refused (nothing changes;
    the row is not held). A judging row (reviewer, qa, security) goes only to a seat the duty check allows
    (`mayJudge`); any other row is refused to a seat that already judged the goal; a seat that takes a coding row
    becomes an author of the goal. The previous assignee's hours stay on its row."

## board.md

12. Lines 88-89 ("A thread's participants are its opener and the authors of the goal, plus anyone who replies").
    Replace with: "A thread's participants are its opener and the authors of the goal, plus anyone who replies; a thread
    opened through `comment` also adds the goal's lead, its BA and its open assignees."

13. Lines 118-119 ("Only the seat that opened a thread resolves it"). Correct as a rule of `resolveThread`. Add: "A
    thread Orchestration opened (an overrun check-in) is resolved by Orchestration."

14. Line 113-120 (`thread_open`, `thread_reply` strict). Add: "`thread_open` and `thread_reply` accept only seat
    hashes as the speaker and set no role; the comment gate (`comment`, `work_comment`) is the path that stamps a role
    and lets orchestration or the person speak."

## README.md and SKILL.md
15. README line 190 lists `work_comment ... goal_status`: matches the MCP names. No claim to correct. SKILL.md lines
    321-326: no claim about comments, hours or statuses beyond the pointer; nothing to correct.

## MCP schemas (mcp/server.mjs, Orchestrator; found while checking, not docs)
- `work_reassign` (line ~2394) lists `reason` in `required`; the contract and the code make it optional: remove it from
  `required`.
- `work_comment` (line ~2335) has `required: ['text']`; a check-in carries its own `summary` and the text defaults to it,
  and a reply on a `thread` needs no `goal`. Make `text` optional (the code refuses an empty comment with no check-in).
- `work_hours` schema lets a call carry both `hours` and `points`; the code refuses both in one entry. Add
  `oneOf` or document it in the description.

## Code defect found while writing this (fixed in wt/W1, patches/W1.patch refreshed)
- The `logHours` doc comment said a new overrun check-in opens "after the lead resolves" the old one; only the opener
  (Orchestration) can resolve. Comment corrected. Open question for the person: should the lead be allowed to resolve
  the overrun check-in? Today nobody but Orchestration can, so after the first overrun on a row no further check-in is
  opened for that row until Orchestration resolves it.
