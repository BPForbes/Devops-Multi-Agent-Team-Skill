# Wiring for stream S: help text for the new words (hooks/modes.ts)

Add these lines to the help block in hooks/modes.ts (near the `/devops advance` lines). They match Addendum B.

```
'/devops comment GOAL TEXT [--kind discussion|checkin|bug|repro|review]   comment on a goal (assignees, lead, BA, QA)',
'/devops hours WORK HOURS [--points N] [--note TEXT]   log your own hours on assigned work',
'/devops budget WORK AMOUNT [--unit points|hours]   set a row budget (lead or orchestration)',
'/devops reassign WORK AGENT... [--reason TEXT]   lead only; row over budget or goal stalled',
'/devops status GOAL   derived status: triaged, open, in-development, testing, qa, ba-review, human-signoff, closed',
'/devops concern GOAL found|fixed BRANCH COMMIT [--tree T]   orchestration only',
'/devops closure [LEVEL]   show the closure level; the person sets it: all, bugs-evidenced, basic-evidenced, all-but-risky',
'/devops close GOAL   orchestration proposes; closes only as the level allows or the person signed',
'/devops duty [--assign]   orchestration only: idle seats and temporary work',
```

Who may run each word: see skills/devops-multi-agent-team/references/work-items.md, "Who may do what".
Hook word sets: `closure` with a level is person-only; `concern`, `close`, `duty` are orchestration-only; the rest are
role-checked by devops-permissions.mjs. Docs tests: none (docs only); the acceptance tests in stream T cover the words.
