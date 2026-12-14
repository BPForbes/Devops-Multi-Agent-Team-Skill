# The business dictionary

Read this file. Do not paste it into seat prompts.

Team lingo and the part of the MCP each phrase starts. Match on intent: a phrase that matches
nothing is fine. `dictionary_lookup` takes what was said and returns the matches, each with its
`tool`. The table is generated: `node scripts/devops-dictionary.mjs table`.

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
| alternative approach, pivot, better solution, scope creep | A change to the approved approach | A change proposal: the team lead, then the BA, then the client through the BA | - |
| sign-off, green light, approved | Change accepted | The signer records it; the BA updates the product vision | `goal_signoff` |
| client ask, stakeholder, customer says | Something from the human | Orchestration forwards it to the BA, who checks its records first | - |
| escalate | Raise to the next level | The team lead raises it to the BA; a reworked goal climbs research and circle-back first | `deadlock_raise` |
| hand off, pass the baton, handover, transition, onboarding | Move work or context to another seat | A hand-off to the other seat | `handoff_send` |
| timebox, budget, buffer, contingency, padding | Limit on, or room for, an item | A budget entry on the work row | `work_budget` |
| demo, show and tell | Show finished work | The sprint review | `meeting_hold` |
| lessons learned, postmortem, what went well | Look back at the sprint | The retro | `meeting_hold` |
| shipped, delivered | Item finished | Close the item; it appears in review | `goal_done` |
| standup, scrum, check-in | Daily team sync | The daily meeting (1 tick) | `meeting_hold` |
| grooming, backlog refinement, prioritize | Reorder and reevaluate the backlog | Refinement | `meeting_hold` |
| sprint planning, kickoff | Start of the sprint | Planning | `meeting_hold` |
| user story, epic, requirement | Something to build | A story, sized in refinement | `story_new` |
| acceptance criteria, definition of done | When an item counts as finished | The checks QA runs on the review-to-qa hand-off | `story_check` |
| action item, follow up, to-do | A task that came out of a meeting | A retro action, or a new item through the BA | - |
| take it offline, parking lot | Discuss it outside the meeting | A circle back after the meeting | `thread_open` |
| dependency, critical path | One item waits on another | A blocker at the daily; ordered in refinement | - |