import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

// The merge gate checks the tree `git merge-tree` computes. These tests run
// real git to show why the hook refuses a merge setting, and that the query
// the hook makes returns the names it looks for.
const PUBLICATION = 'feat/p'
const WHO = ['-c', 'user.email=t@t', '-c', 'user.name=t']

const gitIn = (repo, ...args) => execFileSync('git', ['-C', repo, ...args],
  { encoding: 'utf8' }).trim()

/** A repository: the publication branch with its own file, and a side branch with another. */
function repoWithSide() {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'merge-config-')))
  const commit = file => {
    fs.writeFileSync(path.join(repo, file), `${file}\n`)
    gitIn(repo, 'add', '.')
    gitIn(repo, ...WHO, 'commit', '-q', '-m', file)
  }
  gitIn(repo, 'init', '-q', '-b', PUBLICATION)
  commit('base.txt')
  gitIn(repo, 'checkout', '-q', '-b', 'side/dev-login')
  commit('side.txt')
  gitIn(repo, 'checkout', '-q', PUBLICATION)
  commit('own.txt')
  return repo
}

const mergeNow = repo => gitIn(repo, ...WHO, 'merge', '--no-ff', '-m', 'm', 'side/dev-login')
const checkedTree = repo => gitIn(repo, 'merge-tree', '--write-tree', 'HEAD', 'side/dev-login')
  .split('\n')[0]

test('with no merge setting the checked tree is the tree the merge commits', () => {
  const repo = repoWithSide()
  const checked = checkedTree(repo)
  mergeNow(repo)
  assert.equal(gitIn(repo, 'rev-parse', 'HEAD^{tree}'), checked)
})

test('a branch mergeOptions setting commits a tree other than the checked one', () => {
  const repo = repoWithSide()
  const checked = checkedTree(repo)
  gitIn(repo, 'config', `branch.${PUBLICATION}.mergeOptions`, '-s ours')
  mergeNow(repo)
  assert.notEqual(gitIn(repo, 'rev-parse', 'HEAD^{tree}'), checked)
})

test('the hook\'s settings query lists the setting under the name it looks for', () => {
  const repo = repoWithSide()
  gitIn(repo, 'config', `branch.${PUBLICATION}.mergeOptions`, '-s ours')
  gitIn(repo, 'config', 'merge.renormalize', 'true')
  const lines = gitIn(repo, 'config', '--get-regexp', '^(merge|branch|rerere)\\.').split('\n')
  assert.ok(lines.includes(`branch.${PUBLICATION}.mergeoptions -s ours`), lines.join('|'))
  assert.ok(lines.includes('merge.renormalize true'))
})
