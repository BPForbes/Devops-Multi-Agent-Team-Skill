# Stories on the board

**Contents**

- [The tools](#the-tools)
- [Levels and the roll-up](#levels-and-the-roll-up)
- [Real and virtual stories](#real-and-virtual-stories)
- [Resources](#resources)
- [QA's check, the BA's check and review](#qas-check-the-bas-check-and-review)

The board holds one entry for each task, story, epic and project
(`board.stories`). Status, send-backs, issue links and story points live
there and nowhere else. This is separate from the change-proposal files in
`.devops/stories/` (`stories.md`).

Every id is a hash: a story is `item-<6 hex>`, minted by the board when the
story is entered. Nobody types one.

## The tools

| Tool | Who | What it does |
| --- | --- | --- |
| `board_story_enter` | a team lead (with `team`), the BA, Orchestration | enters one story: title, level, parent hash, goal, acceptance criteria, estimate |
| `board_story_import` | the same | imports real issues the caller read from Git or GitHub |
| `board_story_plan` | the same | makes a virtual story for each goal that has none |
| `board_story_issue` | the same | links a story to its real issue |
| `board_story_resource` | the same, and a researcher | pulls a resource by hash and records why |
| `board_story_criterion` | a seat acting as QA; with `as: ba` the Business Analyst | checks one acceptance criterion |
| `board_stories` | anyone | shows the stories, the roll-up and the BA's lists; changes nothing |

None of these tools posts to an outside service. Making or editing a real
issue is a GitHub write, which the hook refuses until the person has given
their word.

## Levels and the roll-up

The levels are `task`, `story`, `epic` and `project`. A story's `parent` is
the item hash one level or more above it. A parent that is not above is
refused.

Every story needs an epic. A new `story` is refused unless its `parent` is an
epic, however it is made: `board_story_enter` and `board_story_import` (each
issue) take `parent`, and `board_story_plan` takes one `parent` for the
stories it makes. Enter the epic first with `level: "epic"`. Tasks, epics and
projects need no parent. Stories stored before this rule still load;
`board_stories` lists them under `needs_epic`.

An estimate is in points: `likely`, or `low`, `likely` and `high` together.
With `likely` alone the cold-start range is stored (0.7 and 1.75 times
likely). A story with children has no number of its own: its total is the
sum of its children's expected points and of their variances. Budgets are
never added. `board_stories` gives each row `te_points`, `te_hours` (2 hours
a point) and `variance`. With `budget` (points), each top story also gets
`fits`: the chance the work fits that budget, from the normal curve over the
summed expected points and variance. `fits` is null while any story under it
has no estimate, and `unsized` counts them.

## Real and virtual stories

A real story was imported from Git, GitHub or a similar service. It is
stored with the service, its external id, its status and a hash of its
text, beside its item hash. A virtual story was made here.

Importing an issue that is already on the board compares it with what is
stored. A change of status or of text is returned by the call and kept as a
notice for the BA, which `board_stories` lists under `notices`.

The `stories` strictness (`/devops strictness stories N`) says when a
virtual story needs a real counterpart:

| Level | Rule | What happens |
| --- | --- | --- |
| 1 to 33 | `none` | no counterpart is needed |
| 34 to 66 (the default) | `before-review` | work may start; the story is `held` instead of going to review until it is linked |
| 67 to 100 | `before-work` | the story is entered as `held` and no work starts until it is linked |

At 100 the team must make the real issue itself. Making it posts to an
outside service, so it waits for the person at every level. A held story is
never dropped: it stays on the board, listed under `held`, until
`board_story_issue` links it.

Under `before-work`, `work_accept` refuses work on a goal while a story of
that goal is held. A story with no `goal` is linked to no work, so it holds
none.

A counterpart takes time. A virtual story under the `before-review` or
`before-work` rule adds the counterpart's range (0.5, 1 and 2 points) to
its own, so the roll-up carries it.

## Resources

`board_story_resource` pulls a resource for a story by hash: a board
document (`doc-<hex>`) or the content hash of a file, a document or a
module in the saved mind map. `why` is required and is stored with the
resource, the seat and the time. A hash that names nothing is refused.

## QA's check, the BA's check and review

QA checks each acceptance criterion by its number, starting at 1. A failed
criterion needs a note; the story becomes `sent_back` and the call returns
the criterion's number, text and note. A story is `ready_for_review` only
once every criterion has passed (and, under `before-review`, it has its
counterpart). The BA sees those under `awaiting_review`.

The BA records its own check of a criterion with `as: "ba"`. It is kept
beside QA's check, on real and virtual stories alike, and `board_stories`
shows it. It is a record only: it does not change the story's state.

| State | Meaning |
| --- | --- |
| `entered` | on the board; work may go on |
| `held` | waits for a real counterpart |
| `sent_back` | QA failed a criterion |
| `ready_for_review` | QA passed every criterion; the BA reviews it |
