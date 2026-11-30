# BA-coverage: stories S1..S26 against stream T's acceptance tests

Looked at: wt/T/scripts at the time (files present: devops-acceptance-fixture.mjs, -comments, -hours, -closure, -duty
.test.mjs; T's patch not yet in patches/). Missing when I looked: any identity/permissions test (devops-token, hook guard,
`--as` with the person token), and any test file for devops-status as such (status tests live inside the comments file).
I read test names in full and the bodies of the ones marked CHECK. Not run (red until the coders land).
File short names: C = devops-acceptance-comments, H = -hours, K = -closure, D = -duty.

| Story | Test that covers it | Verdict |
|---|---|---|
| S1 assignee edits own item, refused elsewhere | H "only the assignee of that work logs hours"; C "an assignee of one goal cannot comment on a goal it is not assigned to" | covered (comment + hours; no test that an assignee is refused budget/reassign/concern, only the lead/orchestration side in H "the lead or orchestration sets a budget; nobody else does") |
| S2 lead reassigns, others refused | H "the lead reassigns over-budget work to several seats, and the old seat is out"; H "only the lead of the work team reassigns" | covered. Gap: no assertion the reassignment records who/when/why (reason is passed, never read back) |
| S3 BA/QA comment only, cannot change hours/status/assignees/found-fixed | C "assignees, the lead, the BA and QA may comment" covers the allow side. K "nobody but orchestration writes found-in or fixed-in" (loop over who) and H budget/reassign tests cover refusals | partly covered. No test that BA or QA is refused `hours`, `budget`, `reassign` explicitly; H 44 only names the outsider/non-assignee |
| S4 impersonation closed (bound seat cannot `--as`; unbound `--as` logged "spoken for by the person") | D "the command line refuses a seat that names another seat with --as" ; D "a spoofed caller input file field is not trusted" | bound-seat half covered. WRONG/MISSING: no test that unbound `--as` needs the person token (Addendum A) and none that it is logged |
| S5 role verbs: refused and logged, one table | C "an outsider, another lead and an unbound caller cannot comment"; H/K refusals | refusal covered. NO test that the refusal is LOGGED, and none that hook/script/MCP read ONE table |
| S6 person-only words enforced in the script, not only the hook | K "only the person sets the level; a seat or orchestration cannot" | CHECK: it calls the word with caller `undefined` and succeeds, so it treats "unbound" as the person WITHOUT a token. Addendum A says an unbound caller needs the person token. The test checks the wrong thing for D9: it should assert unbound-without-token is refused for role-checked verbs, and person-only words need the token. Also no test of the hook (stream S owns it) |
| S7 comment shows author, role, time, item; unread for others | C "the server stamps the role; a role in the input is ignored"; C "a comment carries a kind..." | partly. No test that others see it as unread (`unreadThreads`) and none for author/time |
| S8 check-in ask and answer; unanswered ask surfaces at Daily Scrum | C "the lead and the assignee answer the BA in the same thread" | WRONG: it asserts `answer.thread` is truthy and that both texts exist somewhere in `threads`; it never asserts ask and answer are on the SAME thread, nor "answered" marking. Surfacing at the Daily Scrum has NO test |
| S9 lead nudge notifies assignees | none | NO TEST (unread/notification of assignees) |
| S10 comment changes nothing else | C "a comment changes nothing but the threads" | covered |
| S11 log hours (own only, appended, corrections not silent) | H "the assignee logs hours and sees the total"; "only the assignee..."; "bad hours are refused"; "the largest entry is 24 hours and the total only grows"; D "two writers at once... lose no hours" | covered. Append-only/no-edit is only indirectly tested ("total only grows") |
| S12 over budget derived and the lead is told | H "over budget means strictly more than the budget"; H points test | derived covered. "lead is told" NO TEST |
| S13 reassign on delay: old hours stay, new assignee starts own log | H reassign tests | PARTLY: old seat blocked from logging; no assertion that the old row's hours remain and the new rows start empty |
| S14 no budget means no over-budget | none found by name (H first test sets a budget) | NO TEST (CHECK by grep: no `budget` unset case) |
| S15 status moves role-gated with proof | C status tests (open to everyone, moves with the goal) | status is derived (D5), so move gating is the existing handoff/sign-off tests, not T. NO test for "who moves it" per the glossary; acceptable only if we accept derived status |
| S16 refused move explained and recorded | `refuses(..., /regex/)` in a few tests (H budget|stalled, K closed) | partly: reasons asserted in two places, recording of refusals NO TEST |
| S17 status trail kept | none | NO TEST (and D5 stores no trail; story may be dropped; ask the person) |
| S18 found-in recorded for bug/triage | K "orchestration records found-in and fixed-in under named keys" | covered |
| S19 fixed-in recorded | same | covered |
| S20 only orchestration writes; overwrite keeps log | K "nobody but orchestration writes...", "a second write overwrites... ring log keeps the old value", "only two keys exist" | covered. Ring bound (cap) not tested |
| S21 bug closing with no fixed commit refused | K "a bug without evidence, or a feature, still waits for the person" | WRONG THING: it tests evidence, not fixed-in. D3/D4 evidence includes "a fixed-in tree", but no test that a bug close without `concerns.fixed` is refused at a level that needs it |
| S22 default: only the person closes | K "closure level defaults to all"; "at level all a goal is never closed by policy" | covered |
| S23 level setting: auto-close in the proposal, and says so | K bugs-evidenced / basic-evidenced / all-but-risky tests | covered ("records why"). "says so in the proposal" NO TEST |
| S24 proof check: missing or stale (tree changed) waits | K "a bug without evidence... waits" | missing proof covered; STALE proof (tree changed after evidence) NO TEST |
| S25 person can veto, reopen, list auto-closed goals | none | NO TEST (reopen and the "closed without you" list). Note: person can reopen is existing merge-deny; list is new |
| S26 level change is person-only, logged, applies to later items | K "only the person sets the level"; "an unknown level is refused" | person-only covered (but see S6 caveat). "logged" and "only items closing afterwards" NO TEST |

Extra tests T wrote that match no story (fine, they match D9/D10/D4): D duty tests (idle, temporary role kept, return or
promotion, orchestration-only, open-work limit 3), K "auto-close grants no push and skips no security sign-off",
K "a goal that is not done cannot be closed", D "a status read leaves the goal untouched".

## Missing, to pass to the QA seat
1. Identity: tests for the person token (Addendum A): unbound caller refused on a role-checked verb; unbound with a valid
   token accepted and recorded; person-only word refused without the token. K line 89 currently lets an unbound caller set the
   level with no token, which contradicts Addendum A and D9; fix the test or the addendum (decide which).
2. S8: assert ask and answer share one thread id, and the unanswered check-in list for the Daily Scrum.
3. S9, S12: notifications (unread for assignees; lead told on over budget).
4. S13: old row's hours remain after reassign; new rows start empty. S14: no budget means over is false.
5. S21: bug close needs `concerns.fixed` (not just evidence).
6. S24: stale evidence (tree changed) waits for the person.
7. S25: list of policy-closed goals and reopening one. S26: level change logged and applies only forward.
8. S3: BA and QA refused hours, budget, reassign, concern (explicit).
9. S5: refusals are logged. S17: drop or add (derived status keeps no trail).
10. Add backward-compatibility tests (see BA-compat.md): an old board JSON (no budget/log/concerns/closed/kind) through
    readBoard and every new word; a goal client-signed before the change reads as `closed`.
