# Versions: PR tags, releases, and the version agents see

Read this file. Do not paste it into seat prompts.

- **PR tags.** `tag_pr NUMBER` makes an annotated local tag `pr-NUMBER` on the
  PR's commit. Tags are never moved or deleted. Pushing a tag is the human's go.
- **Releases.** A release is a version in the plugin manifest and `package.json`
  (the version `claude plugin update` reads), plus a tag. `release_version`
  sets the version; commit it; then `tag_create` with `release` makes the tag.
  The tag is refused until the commit carries that version, so a tag always
  names a version the plugin system can see. The bump is suggested by
  `tag_plan` from the commit messages.
- **The version agents see.** `version_check` compares the plugin's version
  with the one this project last saw, and `mark` records it. A new version is
  reported once, as a notice.

Pushing a tag (`git push origin refs/tags/...`) needs QA PASS and the human's go,
as any push does.
