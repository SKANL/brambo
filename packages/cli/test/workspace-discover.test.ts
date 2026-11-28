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

async function projectWithWorktree(): Promise<{ project: string; repo: string; treePath: string }> {
  const project = await mkdtemp(join(tmpdir(), 'brambo-cli-ws-discover-'))
  projects.push(project)
  const bare = join(project, 'remote.git')
  const repo = join(project, 'repo')

  await mkdir(bare, { recursive: true })
  await git(bare, ['init', '--bare', '--initial-branch=main'])
  await mkdir(repo, { recursive: true })
  await git(repo, ['init', '--initial-branch=main'])
  await git(repo, ['config', 'user.email', 'discover@example.test'])
  await git(repo, ['config', 'user.name', 'Discover CLI Test'])
  await writeFile(join(repo, 'README.md'), 'baseline\n')
  await git(repo, ['add', '.'])
  await git(repo, ['commit', '-m', 'baseline'])
  await git(repo, ['remote', 'add', 'origin', bare])
  await git(repo, ['push', 'origin', 'main'])
  await git(repo, ['fetch', 'origin'])

  const treePath = join(project, 'farms', 'foreign')
  await mkdir(join(project, 'farms'), { recursive: true })
  await git(repo, ['worktree', 'add', '--detach', treePath])
  return { project, repo, treePath }
}

describe('brambo workspace discover', () => {
  it('reports a foreign worktree under the project and never claims it', async () => {
    const { project, repo, treePath } = await projectWithWorktree()

    const io = capture()
    const code = await runBrambo(['workspace', 'discover', '--root', project], { cwd: project, ...io })

    expect(code).toBe(0)
    const report = JSON.parse(io.out.join('\n')) as {
      worktrees: Array<{ path: string; ownership: string; repositoryPath: string; measurement?: unknown }>
    }
    const found = report.worktrees.find((entry) => entry.path === treePath)
    expect(found?.ownership).toBe('foreign')
    expect(found?.repositoryPath).toBe(repo)
    expect(found?.measurement).toBeUndefined()
  })

  it('marks a worktree brambo owns as brambo when the ledger holds its record', async () => {
    const { project, repo, treePath } = await projectWithWorktree()

    const stateDir = worktreeStateDir(project)
    await mkdir(join(stateDir, 'records'), { recursive: true })
    await writeFile(
      join(stateDir, 'records', 'w-1.json'),
      `${JSON.stringify({
        version: 1,
        id: 'w-1',
        ordinal: 1,
        path: treePath,
        repoPath: repo,
        createdAt: '2026-01-01T00:00:00.000Z',
      })}\n`,
      'utf8',
    )

    const io = capture()
    const code = await runBrambo(['workspace', 'discover', '--root', project], { cwd: project, ...io })

    expect(code).toBe(0)
    const report = JSON.parse(io.out.join('\n')) as { worktrees: Array<{ path: string; ownership: string }> }
    expect(report.worktrees.find((entry) => entry.path === treePath)?.ownership).toBe('brambo')
  })

  it('measures only when asked', async () => {
    const { project, treePath } = await projectWithWorktree()

    const io = capture()
    const code = await runBrambo(['workspace', 'discover', '--root', project, '--measure'], {
      cwd: project,
      ...io,
    })

    expect(code).toBe(0)
    const report = JSON.parse(io.out.join('\n')) as {
      measure: boolean
      worktrees: Array<{ path: string; measurement?: { kind: string } }>
    }
    expect(report.measure).toBe(true)
    expect(report.worktrees.find((entry) => entry.path === treePath)?.measurement?.kind).toBe('measured')
  })

  it('rejects an unknown flag with exit 2', async () => {
    const { project } = await projectWithWorktree()
    const io = capture()
    expect(await runBrambo(['workspace', 'discover', '--nope'], { cwd: project, ...io })).toBe(2)
  })
})
