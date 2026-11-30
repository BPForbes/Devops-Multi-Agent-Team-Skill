# Pod round 2: role-specific verbs, work items, closure, idle-seat duty

Work product of a parallel pod (researchers, coders, reviewers, QA, BA) built against base commit 7e8d3b9 (0.3.0).
It is NOT integrated code. Nothing here is wired into the scripts, hooks or MCP server, and the integrated tree was never
finished or run through the full suites.

- `requirements.md`: the brief. `decisions.md`: decisions D1 to D10 taken by default (the person did not answer), the
  streams, and the word contract. `pr-body.md`: a draft description for the integrated change.
- `patches/`: one patch per stream, to apply in order: P, P2, P3, W1, W2, D, D2, D3, D4, D5, D6, S, S3, T, T2, T3, T5, T6,
  BA, BA2, BA3, R, MCP, MCP-permissions. `S2.patch` duplicates `S.patch`. D6 supersedes the D3/D4 wiring.
- `wiring/`: the exact lines each stream needs in the shared files (orchestrator, chain, MCP server, package.json files).
- `reports/`: each stream's report and the independent reviews, including `review-INT.md` (five blockers in the
  orchestrator wiring that still need fixing).

Next step: apply the patches in a fresh tree, do the wiring, fix the review-INT blockers, run the full suites, then land
the code and delete this directory.
