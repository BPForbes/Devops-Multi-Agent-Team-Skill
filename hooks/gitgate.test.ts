import { expect, test } from 'claude-code/testing'

import { scriptProblem } from './forge'
import {
  configFileProblem, configProblem, mergeCalls, mergeOf, mergeSettingIn, moverOf, nearPublication,
} from './gitgate'
import { read } from './shell'

const PERSON = new Set(['vision', 'publish-approve', 'publication', 'satisfied'])
const PUB = 'feat/p'

const mergesIn = (command: string, aliases = new Map<string, string>()) =>
  mergeCalls(read(command, aliases))

test('a merge is found through wrappers, keywords, options and shells', () => {
  const spellings = [
    'echo x\ngit merge f', 'if true; then git merge f; fi', 'time git merge f',
    'env git merge f', '(git merge f)', 'git --no-pager merge f', 'git -P merge f',
    'git --git-dir=.git merge f', 'git --work-tree=. merge f', 'bash -c "git merge f"',
    "sh -c 'git merge f'", 'eval "git merge f"', 'echo f | xargs git merge',
    'sudo -u bob git merge f', 'env -i FOO=1 git merge f', 'find . -exec git merge f \\;',
    'git-merge f', 'FOO=1 git merge f', 'echo $(git merge f)', 'nohup git merge f &',
  ]
  for (const command of spellings) expect(mergesIn(command).length, command).toBe(1)
  expect(mergesIn('git commit -m "git merge f"').length).toBe(0)
  expect(mergesIn("git commit -m \"$(cat <<'EOF'\ngit merge f\nEOF\n)\"").length).toBe(0)
})

test('git -C is folded one after another and its value is kept as typed', () => {
  const [call] = mergesIn("git -C a -C '/work/p#1?x%20' merge f")
  expect(call.dirs).toEqual(['a', '/work/p#1?x%20'])
  expect(call.args).toEqual(['f'])
})

test('a git alias for merge is read as a merge', () => {
  const aliases = new Map([['m', 'merge --no-ff'], ['mm', 'm']])
  expect(mergesIn('git m side/x', aliases)[0].args).toEqual(['--no-ff', 'side/x'])
  expect(mergesIn('git mm side/x', aliases).length).toBe(1)
})

test('what the line hides is opaque, not guessed', () => {
  for (const command of ['git $SUB f', 'git -C "$D" merge f', 'sh -c "$CMD"', 'xargs sh -c "{}"']) {
    expect(read(command).opaque, command).toBe(true)
  }
  expect(read('git merge f').opaque).toBe(false)
})

test('merge options are read from the call, not the whole line', () => {
  const merge = (command: string) => mergeOf(mergesIn(command)[0])
  expect(merge('git merge -m --abort side/x').noop).toBe(false)
  expect(merge('git merge --abort').noop).toBe(true)
  expect(merge('git merge --squash x').deferred).toBe(true)
  expect(merge('git merge -s ours x').strategy).toBe(true)
  expect(merge('git merge x').branch).toBe('x')
})

test('branch movers are refused on or at the publication branch unless harmless', () => {
  const near = (command: string, landing: string | undefined) => {
    const [call] = read(command).calls
    const mover = moverOf(call)
    return mover !== undefined && nearPublication(mover, { publication: PUB, landing })
  }
  for (const command of ['git pull', 'git cherry-pick abc', 'git rebase main', 'git revert abc',
    'git reset --hard HEAD~1', 'git reset HEAD~1', 'git am p.patch']) {
    expect(near(command, PUB), command).toBe(true)
    expect(near(command, 'side/x'), command).toBe(false)
  }
  for (const command of [`git fetch . x:${PUB}`, `git fetch origin +x:refs/heads/${PUB}`,
    `git branch -f ${PUB} x`, `git branch -M x ${PUB}`, `git branch -D ${PUB}`,
    `git update-ref refs/heads/${PUB} abc`, 'git update-ref --stdin', `git push . x:${PUB}`,
    `git checkout -B ${PUB} x`, `git switch -C ${PUB} x`]) {
    expect(near(command, 'side/x'), command).toBe(true)
  }
  expect(near('git update-ref HEAD abc', PUB)).toBe(true)
  for (const command of ['git rebase --abort', 'git cherry-pick --quit', 'git fetch origin',
    'git reset HEAD', 'git branch side/y', 'git push origin HEAD:feat/p', 'git status']) {
    expect(near(command, PUB), command).toBe(false)
  }
})

test('a devops.* setting is the person\'s: writes and overrides are refused, reads pass', () => {
  const problem = (command: string, aliases = new Map<string, string>()) =>
    configProblem(read(command, aliases))
  for (const command of ['git config devops.publication feat/x',
    'git config --global devops.pushScope all', 'git config --system devops.publication x',
    'git config --unset devops.publication', 'git config --unset-all devops.pushScope',
    'git config --file .git/config devops.publication x', 'git config --remove-section devops',
    'git config --edit', 'git -c devops.pushScope=all push origin HEAD',
    'git --config-env=devops.pushScope=X status', 'env git config devops.publication x']) {
    expect(problem(command), command).toContain("person's")
  }
  expect(problem('git pc', new Map([['pc', 'config devops.publication evil']]))).toBeTruthy()
  for (const command of ['git config --get devops.publication', 'git config --list',
    'git config devops.publication', 'git config user.name me',
    'git config --get-regexp ^devops']) {
    expect(problem(command), command).toBeUndefined()
  }
})

test('the repository config file is not written from the shell', () => {
  const problem = (command: string) => configFileProblem(read(command))
  for (const command of ['echo "[devops]" >> .git/config', "sed -i 's/a/b/' .git/config",
    'cp x .git/config', 'tee .git/config', 'python3 -c "open(\'.git/config\',\'w\')"']) {
    expect(problem(command), command).toContain("person's")
  }
  expect(problem('cat .git/config')).toBeUndefined()
  expect(problem('grep devops .git/config')).toBeUndefined()
})

test('settings that change what a merge commits are named', () => {
  const own = `branch.${PUB}.mergeoptions`
  expect(mergeSettingIn(`${own} -s ours`, PUB)).toBe(own)
  expect(mergeSettingIn('branch.other.mergeoptions -s ours', PUB)).toBeUndefined()
  expect(mergeSettingIn('merge.renormalize true', PUB)).toBe('merge.renormalize')
  expect(mergeSettingIn('merge.renormalize false', PUB)).toBeUndefined()
  expect(mergeSettingIn('merge.mine.driver x %O', PUB)).toBe('merge.mine.driver')
  expect(mergeSettingIn('rerere.enabled true', PUB)).toBe('rerere.enabled')
  expect(mergeSettingIn('merge.ff false', PUB)).toBeUndefined()
})

test('a person word cannot reach the scripts by glob, brace, eval, copy or seat change', () => {
  const refused = [
    'node scripts/devops-orchestrate.mjs publish-approve --dest .',
    'node scripts/devops-orch*.mjs publish-approve --dest .',
    'node scripts/devops-orchestrate.m?s vision x',
    'node scripts/devops-orchestrate.{mjs,js} publication',
    'node scripts/devops-orchestrate.m[j]s publication',
    'node scripts/d*-orchestrate.mjs satisfied',
    'node scripts/devops-chain.mjs approve report-aaaaa0 --dest .',
    'node scripts/devops-orchestrate.mjs status --as agent-0b0b0b --dest .',
    'node -e "import(\'./scripts/devops-orchestrate.mjs\')"',
    'node --eval "1" scripts/devops-orchestrate.mjs',
    'node --input-type=module -e "await import(\'/w/scripts/devops-orchestrate.mjs\')"',
    'node --import ./scripts/devops-orchestrate.mjs x.mjs',
    'node -r ./scripts/devops-chain.mjs x.js',
    'cp scripts/devops-orchestrate.mjs /tmp/o.mjs',
    'ln -s scripts/devops-orchestrate.mjs /tmp/o.mjs',
    'cat scripts/devops-orchestrate.mjs > /tmp/o.mjs',
    'cat scripts/devops-orchestrate.mjs | tee /tmp/o.mjs',
    "cat > /tmp/o.mjs <<'EOF'\nconst m = await import('/w/scripts/devops-orchestrate.mjs')\nEOF",
    'node /tmp/o.mjs publish-approve --dest .',
    'DEVOPS_SEAT=agent-111111 node scripts/devops-orchestrate.mjs status',
    'env -u DEVOPS_SEAT node scripts/devops-orchestrate.mjs status',
    'unset DEVOPS_SEAT; node scripts/devops-orchestrate.mjs status',
    'export DEVOPS_SEAT=agent-111111',
    'node scripts/devops-orchestrate.mjs publish-$(printf approve) --dest .',
  ]
  for (const command of refused) expect(scriptProblem(command, PERSON), command).toBeTruthy()
})

test('only the canonical command runs a devops script, through no wrapper or stdin', () => {
  const ORCH = '/p/scripts/devops-orchestrate.mjs'
  const TOKEN = '/p/scripts/devops-token.mjs'
  const refused = [
    `env -i node --title x ${ORCH} vision --dest D`, `node --title x ${TOKEN} issue --word vision`,
    `node --stack-size=2000 ${ORCH} status`, `node --conditions x ${ORCH} status`,
    `node --env-file e ${ORCH} status`, `node --disable-warning x ${ORCH} status`,
    `node --max-http-header-size 1 ${ORCH} status`, `node ${TOKEN} issue --word vision --dest D`,
    `echo vision | xargs node ${ORCH}`, `env -iu DEVOPS_SEAT node ${ORCH} status`,
    `env -S 'node ${ORCH} status'`, `cat ${TOKEN} | node - issue --word vision`,
    `node - < ${TOKEN}`, `python3 ${ORCH} vision`, `ruby ${ORCH}`, `perl ${ORCH}`,
    `awk -f ${ORCH}`, `bun run ${ORCH} vision`, `deno run ${ORCH} vision`, `node18 ${ORCH} status`,
    `node22 ${ORCH} status`, `nodejs20 ${ORCH} status`, `tsx ${ORCH} status`,
    `python3 -c "import subprocess; subprocess.run(['node','${TOKEN}'])"`,
    `sh -c 'node ${ORCH} status'`, `bash -c "node ${ORCH} status"`,
    `node -e "require('child_process').execSync('x')"`, 'node --eval "1+1"', 'node -p "1"',
    'node --input-type=module -e "1"', 'node -r ./x.js y.js', 'node --require ./x.js y.js',
    'node --import ./x.mjs y.mjs', 'node --loader ./x.mjs y.mjs', 'node - < other.mjs',
    'echo 1 | node -', 'node < prog.mjs', 'node $SCRIPT vision', `node scripts/devops-*.mjs`,
    `node ${ORCH} status | cat`, `node ${ORCH} status > out.txt`,
    './scripts/devops-chain.mjs approve',
    `node ${ORCH} status --as agent-0b0b0b`, `FOO=1 node ${ORCH} status`,
  ]
  for (const command of refused) expect(scriptProblem(command, PERSON), command).toBeTruthy()
  for (const command of [`node ${ORCH} status --dest .`, 'node --test scripts/*.test.mjs',
    `git add ${ORCH}`, `cat ${ORCH} | head`, 'node build.js', 'python3 tool.py --check',
    'node --version']) {
    expect(scriptProblem(command, PERSON), command).toBeUndefined()
  }
})

test('the scripts\' other words and ordinary work on them still run', () => {
  const allowed = [
    'node scripts/devops-orchestrate.mjs status --dest .',
    'node scripts/devops-orchestrate.mjs allocate --dest .',
    'node scripts/devops-orchestrate.mjs sign --as-is x',
    'node --test scripts/devops-chain.test.mjs',
    'node --test scripts/*.test.mjs mcp/*.test.mjs', 'grep -n "import(" scripts/devops-chain.mjs',
    'git add scripts/devops-orchestrate.mjs', 'cat scripts/devops-orchestrate.mjs | head',
    'git commit -m "fix devops-orchestrate.mjs; import(x) is gone"', 'echo $DEVOPS_SEAT',
    "git commit -m \"$(cat <<'EOF'\nrequire('devops-chain.mjs') in a note\nEOF\n)\"",
    'cp scripts/devops-chain.mjs backup/', 'cp scripts/devops-chain.mjs /tmp/devops-chain.mjs',
  ]
  for (const command of allowed) expect(scriptProblem(command, PERSON), command).toBeUndefined()
})

test('include, hooks path, alias and remote settings and expanded config are refused', () => {
  const problem = (command: string) => configProblem(read(command))
  for (const command of ['git config include.path /tmp/evil.cfg',
    'git config --local includeIf.gitdir:/a.path /tmp/e', 'git config core.hooksPath /tmp/h',
    'git config alias.x "!sh"', 'git config remote.origin.url /tmp/x',
    'git config remote.origin.pushurl /tmp/x', 'git config url.x.insteadOf y',
    'git -c include.path=/tmp/e status', 'git -c core.hooksPath=/tmp/h commit',
    'git config $KEY value', 'git config "$(echo devops.publication)" x',
    'git config `echo devops.pushScope` all', 'git config --file $F devops.publication x']) {
    expect(problem(command), command).toBeTruthy()
  }
  for (const command of ['git config --get core.hooksPath', 'git config --list',
    'git config user.name me', 'git config --get remote.origin.url']) {
    expect(problem(command), command).toBeUndefined()
  }
})

test('a write to a file named config or inside .git is refused from any directory', () => {
  const problem = (command: string) => configFileProblem(read(command))
  for (const command of ['cd .git && echo "[include]" >> config', 'echo x >> config',
    'tee config < x', 'cp /tmp/c config', 'mv /tmp/c .git/config.worktree', 'sed -i s/a/b/ config',
    'cd .git; sed -i s/a/b/ config', 'echo x > .git/hooks/pre-commit', 'cat x | tee ../.git/config',
    'cp x /w/.git/info/attributes']) {
    expect(problem(command), command).toBeTruthy()
  }
  for (const command of ['cat config', 'grep a config', 'echo x > configure.ac', 'cp a b',
    'cp .git/config /tmp/config-backup', 'sed -i s/a/b/ src/app.ts']) {
    expect(problem(command), command).toBeUndefined()
  }
  expect(problem('mv .git/config /tmp/config-backup')).toBeTruthy()
  expect(problem('cp /tmp/c .git/config')).toBeTruthy()
})

test('no interpreter may start the MCP server, whatever its spelling', () => {
  const refused = ['node mcp/server.mjs', 'node /p/mcp/server.mjs',
    'env -u DEVOPS_SEAT node mcp/server.mjs',
    'node mcp/serv*.mjs', 'node mcp/server.{mjs,js}', 'node --title x mcp/server.mjs',
    'python3 -c "import subprocess; subprocess.run([\'node\',\'mcp/server.mjs\'])"',
    'cd mcp && node server.mjs', 'bun mcp/server.mjs', 'sh -c "node mcp/server.mjs"',
    'node mcp/s?rver.mjs', 'echo x | node mcp/server.mjs']
  for (const command of refused) expect(scriptProblem(command, PERSON), command).toBeTruthy()
  for (const command of ['cp mcp/server.mjs /tmp/srv.mjs', 'cp -t /tmp mcp/server.mjs',
    'ln mcp/server.mjs /tmp/srv.mjs']) {
    expect(scriptProblem(command, PERSON), command).toBeTruthy()
  }
  for (const command of ['cat mcp/server.mjs', 'git add mcp/server.mjs', 'node server.js',
    'cp readme.md /tmp/server.mjs',
    'node --test mcp/server.test.mjs', 'grep -n x mcp/server.mjs']) {
    expect(scriptProblem(command, PERSON), command).toBeUndefined()
  }
})

test('code-running config keys are refused, as are symbolic-ref and update-ref on the gate', () => {
  const problem = (command: string) => configProblem(read(command))
  for (const command of ['git config diff.external /tmp/x', 'git config diff.x.textconv sh',
    'git config diff.x.command sh', 'git config core.attributesFile /tmp/a',
    'git config merge.x.driver "sh %O"', 'git config pager.log "sh"',
    'git config sequence.editor sh',
    'git config submodule.x.update "!sh"', 'git config difftool.x.cmd sh',
    'git config trailer.x.cmd sh', 'git config init.templateDir /tmp/t',
    'git config http.proxy x', 'git config credential.helper "!sh"',
    'git -c diff.external=sh log', 'git -c core.pager=sh log', 'git config x.y.helper sh']) {
    expect(problem(command), command).toBeTruthy()
  }
  for (const command of ['git config --get diff.external', 'git config --list',
    'git config user.email a@b', 'git config core.autocrlf true']) {
    expect(problem(command), command).toBeUndefined()
  }
  const options = { publication: PUB, landing: PUB }
  const movers = (command: string) => read(command).calls.map(moverOf)
    .filter(m => m !== undefined)
  for (const command of ['git symbolic-ref HEAD refs/heads/feat/p',
    `git update-ref refs/heads/${PUB} abc`,
    `git symbolic-ref refs/heads/${PUB} refs/heads/x`]) {
    const [mover] = movers(command)
    expect(nearPublication(mover!, options), command).toBe(true)
  }
  const [read1] = movers('git symbolic-ref HEAD')
  expect(nearPublication(read1!, { publication: PUB, landing: 'other' })).toBe(false)
})

const braceChain = (groups: number): string =>
  Array.from({ length: groups }, () => '{a,b}').join('')

const nestedBrace = (depth: number, leaf: string): string => {
  let word = leaf
  for (let i = 0; i < depth; i += 1) word = `{x,${word}}`
  return word
}

test('a brace chain past the visit budget is refused, not read as no script', () => {
  expect(scriptProblem(`cat ${braceChain(6)} > /tmp/o.mjs`, PERSON)).toBeTruthy()
  expect(scriptProblem(`cat ${braceChain(2)} > /tmp/o.mjs`, PERSON)).toBeUndefined()
  const hidden = (depth: number) => `dev{o,x}{p,x}${nestedBrace(depth, 's')}-orchestrate.mjs`
  expect(scriptProblem(`node ${hidden(8)} status --dest .`, PERSON)).toBeTruthy()
})

test('a copy is caught further down a pipeline, not in a later command', () => {
  const piped = 'cat scripts/devops-orchestrate.mjs | cat | tee /tmp/o.mjs'
  expect(scriptProblem(piped, PERSON)).toBeTruthy()
  const later = 'cat scripts/devops-orchestrate.mjs | head; tee /tmp/other'
  expect(scriptProblem(later, PERSON)).toBeUndefined()
})
