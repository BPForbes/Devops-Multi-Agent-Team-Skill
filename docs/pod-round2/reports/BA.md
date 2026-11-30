# Report: BA as temporary Communicator (docs)

Built: references/work-items.md (new); board.md (Threads wording, new Identity section with the residual limit);
virtual-git.md (publication gate now lists the real CHAIN with one `ba`; notes the goal chain keeps `ba` and `ba_final`;
closure pointer; identity pointer); docs/orchestrator-design.md 16.13 item 2 (points stay the default, lead may set hours).
Found: virtual-git.md said the publication gate had `ba` and `ba_final`, but scripts/devops-signatures.mjs CHAIN has one `ba`.
Fixed in the doc. The goal chain (devops-scrum.mjs SIGNOFF_STEPS) does have both.
Not done: board.md "Who reads and changes what" table is not rewritten for the new words (they are not wired yet).
Contract: docs follow Addendum B exactly. If a coder renames a word, input field, status or level, work-items.md and
wiring/BA.md must change; tell me and I will update.
Checks: lint gate skips *.md (devops-lint.mjs DOC_PATHS exclude). Patch dry-run applied onto the original tree: see below.
Patch is diffed against the original working tree (includes the earlier --as fix), not against HEAD.
Open question: board.md still says a thread can be replied to by any seat; the comment role gate (D8) changes that for
comments, so board.md "Threads" now points to work-items.md. Check it matches W1's gate.

## Revision after review (round 2c)
Docs rewritten to the code and the rulings: work-items.md (status table = W1 statusOf; per-role comment kinds; structured checkin
and the 10000/500 limits; reassign needs a reason, `released` is an array, duplicates refused; hours/points caps, budget unit rule,
one overrun check-in; concerns ring of 20; closure level source, `ba_final` requirement, close refuses with "needs the person";
no word reopens a closed goal). board.md Identity: token proves "typed through the hook", Bash seal, advisory deny on .git/config,
.git/info/exclude, .devops/ and devops-skill/*.json (not the .md notes). virtual-git.md: gate ends with `publish-approve`; goal
chain's client step is push-ok. orchestrator-design.md 16.13 item 2 reworded once (points by default, hours per row by the lead).
README row shortened to the nine tool names plus a pointer; SKILL.md adds the promotion clause. Patches BA, BA2 refreshed
(dry-run applies onto the original tree). Not done: R5 hours text was folded into the Hours section; the Push JSON `docs` rows
(N4) are for the Coder handing off, listed here: board.md, virtual-git.md, orchestrator-design.md, README.md, SKILL.md,
work-items.md (new).

## Revision after the code authors' checks (round 2d)
reports/W1-docs.md does not exist; I used reports/W1c.md, W2.md, D4.md, S3.md, wiring/W2.md, D3.md, D4.md, S.md (sections 9, 10)
and P3.md, and reports/review-BA.md. Refreshed patches BA, BA2, BA3 (BA/BA2 dry-run onto the original tree; BA3 unchanged apart from
being re-diffed). Changes to the docs so each sentence matches the code:
- work-items.md: link to permissions.md added in Who may do what. `reassign` reason is OPTIONAL again (W1c: without one the recorded
  reason is `over budget` or `stalled`); this reverses the earlier review ruling that I had documented as required, and the MCP draft
  was changed back. A check-in refuses extra keys; comment text must be a string, control characters are stripped; a judge comments
  as a judge only while holding a judging row. Dashboard shows a Status column and an hours/budget table.
- Concerns: `found` is recorded when the lead files the bug issue; `fixed` by the hook at the person's push-ok (pushed branch, commit,
  tree); the ring keeps 20 entries `{at, by, kind, to, replaced}`.
- Closure rewritten: level read from local git config only; a policy close needs paths derived from git inside an allowlist (tests, docs/,
  root README*/CHANGELOG*.md), review, QA, clear Security from independent seats, `ba_final`, evidence hand-offs whose tree equals
  `concerns.fixed.tree`, fixed tree equal to the merge report's pushed tree, no risk/override/open bug; refuses "needs the person".
  Honest note: until hand-offs carry a `tree` field no policy close can succeed (W2 wiring NOTE). The merge report stays live.
  The table's `all-but-risky` row is now "any goal the checks allow" (sensitive paths are not allowlisted).
- Idle seats, exactly (work-items.md and board.md; SKILL.md shortened): seats known from team boards; leads never lent; no recorded
  team means no judging loan; lending only on orchestration's `loop-advance`, never `loop-sign`; at most 4 per advance; temporary loan,
  return to the previous role, no auto-promotion on a stint; promotion only on a seat's own stage work; never judging a goal it coded;
  a coder loan makes the seat an author of that goal for good.
- board.md Identity rewritten as residuals: same-user shell; token proves "typed through the hook"; the bound seat never proves the person
  (a seat bound as orchestration included); text Bash seal; the named advisory deny list (S section 9, not whole folders); forgeable QA and
  Security notes (named); the unverified host assumptions and the `/devops identity` check.
Not checked: whether permissions.md exists in the final tree (P3.patch generates it; link only). I did not read reports/S3.md's
table beyond the identity lines, nor run any test.
