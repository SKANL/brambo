import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, describe, expect, it } from 'vitest'
import { worktreeStateDir } from '@brambodev/session'
import { runBrambo } from '../src/run.ts'
import type { RunCommandOptions } from '../src/run.ts'

const run = promisify(execFile)
const LONG_AGO = '2026-01-01T00:00:00.000Z'

const projects: string[] = []
afterAll(async () => {
  for (const project of projects) await rm(project, { recursive: true, force: true })
})

function capture(): RunCommandOptions & { out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  return { stdout: (line) => out.push(line), stderr: (line) => err.push(line), out, err }
}

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await run('git', [...args], { cwd, windowsHide: true })
  return stdout.trim()
}

/** A project with one expired, clean, remotely-anchored worktree in its own store. */
async function projectWithExpiredWorktree(): Promise<{ project: string; repo: string; treePath: string }> {
  const project = await mkdtemp(join(tmpdir(), 'brambo-cli-ws-reclaim-'))
  projects.push(project)
  const stateDir = worktreeStateDir(project)
  const bare = join(project, 'remote.git')
  const repo = join(project, 'repo')

  await mkdir(bare, { recursive: true })
  await git(bare, ['init', '--bare', '--initial-branch=main'])
  await mkdir(repo, { recursive: true })
  await git(repo, ['init', '--initial-branch=main'])
  await git(repo, ['config', 'user.email', 'reclaim@example.test'])
  await git(repo, ['config', 'user.name', 'Reclaim CLI Test'])
  await writeFile(join(repo, 'README.md'), 'baseline\n')
  await git(repo, ['add', '.'])
  await git(repo, ['commit', '-m', 'baseline'])
  await git(repo, ['remote', 'add', 'origin', bare])
  await git(repo, ['push', 'origin', 'main'])
  await git(repo, ['fetch', 'origin'])

  const treePath = join(stateDir, 'trees', 'w-1')
  await mkdir(join(stateDir, 'trees'), { recursive: true })
  await git(repo, ['worktree', 'add', '--detach', treePath])

  await mkdir(join(stateDir, 'records'), { recursive: true })
  await writeFile(
    join(stateDir, 'records', 'w-1.json'),
    `${JSON.stringify({
      version: 1,
      id: 'w-1',
      ordinal: 1,
      path: treePath,
      repoPath: repo,
      createdAt: LONG_AGO,
      lastSeenAt: LONG_AGO,
    })}\n`,
    'utf8',
  )
  return { project, repo, treePath }
}

describe('brambo workspace reclaim', () => {
  it('describes without --apply and removes nothing', async () => {
    const { project, treePath } = await projectWithExpiredWorktree()

    const io = capture()
    const code = await runBrambo(['workspace', 'reclaim'], { cwd: project, ...io })

    expect(code).toBe(0)
    const report = JSON.parse(io.out.join('\n')) as {
      apply: boolean
      outcomes: Array<{ decision: string; worktreeId: string }>
    }
    expect(report.apply).toBe(false)
    expect(report.outcomes[0]).toMatchObject({ worktreeId: 'w-1', decision: 'would-remove' })
    // Still on disk, still registered.
    await expect(git(project, ['-C', 'repo', 'worktree', 'list'])).resolves.toContain('w-1')
    expect(treePath).toBeDefined()
  })

  it('removes the expired worktree with --apply', async () => {
    const { project, repo } = await projectWithExpiredWorktree()

    const io = capture()
    const code = await runBrambo(['workspace', 'reclaim', '--apply'], { cwd: project, ...io })

    expect(code).toBe(0)
    const report = JSON.parse(io.out.join('\n')) as {
      apply: boolean
      outcomes: Array<{ decision: string; worktreeId: string }>
    }
    expect(report.apply).toBe(true)
    expect(report.outcomes[0]).toMatchObject({ worktreeId: 'w-1', decision: 'removed' })
    const listing = await git(repo, ['worktree', 'list', '--porcelain'])
    expect(listing).not.toContain('w-1')
  })

  it('rejects an unknown flag with exit 2', async () => {
    const { project } = await projectWithExpiredWorktree()
    const io = capture()
    const code = await runBrambo(['workspace', 'reclaim', '--force'], { cwd: project, ...io })
    expect(code).toBe(2)
    expect(io.err.join('\n')).toContain('--force')
  })
})
