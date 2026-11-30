# Review of the BA docs (patches/BA.patch 176 lines, BA2.patch 35 lines), reviewer seat R

Question asked: do the docs match the CODE (P, W1, W2, D, S as patched) and the rulings (released is an array; duplicates refused; backlog is
triaged only for a bug goal; role-restricted comment kinds stay; checkin has {status, needs, summary}; comment text up to 10000, note up to 500;
orchestration may open and reply to threads; token limit documented in board.md; advisory deny on writes to .git/config, devops-skill/, .devops/)?
Line numbers are patch-file lines (`cat -n`). I compared with W1.patch (statusOf, commentOn, board functions), P.patch (VERBS), S.patch, W2.patch.
No dependence on the orphan cluster; a new doc file (work-items.md) is allowed as a new system, name it in the Push JSON `docs` `new`.

## Blockers (the doc says something the code does not do)

B1 BA.patch:118-127 Status table. It describes states someone MOVES a goal through ("Moved by", "Proof": "QA PASS and Security CLEAR", "the BA signs
   against the objective") while line 115 says nothing is stored. The derived mapping in the code (W1 `statusOf`, status.mjs) is:
   backlog or ready -> open (backlog -> triaged only for a bug goal or an open triage hand-off with no open work); in_progress -> in-development;
   review -> testing; qa and security -> qa; done -> ba-review until the merge report reaches the person, then human-signoff; closed = stored
   `closed` record or the client's sign-off; blocked shows the status it left. The doc's rows are wrong: `qa` does not mean "QA and Security
   signed off" (it means the goal is in the qa or security state), `testing` is only the `review` state, `triaged` is not "ranked, owner named".
   Replace the table with the mapping (one row per goal state) and drop "Moved by" and "Proof".
B2 BA.patch:176 "The person can see and reopen every policy close." No word reopens a closed goal: `goalVerdict` refuses ("was signed by the client;
   open a new goal instead") and W2/Addendum B have no `reopen`. Remove the claim or name the word that exists (a `merge-deny` by the client or BA on
   a not-yet-closed goal reopens it; a closed goal does not). T's S25 "policy-closed list and reopen" expects a list; cite where the code has it.
B3 BA.patch:98-108 and 100 Who may run `comment`: omits orchestration and the person, who the ruling allows (and W1 permits). Also missing the
   per-role kind limits that the ruling keeps (W1 `ROLE_KINDS`: assignee discussion/checkin/bug/repro; lead all; BA discussion/checkin; qa
   discussion/checkin/bug/repro; reviewer discussion/review/repro; security discussion/review; orchestration discussion/checkin). Add both.
B4 BA.patch:131-138 Comments: no structured check-in body, no size limits. Ruling: a `checkin` carries `{status, needs, summary}` (status in
   ok|blocked|failed|done, needs in none|seat|manager|orchestrator|human, summary required: devops-meetings.mjs checkCheckIn); text up to 10000
   characters, `hours`/`points` note up to 500. State them. Also say a reply uses the thread's kind.

## Requested changes

R1 BA.patch:23-37 board.md "Identity": says a role-checked word refuses an unbound caller "unless the person typed `--as` with the person token". The
   code (P `actorOf`) makes `person: true` the client; it does not accept `--as` from the unbound caller. Say what S builds: the hook issues a token
   per person word, appends `--person-token`, drops a typed `--as`, `--dest` and token from anyone else; the script spends the token once within 60 s.
   Missing, as the ruling requires: the token limit (it proves "typed through the hook", not "is the person"; argv is readable by the same user;
   `issue` can be run by any process of that user), the Bash seal (a bound seat may not run the orchestrator, chain or token scripts directly or write
   `git config devops.*`: text rule, friction), and the new advisory deny on Write/Edit/NotebookEdit/Bash redirects to `.git/config`, `devops-skill/`,
   `.devops/`. The "Residual limit" paragraph (23-34) is right; extend it with those three facts, in one place.
R2 BA.patch:98-108 table: `reassign` input lists `reason?` optional, but W1 refuses a reassignment with no reason; result shape unstated. Write `reason`
   (required), and the result: `released` is an array of work ids, `assigned` the new work ids (some may be held at the open-work limit); duplicate
   agents are refused. Add `status` also takes no caller (anyone), `closure` level setting needs the token.
R3 BA.patch:47-58 virtual-git.md Publication gate: now lists the signature order correctly (it matches `CHAIN` in devops-signatures.mjs), but still
   says "then the person's `/devops push-ok` on the tree". The client's chain signature is `/devops publish-approve` (WORDS `publish-approve`,
   PERSON word); push-ok is the push grant. No doc under skills/, README.md or docs/ mentions `publish-approve` at all. Name it. Also the line is 130+
   columns now ("...the default is that the person closes it. `/devops publish-sign STEP`"); rewrap.
R4 BA.patch:71-76 orchestrator-design.md keeps "There are no hours." directly above "A row's budget may be set in hours": self-contradiction. Edit the
   sentence ("Capacity and estimates are in points; a row's budget may be set in hours...") rather than append.
R5 BA.patch:140-151 Hours: add what the code enforces: `hours` > 0 and <= 24 per entry, points > 0 (no cap yet: say if a cap is set), log is append-only on the
   assignment row, over budget is judged only in the budget's unit (hours logged against a points budget do not count), exceeding the budget opens ONE
   check-in thread to the lead per work row, and the money rounding rule if W1 adopts one (floats: R-W1 B2).
R6 BA.patch:159-176 Closure: say where the level is read (git config `devops.closure`; missing or unknown reads as `all`), who may write it (the person
   with the token), the advisory deny for seats, and that policy never skips the Done chain's `ba`/`ba_final` sign-offs (W2 `close` requires the
   `ba_final` step unless the client signed). State what `close` returns when it does not close (`closed:false`, with the reason) since callers act on it.
R7 BA.patch:153-157 concerns: `{branch, commit, tree}` per key; say `commit` is a full hex id as W2 validates, `tree` optional, branch names are checked as git
   refs, and that the bounded log keeps the last N overwrites (give N from W2).
R8 BA.patch:110-111 "BA and QA read everything and comment. They do not change hours, budget, assignees or ..." : QA may also file `bug`/`repro` comments; fine,
   but "read everything" is not a code fact (no read gate exists; `status`, `closure` show are open, others are writes). Say "anyone may read status and the closure
   level" instead.
R9 BA2.patch:7 README row: ends "Each word has a fixed list of who may run it" good; it lists `duty` among the words but gives no description of duty
   (idle seats, temporary work). Add four words. It also says "only you can relax it" (true only once S enforces the token and the config deny; tie it to board.md Identity).
R10 BA2.patch:17-31 SKILL.md: the paragraph on idle seats says "A seat never judges work it authored, temporary roles included." That matches D/P (`mayJudge`,
   `temporary`), but "promoted along researcher, coder, reviewer, QA, security" omits that promotion for the goal just worked on does not put the author in a judging role
   for that goal (R-duty-rules 4). Add the clause.

## Nits

N1 work-items.md is 94 lines; the Status, Hours and Closure text partly repeats the README and SKILL.md paragraphs (BA2.patch:7, 17-31). One place per fact: keep detail in
   work-items.md and shorten the README cell to a pointer plus the word list (docs rule 6b/6c).
N2 BA.patch:85 "Read this file. Do not paste it into agent prompts." is an instruction to agents, not documentation; delete (comment-standards: no prompt/agent mentions).
N3 BA.patch:3-15 the thread paragraph: fine. Keep `devops://threads/<goal>` (exists).
N4 Add the Push JSON `docs` rows: board.md (Identity, Threads), virtual-git.md (gate), orchestrator-design.md (hours), README.md, SKILL.md, work-items.md `new`.

## Verdict
Request-changes: B1-B4 describe behaviour the code does not have or omit the rulings. After fixing, re-check against the final P/W1/W2 patches.
