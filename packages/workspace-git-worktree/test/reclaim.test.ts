import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reclaimExpired } from '../src/index.ts'
import { WorktreeLedger } from '../src/ledger.ts'

const run = promisify(execFile)
const HOUR = 60 * 60 * 1000
const LONG_AGO = '2026-01-01T00:00:00.000Z'
const MUCH_LATER = Date.parse('2026-02-01T00:00:00.000Z')

let root: string
let repo: string
let stateDir: string

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await run('git', [...args], { cwd, windowsHide: true })
  return stdout.trim()
}

function normalize(value: string): string {
  return value.replaceAll('\\', '/')
}

/** `git worktree list` prints forward slashes even on Windows; compare normalized. */
async function listedWorktrees(): Promise<string[]> {
  return (await git(repo, ['worktree', 'list', '--porcelain']))
    .split(/\r?\n/)
    .filter((line) => line.startsWith('worktree '))
    .map((line) => normalize(line.slice('worktree '.length)))
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'brambo-reclaim-'))
  const bare = join(root, 'remote.git')
  repo = join(root, 'repo')
  stateDir = join(root, 'state')

  await mkdir(bare, { recursive: true })
  await git(bare, ['init', '--bare', '--initial-branch=main'])
  await mkdir(repo, { recursive: true })
  await git(repo, ['init', '--initial-branch=main'])
  await git(repo, ['config', 'user.email', 'reclaim@example.test'])
  await git(repo, ['config', 'user.name', 'Reclaim Test'])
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

async function addWorktree(id: string): Promise<string> {
  const path = join(root, 'trees', id)
  await mkdir(join(root, 'trees'), { recursive: true })
  await git(repo, ['worktree', 'add', '--detach', path])
  return path
}

async function record(id: string, path: string, lastSeenAt: string): Promise<void> {
  await new WorktreeLedger(stateDir).writeRecord({
    version: 1,
    id,
    ordinal: Number(id.replace(/\D/g, '')) || 1,
    path,
    repoPath: repo,
    createdAt: LONG_AGO,
    lastSeenAt,
  })
}

describe('reclaimExpired', () => {
  it('reports what it would remove and removes nothing without apply', async () => {
    const path = await addWorktree('w-1')
    await record('w-1', path, LONG_AGO)

    const report = await reclaimExpired(stateDir, { ttlMs: HOUR, now: MUCH_LATER, apply: false })

    expect(report.outcomes).toHaveLength(1)
    expect(report.outcomes[0]).toMatchObject({ worktreeId: 'w-1', decision: 'would-remove' })
    expect(await listedWorktrees()).toContain(normalize(path))
    expect(await new WorktreeLedger(stateDir).readRecord('w-1')).toBeDefined()
  })

  it('removes a lapsed lease on a clean reachable tree when applied', async () => {
    const path = await addWorktree('w-1')
    await record('w-1', path, LONG_AGO)

    const report = await reclaimExpired(stateDir, { ttlMs: HOUR, now: MUCH_LATER, apply: true })

    expect(report.outcomes[0]).toMatchObject({ worktreeId: 'w-1', decision: 'removed' })
    expect(await new WorktreeLedger(stateDir).readRecord('w-1')).toBeUndefined()
    expect(await listedWorktrees()).not.toContain(normalize(path))
  })

  it('never removes a lapsed but dirty tree, even when applied', async () => {
    const path = await addWorktree('w-1')
    await writeFile(join(path, 'uncommitted.txt'), 'do not delete me\n')
    await record('w-1', path, LONG_AGO)

    const report = await reclaimExpired(stateDir, { ttlMs: HOUR, now: MUCH_LATER, apply: true })

    expect(report.outcomes).toHaveLength(0)
    expect(await new WorktreeLedger(stateDir).readRecord('w-1')).toBeDefined()
    expect(await listedWorktrees()).toContain(normalize(path))
  })

  it('never removes a worktree whose lease is still held', async () => {
    const path = await addWorktree('w-1')
    await record('w-1', path, new Date(MUCH_LATER).toISOString())

    const report = await reclaimExpired(stateDir, { ttlMs: HOUR, now: MUCH_LATER, apply: true })

    expect(report.outcomes).toHaveLength(0)
    expect(await new WorktreeLedger(stateDir).readRecord('w-1')).toBeDefined()
  })

  it('never removes a worktree whose directory is gone', async () => {
    const path = await addWorktree('w-1')
    await record('w-1', path, LONG_AGO)
    await git(repo, ['worktree', 'remove', '--force', path])
    await rm(path, { recursive: true, force: true })

    const report = await reclaimExpired(stateDir, { ttlMs: HOUR, now: MUCH_LATER, apply: true })

    // Absence cannot prove where the commit went, so it is left for a human and
    // the record is kept.
    expect(report.outcomes).toHaveLength(0)
    expect(await new WorktreeLedger(stateDir).readRecord('w-1')).toBeDefined()
  })

  it('reclaims only the eligible worktree out of a mixed set', async () => {
    const clean = await addWorktree('w-1')
    const dirty = await addWorktree('w-2')
    await writeFile(join(dirty, 'uncommitted.txt'), 'keep\n')
    await record('w-1', clean, LONG_AGO)
    await record('w-2', dirty, LONG_AGO)

    const report = await reclaimExpired(stateDir, { ttlMs: HOUR, now: MUCH_LATER, apply: true })

    expect(report.outcomes.map((outcome) => outcome.worktreeId)).toEqual(['w-1'])
    expect(await listedWorktrees()).toContain(normalize(dirty))
  })
})
