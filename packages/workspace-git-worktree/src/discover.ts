import { lstat, readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { scanTree, type ScanOutcome } from '@brambodev/resources'
import { observeWorktree, type WorktreeObservation } from './audit.ts'
import { git } from './git.ts'

export interface DiscoverOptions {
  /** How deep below each root to look. Defaults to 3. */
  readonly maxDepth?: number
  /**
   * Absolute paths brambo holds an ownership record for.
   *
   * Supplied rather than read: this module must not know where brambo keeps its
   * state, or a host that stores episodes elsewhere could not use it.
   */
  readonly knownPaths?: readonly string[]
  /**
   * Measure each tree. OFF by default on purpose: a scan costs seconds per
   * worktree (measured ~4s for 110k files), and an audit that takes ten minutes
   * is one nobody runs.
   */
  readonly measure?: boolean
}

export interface DiscoveredWorktree {
  /** Absolute path of the checkout. */
  readonly path: string
  /** The repository its `.git` file names, derived from git rather than a name. */
  readonly repositoryPath: string
  readonly ownership: 'brambo' | 'foreign'
  /** Repository plus absolute path: unique by construction, with no display name in it. */
  readonly identity: string
  readonly observation: WorktreeObservation
  /** Present only when `measure` was set. */
  readonly measurement?: ScanOutcome
}

export interface DiscoveryResult {
  readonly worktrees: readonly DiscoveredWorktree[]
  /** Entries that looked like a worktree and could not be read. */
  readonly skipped: number
}

/**
 * Finds worktrees on this machine by structure, whoever created them.
 *
 * This exists because governing only what brambo created answers "nothing to
 * report" on a machine full of somebody else's checkouts. Verified on the machine
 * that motivated the reclaim work: zero ownership records, and 101 worktrees,
 * every one of them foreign.
 *
 * Attribution comes from `git rev-parse --git-common-dir`, never from a directory
 * name: `*-worktrees/ds-1000` says nothing reliable about which repository it
 * belongs to, and a wrong attribution would make a removal plan name the wrong
 * repo.
 *
 * The walk STOPS at a checkout. Descending into it would report a worktree's own
 * subdirectories as more worktrees the moment one of them held a `.git` file, and
 * would spend the depth budget inside a single tree.
 *
 * Ownership is REPORTING ONLY. A foreign worktree is never a reclaim candidate,
 * because removal without a record is removal without consent.
 */
export async function discoverWorktrees(
  roots: readonly string[],
  options: DiscoverOptions = {},
): Promise<DiscoveryResult> {
  const maxDepth = options.maxDepth ?? 3
  if (!Number.isInteger(maxDepth) || maxDepth < 0) {
    throw new RangeError(`maxDepth must be a non-negative integer, received ${maxDepth}`)
  }
  const known = new Set((options.knownPaths ?? []).map((path) => normalize(resolve(path))))

  const worktrees: DiscoveredWorktree[] = []
  const seen = new Set<string>()
  let skipped = 0

  for (const root of roots) {
    const start = resolve(root)
    const stack: Array<{ directory: string; depth: number }> = [{ directory: start, depth: 0 }]

    while (stack.length > 0) {
      const { directory, depth } = stack.pop() as { directory: string; depth: number }
      let entries: string[]
      try {
        entries = await readdir(directory)
      } catch {
        // A root that is not there, or a directory this process may not read, is
        // not a failure of the pass: the rest of the machine still gets reported.
        skipped += 1
        continue
      }

      for (const name of entries) {
        const path = join(directory, name)
        let stats
        try {
          stats = await lstat(path)
        } catch {
          skipped += 1
          continue
        }
        if (stats.isSymbolicLink()) continue
        if (!stats.isDirectory()) continue

        const dotGit = join(path, '.git')
        let gitEntry
        try {
          gitEntry = await lstat(dotGit)
        } catch {
          gitEntry = undefined
        }

        if (gitEntry !== undefined && gitEntry.isFile()) {
          // A `.git` FILE is the structural mark of a worktree; a `.git`
          // DIRECTORY is an ordinary repository, which is not a worktree of
          // anything and is left alone.
          const discovered = await inspect(path, known, options.measure === true)
          if (discovered === undefined) {
            skipped += 1
            continue
          }
          const key = normalize(path)
          if (seen.has(key)) continue
          seen.add(key)
          worktrees.push(discovered)
          continue
        }

        if (depth + 1 <= maxDepth) stack.push({ directory: path, depth: depth + 1 })
      }
    }
  }

  return { worktrees, skipped }
}

async function inspect(
  path: string,
  known: ReadonlySet<string>,
  measure: boolean,
): Promise<DiscoveredWorktree | undefined> {
  let repositoryPath: string
  try {
    const commonDir = await git(path, ['rev-parse', '--git-common-dir'])
    // git may print this relative to the working directory it was asked about.
    repositoryPath = dirname(resolve(path, commonDir.trim()))
  } catch {
    return undefined
  }

  const observed = await observeWorktree(path).catch(() => undefined)
  if (observed === undefined || observed.kind !== 'observed') return undefined

  const measurement = measure ? await scanTree(path) : undefined
  return {
    path,
    repositoryPath,
    ownership: known.has(normalize(path)) ? 'brambo' : 'foreign',
    identity: `${repositoryPath}::${path}`,
    observation: observed.observation,
    ...(measurement === undefined ? {} : { measurement }),
  }
}

function normalize(path: string): string {
  return process.platform === 'win32' ? path.toLowerCase() : path
}
