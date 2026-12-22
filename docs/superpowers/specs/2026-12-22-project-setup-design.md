<!-- docs-new: project setup -->
# Setup that leaves a project ready, and the project interview

## Intent

After `setup`, a project has a map, roles, teams with leads, their boards and
starting budgets, so work can start. An optional interview then tells the agents
what the project is, where it is going and how the client wants it approached,
and gives the client a one-to-one walk through how the project works.

## Goals

- One command does the whole setup and is safe to run again.
- The interview is optional, says up front that answers are recorded, and can be
  run again at any time with `/devops project-correlation`.
- Answers shape how the team is organised and what goals are made.
- Agents get the relevant answers in their briefs, so they do not ask again.

## Not goals

- Moving, renaming or editing the client's code. A restructure is only ever a
  goal on the board.
- Installing Node, git, Claude Code, linters or Docker. Missing tools are listed.
- Starting a sprint or spawning seats by itself.
- Turning seat tokens on.

## Failure would look like

- Setup reports success but teams or the map are missing.
- A rerun replaces a team, a seat or an answer the client gave.
- An agent's own words end up recorded as the client's wishes.
- The interview blocks work, or keeps being offered after it was declined.

## Constraints

- Node 26, no new packages.
- `setup` is a script and calls no model. An interview needs a conversation, so
  it runs in the main session, never in a spawned agent.
- Everything written stays out of git unless the client chose `--share-config`.
- The board changes only through the server and scripts.

## Approaches considered

| Approach | Gains | Costs |
| --- | --- | --- |
| **1. Standing teams from the map (chosen)** | Works with no tasks; matches how teams carry over between sprints | Teams exist before there is a sprint, which the planner must learn |
| 2. Setup requires the first tasks | Least new code | Setup cannot finish without them |
| 3. Setup invents a starter task per part | Everything runs at once | Work nobody asked for, and agent cost |

The client picked 1, then added the interview.

## 1. Setup

Three ways in run the same steps:

- `devops-setup setup claude|cursor|codex` in a terminal;
- `/devops setup claude|cursor` (today it runs `init --plugin`);
- asking in chat to set up the team (`install_devops_team` with `apply=true`).

Each step reports done, already there, or failed. A failed step stops the run;
running it again continues.

1. Install the tools and turn the plugin on, as today.
2. Add the languages the files show. `--lang` overrides. `init` and `install`
   keep their current behaviour.
3. Build and save the map.
4. Create the standing teams:
   - the five largest parts of the code each get a lead, who also codes, and a
     researcher;
   - one review team, one QA team, one Security team and a Business Analyst;
   - a project with no code gets one authoring team for the whole project;
   - every team's board is opened.
5. Record starting budgets: for each team, the capacity rule the project already
   uses (0.8 x each seat's working ticks / 8, about 27 points per seat per
   sprint). `--budget N` is new behaviour: a ceiling of N points per seat per
   sprint that planning never goes above. Without it the figure is only shown,
   and each capacity meeting computes its own as today.
6. List missing tools with their install commands.

Teams, budgets and interview state are recorded on the board under `project`. No
sprint is opened.

**Rerun.** Existing teams, seats, budgets and answers are left alone. The map is
rebuilt. A new part gets a team if fewer than five have one. In a project that
already has a sprint, the team step is skipped and says why; a `--budget` given
then still replaces the ceiling.

**`--dry-run`** writes nothing and says what "would" happen.

## 2. Standing teams and sprints

The first allocation reuses a standing team's hash, lead and seats for its
part. This needs two changes to the planner:

- Today a team the plan does not use is retired and dropped from the next
  sprint. Standing teams are instead kept on `project`, idle, with no meetings or
  capacity until they have work.
- A part may share a team with another part (section 4).

Review stays as the planner does it now: the review team works when there is one
authoring team, and authoring teams review each other when there are more. A task
in a part with no team gets a new one, as today. In a project with no code, every
task goes to the single authoring team. Once that project has code, that team
takes the first part with no team. A team no sprint has given work is not lent to
another team.

## 3. The interview

**When.** Offered once, in the first Claude Code session after setup. Any time
afterwards: `/devops project-correlation`. Other hosts get the same instruction
through the skill.

**Opening line.** It is optional; answers are recorded in the project; any
question can be skipped; it can be stopped and picked up later. Declining is
recorded, and it is not offered again.

**Questions**, one at a time, by the main session:

- What is this project, and who is it for?
- Where should it be long term?
- How would you go about it? What should the team avoid?
- For each part with a team: a walk through how it works, with questions drawn
  from the map.

**Record.** `.devops/correlation.json`: question, answer, part, date, and a state
of pending, partial, done or skipped. The main session writes the answers down;
they count for nothing until the client applies them (section 4). An answer that
looks like it holds a key or password is refused.

**Run again.** Shows what is recorded, then asks about new or changed parts and
whatever the client wants to add. A new answer replaces the old one, which is
kept in history.

## 4. What the answers change

The interview ends with a preview of the answers as recorded, and of:

- **wishes** for the whole project, shown on the dashboard;
- **part notes**: the client's notes on each part discussed, kept apart from the
  map's own notes so neither overwrites the other;
- **team changes**: give a part a standing team or remove it, put two parts under
  one team, order parts by priority, cap coders (1 to 3);
- **goals** for the backlog, with no sprint.

Team changes take effect from the next sprint; an open sprint is left as it is. A
removed team stays removed when setup runs again, though a later task in that
part still gets a team for that sprint.

The next sprint drafted, the first included, takes the backlog goals as tasks,
by goal hash so none is duplicated. The Business Analyst can defer any of them.

Nothing is applied until the client types `/devops correlation-apply`. Like the
existing vision note, the client's voice needs the client's own word. Dropping a
line from the preview before applying is allowed.

That proof comes from the Claude Code hook, so applying works in Claude Code
only. Cursor and Codex can run the interview and record answers.

## 5. Briefs

Only applied answers reach agents. Each seat's brief gets a short project
section (what it is, long-term vision, approach, what to avoid), at most 1,200
characters. Catalogs carry no notes today, so they gain a field for the client's
notes on that part. The full answers can be read on request.

## With seat tokens on

Setup does not turn tokens on. If they are on at a later run, applying still goes
through the client's typed word and is recorded in the change log.

## Testing

Tests on scratch projects for: setup with code, with none, run twice and dry run;
first allocation reusing standing teams; the interview's states; apply refused
for an agent; the brief's project section. One live Claude Code run of setup,
interview and apply.

## Delivery

Two pull requests stacked on #142, so each can be reviewed alone:

1. setup, standing teams and allocation (sections 1 and 2);
2. the interview, apply and briefs (sections 3 to 5).

## Left to the builder

File and function names, the exact wording of questions, and the preview layout.
