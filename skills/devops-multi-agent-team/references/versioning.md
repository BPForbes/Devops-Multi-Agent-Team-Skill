# Versions: PR tags, releases, and the version agents see

Read this file. Do not paste it into seat prompts.

- **PR tags.** `tag_pr NUMBER` makes an annotated local tag `pr-NUMBER` on the
  PR's commit. Tags are never moved or deleted. Pushing a tag is the human's go.
- **Releases.** A release is a version in the plugin manifest and `package.json`
  (the version `claude plugin update` reads), plus a tag. `release_version`
  sets the version on a plugin package only (one with `.claude-plugin/plugin.json`);
  a consumer project is refused. Commit it; then `tag_create` with `release`
  makes the tag. The tag is refused until the commit carries that version, so a
  tag always names a version the plugin system can see. The bump is suggested by
  `tag_plan` from the commit messages.
- **The version agents see.** `version_check` compares the plugin's version
  with the one this project last saw, and `mark` records it. A new version is
  reported once, as a notice.

Pushing a tag (`git push origin refs/tags/...`) needs QA PASS and the human's go,
as any push does.

## Reinstalling after a change

- **An update needs a new version.** `claude plugin update` compares version
  strings only. Merged code under the same version is reported as "already at
  latest" and the installed copy does not change. Release (bump the version)
  before asking anyone to update.
- **Check the in-use directory before uninstalling.** Claude Code keeps
  `.in_use/` inside the installed version's folder while a session runs it.
  Before `claude plugin uninstall` or a reinstall, confirm it is empty; if not,
  end the session that holds it first, or the running session loses its tools.
- **Restart the session** after an install or update. Tools and `/devops`
  routing load when a session starts.
- **Languages are named, not guessed.** `install` with `lang: auto` lists the
  languages the files suggest and installs none of them; name the ones to
  install with `--lang id,id`.
- **Git tracking is not changed by install.** A file git already tracks keeps
  being tracked. The install only names the command that would stop tracking
  it; it does not run it.
