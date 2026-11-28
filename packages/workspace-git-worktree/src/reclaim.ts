import { auditWorktrees } from './audit.ts'
import type { ExpiryOptions } from './expiry.ts'
import { removeWorktree } from './git-worktree-provider.ts'
import type { ReclaimPlan } from '@brambodev/resources'

export interface ReclaimOptions extends ExpiryOptions {
  /**
   * `false` describes what would be removed and touches nothing.
   *
   * The default belongs to the CALLER, not here: this type has no default so a
   * host cannot reach a destructive pass by forgetting a field. The CLI spells
   * `--apply` explicitly, the way `brambo remediate` already does.
   */
  readonly apply: boolean
}

export type ReclaimDecision =
  /** The tree is gone and its record retired. */
  | 'removed'
  /** Eligible, and left alone because this was a dry run. */
  | 'would-remove'
  /** Eligible on paper; the removal itself refused. Nothing changed. */
  | 'refused'

export interface ReclaimOutcome {
  /** Repository plus worktree id, the same identity the plan used. */
  readonly identity: string
  readonly worktreeId: string
  readonly decision: ReclaimDecision
  readonly detail: string
}

export interface ReclaimReport {
  /** The plan the pass acted on, so a caller can see what it declined to touch. */
  readonly plan: ReclaimPlan
  readonly outcomes: readonly ReclaimOutcome[]
}

/**
 * Removes every worktree whose lease lapsed AND whose git state is safe.
 *
 * Two independent gates, and the second one is the reason this is not simply
 * "delete what expired":
 *
 * 1. Eligibility comes from the plan, which already required a lapsed lease on a
 *    tree `classifyWorktree` called reclaimable — no dirty path, no unpushed
 *    commit, a commit some remote-tracking ref contains.
 * 2. The removal itself goes through `removeWorktree`, which refuses a tree git
 *    reports dirty or whose commit no ref contains. The audit and the removal are
 *    two separate observations made at two separate moments, so a turn that wrote
 *    to the tree in between is caught here rather than trusted from a stale read.
 *
 * Nothing is forced. A refusal is returned as a value, not thrown, because one
 * worktree failing must not abandon the rest of the pass.
 */
export async function reclaimExpired(
  stateDir: string,
  options: ReclaimOptions,
): Promise<ReclaimReport> {
  const audit = await auditWorktrees(stateDir, { ttlMs: options.ttlMs, now: options.now })
  const eligible = new Set(audit.plan.reclaimable.map((candidate) => candidate.identity))
  const outcomes: ReclaimOutcome[] = []

  for (const entry of audit.entries) {
    if (!eligible.has(entry.identity)) continue

    if (!options.apply) {
      outcomes.push({
        identity: entry.identity,
        worktreeId: entry.record.id,
        decision: 'would-remove',
        detail:
          'lease lapsed and git reports the tree clean and anchored to a remote-tracking ref',
      })
      continue
    }

    const outcome = await removeWorktree(stateDir, entry.record.id)
    const removed = outcome.kind === 'removed' || outcome.kind === 'retired'
    outcomes.push({
      identity: entry.identity,
      worktreeId: entry.record.id,
      decision: removed ? 'removed' : 'refused',
      detail: outcome.detail,
    })
  }

  return { plan: audit.plan, outcomes }
}
