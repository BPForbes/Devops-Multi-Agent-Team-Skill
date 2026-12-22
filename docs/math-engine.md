<!-- docs-new: Math engine package -->
# Math engine

`scripts/math-engine/` holds the estimation maths in one package. Every
estimator extends `Estimator` (`estimator.mjs`) and returns a plain object
from `estimate()`.

| Module | Holds | Class | Used by |
| --- | --- | --- | --- |
| `normal.mjs` | erf, phi, zOf, density | none | |
| `range.mjs` | PERT range, cold start, `suggest` | `RangeEstimate` | `suggest`, `spreadOf`, `Calibration.itemEstimate` |
| `box.mjs` | confidence over a box of ranges, gain of a point, best budget | `ConfidenceBox` | dashboard budgets (`goalConfidence`), `budgetAdvice` |
| `mvt.mjs` | buffer limit, MVT point, efficiency floor | `StopRule` | planning brief stop figures, `Budget` |
| `budget.mjs` | budget at a confidence over a box, what it buys | `Budget` | `budget_suggest`, `goalBudget` (planning and capacity) |
| `capacity.mjs` | capacity record, commit chance, shared-seat bound | `Capacity` | daily brief chance, `planningCommit` |
| `calibration.mjs` | figures measured from closed work | `Calibration` | briefs, held meetings, budgets, stories, side work, `stampActual` |
| `refine.mjs` | refinement gain, partials, buffer split | `Refinement` | refinement brief (`refineFirst`) |
| `retro.mjs` | item band, bias, coverage, Brier score | `SprintCheck` | retro brief, agenda and record, refinement brief |
| `simulate.mjs` | seeded Monte Carlo of a plan and its longest path | `Simulation` | planning brief (`simulatedCommit`) |

An instance holds its input once: a range, a box, a capacity record, a plan,
or a board with its team and sprint. `StopRule` and `Budget` extend
`ConfidenceBox`, and `Refinement` extends `RangeEstimate`, so one object
answers every question about its box or range. `Calibration` reads the
closed items once, however many figures are asked of it. Figures of a single
number, or of a list, stay plain functions (`phi`, `zOf`, `percentile`,
`pert`, `splitBuffer`). `scripts/math-engine.test.mjs` pins the numbers.
`devops-budget` keeps the work-row bookkeeping (budgets set, hours logged);
its maths is in the engine.

`sharedSeatBound(pA, pB)` is `pA * pB`, the upper bound on both teams
finishing when they share seats. Each chance is a number in [0, 1]; any
other value is refused.

`Calibration.itemEstimate(id)` gives the TE and sigma of a work row, a team item or
a goal: the row's budget, else the goal's newest range from a held refinement
or planning, else the cold start around its points; null with no estimate.
`openSideWork` orders idle side work by its sigma, widest first.

`gateCost({ te, finish, waits })` weighs a blocked item: TE times the chance
it gates another team, which is 0 when no team waits on it, else
`1 - finish` (the holding team's chance to finish; 1 when it is not known).
`weighBlockers` uses it for the daily brief and `blocker_raise`.

## Where each figure is read

| Where | Figures |
| --- | --- |
| Refinement brief | `refine_first`: the Z gained by narrowing each end |
| Planning brief | `buffer` (shared by variance), `simulated` (fit and longest path) |
| Daily brief | `handoffs` (pA × pB for work another team gates), `next_point` |
| Retro brief and record | `check`: bias, coverage and the commitment's Brier score |
| Retro brief | `effort_by_job`: human minutes per seat minute, calibration only |
| `budget_suggest` | floor, ceiling, efficiency, `next_point`, `best` with a price |
| Dashboard | each sized goal's budget with its confidence and e(x) |

A range given at refinement is used by planning and capacity while the
goal's points still stand. `budget_suggest` takes [least, most] for any end
of a range; the triple integral over that box then sets the amount. The
simulation draws items independently, so it does not carry rho.

## Add an estimator

1. Create `scripts/math-engine/<name>.mjs` with a class that extends
   `Estimator`, passes its name to `super`, and implements `estimate()`.
2. Extend `ConfidenceBox` or `RangeEstimate` when it works on a box or a
   range, and reuse the engine's functions (`pert`, `phi`, `zOf`); do not
   copy a formula. Name its caller in the table: a class nothing builds goes.
3. Export it from `index.mjs`, add it to `package.json` `files`, and add a
   test beside `math-engine.test.mjs`.
