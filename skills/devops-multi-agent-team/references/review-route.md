# Review route: from the Coder's change to the push

## Lifecycle and review routing

The coder sends `coder-to-review` unrouted with its review fields (`review`:
description, `pr_description`, changed `files`, bounded `commits`). The sending
team's lead approves it or sends it back with feedback (`handoff_lead_decide`);
when the lead wrote the goal, another member decides. Only then does the
Orchestrator route it to a seat (`handoff_route`); a request sent straight to a
seat of another team waits the same way before that seat may read or act on it;
a seat on the sending team may read and acknowledge it. A seat that may not judge the
goal, or was ever assigned work on it, cannot be routed its review. Another team
reviews; a member of the same team only when the server finds no other team
available, or by Orchestration's allowance, and only Orchestration may give the
`busy` reason. Security signs off only after QA's `qa-to-security`. The
sign-off carries `security_review` (method, date, item, summary) whether clear or
blocked; the method is `/security-review` on Claude, `/review-security` on
Cursor and Grok Build, and `no host command` on a host without one; the board
records the signer's host on the sign-off row. Statuses and archiving: [client-and-agile.md](client-and-agile.md).

## Reviewer entrypoint (before QA)

1. Documentation & Research writes a brief (`docs/` + online media +
   thoughts under `devops-skill/thoughts/non-final/`).
2. Coder writes the **Push JSON** and a Handoff `To: Reviewer`
   **before the first review** (`closes` may be empty). Schema:
   [push-json.md](push-json.md).
3. Reviewers compare that JSON to the **side-branch** tree vs
   `<integration-base>` ([side-work.md](side-work.md)) in
   `devops-skill/thoughts/non-final/review-<seat-id>.md`. An omitted or
   wrong hunk is a finding.
4. Coder fixes on the side-branch, updates the Push JSON, and notifies
   Reviewers. Either side may Push again until **Satisfied**. If Lean is
   present, ask the person once at the start of a goal that changes pure logic
   ("Use Lean to specify and prove the core logic first, and to help review
   and QA? (yes/no)"; the profile's `Lean default` can answer it), and again
   if a thread reaches `Formal check rounds` (default 3) still disputing
   what pure code does. A plain yes turns it on for the goal: Researchers
   pick formal targets, Coders write the Lean and a write-up for advanced
   logic (basic logic stays plain English), QA runs the Lean gate
   ([formal-check.md](formal-check.md)).
   Satisfied does **not** authorize a push.
5. Then **Security**: a full review on every change (except review-bot
   feedback fixes) ([soc2-review.md](soc2-review.md)),
   which includes the static analysis the profile names for each
   affected language, plus any security MCP that is installed.
6. Then **QA**. QA owns
   [qa-publish-policy.md](qa-publish-policy.md) and records
   `Publish gate: PASS` or `BLOCKED` in `qa-<seat-id>.md` (default path;
   review-bot feedback fixes have exceptions in that file). The **client
   (human)** is the only one who authorizes a push; a missing PASS yields
   to their typed push-ok as an override.
7. After PASS (or a client override), the Orchestrator cherry-picks the
   approved SHAs, and a QA seat that is not an author of the integrated
   tree re-approves it when the default path applies. The authors are the
   union of the Handoff `Authors:` and the Push JSON `authors` of every
   cherry-picked SHA, the Orchestrator's conflict fixes included; a seat
   is refused when its seat id or its handle is in that set. The
   Orchestrator pushes only after the client types `/devops push-ok` on
   that tree ([thoughts-layout.md](thoughts-layout.md), One
   push). Check `git diff --stat <integration-base>...HEAD` for process
   files after any strip. Do not commit process notes.
