# Project memory

**Contents**

- [The files](#the-files)
- [A feedback line](#a-feedback-line)
- [What is recorded, and from where](#what-is-recorded-and-from-where)
- [Learned entries](#learned-entries)
- [What seats read](#what-seats-read)
- [The person overrides every seat](#the-person-overrides-every-seat)
- [Tools and commands](#tools-and-commands)
- [Sharing](#sharing)

The team keeps a small dataset about the project and corrects it from
feedback. It lives under `.devops/memory/`, local to the person unless
the project says otherwise (see Sharing). The project index (files,
symbols, modules, summaries) is a different store under `.devops/index/`;
memory reaches it only through `scripts/devops-memory-index.mjs`, which
does nothing while the index module is absent.

## The files

| File | What | Written by |
|---|---|---|
| `feedback.jsonl` | one line per piece of feedback; append-only | `recordFeedback`, the one write path |
| `learned.jsonl` | what real pushes taught, with provenance | `devops-memory.mjs learn`, run by the hook after a real push |
| `rejected.jsonl` | approaches the person rejected, keyed by case | an override that names an `approach` |
| `feedback.1.jsonl`, `feedback.2.jsonl` | rotated copies | the size cap, below |

The log rotates when it reaches `memory.maxBytes` (256 KiB): the full file
becomes `.1`, `.1` becomes `.2`, and the old `.2` is dropped. Reads span the
rotated copies. Files are owner-only (mode 600).

## A feedback line

An unknown key is an error, as in `standards.json`. Text is cut to its
field's limit and control characters are removed before the check.

| Field | Meaning |
|---|---|
| `id`, `when` | `fb-` and 8 hex digits; UTC time |
| `source` | `reviewer`, `qa`, `security`, `lint`, `ci` or `human` |
| `of` | for an override: the seat source whose verdict was overridden |
| `rule`, `finding`, `file` | the rule or finding class, its text, the path |
| `outcome` | `accepted`, `declined` (sent back), `fixed`, `accepted-risk` or `override` |
| `cause` | `ours`, `existing`, `environment` or `flaky`; only on `qa` and `ci` lines |
| `who`, `reason`, `ref` | the seat or person; why; a pointer (a hand-off item, the check ledger) |
| `case` | the case key of an override or rejected approach |
| `falsePositive` | a seat reports that a rule fired wrongly |
| `attested` | the person's own typed word proved the override |

`override` belongs to `human` and carries the reason given; a seat cannot
write a `human` line with `memory_feedback_add`.

## What is recorded, and from where

| Source | Recorded from |
|---|---|
| Lint gate | a commit the gate refuses in strict mode: one `declined` line per finding |
| CI / monitor | a failed or fixed monitored check; `ref` points at the existing check ledger (`check-ledger.md`) and nothing is copied |
| QA, Security, Reviewer | `handoff_send` of `triage`, `review-send-back`, `security-send-back`, `review-to-qa`, `qa-to-security` and `security-signoff` |
| Human | `/devops override`, and a `push-ok` that passes over a missing or blocking QA or Security verdict |
| Anything else | a seat's `memory_feedback_add` |

## Learned entries

After a real `git push` that the gate allowed (QA PASS and Security CLEAR for
the tree, and the person's push-ok), the hook records the pushed HEAD commit:
commit SHA, the seat that pushed, the date, a summary, the files, the module
the index knows for the first file (when an index exists) and the removal
command, `/devops memory forget ID`. A push that passed over a verdict is not
learned. Only the person removes an entry. A commit also re-indexes the files
it touched (a no-op without an index), and so does a handoff that carries a
file list.

## What seats read

`devops_brief` with a role adds a fenced block of at most `memory.briefChars`
(800) characters, most useful first:

1. the person's recent overrides ("follow it, do not reopen it");
2. approaches the person rejected ("do not propose again for the same case");
3. repeat findings for the seat's role, for example `lint magic-number in
   src/api: 5x`, counted from `declined` and `fixed` lines (two or more).

A rule with `memory.falsePositiveMin` (3) reported false positives is flagged:
the commit refusal tells the person, and `/devops memory flags` lists it. The
rule is never turned off automatically; changing it is a standards change the
person makes.

## The person overrides every seat

A human decision wins over every seat. A seat states a risk once, records the
override and follows it without reopening it.

- `/devops override REASON [--case C] [--of qa|security|reviewer|lint|ci]
  [--approach A]` is the person's word. The hook issues the token the script
  checks, so the line is `attested`.
- A seat that was told of an override records it with `memory_override_record`;
  the line is marked not attested.
- A `/devops` command is never refused because of a seat's verdict: `push-ok`
  passes a BLOCKED or missing QA or Security note and records the override.

## Tools and commands

`memory_feedback_add`, `memory_feedback_list` (with the flags and, for a
`case`, the rejected approaches), `memory_learned_list` and
`memory_override_record`; `/devops memory show|flags|learned|forget ID`;
`node scripts/devops-memory.mjs` (record, list, learned, rejected, flags,
brief, validate).

## Sharing

Per person by default. Nothing here is committed: `.devops/` is excluded, and
under `--share-config` (which commits `.devops/`) `.devops/memory/` stays
excluded. To share the memory with the team, set `memory.share` to `true` in
`.devops/standards.json` and re-run setup; then commit `.devops/memory/`
yourself. Other settings: `memory.maxBytes`, `memory.briefChars`,
`memory.falsePositiveMin`.
