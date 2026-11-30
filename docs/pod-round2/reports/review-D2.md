# Review of D2 (patches/D2.patch: dashboard seat section + devops-dashboard.test.mjs), reviewer seat R

Read: D2.patch, reports/D2.md, base `scripts/devops-dashboard.mjs` (`cell`, `table`, `renderDashboard`), D.patch (`dutyView`, `temporaryWork`, `liveMarker`).
Not run; D2 reports 4 dashboard tests pass and lint PASS. No dependence on the orphan cluster. D2.patch applies after D.patch (it imports devops-duty.mjs);
devops-duty.mjs must be in package.json `files` (D's wiring).

## Blockers
None. The change reuses `roleView` (board.mjs) and `dutyView` (devops-duty.mjs) and the existing `table`/`cell`; no second renderer, no second idle test.

## Requested changes

R1 D2:24-30 `seat.doing` is free text from `assignWork` descriptions and flows into a table cell. `cell()` collapses whitespace and escapes `|`, which is enough for
   tables, but no test proves it. Add a test with a description containing `|`, a newline and `## fake heading` and assert the row stays one line and no new heading
   appears. (The dashboard is read by agents; seat descriptions are written by other seats.)
R2 Only seats appear. The decisions' work-item view (hours, budget, over-budget rows, derived status, found-in/fixed-in) has no dashboard presence; a lead looking
   for an over-budget row must call words. Ask the Orchestrator whether the dashboard should list over-budget work (W1 `budgetPings`) and each goal's `statusOf`
   (the Goals table has State, not Status). If out of scope, say so in D2.md.
R3 D2:47-92 tests: the first test builds loans through `temporaryWork` (D's function) and checks the row by regex; good. Missing: a seat whose `seatRoles.temporary` is set
   but whose work row is `released`/`carried`/`done` (the "stale marker" case is covered once, for `done`; add `released`); a seat with an open loan on a goal that was
   removed; two loans. Also assert the column order by header text (`| Seat | Primary | Current | Doing | Temporary loan |`) so a reorder is caught.
R4 `dutyView(board)` and `roleView(board)` both normalize the board; `renderDashboard` is called by `writeDashboard` with whatever it read (UNVERIFIED whether
   it normalizes). Add a test through `writeDashboard` on a project holding an old board without `seatRoles` (BA3's fixture) so the new section cannot break every word
   (`stateChange` calls `writeDashboard` after each write: a throw here fails all writers).
R5 D2:33 the section ends `\n\n` and `renderDashboard` joins parts with `\n`, giving two blank lines before `## Goals`; `sprintSection` has the same shape, so the
   dashboard already has uneven spacing. Nit-level; fix or match.

## Nits
N1 D2:20 JSDoc "Each seat's roles and loans, then the idle seats (roleView, dutyView)." restates the function body; delete or say why the section sits after Sprints.
N2 D2:33 the footer `Idle: ... duty: N idle, M on temporary work.` mixes two sentences with a period inside `duty.line`; the test pins `Idle: B\. duty: 1 idle, 1 on temporary work`.
   Put the line text in one place (`dutyView().line`) and test only the dynamic parts.
N3 `devops-dashboard.test.mjs` is new; renderDashboard's earlier coverage lives in devops-vision.test.mjs (D2.md says so). Fine; do not duplicate those assertions here.
N4 Test constants `G1`, `AT` ok; no temp dirs, no clock. Good.

## Mutation notes
- `dutyView` ignores loans (`temporary` empty): test 1 fails (loan column '-'). Good.
- `seatSection` reads `seat.primary` where `current` is meant (swapped columns): the regex with explicit primary/current order catches it.
- Section dropped from `renderDashboard`: first two tests fail on the heading.
- `liveMarker` not checking row state (stale marker): test 3 fails. Good.
- `cell` removed: not caught (R1).

## Verdict
Approve with requested tests R1, R3, R4. No design objection.
