# Documentation

- **Documentation lives in the pinned folder.** Setup pins one folder for project
  documentation in `.devops/standards.json` (`docs`, default `docs/`). Research, coding
  and review read and write docs there. Subfolders are allowed (for example
  `<docs>/baseline/`, `<docs>/issues/`).
- **Update, do not add.** A change that alters behaviour, a command, a tool or a file
  format updates the existing doc in the same change, with the smallest edit that makes
  it true. One place per fact. A new doc file is for a new system or module only, and is
  listed with `new` in the Push JSON `docs` row.
- **List every doc edit** in the Push JSON `docs` rows. `comment_audit` blocks a doc file
  the change touches that no row lists.
- **Comments stay short.** Explanations that span files or explain how to use something go
  in the docs, with at most a one-line pointer in code ([comments.md](comments.md)).
- **Release note.** A release (a version change) adds a short note under the pinned folder:
  what changed, and what a user does to upgrade.
- **PR body.** Name each doc section the change touches, or say why none is needed.

Related: [comments.md](comments.md) (comments or docs).
