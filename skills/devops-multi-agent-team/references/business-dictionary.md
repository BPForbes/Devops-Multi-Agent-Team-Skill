# The business dictionary

Read this file. Do not paste it into seat prompts.

Team lingo and the part of the MCP each phrase starts. Match on intent: a phrase that matches
nothing is fine. `dictionary_lookup` takes what was said and returns the matches, each with its
`tool`. Pass `team` to read the phrase in that team's allocation, the goals it builds and
the goals it judges: a goal, work item or seat outside it starts no tool. The table is generated:
`node scripts/devops-dictionary.mjs table`.

After the rework limit (3 sends back by default), "circle back", "quick research" and "escalate"
are the three rungs of the ladder in [deadlock.md](deadlock.md).

| Phrase (any of) | Means | Starts | Tool |
| --- | --- | --- | --- |
| circle back, loop in, sync with, touch base | Peer consult on an item, zero ticks | Open a thread with the other seats; after the rework limit it is the circle-back rung (rework_escalate) | `thread_open` |
| quick research, look into, spike | Short look-up before a decision | After the rework limit, the research rung; the result goes to the BA | `rework_escalate` |
| feedback, second pair of eyes, sanity check | Ask a seat for review | A review thread to the Reviewer, Security or QA seat by topic | `thread_open` |
| blocker, stuck, waiting on | Something stops progress | Noted now and raised at the next daily (1 tick); removed without mention if it clears first | `blocker_note` |
| need a package, install a package, add a library, missing tool | The work needs a package or tool that is not installed | Security scans it, the team lead confirms the need, then it is installed in the background; work on something else meanwhile | `package_request` |
| status update, heads up | Short progress note | A check-in comment on the goal, read at the next daily | `work_comment` |
| park it, backlog it, defer | Not now | The item goes to refinement | - |
| alternative approach, pivot, better solution, scope creep | A change to the approved approach | A change proposal: the team lead, then the BA, then the client through the BA | `idea_raise` |
| sign-off, green light, approved | Change accepted | The signer records it; the BA updates the product vision | `goal_signoff` |
| client ask, stakeholder, customer says | Something from the human | Orchestration forwards it to the BA, who checks its records first | `client_message` |
| escalate | Raise to the next level | The team lead raises it to the BA; a reworked goal climbs research and circle-back first | `deadlock_raise` |
| hand off, pass the baton, handover, transition, onboarding | Move work or context to another seat | A hand-off to the other seat | `handoff_send` |
| timebox, budget | Limit on an item | A budget entry on the work row | `work_budget` |
| buffer, contingency, padding | Room for the unexpected | A budget set at the PERT confidence level | `budget_suggest` |
| capacity, bandwidth | How much the team can take | The capacity meeting, before planning | `meeting_brief` |
| estimate, sizing, ETA | How long an item takes | A PERT estimate from the low, likely and high of the item | `budget_suggest` |
| risk, confidence | The chance the item fits its budget | The confidence of the PERT estimate | `budget_suggest` |
| optimistic, most likely, pessimistic | The three estimates | The low, likely and high of the PERT estimate | `work_budget` |
| demo, show and tell | Show finished work | The sprint review | `meeting_hold` |
| lessons learned, postmortem, what went well | Look back at the sprint | The retro | `meeting_hold` |
| done, shipped, delivered | Item finished | Close the item; it appears in review | `goal_done` |
| standup, scrum, check-in | Daily team sync | The daily meeting (1 tick) | `meeting_hold` |
| grooming, backlog refinement, prioritize | Reorder and reevaluate the backlog | Refinement | `meeting_hold` |
| sprint planning, kickoff | Start of the sprint | Planning | `meeting_hold` |
| user story, epic, requirement, feature | Something to build | A story on the board, sized in refinement | `board_story_enter` |
| sprint goal, objective | What the sprint is for | The sprint goal in the planning record | - |
| acceptance criteria, definition of done | When an item counts as finished | QA checks each criterion of the story before review | `board_story_criterion` |
| action item, follow up, to-do | A task that came out of a meeting | A retro action, or a new item through the BA | - |
| take it offline, parking lot | Discuss it outside the meeting | A circle back after the meeting | `thread_open` |
| dependency, critical path | One item waits on another | A blocker at the daily; ordered in refinement | - |
| milestone, deadline, due date | A fixed point in the sprint | The day and tick on the schedule | `schedule_status` |
| velocity, burndown, throughput | How much the team finishes | Capacity: the velocity of the last 3 sprints | `meeting_brief` |
| code review, peer review, PR | Another seat reads the change | A review thread | `thread_open` |
| subject matter expert, SME | Someone who knows the topic | A circle back with `needs`: Orchestration routes it by job | `thread_open` |
| root cause, RCA, bottleneck | Why something went wrong | The bottlenecks of the retro | - |
| security concern, vulnerability, compliance | A possible security issue | A circle back routed to the Security seat (`needs: security`) | `thread_open` |
| regression, smoke test, UAT | Check that nothing broke | The hand-off to QA | `handoff_send` |
| out of scope, scope change | Outside the agreed work | A change proposal: the team lead, then the BA, then the client through the BA | `idea_raise` |
| release, go-live, ship it | Put it in production | Nothing: a phrase never starts a push; only the person authorizes one | - |
