import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { discoverWorktrees } from '../src/index.ts'

const run = promisify(execFile)

let root: string
let repo: string
let trees: string

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await run('git', [...args], { cwd, windowsHide: true })
  return stdout.trim()
}

async function addWorktree(name: string): Promise<string> {
  const path = join(trees, name)
  await git(repo, ['worktree', 'add', '--detach', path])
  return path
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'brambo-discover-'))
  const bare = join(root, 'remote.git')
  repo = join(root, 'repo')
  trees = join(root, 'farms')

  await mkdir(bare, { recursive: true })
  await git(bare, ['init', '--bare', '--initial-branch=main'])
  await mkdir(repo, { recursive: true })
  await git(repo, ['init', '--initial-branch=main'])
  await git(repo, ['config', 'user.email', 'discover@example.test'])
  await git(repo, ['config', 'user.name', 'Discover Test'])
  await writeFile(join(repo, 'README.md'), 'baseline\n')
  await git(repo, ['add', '.'])
  await git(repo, ['commit', '-m', 'baseline'])
  await git(repo, ['remote', 'add', 'origin', bare])
  await git(repo, ['push', 'origin', 'main'])
  await git(repo, ['fetch', 'origin'])
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('discoverWorktrees', () => {
  it('finds every worktree under a root and names the repository each belongs to', async () => {
    const first = await addWorktree('one')
    const second = await addWorktree('two')

    const result = await discoverWorktrees([trees])

    expect(result.worktrees.map((entry) => entry.path).sort()).toEqual(
      [first, second].map((path) => path).sort(),
    )
    for (const entry of result.worktrees) {
      expect(entry.repositoryPath).toBe(repo)
      expect(entry.ownership).toBe('foreign')
    }
  })

  it('marks the paths the caller knows as brambo-owned and the rest foreign', async () => {
    const owned = await addWorktree('owned')
    const other = await addWorktree('other')

    const result = await discoverWorktrees([trees], { knownPaths: [owned] })

    const byPath = new Map(result.worktrees.map((entry) => [entry.path, entry]))
    expect(byPath.get(owned)?.ownership).toBe('brambo')
    expect(byPath.get(other)?.ownership).toBe('foreign')
  })

  it('gives each discovered worktree a distinct identity', async () => {
    await addWorktree('one')
    await addWorktree('two')
    const result = await discoverWorktrees([trees])
    expect(new Set(result.worktrees.map((entry) => entry.identity)).size).toBe(2)
  })

  it('does not report a checkout own subdirectories as further worktrees', async () => {
    const path = await addWorktree('one')
    await mkdir(join(path, 'src', 'nested'), { recursive: true })

    const result = await discoverWorktrees([trees])

    expect(result.worktrees).toHaveLength(1)
    expect(result.worktrees[0]?.path).toBe(path)
  })

  it('honours maxDepth', async () => {
    await mkdir(join(trees, 'deep', 'deeper'), { recursive: true })
    await git(repo, ['worktree', 'add', '--detach', join(trees, 'deep', 'deeper', 'wt')])

    const shallow = await discoverWorktrees([trees], { maxDepth: 1 })
    expect(shallow.worktrees).toHaveLength(0)

    const deep = await discoverWorktrees([trees], { maxDepth: 4 })
    expect(deep.worktrees).toHaveLength(1)
  })

  it('survives a root that is not there', async () => {
    const result = await discoverWorktrees([join(root, 'missing')])
    expect(result.worktrees).toHaveLength(0)
  })

  it('does not follow a junction into a loop', async () => {
    await addWorktree('one')
    await symlink(root, join(trees, 'loop'), 'junction')

    const result = await discoverWorktrees([trees])
    expect(result.worktrees).toHaveLength(1)
  })

  it('measures nothing unless asked, and measures exactly when it is', async () => {
    await addWorktree('one')

    const unmeasured = await discoverWorktrees([trees])
    expect(unmeasured.worktrees[0]?.measurement).toBeUndefined()

    const measured = await discoverWorktrees([trees], { measure: true })
    expect(measured.worktrees[0]?.measurement?.kind).toBe('measured')
    expect(
      measured.worktrees[0]?.measurement?.kind === 'measured'
        ? measured.worktrees[0]?.measurement.uniqueBytes
        : 0,
    ).toBeGreaterThan(0)
  })
})
