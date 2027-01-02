# Human authority and `/devops`

- **Parse freely.** `/devops` with any wording is a human directive for
  the **non-gate** skill modes: parse the intent and do it. Known forms
  and **skill modes** (`question`, `mind-map`, `clean`, `goal`, … with
  `--mode`) and free-form chat ("how does X work", "clean up src") are
  the same class of order.
- **Use the system, not a prose dump.** Skill modes return an
  orchestration card that names MCP tools (`mindmap_*`, `cleanup_*`,
  `story_*`, …) and how seats should behave. Prefer those tools over
  pasting large file bodies into chat.
  [agent-commands.md](agent-commands.md).
- **Do not stop development.** A `/devops` command never pauses or
  cancels the current goal loop; apply it and keep working.
- **Gate words are the person's alone.** `on`, `off`, `enable`,
  `disable`, `skill`, `skills`, `push-ok`, `push-reset`, `gates`,
  `allow-branch`, `comments`, `monitor`, `config` writes and
  `setup claude|cursor` run only as commands the person types. Typed by the
  person, `push-ok REPORT...`, `merge-ok`, `done` and
  `merge-deny REASON` answer the merge report; a seat types `merge-ok`,
  `merge-deny` or `done` with a goal for its own step, which never
  grants a push. A push-ok naming no report is refused while merge
  reports wait; the approval lets virtual history move into real history
  (compressed on the PR branch), and the temporary side branches are
  deleted after the real PR merges ([virtual-git.md](virtual-git.md)). Person-typed
  aliases (`push`, `go`, `publish`, a chat message holding `push`) map
  onto `push-ok`. Agents cannot flip gates. One-shot `push-ok` takes no
  `on|off` parameter and is final ([SKILL.md](../SKILL.md), Client authority).
- **`/devops on|off` and `/devops enable|disable`.** The skill-wide
  switch. Turns the whole skill on or off in this session **and**
  writes `.claude/settings.json` `enabledPlugins` for
  `devops-multi-agent-team@devops-multi-agent-team` (project settings
  override user settings). While session-off, publish and branch
  checks, lint-on-commit, the monitor and the DevOps card are
  inactive; `/devops status`, `/devops on|enable`, `/devops skills`
  and `/devops skill on|off` still work. After unload, re-enable by
  editing that file (`"…": true`), `/devops enable` before reload, or
  `claude plugin enable devops-multi-agent-team@devops-multi-agent-team`.
- **`/devops skill on|off NAME` and `/devops skills`.** Write
  `skillOverrides` with the **bare skill name** (for example
  `devops-cleanup`; aliases like `cleanup` or
  `devops-multi-agent-team:cleanup` normalize to that). Claude Code
  applies overrides to project copies under `.claude/skills/`; skills
  loaded only from the plugin are not affected — use disable for those.
