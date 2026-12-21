<!-- docs-new: Math engine package -->
# Math engine

`scripts/math-engine/` holds the estimation maths in one package. Every
estimator extends `Estimator` (`estimator.mjs`) and returns a plain object
from `estimate()`.

| Module | Holds | Class |
| --- | --- | --- |
| `normal.mjs` | erf, phi, zOf, density | none |
| `range.mjs` | PERT range, cold start, `suggest` | `RangeEstimate` |
| `box.mjs` | confidence over a box of ranges | `ConfidenceBox` |
| `mvt.mjs` | buffer limit, MVT point, efficiency floor | `StopRule` |
| `budget.mjs` | budget at a confidence over a box | `Budget` |
| `capacity.mjs` | capacity record, commit chance, shared-seat bound | `Capacity` |
| `calibration.mjs` | figures measured from closed work | `Calibration` |
| `refine.mjs` | partials, refinement gain, gain of a point, best budget, buffer split | `Refinement` |
| `retro.mjs` | item band, bias, coverage, Brier score | `SprintCheck` |
| `simulate.mjs` | seeded Monte Carlo of a plan and its longest path | `Simulation` |

The classes call the same functions the old modules exported, so the numbers
are identical; `scripts/math-engine.test.mjs` pins that. `devops-confidence`,
`devops-capacity` and `devops-calibration` re-export the engine and are
removed once nothing imports them. `devops-budget` keeps the work-row
bookkeeping (budgets set, hours logged); its maths is in the engine.

`sharedSeatBound(pA, pB)` is `pA * pB`, the upper bound on both teams
finishing when they share seats. Each chance is a number in [0, 1]; any
other value is refused.

`itemEstimate(board, id)` gives the TE and sigma of a work row, a team item or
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
2. Reuse the engine's functions (`pert`, `phi`, `zOf`, `boxBudget`); do not
   copy a formula.
3. Export it from `index.mjs`, add it to `package.json` `files`, and add a
   test beside `math-engine.test.mjs`.
