# Client requirements (verbatim from the person)

Query: Can we make verbs role-specific so that only certain roles can execute a specific DevOps command? Would that address the "Impersonate role-checked words" and other things currently concerned?

We could restrict the board json via the following logic.

A) The following people can edit the board:
1. People who are assigned the work item can edit the work item on the board. This being items like comments. BTW we should add a communication means like in PRs for work items. See if we can reuse concepts.
2. A team lead can edit the board to ensure work is distributed equally and to ensure sprints are closed. This being:
   a. Reassigning people to do the task if the item is delayed (time is over budget). Multiple people if needed.
   b. Communicate using the new comment system to other agents regarding progress; a team lead and assignee(s) can communicate with others for item checkin.
3. On work items a team lead can comment when needed to keep item afloat.
4. BA or QA can comment on work item for check ins to see progress. Team lead and/or assignees can respond to the BA / QA regarding progress (see A.2.b).

Assigned coder agents should log their hours on the assigned work to ensure their time is budgeted and deadlines are met.

On work items we should have statuses like triaged, closed, open, testing, in-development etc. to denote the progress of items. These help track the item as it progresses from research to qa to BA to human sign-off.

We should have a means in these work items particularly in bug/triage items where we denote what branch was the item found in, which commit it was found in, etc.

The orchestration will add or update two fields to the work item which will be fixed in "branch" (name branch) and a separate field for commit. This can share the same "Found in field" and we can say use a concerns branch in a set and concerns hash in a set. At most these two sets for concern items should have two things for the "fixed" and discovered. Overwrite as needed.

Orchestration will update the fixed hash and branch on these items.

To close an item, it needs a human sign-off which will be part of the organized orchestration proposal after the BA's second signature. If human is satisfied we can close.

Basic items, like bugs, with proof of evidence, don't need human auth to close items during the orchestra proposal if desired. Let's make it a setting, so all items need human auth for closure for usability. By default this rule will be set to "all items need human auth". Add levels to this and not simple binary basic and all.

Process: use this skill itself to improve itself. Begin research, coders, ... then my auth. Use the version of the skill you have locally that we are working on to improve.

# Context from earlier in the session (the same person)

- The publication chain is: orchestration, researcher, coder, reviewer, qa, security, ba, client; an LRU cache per sprint
  keyed by tree and role (scripts/devops-signatures.mjs, scripts/devops-lru.mjs). A denial removes the denying role and
  later ones. The client signs only through publish-approve.
- "BA's second signature": the person earlier said the BA signs twice; the chain now has one `ba` step. Treat "after the
  BA's second signature" as the point right after the `ba` step, before the client step, unless research finds that a
  second BA step is needed. Say what you decide.
- Known gap (reported to the person): words that check a caller trust a typed --as; person-only words are checked only
  by the hook. The person asked whether role-specific verbs would address this.
