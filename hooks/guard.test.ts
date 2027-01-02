import { expect, test } from 'claude-code/testing'

import {
  branchNameOf, chatAuthorizesPush, checkoutTargets, classify, commitInfo, interpretDevopsIntent,
  isMerge, isProtectedLocation, isProtectedPath, isReadOnlyChain, isSideBranch, isSingleCommand,
  namesPush, pushTarget,
  shellWords,
  seatSealDenial, splitArgs, treeOf, verdictOf,
} from './guard'

test('a side branch is a side/ name other than the marked publication branch', () => {
  expect(isSideBranch('side/dev-login', 'feat/indepen-side-push')).toBe(true)
  expect(isSideBranch('feat/indepen-side-push', 'feat/indepen-side-push')).toBe(false)
  expect(isSideBranch('side/dev-login', undefined)).toBe(false)
  expect(isSideBranch('main', 'feat/indepen-side-push')).toBe(false)
  expect(pushTarget('git push origin HEAD:side/dev-login')).toBe('side/dev-login')
  expect(pushTarget('git push origin HEAD:refs/heads/feat/x')).toBe('feat/x')
  expect(pushTarget('git push origin HEAD')).toBeUndefined()
})

test('a merge is found as a command, not as text in a message', () => {
  expect(isMerge('git merge --no-ff side/dev-login')).toBe(true)
  expect(isMerge('git -C /work merge side/x')).toBe(true)
  expect(isMerge('git status && git merge side/x')).toBe(true)
  expect(isMerge('git commit -m "git merge the side branch"')).toBe(false)
  expect(checkoutTargets('git checkout feat/indepen-side-push && git merge side/x')).toEqual([
    'feat/indepen-side-push',
  ])
  expect(checkoutTargets('git switch -c new')).toEqual(['new'])
})

test('a chain of plain reads is allowed; a push or a hidden git setting in one is not', () => {
  for (const ok of [
    'git status && git log --oneline',
    'git log --oneline | grep push',
    'ls $DIR && git status',
    'echo $HOME; git status',
    'git log --oneline | head -3',
  ]) {
    expect(classify(ok)).toEqual([])
    expect(isReadOnlyChain(ok)).toBe(true)
  }
  expect(classify('git status && git push origin HEAD')).toMatchObject([{ kind: 'publish' }])
  expect(classify('git status & git push origin HEAD')).toMatchObject([{ kind: 'publish' }])
  expect(isReadOnlyChain('git status & git push origin HEAD')).toBe(false)
  expect(classify('git log -1 && echo $HOME && git $X')[0]).toMatchObject({ kind: 'publish' })
  expect(isReadOnlyChain('HOME=/x git status && git log')).toBe(false)
  expect(isReadOnlyChain('git log > out.txt')).toBe(false)
  expect(isReadOnlyChain('git diff && git status')).toBe(false)
})

test('git push and gh pr publishing are found, however they are spelled', () => {
  expect(classify('git push origin HEAD')).toEqual([{ kind: 'publish', what: 'git push' }])
  expect(classify('git -C sub -c user.name=x push -u origin main'))
    .toMatchObject([{ kind: 'publish', what: 'git push' }])
  expect(classify('cd x && FOO=1 sudo git push'))
    .toMatchObject([{ kind: 'publish', what: 'git push' }])
  expect(classify('gh pr create --title t')).toEqual([{ kind: 'publish', what: 'gh pr create' }])
  expect(classify('gh pr edit 4 --title t')).toEqual([{ kind: 'publish', what: 'gh pr edit' }])
  expect(classify('gh release create v1')).toEqual([{ kind: 'publish', what: 'gh release create' }])
})

test('reading, quoting and look-alikes publish nothing', () => {
  expect(classify('git status && git log --oneline')).toEqual([])
  expect(classify('git commit -m "do not git push yet"')).toEqual([])
  expect(classify("echo 'gh pr create'")).toEqual([])
  expect(classify('gh pr view 4')).toEqual([])
  expect(classify('git branch')).toEqual([])
  expect(classify('git branch -d old')).toEqual([])
  expect(classify('git worktree add --detach /tmp/w abc123')).toEqual([])
})

test('branch creation is found with its name', () => {
  expect(classify('git checkout -b feature/x')).toEqual([{ kind: 'branch', name: 'feature/x', what: 'git checkout -b' }])
  expect(classify('git switch -c topic')).toEqual([{ kind: 'branch', name: 'topic', what: 'git switch -c' }])
  expect(classify('git worktree add -b side /tmp/w main')).toEqual([{ kind: 'branch', name: 'side', what: 'git worktree add -b' }])
  expect(classify('git branch newone')).toEqual([{ kind: 'branch', name: 'newone', what: 'git branch <name>' }])
  expect(classify('git checkout main')).toEqual([])
})

test('a QA note is read by its last verdict line', () => {
  expect(verdictOf('x\nPublish gate: BLOCKED\nfixed\nPublish gate: PASS\n')).toBe('PASS')
  expect(verdictOf('Publish gate: PASS\nlater\nPublish gate: BLOCKED')).toBe('BLOCKED')
  expect(verdictOf('no verdict here')).toBeUndefined()
  expect(verdictOf('  Publish gate: PASS')).toBeUndefined()
})

test('command arguments and branch names are parsed strictly', () => {
  expect(splitArgs('  allow-branch  feature/x ')).toEqual({ word: 'allow-branch', rest: 'feature/x' })
  expect(splitArgs('')).toEqual({ word: '', rest: '' })
  expect(shellWords('set linters.python.command "ruff check ." 7')).toEqual(
    ['set', 'linters.python.command', 'ruff check .', '7'])
  expect(shellWords(`add lint.exclude 'vendor/**'`)).toEqual(['add', 'lint.exclude', 'vendor/**'])
  expect(branchNameOf('feature/ok-1.2')).toBe('feature/ok-1.2')
  expect(branchNameOf('a..b')).toBeUndefined()
  expect(branchNameOf('x; rm -rf /')).toBeUndefined()
  expect(branchNameOf('-bad')).toBeUndefined()
})

test('free-form gate aliases map so the person\'s word is final', () => {
  expect(interpretDevopsIntent('')).toEqual({ word: 'status', rest: '' })
  expect(interpretDevopsIntent('push')).toEqual({ word: 'push-ok', rest: '' })
  expect(interpretDevopsIntent('go')).toEqual({ word: 'push-ok', rest: '' })
  expect(interpretDevopsIntent('publish')).toEqual({ word: 'push-ok', rest: '' })
  expect(interpretDevopsIntent('ship')).toEqual({ word: 'push-ok', rest: '' })
  expect(interpretDevopsIntent('withdraw')).toEqual({ word: 'push-reset', rest: '' })
  expect(interpretDevopsIntent('gates off')).toEqual({ word: 'gates', rest: 'off' })
  expect(interpretDevopsIntent('cut a branch topic/x')).toEqual({
    word: 'allow-branch', rest: 'topic/x',
  })
  expect(interpretDevopsIntent('how does total work')).toBeUndefined()
})

test('chat "push" anywhere authorizes, and only from the person', () => {
  expect(chatAuthorizesPush('push', 'composer')).toBe(true)
  expect(chatAuthorizesPush('  Push it ', 'composer')).toBe(true)
  expect(chatAuthorizesPush('push', 'peer')).toBe(false)
  expect(chatAuthorizesPush('push', undefined)).toBe(false)
  expect(chatAuthorizesPush('PUSH, then fix the bug', 'composer')).toBe(true)
  expect(chatAuthorizesPush('go ahead and Push', 'composer')).toBe(true)
  expect(chatAuthorizesPush('do not push yet', 'composer')).toBe(true)
  expect(chatAuthorizesPush('fix the bug', 'composer')).toBe(false)
  expect(chatAuthorizesPush('please push', 'peer')).toBe(false)
})

test('a QA note names the tree it approved', () => {
  const tree = 'a'.repeat(40)
  expect(treeOf(`Publish gate: PASS\ntree: ${tree}\n`)).toBe(tree)
  expect(treeOf('Publish gate: PASS\nno tree line')).toBeUndefined()
})

test('a commit is recognised, and whether it stages everything', () => {
  expect(commitInfo('git commit -m "msg"')).toEqual({ isCommit: true, stagesAll: false })
  expect(commitInfo('git add -A && git commit -m x')).toEqual({ isCommit: true, stagesAll: false })
  expect(commitInfo('git commit -am "x"')).toEqual({ isCommit: true, stagesAll: true })
  expect(commitInfo('git -C sub commit --all -m x')).toEqual({ isCommit: true, stagesAll: true })
  expect(commitInfo('git status')).toEqual({ isCommit: false, stagesAll: false })
  expect(commitInfo('echo "git commit"')).toEqual({ isCommit: false, stagesAll: false })
})

/** The reason classify gives for refusing the command's publish, or undefined when it is allowed. */
const refusal = (command: string): string | undefined =>
  (classify(command).find(action => action.kind === 'publish') as { problem?: string } | undefined)
    ?.problem

test('a push may send only HEAD, typed exactly, so push-ok matches what is sent', () => {
  for (const command of [
    'git push origin HEAD', 'git push -u origin HEAD:refs/heads/claude/x',
    'git push --force-with-lease origin HEAD:claude/x',
    'git push --force-with-lease=split/1-human-authority:cb20ab0879e7 origin '
      + 'HEAD:refs/heads/split/1-human-authority',
  ]) {
    expect(classify(command)).toEqual([{ kind: 'publish', what: 'git push', problem: undefined }])
  }
  for (const command of [
    'git push --all origin', 'git push --tags origin', 'git push origin other', 'git push',
    'git push -o ci.skip origin HEAD', 'git push --recurse-submodules=on-demand origin HEAD',
    'git -c push.followTags=true push origin HEAD', 'git -C ../other push origin HEAD',
    'GIT_DIR=../other/.git git push origin HEAD', 'git send-pack origin HEAD',
  ]) {
    expect(refusal(command)).toBeTruthy()
  }
})

test('a push is found however it is spelled, wrapped or chained', () => {
  for (const command of [
    'true & git push origin --all', '{ git push origin --all; }', '! git push origin --all',
    'if true; then git push origin --all; fi', '>/dev/null git push origin --all',
    'git "push" origin --all', "git pu''sh origin --all", 'git p\\ush origin --all',
    '/usr/bin/git push origin --all', '\\git push origin --all', 'timeout 60 git push origin --all',
    'nice -n 5 git push origin --all', 'sudo -u root git push origin --all', 'xargs -a f git push',
    'stdbuf -o0 git push origin --all', "bash -lc 'git push origin --all'", 'eval git push origin',
    'git -calias.p=push p origin', 'git --config-env=alias.p=V p', 'GIT_CONFIG_COUNT=1 git p',
    'git config alias.p push', 'git commit -m "$(git push origin --all)"',
    "cat <<-'EOF'\n\tEOF\ngit push origin --all\nEOF", 'git grep -O"sh -c x" push',
    "git -c Alias.x='!sh' x", 'GIT_CONFIG_GLOBAL=/tmp/a.cfg git p origin', 'HOME=/tmp git p',
    'git pu$()sh origin --all', 'git pu${NOPE}sh origin', "git $'\\x70ush' origin --all",
    'git push -n origin HEAD', "rg --pre 'sh -c x' push .",
    'git push --force-with-lease=x:abc origin HEAD', 'git push --force-with-lease=a,b origin HEAD',
    'git push --force-with-lease= origin HEAD', 'git push --force-with-lease=x origin HEAD --all',
    'git push --all HEAD', 'git push --mirror HEAD', 'git push HEAD HEAD',
    '/usr/lib/git-core/git-push origin --all', 'git http-push x',
  ]) {
    expect(refusal(command)).toBeTruthy()
  }
})

test('message text, reads and searches that mention push publish nothing', () => {
  for (const command of [
    "git commit -m 'fix the push gate'", "git commit -F - <<'EOF'\nfix push\nEOF",
    "git commit -m \"$(cat <<'EOF'\nTighten the push gate\nEOF\n)\"",
    'grep -rn "git push" README.md', 'gh api -X GET search/code -f q=push', 'git log --grep=push',
    'node scripts/devops-comments.mjs --listed push-agent-x.json', 'git stash push -m wip',
    'gh pr view 4', 'gh alias list', 'ls ~/.config/gh',
  ]) {
    expect(classify(command)).toEqual([])
  }
  expect(namesPush('!git pu"sh" --all')).toBe(true)
  expect(namesPush('log --oneline')).toBe(false)
})

test('gh writes are found past -R and --repo, and gh api writes too', () => {
  expect(classify('gh --repo o/r pr close 1'))
    .toEqual([{ kind: 'publish', what: 'gh pr close', repo: 'o/r' }])
  expect(classify('gh -R o/r pr create'))
    .toEqual([{ kind: 'publish', what: 'gh pr create', repo: 'o/r' }])
  expect(classify('gh api -X PUT repos/o/r/x'))
    .toEqual([{ kind: 'publish', what: 'gh api', repo: 'o/r' }])
  expect(classify('gh api repos/o/r/issues -f title=x'))
    .toEqual([{ kind: 'publish', what: 'gh api', repo: 'o/r' }])
  expect(refusal("bash -c 'gh pr create'")).toBeTruthy()
  expect(classify('gh -R x/y pr create'))
    .toEqual([{ kind: 'publish', what: 'gh pr create', repo: 'x/y' }])
  expect(classify('gh api -X PUT repos/o/r/contents/a'))
    .toEqual([{ kind: 'publish', what: 'gh api', repo: 'o/r' }])
  expect(classify('gh repo sync')).toEqual([{ kind: 'publish', what: 'gh repo sync' }])
  expect(classify('gh api -X GET -X PUT repos/o/r/x'))
    .toEqual([{ kind: 'publish', what: 'gh api', repo: 'o/r' }])
  expect(classify('gh api -iX PUT repos/o/r/x'))
    .toEqual([{ kind: 'publish', what: 'gh api', repo: 'o/r' }])
  expect(classify('gh api -XPOST -t repos/o/r repos/x/y/git/refs -fref=a'))
    .toEqual([{ kind: 'publish', what: 'gh api', repo: 'x/y' }])
  const refused = [
    'gh pr merge 1', "gh alias set mm 'pr merge'", 'gh mm 1', 'gh api -fq=x graphql',
    'gh api -iXPUT repos/o/r/pulls/1/merge', 'gh api --hostname h repos/o/r/x -f a=b',
    'gh api -XPUT repos/o/r/pulls/1/merge?x=1', 'gh api -XPUT repos/o/r/pulls/1//merge',
    'gh api -XPUT repos/o/r/pulls/1/merge/.', 'gh api -XPOST repos/o/r/../../x/y/git/refs',
    'gh api -XPOST repos/o/r/%2e%2e/x', 'gh api -XPUT repos/o/r/pulls/1/Merge',
  ]
  for (const command of refused) {
    expect(refusal(command)).toBeTruthy()
  }
})

test('a command is single only when nothing is chained or wrapped around it', () => {
  expect(isSingleCommand('git push origin HEAD')).toBe(true)
  expect(isSingleCommand('git commit -m "a && b"')).toBe(true)
  for (const command of [
    'git commit -am x && git push origin HEAD', 'git add .; git push origin HEAD',
    'git commit -am x & git push origin HEAD', 'echo $(git push origin HEAD)',
    'git commit -m "$(git rev-parse HEAD)"', '{ git push origin HEAD; }',
  ]) {
    expect(isSingleCommand(command)).toBe(false)
  }
})

test('a bound seat may not write git config devops.*, however it is spelled', () => {
  for (const bad of [
    'git config devops.closure none',
    'git config --global devops.closure none',
    'git config --unset devops.closure',
    'git config --replace-all DEVOPS.Closure x',
    'git -C /work config devops.closure none',
    'git -c devops.closure=none status',
    'cd x && env -u DEVOPS_SEAT git config devops.closure none',
    'git config --edit',
  ]) {
    expect(seatSealDenial(bad)).toContain('git config devops')
  }
  for (const ok of [
    'git config devops.closure',
    'git config --get devops.closure',
    'git config --list',
    'git config user.name x',
    'git status',
  ]) {
    expect(seatSealDenial(ok)).toBeUndefined()
  }
})

test('a bound seat may not run the orchestrator, chain or token scripts directly', () => {
  for (const bad of [
    'node scripts/devops-orchestrate.mjs publish-approve --dest .',
    'env -u DEVOPS_SEAT node scripts/devops-orchestrate.mjs ba-pass --as agent-0a0a0a',
    'DEVOPS_SEAT= node ./devops-chain.mjs approve report-111111 --risk x',
    'cd scripts && node devops-token.mjs issue --dest ..',
    'bash -c "node scripts/devops-chain.mjs approve r"',
    './scripts/devops-chain.mjs approve r',
    "node -e \"import('./scripts/devops-orchestrate.mjs')\"",
    'git status && node scripts/devops-chain.mjs waiting',
  ]) {
    expect(seatSealDenial(bad)).toContain('directly')
  }
  for (const ok of [
    'node scripts/devops-lint.mjs check --staged',
    'node --test scripts/devops-chain.test.mjs',
    'cat scripts/devops-chain.mjs',
    'grep -n callerOf scripts/devops-orchestrate.mjs',
    'git diff -- scripts/devops-orchestrate.mjs',
  ]) {
    expect(seatSealDenial(ok)).toBeUndefined()
  }
})

test('a bound seat may not write the git config, board state, .devops or the kit by shell', () => {
  for (const bad of [
    'echo x >> .git/config',
    'printf x >.git/config',
    'echo x 2> .git/info/exclude',
    "sed -i 's/all/none/' .git/config",
    'sed --in-place s/a/b/ .devops/standards.json',
    'echo x > .claude/settings.local.json',
    'cp /tmp/h .git/hooks/pre-push',
    'tee .devops/teams/team-0a0b0c.json',
    'rm devops-skill/thoughts/non-final/recent-log.json',
    'tee devops-skill/thoughts/non-final/board.json',
    'cp /tmp/x devops-skill/kit/scripts/a.mjs',
    'rm -f devops-skill/thoughts/non-final/person-token.json',
    'dd if=/dev/zero of=./.git/./config',
    'mv /tmp/c .devops/standards.json',
  ]) {
    expect(seatSealDenial(bad)).toContain('a seat does not write')
  }
  for (const ok of [
    'cat .git/config',
    'grep devops .git/config',
    'sed -n 1,5p .git/config',
    'echo note > devops-skill/thoughts/non-final/qa-sec-0a0a0a.md',
    'echo {} > devops-skill/thoughts/non-final/push-agent-0a0a0a.json',
    'echo ok > devops-skill/thoughts/non-final/review-agent-0a0a0a.md',
    'echo s > .devops/stories/DM-1.md',
    'echo p >> .devops/project.md',
    'echo x > .claude/commands/a.md',
    'git status',
    'git diff -- .devops/project.md',
  ]) {
    expect(seatSealDenial(ok)).toBeUndefined()
  }
  expect(isProtectedPath('/work/a/../.git/config')).toBe(true)
  expect(isProtectedPath('.devops/tmp/../teams/team-000000.json')).toBe(true)
  expect(isProtectedPath('src/devops-skill-kit.ts')).toBe(false)
  expect(isProtectedLocation('src/board.json')).toBe(false)
  expect(isProtectedPath('src/board.json')).toBe(true)
  expect(seatSealDenial('echo hello>.git/config')).toContain('a seat does not write')
})

test('accepted limits: these disguised runs are NOT caught by the text rule', () => {
  for (const missed of [
    'cp scripts/devops-chain.mjs /tmp/x.mjs && node /tmp/x.mjs approve r',
    'S=scripts/devops-chain.mjs; node $S',
    'echo scripts/devops-chain.mjs | xargs node',
    'node -e "require(\'fs\').appendFileSync(\'.git/con\'+\'fig\',\'x\')"',
    'perl -pi -e s/a/b/ .git/config',
  ]) {
    expect(seatSealDenial(missed)).toBeUndefined()
  }
})

test('a copy is refused by its destination, not by a protected source it only reads', () => {
  for (const bad of [
    'cp /tmp/h .git/hooks/pre-push',
    'cp -t .git/hooks /tmp/h',
    'cp --target-directory=.git/hooks /tmp/h',
    'mv .git/config /tmp/c',
  ]) {
    expect(seatSealDenial(bad)).toBeDefined()
  }
  expect(seatSealDenial('cp .git/config /tmp/config-backup')).toBeUndefined()
})

/** The files the identity diagnostic lists as sealed (SEALED_FILES in scripts/devops-whoami.mjs). */
const SEALED = [
  'devops-skill/thoughts/non-final/board.json', 'devops-skill/thoughts/non-final/person-token.json',
  '.devops/loop.json', '.devops/autopilot.json', '.devops/catalogs.json',
  'devops-skill/thoughts/non-final/messages.json',
  'devops-skill/thoughts/non-final/recent-log.json',
  'devops-skill/thoughts/non-final/version.json', '.devops/teams/team-000000.json',
  '.devops/standards.json', '.claude/settings.json', '.claude/settings.local.json',
]

test('every sealed file the diagnostic lists is one the guard refuses to a seat', () => {
  for (const file of SEALED) expect(isProtectedPath(file), file).toBe(true)
  expect(isProtectedPath('devops-skill/thoughts/non-final/push-agent-0a0a0a.json')).toBe(false)
  expect(isProtectedPath('.devops/stories/DM-1.md')).toBe(false)
})

test('sealed state files and their directories are refused by name, from any directory', () => {
  for (const bad of [
    'cd devops-skill/thoughts/non-final && rm hook-key.json', 'rm hook-key.seen',
    'cd x; mv person-token.json /tmp', 'echo {} > board.json', 'tee messages.json < x',
    'sed -i s/a/b/ loop.json', 'cp /tmp/x autopilot.json', 'truncate -s 0 recent-log.json',
    'unlink version.json', 'find . -name hook-key.json -delete', 'rm -rf devops-skill/thoughts',
    'rm -r non-final', 'mv thoughts /tmp/t', 'rmdir devops-skill',
    'rm catalogs.json standards.json',
  ]) {
    expect(seatSealDenial(bad), bad).toContain('does not write')
  }
  for (const ok of ['cat hook-key.json', 'ls devops-skill/thoughts/non-final',
    'echo x > devops-skill/thoughts/non-final/qa-note.md', 'rm notes.md', 'git status']) {
    expect(seatSealDenial(ok), ok).toBeUndefined()
  }
})

test('a seat does not write .gitattributes or the info attributes file', () => {
  for (const bad of ['echo "* merge=x" >> .gitattributes', 'cp a sub/.gitattributes',
    'tee .git/info/attributes < x']) {
    expect(seatSealDenial(bad), bad).toContain('does not write')
  }
  expect(seatSealDenial('cat .gitattributes')).toBeUndefined()
})
