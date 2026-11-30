# R -> D: rules for idle seats and temporary roles (D10)

Sources read: role-identity.md (registry, "Independence"), department-pods.md ("Seat rotation", "No independent agent
left", "Multiple teams"), scripts/devops-board.mjs, devops-signatures.mjs, devops-ids.mjs, devops-assign.mjs.
Cite as file:function. UNVERIFIED = not read.

## 1. What exists (extend, do not copy)

- Role record: `board.seatRoles[agent] = { primary, current, history[], doing, since }`
  (devops-board.mjs:setSeatRole, roleView). `primary` = first job ever given; `current` = job now;
  `history` rows `{from, to, goal, at}` are written ONLY by `completeWork` (promotion along `NEXT_JOB`:
  researcher->coder->reviewer->qa->security; other jobs stay). There is no `temporary` field and no "idle" value
  stored: a seat with no open work just has `doing: null` (completeWork sets it) and `workInbox(board, agent)` empty.
- Idle = `workInbox(board, agent).length === 0` (devops-board.mjs:workInbox) for a seat in `seatRoles`. The
  registry's `current_job: 'idle'` (devops-ids.mjs:freeAgents) is the doc-level twin; the board has no registry
  rows. Do not add a second idle test: `dutyView` derives idle from `workInbox`, never stores it.
- Assignment: `assignWork(board,{goal,job,agent,team,description,by,at,mint})` (board.mjs). It holds work past
  `OPEN_WORK_LIMIT` (3) as `held` (BA decides: scrum.mjs:decideHeldWork) and refuses a JUDGING job
  (`reviewer|qa|security`) only when `team` is in `goal.authors` (a TEAM check). It does NOT check the agent hash,
  `goal.author_agents`, the handle, or the seat's earlier teams. That check is weaker than the project rule.
- Independence rule (role-identity.md "Independence"; devops-ids.mjs:independenceOk): a judge is refused if its
  agent hash is an author, its handle equals an author's, or ANY team it ever joined equals ANY authoring team.
  The union of authors is cumulative over the item's whole history, and a seat that fixes a finding becomes an
  author and its earlier approval is void. `independenceOk` fails closed on missing team data.
- `holdsRole(board, by, role)` (devops-signatures.mjs:34) returns true if the seat was ever given that job, or its
  `primary` OR `current` is that role. So a seat whose primary is `reviewer` still "holds reviewer" while it works
  as a temporary coder. Any new rule must not let this widen what a temporary seat may sign.

## 2. Vocabulary and the record to add

Add ONE field to the seat role record (board.mjs:setSeatRole patch), nothing else:
`temporary: null | { job, goal, work, from, at }`.
- `primary`: unchanged, the first job. `current`: the job the seat acts in now (= `temporary.job` while temporary).
- `temporary.from` = the `current` before the loan (the role to return to). `temporary.work` = the assignment id.
- A loan is one open assignment row; the row is the source of truth for "doing what". The field only remembers
  where to return. At most ONE temporary loan per seat (a second request is refused).
- Keep `history` as the audit trail: append `{from, to, goal, at, temporary: true}` on loan and on return.
  `dutyView` must read the same `seatRoles` through `roleView` (extend it with `temporary`), not a new reader.
- Teams: when the loan is to another team's goal, also APPEND that team to the seat's team history (the registry
  rule: "Moving an agent to another pod adds the new team hash; it never drops an old one"). The board has no
  `teams` field on seatRoles yet; add `teams: []` to the same record (UNVERIFIED who else needs it; the
  Orchestrator's seat-registry.md is the doc twin). Independence needs this set.

## 3. Who may be lent to what (in order; refuse at the first failure, say why)

1. Only orchestration runs duty (decisions.md word `duty`, Addendum B). Seats never self-assign.
2. The seat is in `seatRoles`, has an empty `workInbox`, and holds no `held` row waiting for the BA.
3. Target job is one of `JOBS` (devops-ids.mjs:isJob) and the goal exists, is not `done`/closed.
4. Independence, checked with `independenceOk` over the CUMULATIVE authors of the goal (`goal.author_agents`,
   `goal.authors`, plus each author's handle and teams) against the seat's agent, handle and ALL teams in its
   history INCLUDING the team of the goal it is being lent to:
   - judging targets (`reviewer`, `qa`, `security`): must pass, else refuse. This is the hard rule. A seat that
     coded, fixed, merged or resolved a conflict on goal G is an author of G forever and never judges G.
   - producing targets (`researcher`, `coder`): allowed on a goal the seat did not judge. A seat that already
     judged G (reviewed, QA'd, security-cleared) must not then CODE on G: it would invalidate its own verdict and
     it becomes an author of the work it judged. Refuse unless the Orchestrator voids that verdict first and
     records it.
5. Anti-chain rule (QA that codes a goal cannot review it): when a seat is lent as coder on G, add it to
   `goal.author_agents` and its team to `goal.authors` AT ASSIGNMENT, not at the first handoff (today
   `sendHandoff` adds authors only on `coder-to-review`/`research-to-coder`, board.mjs:270). Otherwise a loan to
   code can be followed by a loan to judge before any handoff exists.
6. Brief first: a seat lent to `coder` joins only an item whose research brief exists (department-pods.md).
7. Department fit: prefer a seat whose `primary` equals the needed job (devops-ids.mjs:freeAgents `initial`), else
   the seat nearest on the chain, else any idle seat; ties by lowest agent hash (assign.mjs:pickSeat's tie rule).
8. Capacity: a loan counts toward `OPEN_WORK_LIMIT`; do not bypass `held`. Max three seats per function per item
   (department-pods.md); independence outranks it only by minting a NEW seat (never by weakening a check).
9. QA/Security/Reviewer need three different agent hashes and teams different from every author (department-pods.md).
   A loan must keep that: refuse if it would leave one seat holding two of the three judge jobs on one goal.

## 4. Return and promotion

- Loan ends when the assignment row is `done` (completeWork), `released` (releaseWork) or `carried`
  (carryOpenWork). `dutyView` / the duty word closes the loan then; do it in the same board change, not later.
- On `done`: promote along `NEXT_JOB` ONLY if the promotion target passes section 3 for the goal it just worked on.
  Today `completeWork` promotes unconditionally (coder -> reviewer on the SAME goal). D must make the promotion
  step run the independence check: a coder who finished G is NOT promoted to `reviewer` for G; its `current`
  becomes the next role for OTHER goals, with `doing: null`. The simplest correct rule: promotion changes the
  seat's role for future work only, and `authorize`-style checks at `assignWork` decide each goal.
- On `released`/`carried` (work not finished): return to `temporary.from`, no promotion, clear `temporary`.
- Return target = `temporary.from`; if that role has no work either, the seat is idle again and may be lent again.
- Order on the chain is one way: researcher -> coder -> reviewer -> qa -> security. Security is the end: a security
  seat that finishes returns to `security` (idle) or is lent sideways, never "promoted" past it. A seat is never
  moved backwards by promotion; going back is only a return from a loan.

## 5. Must never happen (each needs a test, "refused" asserted by message)

1. A seat judging (reviewer/qa/security signing, handoff verdict, `signChain`) a goal it authored, fixed, merged or
   resolved, in any job, by agent hash, handle or any team in its history.
2. A seat holding two judging roles on one goal; or judging and coding the same goal at the same time.
3. A loan that bypasses `held` / `OPEN_WORK_LIMIT`, or a second concurrent loan for one seat.
4. Promotion into a judging role for the goal just authored (the `completeWork` NEXT_JOB gap above).
5. `holdsRole` granting a signature because `primary` matches while the seat is lent to another job; for the
   publication chain D must not make it easier to hold a role. Report to P: `holdsRole` should require the
   temporary-aware `current`, not `primary`, for roles that judge (stream P owns that file's call sites).
6. A seat setting its own loan, or any caller other than orchestration running `duty` (fail closed on unbound).
7. Dropping a team from a seat's team history; reusing an agent hash or a handle under a second hash.
8. The independence data missing (no teams recorded): refuse, do not guess (`independenceOk` fails closed).
9. Storing `idle` or a derived "free" flag; storing a loan without an assignment row behind it.
10. A second function that decides "idle" or "independent": reuse `workInbox` and `independenceOk`. `independenceOk`
    wants `{agent, handle, team, teams}`; D builds that record from `seatRoles` + `goal.author_agents`, once.

## 6. Open questions for the Orchestrator
- The board has no seat handle or team list; confirm `seatRoles` gains `handle` and `teams` (D1 field proposal above).
- Where the "do not judge what you coded" check lives: recommend ONE function in devops-duty.mjs (`mayJudge`) that
  P's `authorize` and `assignWork` both call, so three separate author checks do not coexist (today: board.mjs
  `assertIndependent`, `assignWork`'s inline check, `devops-ids.mjs:independenceOk`).
